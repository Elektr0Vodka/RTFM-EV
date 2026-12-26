import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``made_cockpits``: cockpits somebody set up in the cockpit editor or imported.

    One row per saved cockpit. ``id`` is a uuid4 hex. ``cockpit`` is the cockpit
    file as JSON, already rebuilt from checked values
    (``app/cockpit_documents.py``): a layout and a look, never a message, a
    node name or a position. ``created_at`` and ``updated_at`` are unix seconds.

    Idempotent: ``IF NOT EXISTS``. One statement, so a run that stops halfway
    leaves nothing half done and the next run finishes it.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS made_cockpits (
            id TEXT PRIMARY KEY,
            cockpit TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
        """
    )
    await conn.commit()
