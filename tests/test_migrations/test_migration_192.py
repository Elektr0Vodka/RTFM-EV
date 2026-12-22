"""Tests for migration 192: model provider settings."""

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from app.migrations._192_llm_providers import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration192:
    @pytest.mark.asyncio
    async def test_existing_ollama_installs_stay_on_ollama(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await set_version(conn, 191)
            await conn.execute(
                "CREATE TABLE app_settings (id INTEGER PRIMARY KEY, ollama_enabled INTEGER, "
                "ollama_base_url TEXT, ollama_model TEXT)"
            )
            await conn.execute(
                "INSERT INTO app_settings VALUES (1, 1, 'http://ollama.lan:11434', 'phi3:mini')"
            )
            await conn.commit()

            assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 191
            assert await get_version(conn) == LATEST_SCHEMA_VERSION

            row = await (
                await conn.execute(
                    "SELECT ollama_enabled, ollama_base_url, ollama_model, llm_provider, "
                    "llm_base_url, llm_model, llm_api_key FROM app_settings"
                )
            ).fetchone()
            assert tuple(row) == (1, "http://ollama.lan:11434", "phi3:mini", "ollama", "", "", "")
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_is_idempotent_and_skips_an_absent_table(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await migrate(conn)
            await migrate(conn)
        finally:
            await conn.close()
