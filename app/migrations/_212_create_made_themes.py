import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``made_themes``: themes somebody made in the theme editor or imported.

    One row per theme. ``id`` is a uuid4 hex; the theme choice names it as
    ``made:<id>``. ``theme`` is the theme file as JSON, already rebuilt from
    checked values (``app/theme_documents.py``). ``created_at`` and
    ``updated_at`` are unix seconds.

    Idempotent: ``IF NOT EXISTS``. One statement, so a run that stops halfway
    leaves nothing half done.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS made_themes (
            id TEXT PRIMARY KEY,
            theme TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
        """
    )
    await conn.commit()
