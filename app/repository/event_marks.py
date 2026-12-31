"""Event log (migration _203): events in ``event_marks``, their ``event_categories``.

Every event is a stored row. An event the app found (``source`` = ``auto:<id>``)
that the user deletes stays as a tombstone (``deleted`` = 1, texts emptied), so
its source cannot add it again; any other event is really deleted. Reads leave
tombstones out. ``source`` is ``manual`` for an event the user typed and
``import:<id>`` for one from a file, with one id for each import.
"""

import time
from collections.abc import Callable, Sequence
from datetime import date, datetime, tzinfo
from typing import Any

import aiosqlite
from pydantic import BaseModel

from app.database import db
from app.models import (
    EventCategory,
    EventCategoryInput,
    EventImport,
    EventMark,
    EventMarkInput,
    EventMarkPage,
    TimelineEvent,
)
from app.repository.event_attachments import (
    EventAttachmentRepository,
    add_locations,
    drop_unowned,
)
from app.services import event_files

MANUAL = "manual"
IMPORT = "import"
AUTO = "auto"

_CATEGORY_COLUMNS = "id, builtin, name, colour, shape, shown_by_default, hidden, sort"

# The name is looked up when the event is read, so a renamed node shows its
# current name. All three lookups are on the primary or a unique key.
_NAMED = """
           CASE e.subject_type
               WHEN 'contact' THEN COALESCE(NULLIF(TRIM(c.nickname), ''), NULLIF(c.name, ''))
               WHEN 'channel' THEN ch.name
               WHEN 'radio' THEN NULLIF(r.name, '')
           END AS subject_name
    FROM event_marks e
    LEFT JOIN contacts c ON e.subject_type = 'contact' AND c.public_key = e.subject_key
    LEFT JOIN channels ch ON e.subject_type = 'channel' AND ch.key = e.subject_key
    LEFT JOIN radio_identities r ON e.subject_type = 'radio' AND r.public_key = e.subject_key
"""
_SELECT = f"SELECT e.*, {_NAMED}"


