"""Migration _206: the keyless tracker reports switch, off for everybody."""

import aiosqlite
import pytest

from app.migrations import run_migrations, set_version
from app.migrations._206_add_keyless_tracker_reports import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION


@pytest.mark.asyncio
async def test_adds_the_column_off_and_runs_twice():
    conn = await aiosqlite.connect(":memory:")
    conn.row_factory = aiosqlite.Row
    try:
        await migrate(conn)  # no table yet: nothing to do
        await set_version(conn, 205)
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings VALUES (1)")
        assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 205
        await migrate(conn)  # a second run changes nothing
        row = await (
            await conn.execute("SELECT keyless_tracker_reports FROM app_settings")
        ).fetchone()
        assert row is not None and row[0] == 0
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_keeps_a_value_that_is_already_there():
    conn = await aiosqlite.connect(":memory:")
    try:
        await conn.execute(
            "CREATE TABLE app_settings (id INTEGER PRIMARY KEY, "
            "keyless_tracker_reports INTEGER NOT NULL DEFAULT 0)"
        )
        await conn.execute("INSERT INTO app_settings VALUES (1, 1)")
        await migrate(conn)
        row = await (
            await conn.execute("SELECT keyless_tracker_reports FROM app_settings")
        ).fetchone()
        assert row is not None and row[0] == 1
    finally:
        await conn.close()
