import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add the "Skip if no location" setting for new contacts.

    ``app_settings.discovery_require_location_types`` (TEXT, JSON array, default
    ``'[]'``) lists contact type codes (1=Client, 2=Repeater, 3=Room, 4=Sensor)
    whose new nodes are only added when their advert carries a location.
    Idempotent: skips a column that already exists or a table that is absent.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "app_settings" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        if "discovery_require_location_types" not in {
            row[1] for row in await col_cursor.fetchall()
        }:
            await conn.execute(
                "ALTER TABLE app_settings ADD COLUMN discovery_require_location_types"
                " TEXT NOT NULL DEFAULT '[]'"
            )
    await conn.commit()
