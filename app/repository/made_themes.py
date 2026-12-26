"""Themes made in the theme editor (migration _212): one row each in ``made_themes``."""

import json
import logging
import time
import uuid
from typing import Any

from app.database import db
from app.models import MadeTheme
from app.theme_documents import ThemeError, check_theme

logger = logging.getLogger(__name__)

_COLUMNS = "id, theme, updated_at"


def _made_theme(row) -> MadeTheme | None:
    """The stored theme, checked again: the database file can be changed by hand."""
    try:
        theme = check_theme(json.loads(row["theme"]))
    except (ThemeError, ValueError, RecursionError):
        logger.warning("Stored theme %s does not read as a theme; left out", row["id"])
        return None
    return MadeTheme(id=row["id"], theme=theme, updated_at=row["updated_at"])


class MadeThemeRepository:
    @staticmethod
    async def list() -> list[MadeTheme]:
        """Every made theme, oldest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_themes ORDER BY created_at, rowid"
            ) as cursor:
                rows = await cursor.fetchall()
        return [theme for row in rows if (theme := _made_theme(row))]

    @staticmethod
    async def get(theme_id: str) -> MadeTheme | None:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM made_themes WHERE id = ?", (theme_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _made_theme(row) if row else None

    @staticmethod
    async def create(theme: dict[str, Any], limit: int) -> MadeTheme | None:
        """Store a checked theme. None when there are ``limit`` already."""
        theme_id = uuid.uuid4().hex
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """
                INSERT INTO made_themes (id, theme, created_at, updated_at)
                SELECT ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM made_themes) < ?
                """,
                (theme_id, json.dumps(theme), now, now, limit),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeTheme(id=theme_id, theme=theme, updated_at=now)

    @staticmethod
    async def update(theme_id: str, theme: dict[str, Any]) -> MadeTheme | None:
        """Replace a theme. None when there is no such theme."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE made_themes SET theme = ?, updated_at = ? WHERE id = ?",
                (json.dumps(theme), now, theme_id),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeTheme(id=theme_id, theme=theme, updated_at=now)

    @staticmethod
    async def delete(theme_id: str) -> bool:
        async with db.tx() as conn:
            async with conn.execute("DELETE FROM made_themes WHERE id = ?", (theme_id,)) as cursor:
                return cursor.rowcount > 0
