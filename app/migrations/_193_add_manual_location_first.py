import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``app_settings.manual_location_first`` (off: the behaviour until now).

    On, a contact's hand-set location is used instead of the advertised one.

    Idempotent: guards the table and the column before adding.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    if "manual_location_first" not in {row[1] for row in await col_cursor.fetchall()}:
        await conn.execute(
            "ALTER TABLE app_settings ADD COLUMN manual_location_first INTEGER NOT NULL DEFAULT 0"
        )

    await conn.commit()
