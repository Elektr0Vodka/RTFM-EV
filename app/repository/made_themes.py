"""Themes made in the theme editor (migration _210): one row each in ``made_themes``."""

import json
import logging
import time
import uuid
from typing import Any

from app.database import db
from app.models import MadeTheme
from app.theme_documents import ThemeError, check_theme

logger = logging.getLogger(__name__)

# The highest revision a browser can name exactly.
REVISION_MAX = 2**53 - 1

# Rows are read in forms that cannot fail: SQLite gives an error for the whole
# answer when a text in it is not UTF-8. The ids made here are plain hex; a row with
# another one goes by its place in the table.
_ID = """
    CASE WHEN typeof(id) = 'text' AND id <> '' AND id NOT GLOB '*[^0-9a-f]*'
         THEN id ELSE 'row-' || rowid END
"""
_ROWS = f"""
    SELECT {_ID} AS id, CAST(theme AS BLOB) AS theme, CAST(updated_at AS INTEGER) AS updated_at,
           CASE WHEN typeof(revision) = 'integer' THEN revision ELSE 0 END AS revision
    FROM made_themes
"""


def _made_theme(row) -> MadeTheme:
    """The stored theme, checked again: the database file can be changed by hand.

    One that does not read as a theme is listed without it. It counts for the
    limit, so it has to be seen to be deleted.
    """
    theme = None
    if not row["id"].startswith("row-") and 1 <= row["revision"] <= REVISION_MAX:
        try:
            theme = check_theme(json.loads(row["theme"].decode("utf-8")))
        except (ThemeError, ValueError, RecursionError):
            pass
    if theme is None:
        logger.warning("Stored theme %s does not read as a theme", row["id"])
    return MadeTheme(
        id=row["id"], theme=theme, updated_at=row["updated_at"], revision=row["revision"]
    )


class MadeThemeRepository:
    @staticmethod
    async def list() -> list[MadeTheme]:
        """Every made theme, oldest first. ``theme`` is None for one that cannot be read."""
        async with db.readonly() as conn:
            async with conn.execute(f"{_ROWS} ORDER BY created_at, rowid") as cursor:
                rows = await cursor.fetchall()
        return [_made_theme(row) for row in rows]

    @staticmethod
    async def get(theme_id: str) -> MadeTheme | None:
        async with db.readonly() as conn:
            async with conn.execute(f"{_ROWS} WHERE {_ID} = ?", (theme_id,)) as cursor:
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
        return MadeTheme(id=theme_id, theme=theme, updated_at=now, revision=1)

    @staticmethod
    async def update(theme_id: str, theme: dict[str, Any], revision: int) -> MadeTheme | None:
        """Replace ``revision`` of a theme. None when that is not the stored one."""
        now = int(time.time())
        async with db.tx() as conn:
            async with conn.execute(
                """
                UPDATE made_themes SET theme = ?, updated_at = ?, revision = revision + 1
                WHERE id = ? AND revision = ?
                """,
                (json.dumps(theme), now, theme_id, revision),
            ) as cursor:
                if cursor.rowcount == 0:
                    return None
        return MadeTheme(id=theme_id, theme=theme, updated_at=now, revision=revision + 1)

    @staticmethod
    async def delete(theme_id: str) -> bool:
        async with db.tx() as conn:
            async with conn.execute(
                f"DELETE FROM made_themes WHERE {_ID} = ?", (theme_id,)
            ) as cursor:
                return cursor.rowcount > 0
