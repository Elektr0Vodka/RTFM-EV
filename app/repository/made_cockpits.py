"""Cockpits saved from the cockpit editor (migration _213): one row each in ``made_cockpits``."""

import json
import logging
import time
import uuid
from typing import Any

from app.cockpit_documents import CockpitError, parse_cockpit
from app.database import db
from app.models import MadeCockpit

logger = logging.getLogger(__name__)

_COLUMNS = "id, cockpit, updated_at"


def _stored(cockpit: dict[str, Any]) -> str:
    """The cockpit as it is kept: as short as the file it came from, so it reads back within the limit."""
    return json.dumps(cockpit, ensure_ascii=False, separators=(",", ":"))


def _made_cockpit(row) -> MadeCockpit:
    """The stored cockpit, checked again: the database file can be changed by hand.

    A row that does not read as a cockpit is listed without one. It counts
    towards the limit, so it has to be seen to be deleted.
    """
    try:
        cockpit = parse_cockpit(row["cockpit"].encode("utf-8"))
    except (CockpitError, ValueError, ArithmeticError, RecursionError, AttributeError, TypeError):
        logger.warning("Stored cockpit %s does not read as a cockpit", row["id"])
        cockpit = None
    return MadeCockpit(id=row["id"], cockpit=cockpit, updated_at=row["updated_at"])


class MadeCockpitRepository:
    @staticmethod
    async def list() -> list[MadeCockpit]:
        """Every saved cockpit, oldest first. One that cannot be read has ``cockpit`` None."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_cockpits ORDER BY created_at, rowid"
            ) as cursor:
                rows = await cursor.fetchall()
        return [_made_cockpit(row) for row in rows]

    @staticmethod
    async def get(cockpit_id: str) -> MadeCockpit | None:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_cockpits WHERE id = ?", (cockpit_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _made_cockpit(row) if row else None

    @staticmethod
    async def create(cockpit: dict[str, Any], limit: int) -> MadeCockpit | None:
        """Store a checked cockpit. None when there are ``limit`` already."""
        cockpit_id = uuid.uuid4().hex
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO made_cockpits (id, cockpit, created_at, updated_at)
                SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM made_cockpits) < ?
                """,
                (cockpit_id, _stored(cockpit), now, now, limit),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeCockpit(id=cockpit_id, cockpit=cockpit, updated_at=now)

    @staticmethod
    async def update(cockpit_id: str, cockpit: dict[str, Any]) -> MadeCockpit | None:
        """Replace a cockpit. None when there is no such cockpit."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE made_cockpits SET cockpit = ?, updated_at = ? WHERE id = ?",
                (_stored(cockpit), now, cockpit_id),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeCockpit(id=cockpit_id, cockpit=cockpit, updated_at=now)

    @staticmethod
    async def delete(cockpit_id: str) -> bool:
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM made_cockpits WHERE id = ?", (cockpit_id,)
            ) as cursor:
                return cursor.rowcount > 0
