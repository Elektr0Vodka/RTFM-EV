import json
import logging

import aiosqlite

logger = logging.getLogger(__name__)


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``wordlist_sync_urls`` (JSON list) to ``app_settings``.

    The channel finder wordlist sync moves from one URL (``wordlist_sync_url``,
    migration ``_074``) to a list of URLs whose words are merged. An existing
    non-empty ``wordlist_sync_url`` is copied into the new list, so no
    configured source is lost. The old column stays in place (the repository
    keeps it in step with the first list entry) so a rollback to an older build
    still finds a URL there.

    Idempotent: the column is only added once, and the copy only fills a list
    that is still empty.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    if "wordlist_sync_urls" not in columns:
        await conn.execute(
            "ALTER TABLE app_settings ADD COLUMN wordlist_sync_urls TEXT NOT NULL DEFAULT '[]'"
        )

    if "wordlist_sync_url" in columns:
        cursor = await conn.execute(
            "SELECT id, wordlist_sync_url, wordlist_sync_urls FROM app_settings"
        )
        for row_id, old_url, urls_json in await cursor.fetchall():
            url = (old_url or "").strip()
            if not url:
                continue
            try:
                existing = json.loads(urls_json) if urls_json else []
            except (json.JSONDecodeError, TypeError):
                existing = []
            if isinstance(existing, list) and existing:
                continue
            await conn.execute(
                "UPDATE app_settings SET wordlist_sync_urls = ? WHERE id = ?",
                (json.dumps([url]), row_id),
            )
            logger.info("Copied wordlist_sync_url into wordlist_sync_urls")

    await conn.commit()
