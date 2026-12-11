import logging
from urllib.parse import urlsplit

import aiosqlite

logger = logging.getLogger(__name__)

OLD_DEFAULT_EXTERNAL_MAP_URL = "https://meshcore-analyzer.eu/api/nodes"
DEFAULT_ANALYZER_URL = "https://meshcore-analyzer.eu"


async def migrate(conn: aiosqlite.Connection) -> None:
    """Split the analyzer address off the node import URL.

    ``external_map_sync_url`` named two things: the node list to import when
    ``external_map_source`` is ``analyzer``, and (by its host) the analyzer for
    route checks and who-heard lookups. The second one gets its own column,
    ``analyzer_url``, filled with the host that was in use. The node import URL
    is then only the user's own: it is emptied when the install imports from the
    MeshCore map and never changed it.

    Idempotent: does nothing once the column exists.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    if "analyzer_url" in columns:
        await conn.commit()
        return

    await conn.execute(
        "ALTER TABLE app_settings ADD COLUMN analyzer_url TEXT NOT NULL "
        f"DEFAULT '{DEFAULT_ANALYZER_URL}'"
    )
    if {"external_map_sync_url", "external_map_source"} <= columns:
        cursor = await conn.execute(
            "SELECT id, external_map_sync_url, external_map_source FROM app_settings"
        )
        for row_id, sync_url, source in await cursor.fetchall():
            url = (sync_url or "").strip()
            parts = urlsplit(url)
            if parts.scheme in ("http", "https") and parts.netloc:
                await conn.execute(
                    "UPDATE app_settings SET analyzer_url = ? WHERE id = ?",
                    (f"{parts.scheme}://{parts.netloc}", row_id),
                )
            if source == "analyzer":
                # A blank URL used to mean the EU analyzer; write that down.
                new_url = url or OLD_DEFAULT_EXTERNAL_MAP_URL
            else:
                new_url = "" if url == OLD_DEFAULT_EXTERNAL_MAP_URL else url
            await conn.execute(
                "UPDATE app_settings SET external_map_sync_url = ? WHERE id = ?",
                (new_url, row_id),
            )

    await conn.commit()
