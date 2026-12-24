"""Tests for migration 196: the "keep this route" columns on contacts."""

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

COLUMNS = {
    "route_keep",
    "route_override_set_at",
    "route_replaced_at",
    "route_written_back_at",
    "direct_path_source",
}


class TestMigration196:
    @pytest.mark.asyncio
    async def test_adds_columns_with_keep_off(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await conn.execute("INSERT INTO contacts (public_key) VALUES ('aa')")
            await conn.commit()
            await set_version(conn, 195)

            applied = await run_migrations(conn)

            assert applied == LATEST_SCHEMA_VERSION - 195
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
            async with conn.execute("SELECT * FROM contacts") as cur:
                row = await cur.fetchone()
            assert row["route_keep"] == 0
            assert all(row[name] is None for name in COLUMNS - {"route_keep"})
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_is_idempotent_and_tolerates_missing_table(self):
        from app.migrations._196_add_kept_route import migrate

        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)  # no contacts table: no-op

            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await migrate(conn)
            await migrate(conn)

            cursor = await conn.execute("PRAGMA table_info(contacts)")
            assert {row[1] for row in await cursor.fetchall()} >= COLUMNS
        finally:
            await conn.close()
