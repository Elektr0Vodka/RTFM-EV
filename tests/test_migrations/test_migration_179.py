"""Tests for migration 179: messages.signature_status and messages.signer_key."""

import aiosqlite

from app.migrations._179_add_message_signature_status import migrate


class TestMigration179:
    async def test_adds_columns_old_rows_stay_null_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, text TEXT)")
            await conn.execute("INSERT INTO messages (id, text) VALUES (1, 'hello')")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT signature_status, signer_key FROM messages")
            row = await cursor.fetchone()
            assert (row["signature_status"], row["signer_key"]) == (None, None)
        finally:
            await conn.close()

    async def test_no_messages_table_is_a_noop(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
        finally:
            await conn.close()
