"""Tests for the Mesh Health Packet types chart: rollup, endpoint and migration _181."""

import aiosqlite
import pytest

from app.migrations._181_create_packet_type_minutes import migrate as migrate_181
from app.repository import RawPacketRepository
from app.repository.retention import RetentionRepository


def _flood(payload_type: int, path_byte: int, path: bytes, payload: bytes) -> bytes:
    return bytes([0x01 | (payload_type << 2), path_byte]) + path + payload


def _transport_flood(payload_type: int, path_byte: int, path: bytes, payload: bytes) -> bytes:
    # Route 0 = transport flood: header, four transport-code bytes, path byte.
    header = bytes([payload_type << 2]) + b"\x11\x22\x33\x44"
    return header + bytes([path_byte]) + path + payload


TWO_BYTE_NO_HOPS = 0x40  # hash mode 1, zero hops
TWO_BYTE_TWO_HOPS = 0x42  # hash mode 1, two hops of two bytes


async def _store(ts, data, payload_type, route_type, hop_count, width):
    return await RawPacketRepository.create(
        data,
        timestamp=ts,
        payload_type=payload_type,
        route_type=route_type,
        hop_count=hop_count,
        hop_byte_width=width,
    )


async def _store_sample():
    # Transport-flood text messages with 2-byte hashes, one heard with no hops
    # yet: its stored hop_byte_width is 0, the chart still reads 2 bytes.
    no_hops = _transport_flood(0x02, TWO_BYTE_NO_HOPS, b"", b"\x01\x02\x03\x04")
    await _store(1000, no_hops, "TEXT_MESSAGE", "TransportFlood", 0, 0)
    two_hops = _transport_flood(0x02, TWO_BYTE_TWO_HOPS, b"\xaa\xbb\xcc\xdd", b"\x05\x06\x07\x08")
    await _store(1010, two_hops, "TEXT_MESSAGE", "TransportFlood", 2, 2)
    # The same payload again through another path: one packet, not two.
    again = _transport_flood(0x02, TWO_BYTE_TWO_HOPS, b"\x01\x02\x03\x04", b"\x05\x06\x07\x08")
    _, is_new = await _store(1020, again, "TEXT_MESSAGE", "TransportFlood", 2, 2)
    assert is_new is False
    # A flood advert with one 1-byte hop, in the next minute.
    await _store(1070, _flood(0x04, 0x01, b"\xee", b"\x06" * 40), "ADVERT", "Flood", 1, 1)
    # A flood group text with a 3-byte hash.
    await _store(
        1075, _flood(0x05, 0x81, b"\x01\x02\x03", b"\x07" * 12), "GROUP_TEXT", "Flood", 1, 3
    )
    # Not parsed at ingest: no route, no payload type.
    await _store(1078, b"\xff\xfe\xfd", None, None, None, None)
    # Outside the window asked for below.
    await _store(5000, _flood(0x04, 0x00, b"", b"\x08" * 40), "ADVERT", "Flood", 0, 0)


def _cells(body: dict) -> dict[tuple, int]:
    return {
        (c["bucket"], c["payload_type"], c["route_type"], c["hash_size"]): c["count"]
        for c in body["cells"]
    }


EXPECTED = {
    (0, "TEXT_MESSAGE", "TransportFlood", 2): 2,
    (1, "ADVERT", "Flood", 1): 1,
    (1, "GROUP_TEXT", "Flood", 3): 1,
    (1, "UNKNOWN", "Unknown", 0): 1,
}


