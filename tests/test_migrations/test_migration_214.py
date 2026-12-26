"""Tests for migration 214: the packet filter statistics of LAN observers."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as first
from app.migrations._214_lan_filter_stats import migrate


async def _columns(conn, table: str) -> set[str]:
    cursor = await conn.execute(f"PRAGMA table_info({table})")
    return {row[1] for row in await cursor.fetchall()}


async def test_a_switch_that_is_off_and_nothing_else_changes():
    async with aiosqlite.connect(":memory:") as conn:
        await first(conn)
        await conn.execute("UPDATE lan_observer_settings SET broker_host = 'b'")
        await conn.execute(
            "INSERT INTO lan_observers (public_key, name, created_at) VALUES ('aa', 'Attic', 1)"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT broker_host, read_filter FROM lan_observer_settings")
        assert await cursor.fetchall() == [("b", 0)]
        cursor = await conn.execute(
            "SELECT name, filter_stats, filter_received_at, filter_reported_at FROM lan_observers"
        )
        assert await cursor.fetchall() == [("Attic", None, None, None)]
        cursor = await conn.execute("SELECT COUNT(*) FROM lan_filter_history")
        assert await cursor.fetchone() == (0,)


async def test_again_and_after_it_was_cut_off():
    async with aiosqlite.connect(":memory:") as conn:
        await first(conn)
        # Cut off after the first column.
        await conn.execute("ALTER TABLE lan_observers ADD COLUMN filter_stats TEXT")
        for _ in range(2):
            await migrate(conn)
        await conn.execute("UPDATE lan_observer_settings SET read_filter = 1")
        await conn.execute(
            "INSERT INTO lan_filter_history (public_key, received_at, dropped) VALUES ('aa', 5, 9)"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT read_filter FROM lan_observer_settings")
        assert await cursor.fetchone() == (1,)
        cursor = await conn.execute("SELECT dropped, forged, air_gate FROM lan_filter_history")
        assert await cursor.fetchall() == [(9, None, None)]
        assert {"filter_stats", "filter_received_at", "filter_reported_at"} <= await _columns(
            conn, "lan_observers"
        )


async def test_without_the_older_tables():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        assert await _columns(conn, "lan_filter_history")
        assert await _columns(conn, "lan_observers") == set()
