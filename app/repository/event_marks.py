"""Event log (migration _203): events in ``event_marks``, their ``event_categories``.

Every event is a stored row. An event the app found (``source`` = ``auto:<id>``)
that the user deletes stays as a tombstone (``deleted`` = 1, texts emptied), so
its source cannot add it again; a manual event is really deleted. Reads leave
tombstones out.
"""

import time
from collections.abc import Sequence
from typing import Any

import aiosqlite

from app.database import db
from app.models import (
    EventCategory,
    EventCategoryInput,
    EventMark,
    EventMarkInput,
    EventMarkPage,
)

MANUAL = "manual"

_CATEGORY_COLUMNS = "id, builtin, name, colour, shape, shown_by_default, hidden, sort"

# The name is looked up when the event is read, so a renamed node shows its
# current name. All three lookups are on the primary or a unique key.
_SELECT = """
    SELECT e.*,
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


def _event(row: aiosqlite.Row) -> EventMark:
    return EventMark(
        id=row["id"],
        category_id=row["category_id"],
        title=row["title"],
        note=row["note"],
        starts_at=row["starts_at"],
        ends_at=row["ends_at"],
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

    Two index ranges: what starts inside, and periods that began earlier and
    still run at ``start_ts``.
    """
    if start_ts is None:
        return ("e.starts_at <= ?", [end_ts]) if end_ts is not None else ("1", [])
    if end_ts is None:
        return "(e.starts_at >= ? OR e.ends_at >= ?)", [start_ts, start_ts]
    return (
        "(e.starts_at BETWEEN ? AND ? OR (e.ends_at >= ? AND e.starts_at < ?))",
        [start_ts, end_ts, start_ts, start_ts],
    )


class EventMarkRepository:
    @staticmethod
    async def list(
        *,
        start_ts: int | None = None,
        end_ts: int | None = None,
        category_ids: Sequence[int] = (),
        subject_type: str | None = None,
        subject_key: str | None = None,
        include_hidden: bool = True,
        limit: int = 100,
        offset: int = 0,
    ) -> EventMarkPage:
        """Events that match, the latest first, and how many match in all."""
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
        if not include_hidden:
            where.append("e.hidden = 0")
        filter_sql = " AND ".join(where)
        async with db.readonly() as conn:
            async with conn.execute(
                f"{_SELECT} WHERE {filter_sql} "
                "ORDER BY e.starts_at DESC, e.id DESC LIMIT ? OFFSET ?",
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
        return EventMarkPage(items=items, total=total)

    @staticmethod
    async def get(event_id: int) -> EventMark | None:
        async with db.readonly() as conn:
            async with conn.execute(
                f"{_SELECT} WHERE e.id = ? AND e.deleted = 0", (event_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _event(row) if row else None

    @staticmethod
    async def create(event: EventMarkInput) -> EventMark:
        """Store an event of the user."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO event_marks (category_id, title, note, starts_at, ends_at,
                    subject_type, subject_key, hidden, source, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event.category_id,
                    event.title,
                    event.note,
                    event.starts_at,
                    event.ends_at,
                    event.subject_type,
                    event.subject_key,
                    int(event.hidden),
                    MANUAL,
                    now,
                    now,
                ),
            ) as cursor:
                event_id = cursor.lastrowid
        stored = await EventMarkRepository.get(int(event_id or 0))
        assert stored is not None
        return stored

    @staticmethod
    async def update(event_id: int, event: EventMarkInput) -> EventMark | None:
        """Replace what the user can change.

        A change of an event the app found marks it as edited, so its source
        keeps the user's values. Hiding or showing it is not such a change.
        """
        values = (
            event.category_id,
            event.title,
            event.note,
            event.starts_at,
            event.ends_at,
            event.subject_type,
            event.subject_key,
        )
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE event_marks SET
                    edited = CASE
                        WHEN source <> ? AND (category_id, title, note, starts_at, ends_at,
                            subject_type, subject_key) IS NOT (?, ?, ?, ?, ?, ?, ?)
                        THEN 1 ELSE edited END,
                    category_id = ?, title = ?, note = ?, starts_at = ?, ends_at = ?,
                    subject_type = ?, subject_key = ?, hidden = ?, updated_at = ?
                WHERE id = ? AND deleted = 0
                """,
                (MANUAL, *values, *values, int(event.hidden), int(time.time()), event_id),
            ) as cursor:
                changed = cursor.rowcount > 0
        return await EventMarkRepository.get(event_id) if changed else None

    @staticmethod
    async def delete(event_id: int) -> bool:
        """Delete an event; one the app found leaves a tombstone."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM event_marks WHERE id = ? AND source = ?", (event_id, MANUAL)
            ) as cursor:
                if cursor.rowcount > 0:
                    return True
            async with conn.execute(
                """
                UPDATE event_marks
                SET deleted = 1, title = '', note = NULL, ends_at = NULL, kind = NULL,
                    subject_type = 'install', subject_key = NULL, updated_at = ?
                WHERE id = ? AND deleted = 0
                """,
                (int(time.time()), event_id),
            ) as cursor:
                return cursor.rowcount > 0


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
            async with conn.execute(
                f"SELECT {_CATEGORY_COLUMNS} FROM event_categories WHERE id = ?", (category_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _category(row) if row else None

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
    async def update(category_id: int, category: EventCategoryInput) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE event_categories SET name = ?, colour = ?, shape = ?, "
                "shown_by_default = ?, hidden = ? WHERE id = ?",
                (
                    category.name,
                    category.colour,
                    category.shape,
                    int(category.shown_by_default),
                    int(category.hidden),
                    category_id,
                ),
            ):
                pass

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
                return cursor.rowcount > 0
