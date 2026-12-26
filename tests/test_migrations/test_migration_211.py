"""Tests for migration 211: chat as LAN observers heard it."""

import aiosqlite

from app.migrations._199_create_lan_observers import migrate as settings
from app.migrations._211_lan_messages import migrate

NEW = {"lan_messages", "lan_channels"}


async def _tables(conn) -> set[str]:
    cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    return {row[0] for row in await cursor.fetchall()}


async def test_two_empty_tables_and_two_switches_that_are_off():
    async with aiosqlite.connect(":memory:") as conn:
        await settings(conn)
        await conn.execute("UPDATE lan_observer_settings SET broker_host = 'b'")
        before = await _tables(conn)
        await migrate(conn)
        assert await _tables(conn) - before == NEW
        for table in NEW:
            cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
            assert await cursor.fetchone() == (0,)
        cursor = await conn.execute(
            "SELECT broker_host, add_contacts, reply FROM lan_observer_settings"
        )
        assert await cursor.fetchall() == [("b", 0, 0)]


async def test_again_and_after_it_was_cut_off():
    async with aiosqlite.connect(":memory:") as conn:
        await settings(conn)
        # Cut off after the first switch.
        await conn.execute(
            "ALTER TABLE lan_observer_settings ADD COLUMN add_contacts INTEGER NOT NULL DEFAULT 0"
        )
        await conn.execute("UPDATE lan_observer_settings SET add_contacts = 1")
        for _ in range(2):
            await migrate(conn)
        await conn.execute(
            "INSERT INTO lan_messages (hash, public_key, channel_key, text, sent_at, received_at) "
            "VALUES (x'01', 'aa', 'BB', 'hi', 1, 2)"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT text, own_radio FROM lan_messages")
        assert await cursor.fetchall() == [("hi", 0)]
        cursor = await conn.execute("SELECT add_contacts, reply FROM lan_observer_settings")
        assert await cursor.fetchall() == [(1, 0)]


async def test_without_a_settings_table():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        assert NEW <= await _tables(conn)


async def test_what_removal_and_a_page_read_has_an_index():
    async with aiosqlite.connect(":memory:") as conn:
        await settings(conn)
        await migrate(conn)
        for query, index in (
            ("ORDER BY received_at LIMIT 5", "received_at"),
            ("WHERE received_at < 5", "received_at"),
            ("WHERE channel_key = 'BB'", "channel"),
            ("WHERE public_key = 'aa' LIMIT 5", "observer"),
        ):
            cursor = await conn.execute(
                f"EXPLAIN QUERY PLAN SELECT hash, public_key FROM lan_messages {query}"
            )
            [step] = await cursor.fetchall()
            assert f"idx_lan_messages_{index}" in step[3], query
