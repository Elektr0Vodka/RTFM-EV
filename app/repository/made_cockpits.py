"""Cockpits saved from the cockpit editor (migration _213): one row each in ``made_cockpits``."""

import json
import logging
import time
import uuid
from typing import Any

from app.cockpit_documents import CockpitError, check_cockpit
from app.database import db
from app.models import MadeCockpit

logger = logging.getLogger(__name__)

_COLUMNS = "id, cockpit, updated_at"


def _made_cockpit(row) -> MadeCockpit | None:
    """The stored cockpit, checked again: the database file can be changed by hand."""
    try:
        cockpit = check_cockpit(json.loads(row["cockpit"]))
    except (CockpitError, ValueError, RecursionError):
        logger.warning("Stored cockpit %s does not read as a cockpit; left out", row["id"])
        return None
    return MadeCockpit(id=row["id"], cockpit=cockpit, updated_at=row["updated_at"])


class MadeCockpitRepository:
    @staticmethod
    async def list() -> list[MadeCockpit]:
        """Every saved cockpit, oldest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_cockpits ORDER BY created_at, rowid"
            ) as cursor:
                rows = await cursor.fetchall()
        return [cockpit for row in rows if (cockpit := _made_cockpit(row))]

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
                (cockpit_id, json.dumps(cockpit), now, now, limit),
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
                (json.dumps(cockpit), now, cockpit_id),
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
