import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Store the MCMP v3 signature check of each incoming channel message.

    ``messages.signature_status`` (TEXT NULL): ``unsigned``, ``valid``,
    ``invalid`` or ``unverifiable``, set at ingest for an MCMP v3 channel
    message (``app/signed_posts.py``). NULL for every other row (the spec's
    ``none``). ``messages.signer_key`` (TEXT NULL): the full public key that
    verified the signature, lowercase hex; set only with ``valid``. Existing
    rows stay NULL (no backfill: the signature was not stored before).
    Idempotent: skips a column that already exists or a table that is absent.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "messages" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(messages)")
        columns = {row[1] for row in await col_cursor.fetchall()}
        if "signature_status" not in columns:
            await conn.execute("ALTER TABLE messages ADD COLUMN signature_status TEXT")
        if "signer_key" not in columns:
            await conn.execute("ALTER TABLE messages ADD COLUMN signer_key TEXT")
    await conn.commit()
