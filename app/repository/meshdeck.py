"""MeshDeck column set (migration _183): a JSON list in ``app_settings.meshdeck_columns``."""

import json
import logging

from pydantic import ValidationError

from app.database import db
from app.models import MeshDeckColumn, MeshDeckState

logger = logging.getLogger(__name__)


class MeshDeckRepository:
    @staticmethod
    async def get() -> list[MeshDeckColumn]:
        """The stored columns, left to right. A value that no longer validates reads as empty."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT meshdeck_columns FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        raw = row[0] if row else None
        if not raw:
            return []
        try:
            return MeshDeckState.model_validate({"columns": json.loads(raw)}).columns
        except (json.JSONDecodeError, TypeError, ValidationError):
            logger.warning("Stored MeshDeck columns are not valid; reading them as empty")
            return []

    @staticmethod
    async def set(columns: list[MeshDeckColumn]) -> list[MeshDeckColumn]:
        """Replace the stored column set with ``columns`` (already validated)."""
        payload = json.dumps([column.model_dump() for column in columns])
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE app_settings SET meshdeck_columns = ? WHERE id = 1", (payload,)
            ):
                pass
        return columns
