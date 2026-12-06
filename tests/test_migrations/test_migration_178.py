"""Tests for migration 178: distress_events and app_settings.distress_alerts."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._178_create_distress_events import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration178:
    async def test_creates_table_and_column_idempotently(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("PRAGMA table_info(distress_events)")
            columns = {row["name"] for row in await cursor.fetchall()}
            assert {
                "message_id",
                "kind",
                "severity",
                "codes",
                "drill",
                "alarm",
                "throttled",
                "lat",
                "lon",
                "battery",
                "received_at",
                "acknowledged_at",
            } <= columns
            cursor = await conn.execute("SELECT distress_alerts FROM app_settings WHERE id = 1")
            assert (await cursor.fetchone())[0] == "{}"
        finally:
            await conn.close()

    async def test_deleting_a_message_keeps_the_alert(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("PRAGMA foreign_keys = ON")
            await conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, text TEXT)")
            await conn.execute("INSERT INTO messages (id, text) VALUES (1, 'MECP/0/M01')")
            await migrate(conn)
            await conn.execute(
                "INSERT INTO distress_events "
                "(message_id, msg_type, conversation_key, kind, text, received_at) "
                "VALUES (1, 'CHAN', 'k', 'mecp', 'MECP/0/M01', 0)"
            )
            await conn.execute("DELETE FROM messages WHERE id = 1")
            cursor = await conn.execute("SELECT message_id FROM distress_events")
            assert [row[0] for row in await cursor.fetchall()] == [None]
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 177)
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
