"""Tests for migration 203: the event log and its categories."""

import aiosqlite
import pytest

from app.migrations._203_create_event_marks import migrate

INSERT = (
    "INSERT INTO event_marks (category_id, title, starts_at, source, source_ref, "
    "created_at, updated_at) VALUES (1, 'x', 1, ?, ?, 1, 1)"
)


async def test_starts_empty_with_the_built_in_categories():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("SELECT COUNT(*) FROM event_marks")
        assert await cursor.fetchone() == (0,)
        cursor = await conn.execute("SELECT builtin FROM event_categories ORDER BY sort")
        assert [row[0] for row in await cursor.fetchall()] == [
            "firmware",
            "radio",
            "hardware",
            "spam",
            "outage",
            "app",
            "note",
        ]


async def test_a_second_run_keeps_what_the_user_changed():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute("UPDATE event_categories SET colour = 'pink' WHERE builtin = 'spam'")
        await conn.execute(INSERT, ("manual", None))
        await migrate(conn)
        cursor = await conn.execute("SELECT COUNT(*), SUM(colour = 'pink') FROM event_categories")
        assert await cursor.fetchone() == (7, 1)
        cursor = await conn.execute("SELECT COUNT(*) FROM event_marks")
        assert await cursor.fetchone() == (1,)


async def test_a_source_reference_is_unique_within_its_source():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        for source, ref in (("manual", None), ("manual", None), ("auto:a", "1"), ("auto:b", "1")):
            await conn.execute(INSERT, (source, ref))
        with pytest.raises(aiosqlite.IntegrityError):
            await conn.execute(INSERT, ("auto:a", "1"))
