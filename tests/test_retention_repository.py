"""RetentionRepository: age prune, per-node caps, advert-path trim, message prune, stats."""

import time

import pytest

from app.models import CONTACT_TYPE_REPEATER, TrackerObject, TrackerPosition
from app.repository import ContactRepository, MessageRepository
from app.repository.advert_events import AdvertEventRepository
from app.repository.airtime_history import AirtimeHistoryRepository
from app.repository.battery_history import BatteryHistoryRepository
from app.repository.companion_filter import CompanionFilterHistoryRepository
from app.repository.contact_snmp import SnmpHistoryRepository
from app.repository.contact_telemetry import ContactTelemetryRepository
from app.repository.contacts import ContactAdvertPathRepository, ContactLocationHistoryRepository
from app.repository.device_config_history import DeviceConfigHistoryRepository
from app.repository.link_signal import LinkSignalRepository
from app.repository.noise_floor import NoiseFloorRepository
from app.repository.packet_receptions import PacketReceptionRepository
from app.repository.raw_packets import RawPacketRepository
from app.repository.repeater_telemetry import RepeaterTelemetryRepository
from app.repository.retention import AGE_TABLES, RetentionRepository
from app.repository.rx_bad_frames import RxBadFrameRepository
from app.repository.trackers import TrackerRepository

KEY_A = "aa" * 32
KEY_B = "bb" * 32
DAY = 86400


async def _contact(key: str) -> None:
    await ContactRepository.upsert(
        {"public_key": key, "name": key[:4], "type": CONTACT_TYPE_REPEATER}
    )


async def _count(conn_db, table: str) -> int:
    async with conn_db.readonly() as conn:
        async with conn.execute(f"SELECT COUNT(*) AS n FROM {table}") as cursor:
            row = await cursor.fetchone()
    return row["n"]


@pytest.mark.asyncio
async def test_prune_older_than_each_age_table(test_db):
    now = int(time.time())
    old, new = now - 40 * DAY, now - DAY
    await _contact(KEY_A)

    await RawPacketRepository.create(b"\x01old", old)
    await RawPacketRepository.create(b"\x02new", new)
    await AdvertEventRepository.record(
        transmission_id=1, public_key=KEY_A, timestamp=old, path_len=0, path_hex=""
    )
    await AdvertEventRepository.record(
        transmission_id=2, public_key=KEY_A, timestamp=new, path_len=0, path_hex=""
    )
    for ts in (old, new):
        await RepeaterTelemetryRepository.record(KEY_A, ts, {"v": ts})
        await ContactTelemetryRepository.record(KEY_A, ts, {"v": ts})
        await LinkSignalRepository.record_traffic_sample(
            observer_pubkey="self", subject_pubkey=KEY_A, snr=5.0, rssi=-80, observed_at=ts
        )
        await NoiseFloorRepository.insert(ts, -110)
        await BatteryHistoryRepository.insert(ts, 4100)
        await AirtimeHistoryRepository.insert(ts, 10, 20)
        await CompanionFilterHistoryRepository.insert(ts, {"path": 1})
        async with test_db.tx() as conn:
            await conn.execute(
                "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, "
                "hop_width, confidence) VALUES (?, ?, 'a', 'b', 1, 'unique')",
                (ts, ts),
            )
        await PacketReceptionRepository.insert(
            raw_packet_id=None,
            payload_hash=b"" * 32,
            observed_at=ts,
            snr=None,
            rssi=None,
            payload_type="GROUP_TEXT",
            route_type="Flood",
            hop_count=1,
            hash_size=1,
            last_hop_hex="aa",
            path_hex="aa",
        )
        async with test_db.tx() as conn:
            await conn.execute(
                "INSERT INTO relay_reception_hourly (hour_ts, relay_hex, receptions, packets, "
                "first_arrivals, unique_packets, last_seen) VALUES (?, 'aa', 1, 1, 1, 1, ?)",
                (ts, ts),
            )
        await DeviceConfigHistoryRepository.record(KEY_A, "node_info", ts, {"v": ts})
        await SnmpHistoryRepository.record(KEY_A, ts, {"v": ts})
        await ContactLocationHistoryRepository.record_location(KEY_A, 52.0 + ts % 7, 4.3, ts)
        await TrackerRepository.add_position(
            TrackerPosition(source="atak", identity="OP", lat=52.0, lon=5.0, received_at=ts)
        )
        await TrackerRepository.upsert_object(
            TrackerObject(uid=f"u-{ts}", cot_type="a-h-G", lat=52.0, lon=5.0, received_at=ts)
        )
        await RxBadFrameRepository.create(ts, 1, b"bad", -90, -2.5)
        async with test_db.tx() as conn:
            await conn.execute(
                "INSERT INTO wardrive_obs (user_id, radio_key, rx_at, rx_ts, hash, raw, lat, lon, "
                "uploaded_at) VALUES (1, ?, ?, ?, 'h', 'r', 0, 0, ?)",
                (KEY_A, str(ts), ts, ts),
            )
            await conn.execute(
                "INSERT INTO wardrive_tracks (user_id, radio_key, t0, t1, t0_ts, lat, lon, "
                "rx_count, listening, uploaded_at) VALUES (1, ?, ?, ?, ?, 0, 0, 0, 1, ?)",
                (KEY_A, str(ts), str(ts), ts, ts),
            )

    cutoff = now - 30 * DAY
    for key in AGE_TABLES:
        if key == "messages":
            continue
        assert await RetentionRepository.prune_older_than(key, cutoff) == 1, key
        table = AGE_TABLES[key][0]
        assert await _count(test_db, table) == 1, key


