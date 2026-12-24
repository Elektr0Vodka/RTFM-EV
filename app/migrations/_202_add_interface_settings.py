import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``app_settings.interface_settings``: look settings all browsers share (JSON).

    Theme, CRT effects, map tint, winter layer and buddy were kept per browser.
    Starts empty: until somebody chooses a shared value nothing changes anywhere.

    Idempotent: guards the table and the column.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" in {row[0] for row in await tables_cursor.fetchall()}:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        if "interface_settings" not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute("ALTER TABLE app_settings ADD COLUMN interface_settings TEXT")
    await conn.commit()
