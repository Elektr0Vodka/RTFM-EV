"""The automatic event sources (migration _209) and the rows they add to the Event log."""

import json
import time
from collections import Counter
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field
from typing import Any

import aiosqlite

from app.database import db
from app.event_sources.model import Candidate
from app.repository.event_attachments import drop_unowned
from app.services import event_files

DAY = 86_400


@dataclass
class StoredSource:
    id: str
    enabled: bool = False
    since: int | None = None
    lang: str | None = None
    settings: dict[str, Any] = field(default_factory=dict)
    state: dict[str, Any] = field(default_factory=dict)
    last_run_at: int | None = None
    last_error: str | None = None
    last_error_at: int | None = None


def _json(raw: str | None) -> dict[str, Any]:
    try:
        data = json.loads(raw or "{}")
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _changed(row: Any, event: Candidate) -> tuple[Any, ...] | None:
    """The new title, note, start, end and "still going on" for a stored event, or
    None when there is nothing to write.

    A deleted event stays as it is. One the user edited keeps its title and note,
    and each time the user changed; the other time still follows what is seen.
    """
    if row["deleted"]:
        return None
    title, note = (row["title"], row["note"]) if row["edited"] else (event.title, event.note)
    starts_at = row["starts_at"]
    if not row["user_start"]:
        starts_at = min(starts_at, event.starts_at)
    ends_at, ongoing = row["ends_at"], row["ongoing"]
    if not row["user_end"]:
        ends_at, ongoing = event.ends_at, int(event.open)
        # A start the user moved past what was seen leaves no period.
        if ends_at is not None and ends_at <= starts_at:
            ends_at = None
    new = (title, note, starts_at, ends_at, ongoing)
    if new == (row["title"], row["note"], row["starts_at"], row["ends_at"], row["ongoing"]):
        return None
    return new


# Built-in categories that only exist once a source writes an event into them:
# name, colour, shape and place in the list.
_ON_DEMAND = {"spam_site": ("Spam site", "orange", "square", 3)}


async def _add_builtins(conn: aiosqlite.Connection, keys: set[str]) -> None:
    for key in keys & _ON_DEMAND.keys():
        async with conn.execute(
            "INSERT OR IGNORE INTO event_categories "
            "(builtin, name, colour, shape, shown_by_default, sort) "
            "VALUES (?, ?, ?, ?, 1, ?)",
            (key, *_ON_DEMAND[key]),
        ):
            pass


_STORED = (
    "SELECT id, source_ref, title, note, starts_at, ends_at, ongoing, edited, deleted, "
    "user_start, user_end FROM event_marks WHERE source = ? AND source_ref "
)


async def _store(conn: aiosqlite.Connection, source: str, event: Candidate, now: int) -> bool:
    """Add the event, or bring the stored one up to date. True when changed."""
    async with conn.execute(_STORED + "= ?", (source, event.ref)) as cursor:
        row = await cursor.fetchone()
    if row is not None:
        new = _changed(row, event)
        if new is None:
            return False
        async with conn.execute(
            "UPDATE event_marks SET title = ?, note = ?, starts_at = ?, ends_at = ?, "
            "ongoing = ?, updated_at = ? WHERE id = ?",
            (*new, now, row["id"]),
        ):
            pass
        return True
    async with conn.execute(
        "INSERT INTO event_marks (category_id, title, note, starts_at, ends_at, "
        "ongoing, subject_type, subject_key, kind, source, source_ref, created_at, "
        "updated_at) SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM event_categories "
        "WHERE builtin = ?",
        (
            event.title,
            event.note,
            event.starts_at,
            event.ends_at,
            int(event.open),
            event.subject_type,
            event.subject_key,
            event.kind,
            source,
            event.ref,
            now,
            now,
            event.category,
        ),
    ) as cursor:
        return cursor.rowcount > 0


async def _absorb(conn: aiosqlite.Connection, source: str, kept: str, gone: str) -> bool:
    """Remove the event of a wave that is now part of the event ``kept``.

    Only when both are as the source wrote them and can be seen: one the user
    changed, hid or deleted takes nothing with it and is not removed.
    """
    async with conn.execute(
        "DELETE FROM event_marks WHERE source = ? AND source_ref = ? "
        "AND edited = 0 AND deleted = 0 AND hidden = 0 AND EXISTS ("
        "SELECT 1 FROM event_marks WHERE source = ? AND source_ref = ? "
        "AND edited = 0 AND deleted = 0 AND hidden = 0)",
        (source, gone, source, kept),
    ) as cursor:
        return cursor.rowcount > 0


async def _close(conn: aiosqlite.Connection, source: str, ref: str, end: int, now: int) -> bool:
    """A period that was still going on has ended. True when changed.

    The user's own title, note and times stay; an end the user gave is not
    touched, because it already ended the period.
    """
    async with conn.execute(
        "UPDATE event_marks SET ongoing = 0, "
        "ends_at = CASE WHEN starts_at < ? THEN ? ELSE ends_at END, updated_at = ? "
        "WHERE source = ? AND source_ref = ? AND ongoing = 1 AND deleted = 0",
        (end, end, now, source, ref),
    ) as cursor:
        return cursor.rowcount > 0


