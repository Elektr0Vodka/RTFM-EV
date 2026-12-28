"""Attachments of events (migration _217): the rows. The files themselves are
``app/services/event_files.py``.
"""

import json
import time
from collections.abc import Sequence
from typing import Any, NamedTuple

import aiosqlite

from app.database import db
from app.models import (
    EventAttachment,
    EventAttachmentSettings,
    EventAttachmentStatus,
    EventMark,
)
from app.services import event_files
from app.services.event_files import SavedFile

_COLUMNS = "id, event_id, kind, name, stored, size, media_type"


class TooMany(Exception):
    """The event has as many attachments as it may have."""


class StoredFile(NamedTuple):
    name: str
    stored: str
    media_type: str


def _attachment(row: aiosqlite.Row, gone: set[str]) -> EventAttachment:
    return EventAttachment(
        id=row["id"],
        kind=row["kind"],
        name=row["name"],
        size=row["size"],
        missing=row["stored"] in gone,
    )


async def _settings(conn: aiosqlite.Connection) -> EventAttachmentSettings:
    async with conn.execute(
        "SELECT max_file_mb, max_per_event, delete_files FROM event_attachment_settings"
    ) as cursor:
        row = await cursor.fetchone()
    if row is None:
        return EventAttachmentSettings()
    return EventAttachmentSettings(
        max_file_mb=row["max_file_mb"],
        max_per_event=row["max_per_event"],
        delete_files=bool(row["delete_files"]),
    )


async def _drop(conn: aiosqlite.Connection, where: str, values: Sequence[Any]) -> list[str]:
    """Delete rows. Returns the files that go with them, for ``event_files.remove``
    once the transaction is through; none when the user keeps files."""
    async with conn.execute(
        f"SELECT stored FROM event_attachments WHERE stored IS NOT NULL AND {where}", values
    ) as cursor:
        files = [row["stored"] for row in await cursor.fetchall()]
    async with conn.execute(f"DELETE FROM event_attachments WHERE {where}", values):
        pass
    return files if files and (await _settings(conn)).delete_files else []


async def drop_unowned(conn: aiosqlite.Connection) -> list[str]:
    """As ``_drop``, for every attachment whose event is deleted. Every place that
    deletes events calls it in the same transaction."""
    return await _drop(
        conn,
        "NOT EXISTS (SELECT 1 FROM event_marks e "
        "WHERE e.id = event_attachments.event_id AND e.deleted = 0)",
        (),
    )


async def add_locations(
    conn: aiosqlite.Connection, event_id: int, locations: Sequence[str], now: int
) -> None:
    """The locations of an imported event."""
    for location in locations:
        async with conn.execute(
            "INSERT INTO event_attachments (event_id, kind, name, created_at) "
            "VALUES (?, 'location', ?, ?)",
            (event_id, location, now),
        ):
            pass


async def _touch(conn: aiosqlite.Connection, event_id: int, now: int) -> None:
    """The event changed; for one the app found that is an edit."""
    async with conn.execute(
        "UPDATE event_marks SET updated_at = ?, "
        "edited = CASE WHEN source LIKE 'auto:%' THEN 1 ELSE edited END WHERE id = ?",
        (now, event_id),
    ):
        pass


class EventAttachmentRepository:
    @staticmethod
    async def settings() -> EventAttachmentSettings:
        async with db.readonly() as conn:
            return await _settings(conn)

    @staticmethod
    async def save_settings(settings: EventAttachmentSettings) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT OR REPLACE INTO event_attachment_settings "
                "(id, max_file_mb, max_per_event, delete_files) VALUES (1, ?, ?, ?)",
                (settings.max_file_mb, settings.max_per_event, int(settings.delete_files)),
            ):
                pass

    @staticmethod
    async def status() -> EventAttachmentStatus:
        """The settings, and what is stored now."""
        async with db.readonly() as conn:
            settings = await _settings(conn)
            async with conn.execute(
                "SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes "
                "FROM event_attachments WHERE kind = 'file'"
            ) as cursor:
                row = await cursor.fetchone()
        return EventAttachmentStatus(
            **settings.model_dump(),
            files=row["files"] if row else 0,
            bytes=row["bytes"] if row else 0,
            folder=str(event_files.folder().absolute()),
        )

    @staticmethod
    async def fill(events: Sequence[EventMark]) -> None:
        """Give each event its attachments, in the order they were added."""
        if not events:
            return
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM event_attachments "
                "WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY id",
                (json.dumps([event.id for event in events]),),
            ) as cursor:
                rows = list(await cursor.fetchall())
        if not rows:
            return
        gone = await event_files.missing(row["stored"] for row in rows if row["stored"])
        found: dict[int, list[EventAttachment]] = {}
        for row in rows:
            found.setdefault(row["event_id"], []).append(_attachment(row, gone))
        for event in events:
            event.attachments = found.get(event.id, [])

    @staticmethod
    async def room(event_id: int) -> bool | None:
        """Whether the event can take one more. None without such an event."""
        async with db.readonly() as conn:
            return await EventAttachmentRepository._room(conn, event_id)

    @staticmethod
    async def _room(conn: aiosqlite.Connection, event_id: int) -> bool | None:
        async with conn.execute(
            "SELECT (SELECT COUNT(*) FROM event_attachments WHERE event_id = e.id) AS n "
            "FROM event_marks e WHERE e.id = ? AND e.deleted = 0",
            (event_id,),
        ) as cursor:
            row = await cursor.fetchone()
        return None if row is None else row["n"] < (await _settings(conn)).max_per_event

    @staticmethod
    async def add(
        event_id: int, name: str, file: SavedFile | None = None
    ) -> EventAttachment | None:
        """Add a file that is on the disk, or without ``file`` a location. TooMany
        at the limit; None when the event is gone."""
        now = int(time.time())
        async with db.tx() as conn:
            room = await EventAttachmentRepository._room(conn, event_id)
            if room is None:
                return None
            if not room:
                raise TooMany
            kind = "file" if file else "location"
            async with conn.execute(
                "INSERT INTO event_attachments "
                "(event_id, kind, name, stored, size, media_type, created_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (event_id, kind, name, *(file or (None, None, None)), now),
            ) as cursor:
                attachment_id = int(cursor.lastrowid or 0)
            await _touch(conn, event_id, now)
        return EventAttachment(
            id=attachment_id, kind=kind, name=name, size=file.size if file else None
        )

    @staticmethod
    async def file(event_id: int, attachment_id: int) -> StoredFile | None:
        """What to serve; None for a location or another event's attachment."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT name, stored, media_type FROM event_attachments "
                "WHERE id = ? AND event_id = ? AND kind = 'file'",
                (attachment_id, event_id),
            ) as cursor:
                row = await cursor.fetchone()
        return StoredFile(*row) if row else None

    @staticmethod
    async def remove(event_id: int, attachment_id: int) -> bool:
        """Remove one attachment, with its file unless the user keeps files."""
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT 1 FROM event_attachments WHERE id = ? AND event_id = ?",
                (attachment_id, event_id),
            ) as cursor:
                if await cursor.fetchone() is None:
                    return False
            files = await _drop(conn, "id = ?", (attachment_id,))
            await _touch(conn, event_id, int(time.time()))
        await event_files.remove(files)
        return True
