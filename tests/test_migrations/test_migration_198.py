"""Tests for migration 198: advert clock columns, two settings and three indexes."""

import time

import aiosqlite
import pytest

from app.migrations import get_version, run_migrations, set_version
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

CONTACT_COLUMNS = {
    "advert_timestamp",
    "advert_stale_at",
    "advert_stale_timestamp",
    "advert_stale_count",
}
INDEXES = {
    "idx_contacts_first_byte_rank",
    "idx_contacts_trimmed_name_rank",
    "idx_contacts_name",
    "idx_raw_packets_undecrypted_dm",
}

SCHEMA = """
CREATE TABLE contacts (
    public_key TEXT PRIMARY KEY, name TEXT, favorite INTEGER DEFAULT 0,
    last_contacted INTEGER, last_seen INTEGER
);
CREATE TABLE advert_events (
    id INTEGER PRIMARY KEY, transmission_id INTEGER, public_key TEXT,
    first_seen INTEGER, sender_timestamp INTEGER
);
CREATE TABLE app_settings (id INTEGER PRIMARY KEY CHECK (id = 1));
CREATE TABLE raw_packets (
    id INTEGER PRIMARY KEY, timestamp INTEGER, data BLOB, message_id INTEGER, payload_type TEXT
);
"""


class TestMigration198:
    @pytest.mark.asyncio
    async def test_adds_columns_settings_and_indexes(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.executescript(SCHEMA)
            await conn.execute("INSERT INTO contacts (public_key, name) VALUES ('aa', 'Alpha')")
            await conn.execute("INSERT INTO contacts (public_key, name) VALUES ('bb', 'Bravo')")
            await conn.execute("INSERT INTO contacts (public_key, name) VALUES ('cc', 'Charlie')")
            # Two adverts of 'aa': the one heard last carries the clock that is kept.
            await conn.execute(
                "INSERT INTO advert_events (transmission_id, public_key, first_seen, "
                "sender_timestamp) VALUES (1, 'aa', 1000, 900), (2, 'aa', 2000, 700)"
            )
            # 'cc' last advertised with a time ten days ahead of now: not carried over.
            await conn.execute(
                "INSERT INTO advert_events (transmission_id, public_key, first_seen, "
                "sender_timestamp) VALUES (3, 'cc', 3000, ?)",
                (int(time.time()) + 10 * 86400,),
            )
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await conn.commit()
            await set_version(conn, 197)

            applied = await run_migrations(conn)

            assert applied == LATEST_SCHEMA_VERSION - 197
            assert await get_version(conn) == LATEST_SCHEMA_VERSION
            async with conn.execute("SELECT * FROM contacts ORDER BY public_key") as cur:
                heard, never, ahead = await cur.fetchall()
            assert heard["advert_timestamp"] == 700
            assert never["advert_timestamp"] is None
            assert ahead["advert_timestamp"] is None
            for row in (heard, never, ahead):
                assert row["advert_stale_at"] is None
                assert row["advert_stale_timestamp"] is None
                assert row["advert_stale_count"] == 0

            async with conn.execute("SELECT * FROM app_settings") as cur:
                settings = await cur.fetchone()
            assert settings["advert_new_contacts_per_hour"] == 500
            assert settings["contact_cleanup_enabled"] == 0

            async with conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'") as cur:
                assert {row[0] for row in await cur.fetchall()} >= INDEXES
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_is_idempotent_and_tolerates_missing_tables(self):
        from app.migrations._198_ingest_limits import migrate

        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)  # no tables at all: no-op

            await conn.execute("CREATE TABLE contacts (public_key TEXT PRIMARY KEY)")
            await migrate(conn)
            await conn.execute("UPDATE contacts SET advert_timestamp = 5")
            await migrate(conn)

            cursor = await conn.execute("PRAGMA table_info(contacts)")
            assert {row[1] for row in await cursor.fetchall()} >= CONTACT_COLUMNS
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_second_run_keeps_a_cleared_clock(self):
        """A clock the user cleared is not filled in again by a repeated run."""
        from app.migrations._198_ingest_limits import migrate

        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.executescript(SCHEMA)
            await conn.execute("INSERT INTO contacts (public_key) VALUES ('aa')")
            await conn.execute(
                "INSERT INTO advert_events (transmission_id, public_key, first_seen, "
                "sender_timestamp) VALUES (1, 'aa', 1000, 900)"
            )
            await migrate(conn)
            await conn.execute("UPDATE contacts SET advert_timestamp = NULL")
            await migrate(conn)
            async with conn.execute("SELECT advert_timestamp FROM contacts") as cur:
                row = await cur.fetchone()
            assert row["advert_timestamp"] is None
        finally:
            await conn.close()
