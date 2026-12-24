"""Tests for migration 195: completed_traces."""

import aiosqlite

from app.migrations import get_version, run_migrations, set_version
from app.migrations._195_create_completed_traces import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


async def test_creates_the_table():
    async with aiosqlite.connect(":memory:") as conn:
        await set_version(conn, 194)
        assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 194
        assert await get_version(conn) == LATEST_SCHEMA_VERSION
        cursor = await conn.execute("PRAGMA table_info(completed_traces)")
        assert {row[1] for row in await cursor.fetchall()} == {
            "id",
            "completed_at",
            "source",
            "radio_public_key",
            "radio_name",
            "radio_lat",
            "radio_lon",
            "hop_hash_bytes",
            "hops",
            "home_snr",
        }


async def test_idempotent():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        await conn.execute(
            "INSERT INTO completed_traces (completed_at, source, hop_hash_bytes, hops) "
            "VALUES (1, 'path', 4, '[]')"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT completed_at, source FROM completed_traces")
        assert tuple(await cursor.fetchone()) == (1, "path")
