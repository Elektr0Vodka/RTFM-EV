import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``meshdeck_columns`` (JSON list) to ``app_settings``.

    MeshDeck (Tools > MeshDeck) keeps its column set on the server so it
    follows the user to every browser and device. The list holds one object per
    column (kind, target, keyword, filter); ``app/routers/meshdeck.py``
    validates it. An empty list means no columns yet.

    Idempotent: the column is only added once.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    if "meshdeck_columns" not in columns:
        await conn.execute(
            "ALTER TABLE app_settings ADD COLUMN meshdeck_columns TEXT NOT NULL DEFAULT '[]'"
        )

    await conn.commit()
