"""Tests for migration 205: nodes and links of LAN observers."""

import aiosqlite

from app.migrations._205_lan_nodes_links import migrate


async def test_two_empty_tables_and_nothing_else_changes():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute("CREATE TABLE contacts (public_key TEXT)")
        await migrate(conn)
        for table in ("lan_nodes", "lan_links"):
            cursor = await conn.execute(f"SELECT COUNT(*) FROM {table}")
            assert await cursor.fetchone() == (0,)
            cursor = await conn.execute(f"PRAGMA foreign_key_list({table})")
            assert await cursor.fetchall() == []
        cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        assert {row[0] for row in await cursor.fetchall()} == {"contacts", "lan_nodes", "lan_links"}


async def test_the_oldest_are_found_with_an_index():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        for table in ("lan_nodes", "lan_links"):
            cursor = await conn.execute(
                f"EXPLAIN QUERY PLAN SELECT public_key FROM {table} ORDER BY last_seen LIMIT 5"
            )
            [step] = await cursor.fetchall()
            assert step[3] == f"SCAN {table} USING COVERING INDEX idx_{table}_last_seen"


async def test_idempotent():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute(
            "INSERT INTO lan_links (public_key, kind, from_id, to_id, first_seen, last_seen, "
            "reports) VALUES ('aa', 'path', 'b1', 'b2', 1, 2, 3)"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT reports FROM lan_links")
        assert await cursor.fetchall() == [(3,)]
