"""Tests for migration 177: message_translations (Translate cache)."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._177_create_message_translations import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration177:
    async def test_creates_table_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("PRAGMA table_info(message_translations)")
            rows = await cursor.fetchall()
            assert {row["name"] for row in rows} == {
                "message_id",
                "target",
                "model",
                "text",
                "same_language",
                "created_at",
            }
            pk = sorted((row["pk"], row["name"]) for row in rows if row["pk"])
            assert [name for _, name in pk] == ["message_id", "target", "model"]
        finally:
            await conn.close()

    async def test_deleting_a_message_cascades(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await conn.execute("PRAGMA foreign_keys = ON")
            await conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, text TEXT)")
            await conn.execute("INSERT INTO messages (id, text) VALUES (1, 'hallo')")
            await migrate(conn)
            await conn.execute(
                "INSERT INTO message_translations "
                "(message_id, target, model, text, created_at) VALUES (1, 'en', 'm', 'hello', 0)"
            )
            await conn.execute("DELETE FROM messages WHERE id = 1")
            cursor = await conn.execute("SELECT COUNT(*) FROM message_translations")
            assert (await cursor.fetchone())[0] == 0
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 176)
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
