"""Tests for migration 217: attachments of events."""

import aiosqlite

from app.migrations._217_create_event_attachments import migrate


async def test_creates_the_tables_and_can_run_again():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute(
            "INSERT INTO event_attachments (event_id, kind, name, created_at) "
            "VALUES (1, 'location', 'x', 5)"
        )
        row = await (await conn.execute("SELECT * FROM event_attachment_settings")).fetchone()
        assert tuple(row) == (1, 25, 20, 1)
        await conn.execute("UPDATE event_attachment_settings SET max_file_mb = 100")
        await migrate(conn)
        row = await (await conn.execute("SELECT * FROM event_attachment_settings")).fetchone()
        assert tuple(row) == (1, 100, 20, 1)
        row = await (await conn.execute("SELECT COUNT(*) FROM event_attachments")).fetchone()
        assert row[0] == 1
