"""The automatic event sources (migration _210) and the rows they add to the Event log."""

import json
import time
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from app.database import db
from app.event_sources.model import Candidate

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
    """The new title, note, start and end for a stored event, or None when there is
    nothing to write. One the user edited or deleted is left as it is."""
    if row["edited"] or row["deleted"]:
        return None
    starts_at = min(row["starts_at"], event.starts_at)
    new = (event.title, event.note, starts_at, event.ends_at)
    if new == (row["title"], row["note"], row["starts_at"], row["ends_at"]):
        return None
    return new


_STORED = (
    "SELECT id, source_ref, title, note, starts_at, ends_at, edited, deleted "
    "FROM event_marks WHERE source = ? AND source_ref "
)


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
    async def save(source: StoredSource) -> None:
        async with db.tx() as conn:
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
        source_id: str, events: list[Candidate], day_cap: int, total_cap: int
    ) -> tuple[list[Candidate], list[Candidate]]:
        """What a run has to write: the events to add, and the stored ones to change.

        Only reads, so a run with nothing new takes no write lock. New events are
        limited per day (UTC) they start on: ``day_cap`` of this source and
        ``total_cap`` of all sources, deleted ones included.
        """
        source = f"auto:{source_id}"
        refs = json.dumps([event.ref for event in events])
        added: list[Candidate] = []
        updated: list[Candidate] = []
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
            if own[day] < day_cap and total[day] < total_cap:
                own[day] += 1
                total[day] += 1
                added.append(event)
        return added, updated

    @staticmethod
    async def close(source_id: str, ref: str, end: int) -> bool:
        """Give an open event its end. True when changed."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE event_marks SET ends_at = ?, updated_at = ? "
                "WHERE source = ? AND source_ref = ? AND edited = 0 AND deleted = 0 "
                "AND ends_at IS NULL AND starts_at < ?",
                (end, int(time.time()), f"auto:{source_id}", ref, end),
            ) as cursor:
                return cursor.rowcount > 0

    @staticmethod
    async def store(source_id: str, event: Candidate) -> bool:
        """Add the event, or bring an untouched one up to date. True when changed."""
        source = f"auto:{source_id}"
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(_STORED + "= ?", (source, event.ref)) as cursor:
                row = await cursor.fetchone()
            if row is not None:
                new = _changed(row, event)
                if new is None:
                    return False
                async with conn.execute(
                    "UPDATE event_marks SET title = ?, note = ?, starts_at = ?, ends_at = ?, "
                    "updated_at = ? WHERE id = ?",
                    (*new, now, row["id"]),
                ):
                    pass
                return True
            async with conn.execute(
                "INSERT INTO event_marks (category_id, title, note, starts_at, ends_at, "
                "subject_type, subject_key, kind, source, source_ref, created_at, updated_at) "
                "SELECT id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM event_categories "
                "WHERE builtin = ?",
                (
                    event.title,
                    event.note,
                    event.starts_at,
                    event.ends_at,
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