def _event(row: aiosqlite.Row) -> EventMark:
    return EventMark(
        id=row["id"],
        category_id=row["category_id"],
        title=row["title"],
        note=row["note"],
        starts_at=row["starts_at"],
        ends_at=row["ends_at"],
        ongoing=bool(row["ongoing"]),
        subject_type=row["subject_type"],
        subject_key=row["subject_key"],
        subject_name=row["subject_name"],
        kind=row["kind"],
        source=row["source"],
        edited=bool(row["edited"]),
        hidden=bool(row["hidden"]),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _category(row: aiosqlite.Row, event_count: int = 0) -> EventCategory:
    return EventCategory(
        id=row["id"],
        builtin=row["builtin"],
        name=row["name"],
        colour=row["colour"],
        shape=row["shape"],
        shown_by_default=bool(row["shown_by_default"]),
        hidden=bool(row["hidden"]),
        sort=row["sort"],
        event_count=event_count,
    )


def time_range_filter(start_ts: int | None, end_ts: int | None) -> tuple[str, list[int]]:
    """SQL condition for events that touch ``start_ts`` to ``end_ts``, and its values.

    Three index ranges: what starts inside, periods that began earlier and still
    run at ``start_ts``, and periods that have not ended yet.
    """
    if start_ts is None:
        return ("e.starts_at <= ?", [end_ts]) if end_ts is not None else ("1", [])
    if end_ts is None:
        return "(e.starts_at >= ? OR e.ends_at >= ? OR e.ongoing = 1)", [start_ts, start_ts]
    return (
        "(e.starts_at BETWEEN ? AND ? OR (e.ends_at >= ? AND e.starts_at < ?) "
        "OR (e.ongoing = 1 AND e.starts_at < ?))",
        [start_ts, end_ts, start_ts, start_ts, start_ts],
    )


def _list_filter(
    *,
    start_ts: int | None = None,
    end_ts: int | None = None,
    category_ids: Sequence[int] = (),
    subject_type: str | None = None,
    subject_key: str | None = None,
    source: str | None = None,
    include_hidden: bool = True,
) -> tuple[str, list[Any]]:
    """SQL condition on ``event_marks e`` for the list and its day counts, and its values.

    ``source`` is one stored source, or ``import`` or ``auto`` for all of that kind.
    """
    condition, params = time_range_filter(start_ts, end_ts)
    where = ["e.deleted = 0", condition]
    values: list[Any] = list(params)
    if category_ids:
        where.append(f"e.category_id IN ({','.join('?' * len(category_ids))})")
        values.extend(category_ids)
    if subject_type is not None:
        where.append("e.subject_type = ?")
        values.append(subject_type)
    if subject_key is not None:
        where.append("e.subject_key = ?")
        values.append(subject_key)
    if source in (IMPORT, AUTO):
        where.append("e.source LIKE ?")
        values.append(f"{source}:%")
    elif source is not None:
        where.append("e.source = ?")
        values.append(source)
    if not include_hidden:
        where.append("e.hidden = 0")
    return " AND ".join(where), values


async def _read_event(conn: aiosqlite.Connection, event_id: int) -> EventMark | None:
    async with conn.execute(f"{_SELECT} WHERE e.id = ? AND e.deleted = 0", (event_id,)) as cursor:
        row = await cursor.fetchone()
    return _event(row) if row else None


async def _read_category(conn: aiosqlite.Connection, category_id: int) -> EventCategory | None:
    async with conn.execute(
        f"SELECT {_CATEGORY_COLUMNS} FROM event_categories WHERE id = ?", (category_id,)
    ) as cursor:
        row = await cursor.fetchone()
    return _category(row) if row else None


_INSERT = """
    INSERT INTO event_marks (category_id, title, note, starts_at, ends_at,
        subject_type, subject_key, hidden, source, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""


def _values(event: EventMarkInput, now: int, source: str = MANUAL) -> tuple:
    return (
        event.category_id,
        event.title,
        event.note,
        event.starts_at,
        event.ends_at,
        event.subject_type,
        event.subject_key,
        int(event.hidden),
        source,
        now,
        now,
    )


def _changes(current: BaseModel, wanted: BaseModel) -> dict[str, Any]:
    """Fields of ``wanted`` that differ from the stored ones: the columns to write."""
    return {
        name: getattr(wanted, name)
        for name in type(wanted).model_fields
        if getattr(wanted, name) != getattr(current, name)
    }


def _same(*fields: Any) -> tuple:
    """What makes two events one: every field a file carries, the note with plain
    line ends (a spreadsheet may save them as CRLF)."""
    *rest, note = fields
    return (*rest, (note or "").replace("\r\n", "\n"))


class EventMarkRepository:
    @staticmethod
    async def list(
        *,
        start_ts: int | None = None,
        end_ts: int | None = None,
        category_ids: Sequence[int] = (),
        subject_type: str | None = None,
        subject_key: str | None = None,
        source: str | None = None,
        include_hidden: bool = True,
        oldest_first: bool = False,
        limit: int = 100,
        offset: int = 0,
    ) -> EventMarkPage:
        """Events that match, the latest first unless asked, and how many match in all.

        ``source`` is one stored source, or ``import`` or ``auto`` for all of that kind.
        """
        direction = "ASC" if oldest_first else "DESC"
        filter_sql, values = _list_filter(
            start_ts=start_ts,
            end_ts=end_ts,
            category_ids=category_ids,
            subject_type=subject_type,
            subject_key=subject_key,
            source=source,
            include_hidden=include_hidden,
        )
        async with db.readonly() as conn:
            async with conn.execute(
                f"{_SELECT} WHERE {filter_sql} "
                f"ORDER BY e.starts_at {direction}, e.id {direction} LIMIT ? OFFSET ?",
                [*values, limit, offset],
            ) as cursor:
                items = [_event(row) for row in await cursor.fetchall()]
            total = offset + len(items)
            if len(items) == limit or (offset and not items):
                async with conn.execute(
                    f"SELECT COUNT(*) FROM event_marks e WHERE {filter_sql}", values
                ) as cursor:
                    row = await cursor.fetchone()
                total = int(row[0]) if row else 0
        await EventAttachmentRepository.fill(items)
        return EventMarkPage(items=items, total=total)

    @staticmethod
    async def count_by_day(zone: tzinfo, **filters: Any) -> Sequence[tuple[int, int]]:
        """The events ``list`` would give per local day of their start, oldest first.

        ``(first_at, count)`` per day; ``filters`` are those of ``list``. SQLite
        counts per quarter of an hour, because every time zone is a whole number
        of quarters away from UTC, so the days stay right over a clock change.
        """
        filter_sql, values = _list_filter(**filters)
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) AS n, MIN(e.starts_at) AS first_at FROM event_marks e "
                f"WHERE {filter_sql} GROUP BY e.starts_at / 900 ORDER BY first_at",
                values,
            ) as cursor:
                rows = await cursor.fetchall()
        days: list[tuple[int, int]] = []
        current: date | None = None
        for row in rows:
            day = datetime.fromtimestamp(row["first_at"], zone).date()
            if day == current:
                days[-1] = (days[-1][0], days[-1][1] + row["n"])
                continue
            current = day
            days.append((row["first_at"], row["n"]))
        return days

    @staticmethod
    async def timeline(**filters: Any) -> Sequence[TimelineEvent]:
        """The events ``list`` would give, all of them by their start, without what a
        chart does not draw: notes and attachments. ``filters`` are those of ``list``."""
        filter_sql, values = _list_filter(**filters)
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT e.id, e.category_id, e.title, e.starts_at, e.ends_at, e.ongoing, "
                f"e.hidden, e.subject_type, e.subject_key, {_NAMED} "
                f"WHERE {filter_sql} ORDER BY e.starts_at, e.id",
                values,
            ) as cursor:
                return [TimelineEvent(**dict(row)) for row in await cursor.fetchall()]

    @staticmethod
    async def create_new(events: Sequence[EventMarkInput]) -> int:
        """Store the events of a file that are not there yet, in one transaction; how many.

        A period that was still going on when it was exported may have an end and
        another note by now, so it is matched without those. The events share one
        ``import:<id>``: the time of the import, or the next free number.
        """
        now = int(time.time())
        added = 0
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT MAX(CAST(SUBSTR(source, 8) AS INTEGER)) FROM event_marks "
                "WHERE source LIKE 'import:%'"
            ) as cursor:
                last = await cursor.fetchone()
            source = f"{IMPORT}:{max(now, (last[0] or 0) + 1) if last else now}"
            async with conn.execute(
                "SELECT category_id, title, starts_at, ends_at, subject_type, subject_key, note "
                "FROM event_marks WHERE deleted = 0"
            ) as cursor:
                rows = await cursor.fetchall()
            known = {_same(*row) for row in rows}
            started = {
                (r["category_id"], r["title"], r["starts_at"], r["subject_type"], r["subject_key"])
                for r in rows
            }
            for event in events:
                key = _same(
                    event.category_id,
                    event.title,
                    event.starts_at,
                    event.ends_at,
                    event.subject_type,
                    event.subject_key,
                    event.note,
                )
                if key in known:
                    continue
                if (
                    getattr(event, "was_ongoing", False)
                    and (
                        event.category_id,
                        event.title,
                        event.starts_at,
                        event.subject_type,
                        event.subject_key,
                    )
                    in started
                ):
                    continue
                known.add(key)
                async with conn.execute(_INSERT, _values(event, now, source)) as cursor:
                    event_id = int(cursor.lastrowid or 0)
                await add_locations(conn, event_id, getattr(event, "locations", ()), now)
                added += 1
        return added

    @staticmethod
    async def imports() -> Sequence[EventImport]:
        """The files imported that still have events in the log, the latest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT CAST(SUBSTR(source, 8) AS INTEGER) AS id, MIN(created_at) AS at, "
                "COUNT(*) AS n FROM event_marks WHERE source LIKE 'import:%' "
                "GROUP BY source ORDER BY id DESC"
            ) as cursor:
                return [
                    EventImport(id=row["id"], imported_at=row["at"], events=row["n"])
                    for row in await cursor.fetchall()
                ]

    @staticmethod
    async def remove_import(import_id: int) -> int:
        """Delete every event one import added; how many."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM event_marks WHERE source = ?", (f"{IMPORT}:{import_id}",)
            ) as cursor:
                removed = cursor.rowcount
            files = await drop_unowned(conn)
        await event_files.remove(files)
        return removed

    @staticmethod
    async def get(event_id: int) -> EventMark | None:
        async with db.readonly() as conn:
            event = await _read_event(conn, event_id)
        if event is not None:
            await EventAttachmentRepository.fill([event])
        return event

    @staticmethod
    async def create(event: EventMarkInput) -> EventMark:
        """Store an event of the user. IntegrityError when the category does not exist."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(_INSERT, _values(event, now)) as cursor:
                event_id = cursor.lastrowid
        stored = await EventMarkRepository.get(int(event_id or 0))
        assert stored is not None
        return stored

    @staticmethod
    async def update(
        event_id: int, change: Callable[[EventMark], EventMarkInput]
    ) -> EventMark | None:
        """Store what ``change`` makes of the event; only the columns that differ.

        Read and write are one transaction, so two changes at the same time
        both stay. IntegrityError when the category does not exist.

        A change of an event the app found marks it as edited, so its source
        keeps the user's title and note, and each time the user changed. Hiding
        or showing it is not such a change.
        """
        async with db.tx() as conn:
            current = await _read_event(conn, event_id)
            if current is None:
                return None
            values = _changes(current, change(current))
            if current.source.startswith("auto:") and values.keys() - {"hidden"}:
                values["edited"] = True
                if "starts_at" in values:
                    values["user_start"] = True
                if "ends_at" in values:
                    values["user_end"] = True
            # An end the user gives ends the period.
            if values.get("ends_at") is not None:
                values["ongoing"] = False
            values["updated_at"] = int(time.time())
            async with conn.execute(
                f"UPDATE event_marks SET {', '.join(f'{name} = ?' for name in values)} "
                "WHERE id = ?",
                (*values.values(), event_id),
            ):
                pass
        return await EventMarkRepository.get(event_id)

    @staticmethod
    async def delete(event_id: int) -> bool:
        """Delete an event; one the app found leaves a tombstone."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM event_marks WHERE id = ? AND source NOT LIKE 'auto:%'", (event_id,)
            ) as cursor:
                deleted = cursor.rowcount > 0
            async with conn.execute(
                """
                UPDATE event_marks
                SET deleted = 1, title = '', note = NULL, ends_at = NULL, ongoing = 0, kind = NULL,
                    subject_type = 'install', subject_key = NULL, updated_at = ?
                WHERE id = ? AND deleted = 0
                """,
                (int(time.time()), event_id),
            ) as cursor:
                deleted = deleted or cursor.rowcount > 0
            files = await drop_unowned(conn)
        await event_files.remove(files)
        return deleted


class EventCategoryRepository:
    @staticmethod
    async def list() -> list[EventCategory]:
        """Every category in display order, with the number of events in it."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT category_id, COUNT(*) FROM event_marks WHERE deleted = 0 "
                "GROUP BY category_id"
            ) as cursor:
                counts = {row[0]: row[1] for row in await cursor.fetchall()}
            async with conn.execute(
                f"SELECT {_CATEGORY_COLUMNS} FROM event_categories ORDER BY sort, id"
            ) as cursor:
                rows = await cursor.fetchall()
        return [_category(row, counts.get(row["id"], 0)) for row in rows]

    @staticmethod
    async def get(category_id: int) -> EventCategory | None:
        async with db.readonly() as conn:
            return await _read_category(conn, category_id)

    @staticmethod
    async def create(category: EventCategoryInput) -> int:
        """Add a category at the end of the list and return its id."""
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO event_categories (name, colour, shape, shown_by_default, hidden, sort)
                SELECT ?, ?, ?, ?, ?, COALESCE(MAX(sort), -1) + 1 FROM event_categories
                """,
                (
                    category.name,
                    category.colour,
                    category.shape,
                    int(category.shown_by_default),
                    int(category.hidden),
                ),
            ) as cursor:
                return int(cursor.lastrowid or 0)

    @staticmethod
    async def update(
        category_id: int, change: Callable[[EventCategory], EventCategoryInput]
    ) -> bool:
        """As for an event. False when there is no such category."""
        async with db.tx() as conn:
            current = await _read_category(conn, category_id)
            if current is None:
                return False
            values = _changes(current, change(current))
            if values:
                async with conn.execute(
                    f"UPDATE event_categories SET {', '.join(f'{name} = ?' for name in values)} "
                    "WHERE id = ?",
                    (*values.values(), category_id),
                ):
                    pass
            return True

    @staticmethod
    async def delete(category_id: int) -> bool:
        """Delete a category of the user; its events move to the built-in Note."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE event_marks SET category_id = "
                "(SELECT id FROM event_categories WHERE builtin = 'note') "
                "WHERE category_id = (SELECT id FROM event_categories "
                "WHERE id = ? AND builtin IS NULL)",
                (category_id,),
            ):
                pass
            async with conn.execute(
                "DELETE FROM event_categories WHERE id = ? AND builtin IS NULL", (category_id,)
            ) as cursor:
                deleted = cursor.rowcount > 0
            if deleted:
                # An automatic source that wrote into it takes its standard one again.
                async with conn.execute(
                    "UPDATE event_sources SET settings = json_remove(settings, '$.category_id') "
                    "WHERE CASE WHEN json_valid(settings) "
                    "THEN json_extract(settings, '$.category_id') END = ?",
                    (category_id,),
                ):
                    pass
            return deleted
