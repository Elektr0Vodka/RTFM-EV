"""Tests for migration 185: route_watches, route_watch_days, route_watch_events, setting."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._185_create_route_watch import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration185:
    async def test_creates_tables_and_column_idempotently(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("PRAGMA table_info(route_watches)")
            assert {
                "id",
                "name",
                "nodes",
                "match_width",
                "window_hours",
                "threshold",
                "clear_threshold",
                "max_hop_span",
                "max_path_length",
                "reversible",
                "enabled",
                "state",
                "quality",
                "matched",
                "judged_at",
                "created_at",
            } == {row["name"] for row in await cursor.fetchall()}
            cursor = await conn.execute("PRAGMA table_info(route_watch_days)")
            assert {row["name"] for row in await cursor.fetchall()} == {
                "route_id",
                "day",
                "matched",
                "state",
                "quality",
            }
            cursor = await conn.execute("PRAGMA table_info(route_watch_events)")
            assert {"route_id", "state", "matched", "notified", "fired_at", "cleared_at"} <= {
                row["name"] for row in await cursor.fetchall()
            }
            cursor = await conn.execute("SELECT route_watch FROM app_settings WHERE id = 1")
            assert (await cursor.fetchone())[0] == "{}"
        finally:
            await conn.close()

    async def test_without_app_settings(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
            cursor = await conn.execute(
                "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name LIKE 'route_watch%'"
            )
            assert (await cursor.fetchone())[0] == 3
        finally:
            await conn.close()

    async def test_deleting_the_route_cascades(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("PRAGMA foreign_keys = ON")
            await migrate(conn)
            await conn.execute(
                "INSERT INTO route_watches (id, name, nodes, created_at) VALUES (1, 'r', '[]', 0)"
            )
            await conn.execute(
                "INSERT INTO route_watch_days (route_id, day, matched) VALUES (1, '2026-12-07', 3)"
            )
            await conn.execute(
                "INSERT INTO route_watch_events (route_id, state, fired_at) "
                "VALUES (1, 'unhealthy', 0)"
            )
            await conn.execute("DELETE FROM route_watches WHERE id = 1")
            for table in ("route_watch_days", "route_watch_events"):
                cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
                assert (await cursor.fetchone())[0] == 0
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 184)
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
