"""Tests for migration 189: contact local nickname."""

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


class TestMigration189:
    @pytest.mark.asyncio
    async def test_adds_nullable_nickname_column(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await conn.execute("INSERT INTO contacts (public_key) VALUES ('aa')")
            await conn.commit()
            await set_version(conn, 188)

            applied = await run_migrations(conn)

            assert applied == LATEST_SCHEMA_VERSION - 188
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
            async with conn.execute("SELECT nickname FROM contacts") as cur:
                row = await cur.fetchone()
            # Existing rows have no nickname: NULL shows the advertised name.
            assert row["nickname"] is None
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_is_idempotent_and_tolerates_missing_table(self):
        from app.migrations._189_add_contact_nickname import migrate

        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await migrate(conn)  # no contacts table: no-op

            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await conn.commit()
            await migrate(conn)
            await migrate(conn)

            cursor = await conn.execute("PRAGMA table_info(contacts)")
            columns = {row["name"] for row in await cursor.fetchall()}
            assert "nickname" in columns
        finally:
            await conn.close()
