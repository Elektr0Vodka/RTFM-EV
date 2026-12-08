"""Tests for migration 188: dashboards table and the built-in My Node row."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._188_create_dashboards import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration188:
    async def test_creates_table_seeds_builtin_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT * FROM dashboards")
            rows = await cursor.fetchall()
            assert len(rows) == 1
            row = rows[0]
            assert row["id"] == "my-node"
            assert row["name"] == "My Node"
            assert row["builtin"] == "my_node"
            assert row["doc"] is None
            assert row["position"] == 0
            assert row["created_at"] > 0
            assert row["updated_at"] == row["created_at"]
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await set_version(conn, 187)
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
