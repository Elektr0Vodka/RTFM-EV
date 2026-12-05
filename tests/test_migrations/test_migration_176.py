"""Tests for migration 176: messages.reply_to_id (exact reply anchor)."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._176_add_message_reply_to_id import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration176:
    async def test_adds_nullable_column_old_rows_null_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, text TEXT)")
            await conn.execute("INSERT INTO messages (id, text) VALUES (1, 'hello')")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT reply_to_id FROM messages")
            assert (await cursor.fetchone())["reply_to_id"] is None
            cursor = await conn.execute("PRAGMA table_info(messages)")
            column = next(row for row in await cursor.fetchall() if row[1] == "reply_to_id")
            assert (column[2], column[3]) == ("INTEGER", 0)  # type, notnull
        finally:
            await conn.close()

    async def test_no_messages_table_is_a_noop(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
        finally:
            await conn.close()

    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 175)
            await conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY)")
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION == 176
        finally:
            await conn.close()
