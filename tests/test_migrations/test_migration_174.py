"""Tests for migration 174: observer poll ingest tables."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._174_create_observer_poll_tables import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration174:
    async def test_creates_tables_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("PRAGMA table_info(observer_poll_observers)")
            cols = {row["name"] for row in await cursor.fetchall()}
            assert cols == {
                "origin_id",
                "name",
                "poll_key",
                "binding_timestamp",
                "binding_received_at",
                "readings_accepted",
                "last_reading_at",
            }
            cursor = await conn.execute("PRAGMA table_info(observer_poll_targets)")
            cols = {row["name"] for row in await cursor.fetchall()}
            assert cols == {"origin_id", "node_id", "sampled_at"}
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await set_version(conn, 173)
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
