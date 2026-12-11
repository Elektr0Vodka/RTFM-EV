"""Tests for database migration 191: the per-pair link edge index covers rssi/snr."""

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from app.migrations._191_link_edge_signal_index import migrate
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

OLD = "ix_link_edge_events_edge_ts"
NEW = "ix_link_edge_events_edge_signal"
PAIR_SIGNAL = (
    "SELECT COUNT(rssi), AVG(snr), MAX(ts) FROM link_edge_events "
    "WHERE a_pubkey = ? AND b_pubkey = ? AND ts >= ?"
)


async def _create_link_edge_events(conn: aiosqlite.Connection) -> None:
    await conn.execute(
        """
        CREATE TABLE link_edge_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT, raw_packet_id INTEGER NOT NULL,
            ts INTEGER NOT NULL, a_pubkey TEXT NOT NULL, b_pubkey TEXT NOT NULL,
            hop_width INTEGER NOT NULL, payload_type TEXT, route_type TEXT,
            confidence TEXT NOT NULL, snr REAL, rssi INTEGER
        )
        """
    )
    await conn.execute(f"CREATE INDEX {OLD} ON link_edge_events(a_pubkey, b_pubkey, ts)")
    await conn.executemany(
        "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, "
        "confidence, snr, rssi) VALUES (?, ?, 'aa', 'bb', 1, 'unique', ?, ?)",
        [(1, 100, 4.0, -100), (2, 200, None, None), (3, 300, 6.0, -90)],
    )
    await conn.commit()


async def _indexes(conn: aiosqlite.Connection) -> set[str]:
    cursor = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'link_edge_events'"
    )
    return {row[0] for row in await cursor.fetchall()}


class TestMigration191:
    @pytest.mark.asyncio
    async def test_replaces_the_index_and_covers_the_signal(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await _create_link_edge_events(conn)
            await set_version(conn, 190)
            await conn.commit()

            assert await run_migrations(conn) == LATEST_SCHEMA_VERSION - 190
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
            assert await _indexes(conn) == {NEW}

            args = ("aa", "bb", 150)
            cursor = await conn.execute("EXPLAIN QUERY PLAN " + PAIR_SIGNAL, args)
            plan = " ".join(row[3] for row in await cursor.fetchall())
            assert f"COVERING INDEX {NEW} (a_pubkey=? AND b_pubkey=? AND ts>?)" in plan
            cursor = await conn.execute(PAIR_SIGNAL, args)
            assert tuple(await cursor.fetchone()) == (1, 6.0, 300)
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_is_idempotent_and_tolerates_missing_table(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)  # no link_edge_events: nothing to do
            await _create_link_edge_events(conn)
            await migrate(conn)
            await migrate(conn)
            assert await _indexes(conn) == {NEW}
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_finishes_after_a_stop_between_drop_and_create(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await _create_link_edge_events(conn)
            await conn.execute(f"DROP INDEX {OLD}")
            await conn.commit()
            await migrate(conn)
            assert await _indexes(conn) == {NEW}
        finally:
            await conn.close()
