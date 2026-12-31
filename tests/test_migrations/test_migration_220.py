"""Tests for migration 220: the frequency error in what LAN observers reported."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as first
from app.migrations._201_lan_observer_packets import migrate as second
from app.migrations._220_lan_reception_freq_error import migrate


async def test_old_rows_are_unknown_not_zero_and_a_second_run_changes_nothing():
    async with aiosqlite.connect(":memory:") as conn:
        await first(conn)
        await second(conn)
        await conn.execute(
            "INSERT INTO lan_receptions (hash, public_key, direction, head, snr, received_at) "
            "VALUES (x'01', 'aa', 'rx', x'15', 7.5, 5)"
        )
        await migrate(conn)
        await migrate(conn)
        cursor = await conn.execute("SELECT snr, freq_error FROM lan_receptions")
        assert await cursor.fetchall() == [(7.5, None)]


async def test_without_the_table():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("SELECT name FROM sqlite_master")
        assert await cursor.fetchall() == []
