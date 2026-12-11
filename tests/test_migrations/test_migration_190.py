"""Tests for migration 190: app_settings.analyzer_url, split from the node import URL."""

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from app.migrations._190_add_analyzer_url import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

OLD_DEFAULT = "https://meshcore-analyzer.eu/api/nodes"
EU_ANALYZER = "https://meshcore-analyzer.eu"
OWN = "https://analyzer.example.org:8443/api/nodes"
OWN_HOST = "https://analyzer.example.org:8443"


async def _with_settings(conn: aiosqlite.Connection, url: str, source: str) -> None:
    await conn.execute(
        f"""
        CREATE TABLE app_settings (
            id INTEGER PRIMARY KEY,
            external_map_sync_url TEXT NOT NULL DEFAULT '{OLD_DEFAULT}',
            external_map_source TEXT NOT NULL DEFAULT 'meshcore_map'
        )
        """
    )
    await conn.execute(
        "INSERT INTO app_settings (id, external_map_sync_url, external_map_source) VALUES (1, ?, ?)",
        (url, source),
    )
    await conn.commit()


async def _row(conn: aiosqlite.Connection) -> tuple[str, str, str]:
    row = await (
        await conn.execute(
            "SELECT external_map_source, external_map_sync_url, analyzer_url FROM app_settings"
        )
    ).fetchone()
    return (row[0], row[1], row[2])


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("url", "source", "expected_url", "expected_analyzer"),
    [
        # Never changed: the node import URL is emptied, the analyzer stays.
        (OLD_DEFAULT, "meshcore_map", "", EU_ANALYZER),
        ("", "meshcore_map", "", EU_ANALYZER),
        ("   ", "meshcore_map", "", EU_ANALYZER),
        # Own analyzer, importing from it: nothing changes.
        (OWN, "analyzer", OWN, OWN_HOST),
        # Own analyzer for lookups, nodes from the MeshCore map.
        (OWN, "meshcore_map", OWN, OWN_HOST),
        # Chose "Analyzer" and kept the old default, or emptied the field:
        # both imported from the EU analyzer and still do.
        (OLD_DEFAULT, "analyzer", OLD_DEFAULT, EU_ANALYZER),
        ("", "analyzer", OLD_DEFAULT, EU_ANALYZER),
        # An unusable value fell back to the EU analyzer for lookups.
        ("not a url", "analyzer", "not a url", EU_ANALYZER),
    ],
)
async def test_carries_existing_values_over(url, source, expected_url, expected_analyzer):
    conn = await aiosqlite.connect(":memory:")
    try:
        await _with_settings(conn, url, source)
        await migrate(conn)
        assert await _row(conn) == (source, expected_url, expected_analyzer)
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_runs_from_189():
    conn = await aiosqlite.connect(":memory:")
    try:
        await _with_settings(conn, OLD_DEFAULT, "meshcore_map")
        await set_version(conn, 189)
        await conn.commit()

        assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 189
        assert await get_version(conn) == LATEST_SCHEMA_VERSION
        assert await _row(conn) == ("meshcore_map", "", EU_ANALYZER)
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_install_from_before_155_keeps_its_own_url():
    conn = await aiosqlite.connect(":memory:")
    try:
        await conn.execute(
            "CREATE TABLE app_settings (id INTEGER PRIMARY KEY, external_map_sync_url TEXT NOT NULL)"
        )
        await conn.execute(
            "INSERT INTO app_settings (id, external_map_sync_url) VALUES (1, ?)", (OWN,)
        )
        await set_version(conn, 154)
        await conn.commit()

        await run_migrations(conn)
        assert await _row(conn) == ("analyzer", OWN, OWN_HOST)
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_skips_missing_table():
    conn = await aiosqlite.connect(":memory:")
    try:
        await migrate(conn)
        tables = await (
            await conn.execute("SELECT name FROM sqlite_master WHERE name = 'app_settings'")
        ).fetchall()
        assert tables == []
    finally:
        await conn.close()


@pytest.mark.asyncio
async def test_idempotent():
    conn = await aiosqlite.connect(":memory:")
    try:
        await _with_settings(conn, OLD_DEFAULT, "meshcore_map")
        await migrate(conn)
        await conn.execute("UPDATE app_settings SET analyzer_url = ?", (OWN_HOST,))
        await conn.commit()
        await migrate(conn)  # column exists: leaves the user's choice alone
        assert (await _row(conn))[2] == OWN_HOST
    finally:
        await conn.close()