@pytest.mark.asyncio
async def test_prune_older_than_rejects_unknown_and_messages(test_db):
    with pytest.raises(ValueError):
        await RetentionRepository.prune_older_than("contacts; DROP TABLE x", 0)
    with pytest.raises(ValueError):
        await RetentionRepository.prune_older_than("messages", 0)


@pytest.mark.asyncio
async def test_cap_rows_per_node_keeps_newest_per_node(test_db):
    await _contact(KEY_A)
    await _contact(KEY_B)
    for i in range(5):
        await RepeaterTelemetryRepository.record(KEY_A, 1000 + i, {"i": i})
    for i in range(2):
        await RepeaterTelemetryRepository.record(KEY_B, 1000 + i, {"i": i})

    deleted = await RetentionRepository.cap_rows_per_node("repeater_telemetry_history", 3)

    assert deleted == 2
    history_a = await RepeaterTelemetryRepository.get_history(KEY_A, 0)
    assert [row["timestamp"] for row in history_a] == [1002, 1003, 1004]
    assert len(await RepeaterTelemetryRepository.get_history(KEY_B, 0)) == 2


@pytest.mark.asyncio
async def test_cap_rows_per_node_rejects_other_tables(test_db):
    with pytest.raises(ValueError):
        await RetentionRepository.cap_rows_per_node("messages", 1)


@pytest.mark.asyncio
async def test_trim_advert_paths_keeps_most_recent_per_contact(test_db):
    await _contact(KEY_A)
    await _contact(KEY_B)
    for i, path in enumerate(("aa", "bb", "cc", "dd")):
        await ContactAdvertPathRepository.record_observation(KEY_A, path, 1000 + i)
    await ContactAdvertPathRepository.record_observation(KEY_B, "ee", 1000)

    deleted = await RetentionRepository.trim_advert_paths(2)

    assert deleted == 2
    paths_a = await ContactAdvertPathRepository.get_recent_for_contact(KEY_A, limit=10)
    assert sorted(p.path for p in paths_a) == ["cc", "dd"]
    assert len(await ContactAdvertPathRepository.get_recent_for_contact(KEY_B, limit=10)) == 1


@pytest.mark.asyncio
async def test_prune_messages_removes_linked_raw_packets_only(test_db):
    now = int(time.time())
    old, new = now - 40 * DAY, now - DAY
    old_msg = await MessageRepository.create(
        msg_type="CHAN", text="old message", received_at=old, conversation_key="K1"
    )
    new_msg = await MessageRepository.create(
        msg_type="CHAN", text="new message", received_at=new, conversation_key="K1"
    )
    linked_old, _ = await RawPacketRepository.create(b"\x10linked-old", old)
    linked_new, _ = await RawPacketRepository.create(b"\x11linked-new", new)
    unlinked_old, _ = await RawPacketRepository.create(b"\x12unlinked-old", old)
    await RawPacketRepository.mark_decrypted(linked_old, old_msg)
    await RawPacketRepository.mark_decrypted(linked_new, new_msg)

    assert await RetentionRepository.count_messages_older_than(now - 30 * DAY) == 1
    messages_deleted, raw_deleted = await RetentionRepository.prune_messages_older_than(
        now - 30 * DAY
    )

    assert (messages_deleted, raw_deleted) == (1, 1)
    assert await RawPacketRepository.get_by_id(linked_old) is None
    assert await RawPacketRepository.get_by_id(linked_new) is not None
    assert await RawPacketRepository.get_by_id(unlinked_old) is not None
    assert await _count(test_db, "messages") == 1


def test_lan_observer_tables_are_not_pruned_here():
    """``app/lan_observer`` prunes its own: nothing else may touch those tables."""
    assert [table for table, _ in AGE_TABLES.values() if table.startswith("lan_")] == []


