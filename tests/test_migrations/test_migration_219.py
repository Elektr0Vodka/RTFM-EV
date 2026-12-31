"""Tests for migration 219: dropped direct messages in the LAN observers' filter history."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as first
from app.migrations._214_lan_filter_stats import migrate as second
from app.migrations._219_lan_filter_forged_dm import migrate


async def test_old_rows_are_unknown_not_zero_and_a_second_run_changes_nothing():
    async with aiosqlite.connect(":memory:") as conn:
        await first(conn)
        await second(conn)
        await conn.execute(
            "INSERT INTO lan_filter_history (public_key, received_at, forged) VALUES ('aa', 5, 9)"
        )
        await migrate(conn)
        await migrate(conn)
        cursor = await conn.execute("SELECT forged, forged_dm FROM lan_filter_history")
        assert await cursor.fetchall() == [(9, None)]


async def test_without_the_table():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("SELECT name FROM sqlite_master")
        assert await cursor.fetchall() == []
