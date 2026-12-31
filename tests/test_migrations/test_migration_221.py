"""Tests for migration 221: the frequency error of packets of the own radio."""

import aiosqlite

from app.migrations._221_own_freq_error import migrate


async def test_old_rows_are_unknown_and_a_second_run_changes_nothing():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute("CREATE TABLE raw_packets (id INTEGER, snr REAL)")
        await conn.execute("CREATE TABLE packet_receptions (id INTEGER, snr REAL)")
        await conn.execute("INSERT INTO raw_packets VALUES (1, 7.5)")
        await migrate(conn)
        await migrate(conn)
        cursor = await conn.execute("SELECT * FROM raw_packets")
        assert await cursor.fetchall() == [(1, 7.5, None)]
        cursor = await conn.execute("SELECT freq_error, freq_radio FROM packet_receptions")
        assert await cursor.fetchall() == []


async def test_without_the_tables():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("SELECT name FROM sqlite_master")
        assert await cursor.fetchall() == []