@pytest.mark.asyncio
async def test_stats_covers_every_class(test_db):
    await NoiseFloorRepository.insert(1234, -110)
    await NoiseFloorRepository.insert(2345, -111)

    stats = await RetentionRepository.stats()

    assert set(stats) == set(AGE_TABLES) | {"advert_paths"}
    assert stats["noise_floor"] == {"rows": 2, "oldest_ts": 1234}
    assert stats["messages"] == {"rows": 0, "oldest_ts": None}


@pytest.mark.asyncio
async def test_incremental_vacuum_runs(test_db):
    await RetentionRepository.incremental_vacuum()


async def _snmp_rows(conn_db, timestamps: list[int]) -> None:
    async with conn_db.tx() as conn:
        await conn.execute(
            "INSERT INTO contacts (public_key, name, type) VALUES (?, 'A', ?)",
            (KEY_A, CONTACT_TYPE_REPEATER),
        )
        for ts in timestamps:
            await conn.execute(
                "INSERT INTO snmp_history (public_key, timestamp, data) VALUES (?, ?, '{}')",
                (KEY_A, ts),
            )


@pytest.mark.asyncio
async def test_prune_older_than_finds_rows_on_reader_and_deletes_in_batches(tmp_path, monkeypatch):
    """The scan for old rows runs on a reader, never under the write lock.

    snmp_history has no timestamp index, so ``DELETE ... WHERE timestamp < ?``
    scans the whole table; on the live database that held the write lock for
    about 10 s after every restart. The writer only runs short rowid deletes.
    """
    from app.database import Database
    from app.repository import retention

    file_db = Database(str(tmp_path / "retention.db"))
    await file_db.connect()
    try:
        monkeypatch.setattr(retention, "db", file_db)
        monkeypatch.setattr(retention, "PRUNE_BATCH_ROWS", 2)
        now = int(time.time())
        await _snmp_rows(file_db, [now - 40 * DAY - i for i in range(5)] + [now])

        writer_sql: list[str] = []
        await file_db.conn.set_trace_callback(writer_sql.append)
        deleted = await RetentionRepository.prune_older_than("snmp", now - 30 * DAY)
        await file_db.conn.set_trace_callback(None)

        assert deleted == 5
        assert await _count(file_db, "snmp_history") == 1
        deletes = [s for s in writer_sql if s.lstrip().upper().startswith("DELETE")]
        assert len(deletes) == 3
        assert all("rowid IN" in s for s in deletes)
        assert not any(s.lstrip().upper().startswith("SELECT") for s in writer_sql)
    finally:
        await file_db.disconnect()


@pytest.mark.asyncio
async def test_prune_older_than_keeps_row_that_became_new_after_the_scan(test_db, monkeypatch):
    """Each batch re-checks the age, so a row updated after the scan stays."""
    from app.repository import retention

    now = int(time.time())
    await _snmp_rows(test_db, [now - 40 * DAY - i for i in range(3)])
    original = retention._rowids_older_than

    async def scan_then_refresh(table: str, column: str, cutoff_ts: int) -> list[int]:
        rowids = await original(table, column, cutoff_ts)
        async with test_db.tx() as conn:
            await conn.execute(
                "UPDATE snmp_history SET timestamp = ? WHERE rowid = ?", (now, rowids[0])
            )
        return rowids

    monkeypatch.setattr(retention, "_rowids_older_than", scan_then_refresh)

    assert await RetentionRepository.prune_older_than("snmp", now - 30 * DAY) == 2
    assert await _count(test_db, "snmp_history") == 1


@pytest.mark.asyncio
async def test_incremental_vacuum_frees_every_page_in_steps(tmp_path, monkeypatch):
    """Free pages go back in small write transactions until the free list is empty."""
    from app.database import Database
    from app.repository import retention

    file_db = Database(str(tmp_path / "vacuum.db"))
    await file_db.connect()
    try:
        monkeypatch.setattr(retention, "db", file_db)
        monkeypatch.setattr(retention, "VACUUM_STEP_PAGES", 2)
        async with file_db.tx() as conn:
            await conn.execute("CREATE TABLE filler (id INTEGER PRIMARY KEY, data BLOB)")
            for _ in range(20):
                await conn.execute("INSERT INTO filler (data) VALUES (zeroblob(4000))")
        async with file_db.tx() as conn:
            await conn.execute("DELETE FROM filler")

        writer_sql: list[str] = []
        await file_db.conn.set_trace_callback(writer_sql.append)
        await RetentionRepository.incremental_vacuum()
        await file_db.conn.set_trace_callback(None)

        steps = [s for s in writer_sql if "incremental_vacuum" in s]
        assert len(steps) > 1
        assert all("incremental_vacuum(2)" in s for s in steps)
        async with file_db.readonly() as conn:
            async with conn.execute("PRAGMA freelist_count") as cursor:
                assert (await cursor.fetchone())[0] == 0
    finally:
        await file_db.disconnect()
