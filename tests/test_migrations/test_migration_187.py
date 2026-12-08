"""Tests for migration 187: Learn from chat tables."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._187_create_chat_words import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration187:
    async def test_creates_tables_with_defaults_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT * FROM chat_word_learner")
            rows = await cursor.fetchall()
            assert len(rows) == 1
            row = rows[0]
            assert row["id"] == 1
            assert row["enabled"] == 0
            assert row["mode"] == "review"
            assert row["wordlist_id"] is None
            assert row["exclude_channels"] == '["#coredrive", "#wardrive"]'
            assert row["cursor_id"] == 0
            assert row["mentions_enabled"] == 1
            assert row["mentions_cursor_id"] == 0
            for table in ("chat_words", "chat_channel_mentions"):
                cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
                assert (await cursor.fetchone())[0] == 0
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await set_version(conn, 186)
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
        finally:
            await conn.close()
