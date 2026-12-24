"""Tests for migration 201: packets reported by LAN observers."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as migrate_199
from app.migrations._201_lan_observer_packets import migrate

SETTINGS = (
    "SELECT read_packets, packet_days, packet_max_rows, broker_host FROM lan_observer_settings"
)


async def test_reading_packets_is_off_and_nothing_hangs_on_other_tables():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate_199(conn)
        await conn.execute("UPDATE lan_observer_settings SET broker_host = 'broker.lan'")
        await migrate(conn)
        cursor = await conn.execute(SETTINGS)
        assert await cursor.fetchall() == [(0, 3, 100_000, "broker.lan")]
        for table in ("lan_packets", "lan_receptions"):
            cursor = await conn.execute(f"PRAGMA foreign_key_list({table})")
            assert await cursor.fetchall() == []


async def test_idempotent():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate_199(conn)
        await migrate(conn)
        await conn.execute("UPDATE lan_observer_settings SET read_packets = 1, packet_days = 9")
        await conn.execute("INSERT INTO lan_packets VALUES (x'01', x'02', 5, 1)")
        await migrate(conn)
        cursor = await conn.execute(SETTINGS)
        assert await cursor.fetchall() == [(1, 9, 100_000, "")]
        cursor = await conn.execute("SELECT COUNT(*) FROM lan_packets")
        assert await cursor.fetchone() == (1,)
