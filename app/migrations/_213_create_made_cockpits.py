import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``made_cockpits``: cockpits somebody set up in the cockpit editor or imported.

    One row per saved cockpit. ``id`` is a uuid4 hex. ``cockpit`` is the cockpit
    file as JSON, already rebuilt from checked values
    (``app/cockpit_documents.py``): a layout and a look, never a message, a
    node name or a position. ``created_at`` and ``updated_at`` are unix seconds.
    ``revision`` goes up with every save, so that a browser cannot overwrite a
    change it has not seen.

    Idempotent and resumable: the table is made with ``IF NOT EXISTS``, and a
    table that is there without ``revision`` (from a run of an earlier form of
    this migration) gets the column.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS made_cockpits (
            id TEXT PRIMARY KEY,
            cockpit TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            revision INTEGER NOT NULL DEFAULT 1
        )
        """
    )
    cursor = await conn.execute("PRAGMA table_info(made_cockpits)")
    columns = {row[1] for row in await cursor.fetchall()}
    if "revision" not in columns:
        await conn.execute(
            "ALTER TABLE made_cockpits ADD COLUMN revision INTEGER NOT NULL DEFAULT 1"
        )
    await conn.commit()
