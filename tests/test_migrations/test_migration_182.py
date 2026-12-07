"""Tests for migration 182: app_settings.wordlist_sync_urls (multi-URL wordlist sync)."""

import json

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._182_add_wordlist_sync_urls import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


async def _settings_db(old_url: str | None) -> aiosqlite.Connection:
    conn = await aiosqlite.connect(":memory:")
    conn.row_factory = aiosqlite.Row
    if old_url is None:
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1))")
        await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
    else:
        await conn.execute(
            "CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1), "
            "wordlist_sync_url TEXT NOT NULL DEFAULT '')"
        )
        await conn.execute(
            "INSERT INTO app_settings (id, wordlist_sync_url) VALUES (1, ?)", (old_url,)
        )
    await conn.commit()
    return conn


async def _urls(conn: aiosqlite.Connection) -> list[str]:
    cursor = await conn.execute("SELECT wordlist_sync_urls FROM app_settings WHERE id = 1")
    return json.loads((await cursor.fetchone())["wordlist_sync_urls"])


class TestMigration182:
    async def test_copies_existing_url_into_list_and_keeps_old_column(self):
        conn = await _settings_db(" https://example.com/words.json ")
        try:
            await migrate(conn)
            assert await _urls(conn) == ["https://example.com/words.json"]
            cursor = await conn.execute("SELECT wordlist_sync_url FROM app_settings")
            assert (await cursor.fetchone())[0] == " https://example.com/words.json "
        finally:
            await conn.close()

    async def test_empty_old_url_gives_empty_list(self):
        conn = await _settings_db("")
        try:
            await migrate(conn)
            assert await _urls(conn) == []
        finally:
            await conn.close()

    async def test_idempotent_and_never_overwrites_a_filled_list(self):
        conn = await _settings_db("https://example.com/words.json")
        try:
            await migrate(conn)
            await migrate(conn)
            assert await _urls(conn) == ["https://example.com/words.json"]

            new_list = ["https://a.example/w.json", "https://b.example/w.json"]
            await conn.execute(
                "UPDATE app_settings SET wordlist_sync_urls = ?", (json.dumps(new_list),)
            )
            await conn.commit()
            await migrate(conn)
            assert await _urls(conn) == new_list
        finally:
            await conn.close()

    async def test_without_old_column_adds_empty_list(self):
        conn = await _settings_db(None)
        try:
            await migrate(conn)
            assert await _urls(conn) == []
        finally:
            await conn.close()

    async def test_no_app_settings_table_is_a_noop(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 181)
            await conn.execute(
                "CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1), "
                "wordlist_sync_url TEXT NOT NULL DEFAULT '')"
            )
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
