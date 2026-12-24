"""Tests for migration 199: the LAN observer tables."""

import aiosqlite

from app.migrations import run_migrations, set_version
from app.migrations._199_create_lan_observers import migrate

TABLES = {"lan_observer_settings", "lan_observers", "lan_status_history"}


async def _lan_tables(conn) -> set[str]:
    cursor = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'lan_%'"
    )
    return {row[0] for row in await cursor.fetchall()}


async def test_creates_the_tables_with_everything_off():
    async with aiosqlite.connect(":memory:") as conn:
        await set_version(conn, 198)
        await run_migrations(conn)
        assert await _lan_tables(conn) >= TABLES
        cursor = await conn.execute(
            "SELECT enabled, broker_host, password FROM lan_observer_settings"
        )
        assert await cursor.fetchall() == [(0, "", "")]
        # Nothing hangs on, or cascades to, a table outside the package.
        for table in TABLES:
            cursor = await conn.execute(f"PRAGMA foreign_key_list({table})")
            assert await cursor.fetchall() == []


async def test_idempotent():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute("UPDATE lan_observer_settings SET broker_host = 'broker.lan'")
        await conn.execute(
            "INSERT INTO lan_observers (public_key, name, created_at) VALUES ('aa', 'A', 1)"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT broker_host FROM lan_observer_settings")
        assert await cursor.fetchall() == [("broker.lan",)]
        cursor = await conn.execute("SELECT name, enabled FROM lan_observers")
        assert await cursor.fetchall() == [("A", 1)]
