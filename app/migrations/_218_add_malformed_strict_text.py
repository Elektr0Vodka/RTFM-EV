import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``app_settings.malformed_strict_text`` (INTEGER, default 0).

    On, a short message of random characters is flagged malformed as well
    (``app.malformed.is_short_random_text``). Stored messages are checked again
    when it changes (``app.services.malformed_clock``), so nothing is backfilled.
    Idempotent: skips an absent table and a column that already exists.
    """
    cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await cursor.fetchall()}
    if columns and "malformed_strict_text" not in columns:
        await conn.execute(
            "ALTER TABLE app_settings ADD COLUMN malformed_strict_text INTEGER NOT NULL DEFAULT 0"
        )
    await conn.commit()
