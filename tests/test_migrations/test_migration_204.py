"""Tests for migration 204: viewpoints of LAN observers."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as migrate_199
from app.migrations._201_lan_observer_packets import migrate as migrate_201
from app.migrations._204_lan_viewpoints import migrate


async def _before(conn) -> None:
    await migrate_199(conn)
    await migrate_201(conn)
    await conn.execute("UPDATE lan_observer_settings SET broker_host = 'broker.lan', enabled = 1")
    await conn.execute("INSERT INTO lan_packets VALUES (x'01', x'02', 5, 1)")
    await conn.execute(
        "INSERT INTO lan_receptions (hash, public_key, direction, head, received_at) "
        "VALUES (x'01', 'aa', 'rx', x'1500', 1)"
    )


async def test_viewpoints_are_off_and_stored_packets_wait_to_be_counted():
    async with aiosqlite.connect(":memory:") as conn:
        await _before(conn)
        await migrate(conn)
        cursor = await conn.execute(
            "SELECT enabled, broker_host, viewpoints, rechecked_at FROM lan_observer_settings"
        )
        assert await cursor.fetchall() == [(1, "broker.lan", 0, 0)]
        cursor = await conn.execute(
            "SELECT payload, own_radio, heard_by, counted_kind, counted_route, counted_hash_size FROM lan_packets"
        )
        assert await cursor.fetchall() == [(b"\x02", 0, "", None, None, None)]
        cursor = await conn.execute("SELECT counted FROM lan_receptions")
        assert await cursor.fetchall() == [(0,)]
        for table in ("lan_hourly_packets", "lan_hourly_receptions"):
            cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
            assert await cursor.fetchone() == (0,)
            cursor = await conn.execute(f"PRAGMA foreign_key_list({table})")
            assert await cursor.fetchall() == []


async def test_idempotent():
    async with aiosqlite.connect(":memory:") as conn:
        await _before(conn)
        await migrate(conn)
        await conn.execute("UPDATE lan_observer_settings SET viewpoints = 1")
        await conn.execute("INSERT INTO lan_hourly_receptions VALUES ('aa', 3600, 7)")
        await migrate(conn)
        cursor = await conn.execute("SELECT viewpoints FROM lan_observer_settings")
        assert await cursor.fetchone() == (1,)
        cursor = await conn.execute("SELECT receptions FROM lan_hourly_receptions")
        assert await cursor.fetchone() == (7,)