class EventSourceRepository:
    @staticmethod
    async def get(source_id: str) -> StoredSource:
        """The stored source; one that was never switched on is off."""
        return (await EventSourceRepository.all()).get(source_id, StoredSource(source_id))

    @staticmethod
    async def all() -> dict[str, StoredSource]:
        async with db.readonly() as conn:
            async with conn.execute("SELECT * FROM event_sources") as cursor:
                rows = await cursor.fetchall()
        return {
            row["id"]: StoredSource(
                id=row["id"],
                enabled=bool(row["enabled"]),
                since=row["since"],
                lang=row["lang"],
                settings=_json(row["settings"]),
                state=_json(row["state"]),
                last_run_at=row["last_run_at"],
                last_error=row["last_error"],
                last_error_at=row["last_error_at"],
            )
            for row in rows
        }

    @staticmethod
    async def save(
        source: StoredSource,
        events: Sequence[Candidate] = (),
        joined: Sequence[tuple[str, str]] = (),
        closed: Sequence[tuple[str, int]] = (),
    ) -> bool:
        """Write the events of a run and the source's own row; True when an event
        was added, changed or removed.

        One transaction, so a run that is cut off leaves no period open that
        nothing remembers. ``joined`` and ``closed`` are as the collector saw them.
        """
        name = f"auto:{source.id}"
        now = int(time.time())
        changed = False
        async with db.tx() as conn:
            await _add_builtins(conn, {event.category for event in events})
            for event in events:
                changed |= await _store(conn, name, event, now)
            for kept, gone in joined:
                changed |= await _absorb(conn, name, kept, gone)
            for ref, end in closed:
                changed |= await _close(conn, name, ref, end, now)
            async with conn.execute(
                "INSERT OR REPLACE INTO event_sources (id, enabled, since, lang, settings, state, "
                "last_run_at, last_error, last_error_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    source.id,
                    int(source.enabled),
                    source.since,
                    source.lang,
                    json.dumps(source.settings),
                    json.dumps(source.state),
                    source.last_run_at,
                    source.last_error,
                    source.last_error_at,
                ),
            ):
                pass
        return changed

    @staticmethod
    async def add_builtins_named(names: set[str]) -> None:
        """Add the on demand categories that ``names`` (folded) asks for, by key
        or name, so the source's events in a file from another install land in
        them."""
        keys = {
            key
            for key, (name, *_) in _ON_DEMAND.items()
            if {key.casefold(), name.casefold()} & names
        }
        if keys:
            async with db.tx() as conn:
                await _add_builtins(conn, keys)

    @staticmethod
    async def remove_events(source: StoredSource) -> int:
        """Remove the events a source added and write its row, in one transaction.

        The tombstones of events the user deleted stay, and so does what the
        source remembers about them, so they are not added again.
        """
        name = f"auto:{source.id}"
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM event_marks WHERE source = ? AND deleted = 0", (name,)
            ) as cursor:
                removed = cursor.rowcount
            async with conn.execute(
                "SELECT source_ref FROM event_marks WHERE source = ?", (name,)
            ) as cursor:
                kept = {row["source_ref"] for row in await cursor.fetchall()}
            state = {
                "spans": [s for s in source.state.get("spans", []) if s["ref"] in kept],
                "periods": {
                    ref: span
                    for ref, span in source.state.get("periods", {}).items()
                    if ref in kept
                },
            }
            async with conn.execute(
                "UPDATE event_sources SET enabled = 0, state = ?, last_run_at = NULL, "
                "last_error = NULL, last_error_at = NULL WHERE id = ?",
                (json.dumps(state), source.id),
            ):
                pass
            files = await drop_unowned(conn)
        await event_files.remove(files)
        return removed

    @staticmethod
    async def event_counts() -> dict[str, int]:
        """Events each source has in the log, by source id."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT source, COUNT(*) AS n FROM event_marks "
                "WHERE deleted = 0 AND source LIKE 'auto:%' GROUP BY source"
            ) as cursor:
                return {row["source"][5:]: row["n"] for row in await cursor.fetchall()}

    @staticmethod
    async def pending(
        source_id: str,
        events: list[Candidate],
        day_cap: int,
        total_cap: int,
        uncapped: Collection[str] = (),
    ) -> tuple[list[Candidate], list[Candidate], list[Candidate]]:
        """What a run has to write: the events to add, the stored ones to change, and
        the new ones a limit leaves out.

        Only reads, so a run with nothing new takes no write lock. New events are
        limited per day (UTC) they start on: ``day_cap`` of this source and
        ``total_cap`` of all sources together, deleted ones included. The sources
        in ``uncapped`` neither count for that total nor are limited by it.
        """
        source = f"auto:{source_id}"
        refs = json.dumps([event.ref for event in events])
        added: list[Candidate] = []
        updated: list[Candidate] = []
        refused: list[Candidate] = []
        others = {f"auto:{name}" for name in uncapped}
        async with db.readonly() as conn:
            async with conn.execute(
                _STORED + "IN (SELECT value FROM json_each(?))", (source, refs)
            ) as cursor:
                rows = {row["source_ref"]: row for row in await cursor.fetchall()}
            new = [event for event in events if event.ref not in rows]
            own: Counter[int] = Counter()
            total: Counter[int] = Counter()
            if new:
                first = min(event.starts_at for event in new)
                last = max(event.starts_at for event in new)
                async with conn.execute(
                    "SELECT starts_at - starts_at % ? AS day, source, COUNT(*) AS n "
                    "FROM event_marks WHERE source LIKE 'auto:%' "
                    "AND starts_at >= ? AND starts_at < ? GROUP BY day, source",
                    (DAY, first - first % DAY, last - last % DAY + DAY),
                ) as cursor:
                    for row in await cursor.fetchall():
                        if row["source"] not in others:
                            total[row["day"]] += row["n"]
                        if row["source"] == source:
                            own[row["day"]] += row["n"]
        for event in events:
            stored = rows.get(event.ref)
            if stored is not None:
                if _changed(stored, event):
                    updated.append(event)
                continue
            day = event.starts_at - event.starts_at % DAY
            if own[day] < day_cap and (source in others or total[day] < total_cap):
                own[day] += 1
                total[day] += 1
                added.append(event)
            else:
                refused.append(event)
        return added, updated, refused
