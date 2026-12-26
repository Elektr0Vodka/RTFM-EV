"""Tests for migration 215: dry run and reported counters in the filter history."""

import aiosqlite

from app.migrations._214_lan_filter_stats import migrate as first
from app.migrations._215_lan_filter_dry_run import migrate


async def test_older_rows_stay_and_are_unknown():
    async with aiosqlite.connect(":memory:") as conn:
        await first(conn)
        await conn.execute(
            "INSERT INTO lan_filter_history (public_key, received_at, dropped) VALUES ('aa', 5, 9)"
        )
        # Cut off after the first column, and then again.
        await conn.execute("ALTER TABLE lan_filter_history ADD COLUMN dryrun INTEGER")
        for _ in range(2):
            await migrate(conn)
        cursor = await conn.execute("SELECT dropped, dryrun, counters FROM lan_filter_history")
        assert await cursor.fetchall() == [(9, None, None)]


async def test_without_the_table():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("PRAGMA table_info(lan_filter_history)")
        assert await cursor.fetchall() == []
