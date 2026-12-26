"""Tests for migration 213: the table of saved cockpits."""

import aiosqlite

from app.migrations._213_create_made_cockpits import migrate


async def _columns(conn) -> list[str]:
    cursor = await conn.execute("PRAGMA table_info(made_cockpits)")
    return [row[1] for row in await cursor.fetchall()]


async def test_creates_the_table():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        assert await _columns(conn) == ["id", "cockpit", "created_at", "updated_at", "revision"]


async def test_a_second_run_changes_nothing_and_keeps_what_is_stored():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute(
            "INSERT INTO made_cockpits (id, cockpit, created_at, updated_at) VALUES ('a', '{}', 1, 2)"
        )
        await conn.commit()
        await migrate(conn)
        cursor = await conn.execute(
            "SELECT id, cockpit, created_at, updated_at, revision FROM made_cockpits"
        )
        assert await cursor.fetchall() == [("a", "{}", 1, 2, 1)]


async def test_a_run_that_was_stopped_before_its_version_was_written_is_finished_by_the_next():
    # The runner writes the version after the migration; a stop in between
    # leaves the table and the old version, and the migration runs again.
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await migrate(conn)
        assert await _columns(conn) == ["id", "cockpit", "created_at", "updated_at", "revision"]


async def test_a_table_from_an_earlier_form_of_this_migration_gets_the_revision():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute(
            "CREATE TABLE made_cockpits (id TEXT PRIMARY KEY, cockpit TEXT NOT NULL, "
            "created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"
        )
        await conn.execute("INSERT INTO made_cockpits VALUES ('a', '{}', 1, 2)")
        await conn.commit()
        await migrate(conn)
        await migrate(conn)
        cursor = await conn.execute("SELECT id, revision FROM made_cockpits")
        assert await cursor.fetchall() == [("a", 1)]
