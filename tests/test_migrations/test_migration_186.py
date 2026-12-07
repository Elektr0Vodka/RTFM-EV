"""Tests for migration 186: Line of sight elevation source settings."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._186_add_los_elevation_source import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration186:
    async def test_adds_columns_with_defaults_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute(
                "SELECT los_elevation_source, los_custom_tiles_url, "
                "los_custom_tiles_encoding, los_custom_tiles_max_zoom FROM app_settings"
            )
            row = await cursor.fetchone()
            assert row["los_elevation_source"] == "global"
            assert row["los_custom_tiles_url"] == ""
            assert row["los_custom_tiles_encoding"] == "terrarium"
            assert row["los_custom_tiles_max_zoom"] == 14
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
        conn.row_factory = aiosqlite.Row
        try:
            await set_version(conn, 185)
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
