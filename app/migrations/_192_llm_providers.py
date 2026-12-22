import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add the model provider settings for unread summaries and Translate.

    ``llm_provider`` (TEXT, default ``ollama``), ``llm_base_url``, ``llm_model``
    and ``llm_api_key`` (TEXT, default empty). Existing installs stay on Ollama
    with their ``ollama_*`` settings; the other three columns are only used by
    the other providers.

    Idempotent: skips an absent table or columns that already exist.
    """
    tables_cursor = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='app_settings'"
    )
    if await tables_cursor.fetchone() is None:
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}

    for name, default in (
        ("llm_provider", "ollama"),
        ("llm_base_url", ""),
        ("llm_model", ""),
        ("llm_api_key", ""),
    ):
        if name not in columns:
            await conn.execute(
                f"ALTER TABLE app_settings ADD COLUMN {name} TEXT NOT NULL DEFAULT '{default}'"
            )

    await conn.commit()
