"""Channel finder historical scan: sampling stored undecrypted group messages."""

import time

import pytest

from app.decoder import extract_payload
from app.services.historical_group_scan import sample_undecrypted_group_text

# Header: payload type GROUP_TEXT (0x05) << 2 | route FLOOD (0x01); then an empty path.
GROUP_TEXT_HEADER = bytes([0x15, 0x00])
ADVERT_HEADER = bytes([0x11, 0x00])


def _group_packet(channel_hash: int, serial: int) -> bytes:
    payload = bytes([channel_hash, 0xAA, 0xBB]) + serial.to_bytes(16, "big")
    return GROUP_TEXT_HEADER + payload


async def _store(
    test_db, data: bytes, timestamp: int, *, payload_type="GROUP_TEXT", message_id=None
):
    cursor = await test_db.conn.execute(
        "INSERT INTO raw_packets (timestamp, data, message_id, payload_type, payload_hash) "
        "VALUES (?, ?, ?, ?, ?)",
        (timestamp, data, message_id, payload_type, data),
    )
    await test_db.conn.commit()
    return cursor.lastrowid


async def _message(test_db) -> int:
    cursor = await test_db.conn.execute(
        "INSERT INTO messages (type, conversation_key, text, received_at, outgoing) "
        "VALUES ('CHAN', ?, 'x', ?, 0)",
        ("AB" * 16, int(time.time())),
    )
    await test_db.conn.commit()
    return int(cursor.lastrowid or 0)


def test_builder_gives_the_channel_hash_as_first_payload_byte():
    payload = extract_payload(_group_packet(0x3C, 1))
    assert payload is not None and payload[0] == 0x3C


class TestSampler:
    @pytest.mark.asyncio
    async def test_samples_per_hash_busiest_first_round_robin(self, test_db):
        now = int(time.time())
        ids = {}
        for serial in range(5):
            ids[("aa", serial)] = await _store(
                test_db, _group_packet(0xAA, serial), now - 100 + serial
            )
        for serial in range(2):
            ids[("bb", serial)] = await _store(
                test_db, _group_packet(0xBB, 100 + serial), now - 50 + serial
            )
        # Decrypted and another type: both skipped.
        await _store(test_db, _group_packet(0xCC, 7), now, message_id=await _message(test_db))
        await _store(test_db, ADVERT_HEADER + b"\x01" * 20, now, payload_type="ADVERT")

        result = await sample_undecrypted_group_text(hours=None, per_hash=2, limit=100, now=now)

        assert result.total_packets == 7
        assert [(g.channel_hash, g.packets) for g in result.groups] == [("aa", 5), ("bb", 2)]
        # Newest first per hash, one round over every hash before the next.
        assert [s.id for s in result.samples] == [
            ids[("aa", 4)],
            ids[("bb", 1)],
            ids[("aa", 3)],
            ids[("bb", 0)],
        ]
        assert result.samples[0].channel_hash == "aa"
        assert bytes.fromhex(result.samples[0].data) == _group_packet(0xAA, 4)

    @pytest.mark.asyncio
    async def test_time_range_and_limit(self, test_db):
        now = int(time.time())
        await _store(test_db, _group_packet(0x01, 1), now - 3 * 3600)
        await _store(test_db, _group_packet(0x02, 2), now - 60)
        await _store(test_db, _group_packet(0x03, 3), now - 30)

        last_hour = await sample_undecrypted_group_text(hours=1, per_hash=3, limit=100, now=now)
        assert last_hour.total_packets == 2

        capped = await sample_undecrypted_group_text(hours=None, per_hash=3, limit=1, now=now)
        assert capped.total_packets == 3
        assert len(capped.samples) == 1
        # Equal counts: the most recently heard hash goes first.
        assert capped.samples[0].channel_hash == "03"

    @pytest.mark.asyncio
    async def test_rows_without_payload_type_are_checked_by_header(self, test_db):
        now = int(time.time())
        await _store(test_db, _group_packet(0x10, 1), now, payload_type=None)
        await _store(test_db, ADVERT_HEADER + b"\x02" * 20, now, payload_type=None)
        result = await sample_undecrypted_group_text(hours=None, per_hash=3, limit=10, now=now)
        assert result.total_packets == 1


class TestRounds:
    @pytest.mark.asyncio
    async def test_rounds_walk_back_through_the_whole_history(self, test_db):
        now = int(time.time())
        ids = [await _store(test_db, _group_packet(0x42, n), now - 100 + n) for n in range(5)]
        tried: set[int] = set()
        rounds = []
        while True:
            result = await sample_undecrypted_group_text(
                hours=None, per_hash=2, limit=100, exclude_ids=tried, now=now
            )
            if not result.samples:
                break
            rounds.append([s.id for s in result.samples])
            tried.update(s.id for s in result.samples)
        # Newest first, two per round, until every stored packet was handed out once.
        assert rounds == [[ids[4], ids[3]], [ids[2], ids[1]], [ids[0]]]

    @pytest.mark.asyncio
    async def test_default_is_eight_per_hash(self, test_db):
        now = int(time.time())
        for n in range(10):
            await _store(test_db, _group_packet(0x07, n), now - n)
        from app.services.historical_group_scan import DEFAULT_PER_HASH

        result = await sample_undecrypted_group_text(
            hours=None, per_hash=DEFAULT_PER_HASH, limit=2048, now=now
        )
        assert DEFAULT_PER_HASH == 8
        assert len(result.samples) == 8
        assert result.remaining == 10


class TestRoutes:
    @pytest.mark.asyncio
    async def test_group_samples_and_check(self, test_db, client):
        now = int(time.time())
        first = await _store(test_db, _group_packet(0x20, 1), now - 10)
        second = await _store(test_db, _group_packet(0x21, 2), now - 5)

        resp = await client.post("/api/packets/undecrypted/group-samples", json={"per_hash": 1})
        assert resp.status_code == 200
        body = resp.json()
        assert body["total_packets"] == 2
        assert body["remaining"] == 2
        assert {s["id"] for s in body["samples"]} == {first, second}
        assert {g["channel_hash"]: g["sampled"] for g in body["groups"]} == {"20": 1, "21": 1}

        assert (
            await client.post("/api/packets/undecrypted/group-samples", json={"limit": 0})
        ).status_code == 422

        # A second round leaves out what the first handed out.
        resp = await client.post(
            "/api/packets/undecrypted/group-samples", json={"exclude_ids": [first]}
        )
        body = resp.json()
        assert [s["id"] for s in body["samples"]] == [second]
        assert body["total_packets"] == 2
        assert body["remaining"] == 1

        await test_db.conn.execute(
            "UPDATE raw_packets SET message_id = ? WHERE id = ?", (await _message(test_db), first)
        )
        await test_db.conn.commit()
        resp = await client.post(
            "/api/packets/undecrypted/check", json={"ids": [first, second, 999999]}
        )
        assert resp.status_code == 200
        assert resp.json() == {"undecrypted": [second]}
