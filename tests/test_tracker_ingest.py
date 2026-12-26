"""Tracker ingest: TAK-MESHCORE datagrams / channel text and SAR fast GPS."""

import pytest

from app.decoder import DecryptedGroupData
from app.repository import AppSettingsRepository, ChannelRepository, ContactRepository
from app.repository.trackers import TrackerRepository
from app.services import trackers
from app.services.atak_reassembly import AtakReassembler
from app.services.messages import create_message_from_decrypted
from tests.atak_fixtures import (
    ax25_frame,
    chat_value,
    cot_gz,
    envelopes,
    gps_value,
    sar_fast_gps,
    tlv,
)

CHAN = "A3741E6A529CCF31D04B89FE1763B82D"


@pytest.fixture
def broadcasts(monkeypatch):
    seen: list[tuple[str, dict]] = []

    def fake(event_type: str, data: dict, **_kwargs) -> None:
        seen.append((event_type, data))

    monkeypatch.setattr(trackers, "broadcast_event", fake)
    import app.services.messages as messages_module

    monkeypatch.setattr(messages_module, "broadcast_event", fake, raising=False)
    monkeypatch.setattr(trackers, "atak_reassembler", AtakReassembler())
    trackers.tracker_counters.clear()
    return seen


@pytest.fixture
async def channel(test_db):
    await ChannelRepository.upsert(key=CHAN, name="ATAK_DATA")
    return CHAN


def _ctx(packet_id: int | None = 1, received_at: int = 1_700_000_000) -> trackers.DatagramContext:
    return trackers.DatagramContext(
        packet_id=packet_id,
        channel_key=CHAN,
        channel_name="ATAK_DATA",
        received_at=received_at,
        path=None,
        path_len=2,
        rssi=-90,
        snr=5.0,
        packet_hash=None,
        transport_code=None,
        region=None,
    )


def _datagram(payload: bytes, data_type: int = 0xFF01) -> DecryptedGroupData:
    return DecryptedGroupData(data_type=data_type, data=payload, channel_hash="aa")


async def _send(frame: bytes, msg_id: str = "1") -> bool:
    handled = [
        await trackers.handle_tracker_datagram(_datagram(part), _ctx())
        for part in envelopes(frame, msg_id=msg_id)
    ]
    return all(handled)


async def _count(test_db, table: str) -> int:
    async with test_db.readonly() as conn:
        async with conn.execute(f"SELECT COUNT(*) AS n FROM {table}") as cursor:
            row = await cursor.fetchone()
    return row["n"]


async def _chan_texts(test_db) -> list[str]:
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT text FROM messages WHERE type = 'CHAN'") as cursor:
            rows = await cursor.fetchall()
    return [r["text"] for r in rows]


@pytest.mark.asyncio
async def test_gps_datagram_stores_position(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx()) is True

    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert len(rows) == 1
    assert rows[0].source == "atak"
    assert rows[0].identity == "JESTER_25"
    assert rows[0].cot_uid == "ANDROID-JESTER_25"
    assert rows[0].team == "Cyan"
    assert rows[0].channel_key == CHAN
    assert rows[0].path_len == 2
    assert [t for t, _ in broadcasts] == ["tracker"]
    assert broadcasts[0][1]["kind"] == "position"
    assert await _chan_texts(test_db) == []


@pytest.mark.asyncio
async def test_chat_datagram_creates_channel_message(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x02, chat_value("hello"))))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx()) is True
    assert await _chan_texts(test_db) == ["JSTR25: hello"]


@pytest.mark.asyncio
async def test_chat_repeat_single_row(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x02, chat_value("hello"))))
    await trackers.handle_tracker_datagram(_datagram(payload), _ctx(received_at=100))
    await trackers.handle_tracker_datagram(_datagram(payload), _ctx(received_at=103))
    assert await _chan_texts(test_db) == ["JSTR25: hello"]


@pytest.mark.asyncio
async def test_multi_chunk_cot_marker_upserts_object(test_db, channel, broadcasts):
    frame = ax25_frame("OPENRL", "JSTR25", tlv(0x01, cot_gz(remarks="x" * 40)))
    parts = envelopes(frame, chunk=40)
    assert len(parts) >= 3
    for part in parts:
        assert await trackers.handle_tracker_datagram(_datagram(part), _ctx()) is True

    objects = await TrackerRepository.objects(None, None, True, 0)
    assert [(o.uid, o.cot_type, o.callsign, o.sender) for o in objects] == [
        ("u-1", "a-h-G", "OP-1", "JSTR25")
    ]


