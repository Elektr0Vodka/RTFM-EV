"""Tests for migration 183: app_settings.meshdeck_columns (MeshDeck column set)."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._183_add_meshdeck_columns import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


async def _columns(conn: aiosqlite.Connection) -> set[str]:
    cursor = await conn.execute("PRAGMA table_info(app_settings)")
    return {row[1] for row in await cursor.fetchall()}


class TestMigration183:
    async def test_adds_column_with_empty_list_default(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1))")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await conn.commit()
            await migrate(conn)
            assert "meshdeck_columns" in await _columns(conn)
            cursor = await conn.execute("SELECT meshdeck_columns FROM app_settings WHERE id = 1")
            assert (await cursor.fetchone())[0] == "[]"
        finally:
            await conn.close()

    async def test_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1))")
            await conn.commit()
            await migrate(conn)
            await migrate(conn)
            assert "meshdeck_columns" in await _columns(conn)
        finally:
            await conn.close()

    async def test_skips_without_app_settings(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
        finally:
            await conn.close()

    async def test_runner_applies_183_on_a_182_database(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1))")
            await set_version(conn, 182)
            await conn.commit()
            applied = await run_migrations(conn)
            assert applied == LATEST_SCHEMA_VERSION - 182
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
            assert "meshdeck_columns" in await _columns(conn)
        finally:
            await conn.close()
