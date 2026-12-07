"""Tests for migration 184: node_watches, node_watch_events, app_settings.node_watch."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._184_create_node_watch import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration184:
    async def test_creates_tables_and_column_idempotently(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("PRAGMA table_info(node_watches)")
            assert {row["name"] for row in await cursor.fetchall()} == {
                "public_key",
                "rules",
                "created_at",
            }
            cursor = await conn.execute("PRAGMA table_info(node_watch_events)")
            assert {
                "public_key",
                "kind",
                "value",
                "detail",
                "notified",
                "fired_at",
                "cleared_at",
                "clear_value",
            } <= {row["name"] for row in await cursor.fetchall()}
            cursor = await conn.execute("SELECT node_watch FROM app_settings WHERE id = 1")
            assert (await cursor.fetchone())[0] == "{}"
        finally:
            await conn.close()

    async def test_deleting_the_contact_cascades(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("PRAGMA foreign_keys = ON")
            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await conn.execute("INSERT INTO contacts VALUES ('k')")
            await migrate(conn)
            await conn.execute("INSERT INTO node_watches (public_key, created_at) VALUES ('k', 0)")
            await conn.execute(
                "INSERT INTO node_watch_events (public_key, kind, fired_at) VALUES ('k', 'silent', 0)"
            )
            await conn.execute("DELETE FROM contacts WHERE public_key = 'k'")
            for table in ("node_watches", "node_watch_events"):
                cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
                assert (await cursor.fetchone())[0] == 0
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 182)
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