class TestPacketTypeTrafficEndpoint:
    @pytest.mark.asyncio
    async def test_counts_new_packets_by_type_route_and_hash_size(self, test_db, client):
        await _store_sample()

        resp = await client.get("/api/packets/type-traffic?start_ts=1000&end_ts=2000")
        assert resp.status_code == 200
        body = resp.json()

        # Starts at the minute holding start_ts; 60 s buckets, the last one short.
        assert body["start_ts"] == 960
        assert body["bucket_seconds"] == 60
        assert body["bucket_count"] == 18
        assert body["total_packets"] == 5
        assert _cells(body) == EXPECTED

    @pytest.mark.asyncio
    async def test_empty_window(self, test_db, client):
        resp = await client.get("/api/packets/type-traffic?start_ts=0&end_ts=86400")
        assert resp.status_code == 200
        body = resp.json()
        assert body["total_packets"] == 0
        assert body["cells"] == []
        assert body["bucket_seconds"] == 1800
        assert body["bucket_count"] == 48

    @pytest.mark.asyncio
    async def test_bad_windows(self, test_db, client):
        resp = await client.get("/api/packets/type-traffic?start_ts=100&end_ts=100")
        assert resp.status_code == 400
        resp = await client.get(f"/api/packets/type-traffic?start_ts=0&end_ts={32 * 86400}")
        assert resp.status_code == 400

    @pytest.mark.asyncio
    async def test_retention_prunes_old_minutes(self, test_db):
        await _store_sample()
        deleted = await RetentionRepository.prune_older_than("packet_type_minutes", 1020)
        assert deleted == 1  # the 960 minute, holding both text messages
        async with test_db.conn.execute(
            "SELECT MIN(minute_ts) AS m FROM packet_type_minutes"
        ) as cursor:
            row = await cursor.fetchone()
        assert row["m"] == 1020


class TestMigration181:
    @pytest.mark.asyncio
    async def test_fill_matches_ingest(self, test_db, client):
        """The one-time fill from raw_packets gives the same cells as ingest."""
        await _store_sample()
        conn = test_db.conn
        await conn.execute("DELETE FROM packet_type_minutes")
        await conn.commit()

        await migrate_181(conn)

        resp = await client.get("/api/packets/type-traffic?start_ts=1000&end_ts=2000")
        assert _cells(resp.json()) == EXPECTED

    @pytest.mark.asyncio
    async def test_fill_runs_once_and_skips_old_packets(self):
        async with aiosqlite.connect(":memory:") as conn:
            conn.row_factory = aiosqlite.Row
            await conn.execute(
                "CREATE TABLE raw_packets (id INTEGER PRIMARY KEY, timestamp INTEGER, "
                "data BLOB, payload_type TEXT, route_type TEXT)"
            )
            newest = 100 * 86400
            rows = [
                (newest, _flood(0x04, 0x40, b"", b"\x01"), "ADVERT", "Flood"),
                (newest - 32 * 86400, _flood(0x04, 0x00, b"", b"\x02"), "ADVERT", "Flood"),
            ]
            await conn.executemany(
                "INSERT INTO raw_packets (timestamp, data, payload_type, route_type) "
                "VALUES (?, ?, ?, ?)",
                rows,
            )
            await migrate_181(conn)
            await migrate_181(conn)  # idempotent: no second fill
            cursor = await conn.execute(
                "SELECT minute_ts, payload_type, route_type, hash_size, count "
                "FROM packet_type_minutes"
            )
            assert [tuple(r) for r in await cursor.fetchall()] == [
                (newest, "ADVERT", "Flood", 2, 1)
            ]

    @pytest.mark.asyncio
    async def test_empty_raw_packets(self):
        async with aiosqlite.connect(":memory:") as conn:
            await conn.execute(
                "CREATE TABLE raw_packets (id INTEGER PRIMARY KEY, timestamp INTEGER, "
                "data BLOB, payload_type TEXT, route_type TEXT)"
            )
            await migrate_181(conn)
            cursor = await conn.execute("SELECT COUNT(*) FROM packet_type_minutes")
            row = await cursor.fetchone()
            assert row is not None and row[0] == 0

    @pytest.mark.asyncio
    async def test_partial_schema_without_raw_packets(self):
        async with aiosqlite.connect(":memory:") as conn:
            await migrate_181(conn)
            cursor = await conn.execute("SELECT COUNT(*) FROM packet_type_minutes")
            row = await cursor.fetchone()
            assert row is not None and row[0] == 0
