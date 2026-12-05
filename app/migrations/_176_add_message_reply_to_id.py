import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Record which message a reply answers.

    ``messages.reply_to_id`` (INTEGER NULL): set at ingest when an incoming MCMP
    v3 reply names its author and timestamp and exactly one stored message in
    the same conversation matches both. NULL for every other row. No foreign
    key: when retention or a delete removes the replied message the id simply
    stops resolving, and chat shows the quote as not found. Existing rows stay
    NULL (no backfill: the reply anchor was not stored before). Idempotent:
    skips a column that already exists or a table that is absent.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "messages" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(messages)")
        if "reply_to_id" not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute("ALTER TABLE messages ADD COLUMN reply_to_id INTEGER")
    await conn.commit()
