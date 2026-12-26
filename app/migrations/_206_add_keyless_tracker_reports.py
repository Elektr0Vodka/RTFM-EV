import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``app_settings.keyless_tracker_reports`` (off for everybody).

    On, MeshCoreNG Location packets (payload type 0x0D, sent without a key) are
    stored as tracker positions. Until this migration they always were; from now
    on only when the user switches it on.

    Idempotent: guards the table and the column before adding.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    if "keyless_tracker_reports" not in {row[1] for row in await col_cursor.fetchall()}:
        await conn.execute(
            "ALTER TABLE app_settings ADD COLUMN keyless_tracker_reports INTEGER NOT NULL DEFAULT 0"
        )

    await conn.commit()