@pytest.mark.asyncio
async def test_cot_fragments_reassembled(test_db, channel, broadcasts):
    gz = cot_gz(uid="frag-1")
    half = len(gz) // 2
    head = (7).to_bytes(2, "big") + bytes([1, 2]) + gz[:half]
    tail = (7).to_bytes(2, "big") + bytes([2, 2]) + gz[half:]
    for i, frag in enumerate((tail, head)):
        await _send(ax25_frame("OPENRL", "JSTR25", tlv(0x06, frag)), msg_id=str(i))
    assert [o.uid for o in await TrackerRepository.objects(None, None, True, 0)] == ["frag-1"]


@pytest.mark.asyncio
async def test_cot_pli_becomes_position(test_db, channel, broadcasts):
    gz = cot_gz(uid="ANDROID-JESTER_25", cot_type="a-f-G-U-C", callsign="JESTER_25")
    assert await _send(ax25_frame("OPENRL", "JSTR25", tlv(0x01, gz)))
    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert [(p.identity, p.lat) for p in rows] == [("JESTER_25", 52.1)]
    assert await _count(test_db, "tracker_objects") == 0


@pytest.mark.asyncio
async def test_cot_geochat_becomes_message(test_db, channel, broadcasts):
    gz = cot_gz(uid="GeoChat.x", cot_type="b-t-f", callsign="JESTER_25", remarks="over")
    assert await _send(ax25_frame("OPENRL", "JSTR25", tlv(0x01, gz)))
    assert await _chan_texts(test_db) == ["JESTER_25: over"]


@pytest.mark.asyncio
async def test_non_openrl_frame_ignored(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("APRS", "JSTR25", tlv(0x03, gps_value())))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx()) is False
    assert await _count(test_db, "tracker_positions") == 0


@pytest.mark.asyncio
async def test_encrypted_frame_counted(test_db, channel, broadcasts):
    assert await _send(ax25_frame("OPENRL", "JSTR25", b"\x03" + bytes(range(60))))
    assert trackers.tracker_counters[(CHAN, "encrypted")] == 1
    assert await _count(test_db, "tracker_positions") == 0
    assert broadcasts == []


@pytest.mark.asyncio
async def test_ping_counted(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x04, b"JSTR25")))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx()) is True
    assert trackers.tracker_counters[(CHAN, "ping")] == 1


@pytest.mark.asyncio
async def test_sar_fast_gps_resolves_contact(test_db, channel, broadcasts):
    key = "a1b2c3d4e5f6" + "00" * 26
    await ContactRepository.upsert({"public_key": key, "name": "Rescue 1", "type": 1})
    assert await trackers.handle_tracker_datagram(_datagram(sar_fast_gps(), 0xFFFF), _ctx())
    rows = await TrackerRepository.positions(None, None, False, "sar_fast_gps", 10)
    assert len(rows) == 1
    assert rows[0].identity == "a1b2c3d4e5f6"
    assert rows[0].display_name == "Rescue 1"
    assert rows[0].speed_mps == 10.0


@pytest.mark.asyncio
async def test_sar_repeat_single_row(test_db, channel, broadcasts):
    await trackers.handle_tracker_datagram(_datagram(sar_fast_gps(), 0xFFFF), _ctx())
    assert await trackers.handle_tracker_datagram(_datagram(sar_fast_gps(), 0xFFFF), _ctx())
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_other_data_type_falls_through(test_db, channel, broadcasts):
    assert await trackers.handle_tracker_datagram(_datagram(b"\x01\x02", 0x0100), _ctx()) is False
    assert await trackers.handle_tracker_datagram(_datagram(b"\x01\x02", 0xFFFF), _ctx()) is False


async def _store_text(text: str) -> int | None:
    return await create_message_from_decrypted(
        packet_id=1,
        channel_key=CHAN,
        sender="Alice",
        message_text=text,
        timestamp=1_700_000_000,
        received_at=1_700_000_000,
        broadcast_fn=lambda *a, **k: None,
    )


@pytest.mark.asyncio
async def test_chat_quoting_an_envelope_is_kept(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    assert await _store_text("what is this? " + payload.decode()) is not None
    assert len(await _chan_texts(test_db)) == 1
    assert await _count(test_db, "tracker_positions") == 0


@pytest.mark.asyncio
async def test_envelope_text_of_other_frame_is_not_stored(test_db, channel, broadcasts):
    parts = envelopes(ax25_frame("APRS", "JSTR25", b"x" * 80), msg_id="9")
    assert len(parts) == 2
    for part in parts:
        assert await _store_text(part.decode()) is None
    assert await _chan_texts(test_db) == []


@pytest.mark.asyncio
async def test_uvax1_channel_text_suppressed(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    msg_id = await create_message_from_decrypted(
        packet_id=1,
        channel_key=CHAN,
        sender="JSTR25",
        message_text=payload.decode(),
        timestamp=1_700_000_000,
        received_at=1_700_000_000,
        broadcast_fn=lambda *a, **k: None,
    )
    assert msg_id is None
    assert await _chan_texts(test_db) == []
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_failed_store_lets_a_repeat_through(test_db, channel, broadcasts, monkeypatch):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    real_add = TrackerRepository.add_position
    calls = {"n": 0}

    async def flaky_add(position):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("database is locked")
        return await real_add(position)

    monkeypatch.setattr(TrackerRepository, "add_position", flaky_add)
    with pytest.raises(RuntimeError):
        await trackers.handle_tracker_datagram(_datagram(payload), _ctx(packet_id=1))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx(packet_id=2))
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_gps_without_full_callsign_has_no_cot_uid(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value(full=None))))
    await trackers.handle_tracker_datagram(_datagram(payload), _ctx())
    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert [(p.identity, p.cot_uid) for p in rows] == [("JSTR25", None)]


