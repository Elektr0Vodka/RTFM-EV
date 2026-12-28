import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Event log: attachments of an event.

    ``kind`` is ``file`` (``name`` the name it was uploaded with, ``stored`` its
    name in the attachments folder next to the database) or ``location``
    (``name`` a web address or path the user typed). The bytes of a file are
    never in the database. ``event_attachment_settings`` has one row.

    Idempotent.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS event_attachments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL,
            kind TEXT NOT NULL,
            name TEXT NOT NULL,
            stored TEXT,
            size INTEGER,
            media_type TEXT,
            created_at INTEGER NOT NULL
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_event_attachments_event ON event_attachments(event_id)"
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS event_attachment_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            max_file_mb INTEGER NOT NULL DEFAULT 25,
            max_per_event INTEGER NOT NULL DEFAULT 20,
            delete_files INTEGER NOT NULL DEFAULT 1
        )
        """
    )
    await conn.execute("INSERT OR IGNORE INTO event_attachment_settings (id) VALUES (1)")
    await conn.commit()
