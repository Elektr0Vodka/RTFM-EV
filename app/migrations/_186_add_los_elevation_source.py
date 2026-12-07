import aiosqlite

# Column name -> SQL type and default.
_COLUMNS = {
    "los_elevation_source": "TEXT NOT NULL DEFAULT 'global'",
    "los_custom_tiles_url": "TEXT NOT NULL DEFAULT ''",
    "los_custom_tiles_encoding": "TEXT NOT NULL DEFAULT 'terrarium'",
    "los_custom_tiles_max_zoom": "INTEGER NOT NULL DEFAULT 14",
}


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add the Line of sight elevation source to ``app_settings``.

    ``los_elevation_source`` picks where the elevation profile comes from:
    ``global`` (the AWS terrarium tiles, the old behaviour), ``ahn_dtm`` /
    ``ahn_dsm`` (AHN bare ground / surface from PDOK, Netherlands only),
    ``ahn_dtm_3dbag`` (AHN bare ground plus 3D BAG roof heights) or ``custom``
    (the operator's own tiles: ``los_custom_tiles_url`` with ``{z}``, ``{x}``
    and ``{y}``, ``los_custom_tiles_encoding`` ``terrarium`` or ``mapbox``,
    read at up to ``los_custom_tiles_max_zoom``).

    Idempotent: guards the table and each column before adding.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    for name, sql_type in _COLUMNS.items():
        if name not in columns:
            await conn.execute(f"ALTER TABLE app_settings ADD COLUMN {name} {sql_type}")

    await conn.commit()