@pytest.mark.asyncio
async def test_cot_pli_keeps_its_uid(test_db, channel, broadcasts):
    gz = cot_gz(uid="ANDROID-a1b2c3d4", cot_type="a-f-G-U-C", callsign="JESTER_25")
    assert await _send(ax25_frame("OPENRL", "JSTR25", tlv(0x01, gz)))
    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert [(p.identity, p.cot_uid) for p in rows] == [("JESTER_25", "ANDROID-a1b2c3d4")]


@pytest.mark.asyncio
async def test_envelope_after_an_unsplit_sender_name(test_db, channel, broadcasts):
    # The decoder leaves names with "[", "]" or ":" in the text: "[PD] Jester: UVAX1|...".
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    msg_id = await create_message_from_decrypted(
        packet_id=1,
        channel_key=CHAN,
        sender=None,
        message_text="[PD] Jester: " + payload.decode(),
        timestamp=1_700_000_000,
        received_at=1_700_000_000,
        broadcast_fn=lambda *a, **k: None,
    )
    assert msg_id is None
    assert await _chan_texts(test_db) == []
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_long_sentence_quoting_an_envelope_stays_chat(test_db, channel, broadcasts):
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    text = "can someone tell me what this odd plugin line means: " + payload.decode()
    assert await _store_text(text) is not None
    assert await _count(test_db, "tracker_positions") == 0


@pytest.mark.asyncio
async def test_failed_sar_store_lets_a_repeat_through(test_db, channel, broadcasts, monkeypatch):
    real_add = TrackerRepository.add_position
    calls = {"n": 0}

    async def flaky_add(position):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("database is locked")
        return await real_add(position)

    monkeypatch.setattr(TrackerRepository, "add_position", flaky_add)
    with pytest.raises(RuntimeError):
        await trackers.handle_tracker_datagram(_datagram(sar_fast_gps(), 0xFFFF), _ctx(packet_id=1))
    assert await trackers.handle_tracker_datagram(
        _datagram(sar_fast_gps(), 0xFFFF), _ctx(packet_id=2)
    )
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_broadcast_failure_does_not_forget_a_stored_frame(test_db, channel, monkeypatch):
    def broken(*_a, **_k):
        raise RuntimeError("no event loop")

    monkeypatch.setattr(trackers, "broadcast_event", broken)
    monkeypatch.setattr(trackers, "atak_reassembler", AtakReassembler())
    (payload,) = envelopes(ax25_frame("OPENRL", "JSTR25", tlv(0x03, gps_value())))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx(packet_id=1))
    assert await trackers.handle_tracker_datagram(_datagram(payload), _ctx(packet_id=2))
    assert await _count(test_db, "tracker_positions") == 1


@pytest.mark.asyncio
async def test_meshcoreng_tracker_datagram_stores_position(test_db, channel, broadcasts):
    """MeshCoreNG tracker builds send MCL1 as GRP_DATA data_type 0x0200."""
    from tests.test_meshcoreng import mcl1

    datagram = _datagram(mcl1(b"NG"), data_type=0x0200)
    assert await trackers.handle_tracker_datagram(datagram, _ctx()) is True
    # A flood repeat of the same report adds no second fix.
    assert await trackers.handle_tracker_datagram(datagram, _ctx(packet_id=2)) is True

    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert len(rows) == 1
    p = rows[0]
    assert p.source == "meshcoreng"
    assert p.identity == "1a2b3c4d"
    assert p.display_name == "NG"
    assert (p.lat, p.lon) == (52.37, 4.89)
    assert p.alt_m == 12
    assert p.speed_mps == 1.5
    assert p.course_deg == 90.0
    assert p.channel_key == CHAN
    assert [t for t, _ in broadcasts] == ["tracker"]


@pytest.mark.asyncio
async def test_meshcoreng_location_packet_stores_position(
    test_db, broadcasts, captured_broadcasts, keyless_on
):
    """Plaintext 0x0D Location packets need no channel key; stored once that is switched on."""
    from unittest.mock import patch

    from app.packet_processor import process_raw_packet
    from tests.test_meshcoreng import mcl1

    _, mock_broadcast = captured_broadcasts
    packet = bytes([0x35, 0x01, 0xAA]) + mcl1(b"")
    with patch("app.packet_processor.broadcast_event", mock_broadcast):
        result = await process_raw_packet(packet, timestamp=1_700_000_000, rssi=-70, snr=4.0)

    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert len(rows) == 1
    assert rows[0].source == "meshcoreng"
    assert rows[0].identity == "1a2b3c4d"
    assert rows[0].display_name == "1a2b3c4d"
    assert rows[0].channel_key is None
    assert rows[0].packet_id == result["packet_id"]
    assert rows[0].path_len == 1


@pytest.fixture
async def keyless_on(test_db):
    await AppSettingsRepository.update(keyless_tracker_reports=True)
    trackers.keyless_limiter.reset()


async def _location_packet(payload: bytes, *, ts: int = 1_700_000_000) -> dict:
    from app.packet_processor import process_raw_packet

    return await process_raw_packet(bytes([0x35, 0x00]) + payload, timestamp=ts)


@pytest.mark.asyncio
async def test_keyless_location_packet_is_not_stored_by_default(test_db, broadcasts):
    from tests.test_meshcoreng import mcl1

    result = await _location_packet(mcl1(b"Tracker"))

    assert result["payload_type"] == "MESHCORENG"  # still named in the packet feed
    assert await _count(test_db, "tracker_positions") == 0
    assert [t for t, _ in broadcasts] == []


@pytest.mark.asyncio
async def test_keyless_report_never_takes_a_contact_name(test_db, broadcasts, keyless_on):
    from tests.test_meshcoreng import mcl1

    await ContactRepository.upsert(
        {"public_key": "1a2b3c4d" + "00" * 28, "name": "Alice", "type": 1}
    )
    await _location_packet(mcl1(b""))

    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert [r.display_name for r in rows] == ["1a2b3c4d"]


@pytest.mark.asyncio
async def test_channel_report_still_takes_the_contact_name(test_db, channel, broadcasts):
    from tests.test_meshcoreng import mcl1

    await ContactRepository.upsert(
        {"public_key": "1a2b3c4d" + "00" * 28, "name": "Alice", "type": 1}
    )
    await trackers.handle_tracker_datagram(_datagram(mcl1(b""), data_type=0x0200), _ctx())

    rows = await TrackerRepository.positions(None, None, False, None, 10)
    assert [r.display_name for r in rows] == ["Alice"]


@pytest.mark.asyncio
async def test_keyless_position_off_the_globe_is_not_stored(test_db, broadcasts, keyless_on):
    from tests.test_meshcoreng import mcl1

    await _location_packet(mcl1(b"Tracker", lat_e6=2_000_000_000))

    assert await _count(test_db, "tracker_positions") == 0


@pytest.mark.asyncio
async def test_keyless_new_trackers_are_limited_per_hour(test_db, broadcasts, keyless_on):
    from tests.test_meshcoreng import mcl1

    limit = trackers.KEYLESS_TRACKERS_PER_HOUR
    for n in range(limit + 5):
        await _location_packet(mcl1(b"T", node_id=f"{n:08x}"), ts=1_700_000_000 + n)

    rows = await TrackerRepository.positions(None, None, True, None, 1000)
    assert len(rows) == limit


@pytest.mark.asyncio
async def test_keyless_fixes_of_one_tracker_are_spaced(test_db, broadcasts, keyless_on):
    from tests.test_meshcoreng import mcl1

    gap = trackers.KEYLESS_MIN_INTERVAL_SECONDS
    for n, ts in enumerate((0, 1, gap - 1, gap, gap + 1)):
        # A new speed makes every report a new packet.
        payload = bytearray(mcl1(b"T"))
        payload[21] = n
        await _location_packet(bytes(payload), ts=1_700_000_000 + ts)

    assert await _count(test_db, "tracker_positions") == 2


@pytest.mark.asyncio
async def test_keyless_switch_is_off_until_saved_and_can_be_switched_back(test_db, broadcasts):
    from app.routers.settings import AppSettingsUpdate, update_settings
    from tests.test_meshcoreng import mcl1

    trackers.keyless_limiter.reset()
    assert (await AppSettingsRepository.get()).keyless_tracker_reports is False

    result = await update_settings(AppSettingsUpdate(keyless_tracker_reports=True))
    assert result.keyless_tracker_reports is True
    await _location_packet(mcl1(b"On"))
    assert await _count(test_db, "tracker_positions") == 1

    await update_settings(AppSettingsUpdate(keyless_tracker_reports=False))
    await _location_packet(mcl1(b"Off", node_id="0a0b0c0d"), ts=1_700_000_100)
    assert await _count(test_db, "tracker_positions") == 1
