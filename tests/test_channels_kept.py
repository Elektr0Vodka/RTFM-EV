"""Option A: the channels stay on the radio while RTFM-EV is connected."""

import asyncio
import contextlib
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from app.models import ChannelSet, ChannelSetEntry
from app.radio import radio_manager
from app.radio_sync import (
    _store_pending_channel_message,
    audit_channel_send_cache,
    sync_and_offload_channels,
)
from app.repository import AppSettingsRepository, ChannelRepository, MessageRepository
from app.repository.radio_channels import RadioChannelRepository
from app.services import channel_keep, channel_put_back
from app.services import queued_channel_ingest as queue
from app.services.message_send import send_channel_message_with_effective_scope
from tests.fake_channel_radio import FakeChannelRadio, HeldLink, LateRadio, key_of

FAMILY = ("Family", key_of("own key of Family"))
WORK = ("Work", key_of("own key of Work"))
CLUB = ("#club", key_of("#club"))
KEPT = {0: FAMILY, 1: WORK, 2: CLUB}
RADIO = "aa" * 32
LINKS = {"usb": "Serial: x", "ble": "BLE: x", "tcp": "TCP: x:1"}


def chan(name):
    return name, key_of(name)


@pytest.fixture(autouse=True)
def _manager(monkeypatch):
    def reset():
        radio_manager.forget_kept_slots()
        radio_manager.reset_channel_send_cache()
        radio_manager.clear_pending_message_channel_slots()
        radio_manager._operation_lock = None
        channel_put_back.forget_connection()

    reset()
    monkeypatch.setattr(radio_manager, "max_channels", 8)
    monkeypatch.setattr(radio_manager, "_connection_info", LINKS["usb"])
    monkeypatch.setattr(radio_manager, "_meshcore", None)
    monkeypatch.setattr(radio_manager, "_connection_desired", True)
    yield
    reset()


@pytest.fixture(params=list(LINKS))
def link(request, monkeypatch):
    monkeypatch.setattr(radio_manager, "_connection_info", LINKS[request.param])
    return request.param


@pytest.fixture
async def kept(test_db):
    await AppSettingsRepository.update(channels_kept=True)


async def _connect(radio):
    radio.is_connected = True
    radio_manager._meshcore = radio
    radio_manager.max_channels = len(radio.slots)
    radio_manager._reset_connected_runtime_state()
    radio_manager.max_channels = len(radio.slots)
    result = await sync_and_offload_channels(radio)
    radio_manager.clear_pending_message_channel_slots()  # as the connect setup does
    radio.log.clear()
    return result


async def _send(radio, channel):
    name, key = channel
    if await ChannelRepository.get_by_key(key) is None:
        await ChannelRepository.upsert(key=key, name=name)
    await send_channel_message_with_effective_scope(
        mc=radio,
        channel=SimpleNamespace(name=name, flood_scope_override=None, path_hash_mode_override=None),
        channel_key=key,
        key_bytes=bytes.fromhex(key),
        text="x",
        timestamp_bytes=bytes(4),
        action_label="test",
        radio_manager=radio_manager,
        temp_radio_slot=0,
        error_broadcast_fn=MagicMock(),
    )


async def _name(channel):
    row = await ChannelRepository.get_by_key(channel[1])
    return row.name if row else None


async def _messages():
    return await MessageRepository.get_all(msg_type="CHAN")


# -- connecting --


async def test_off_by_default_and_saved_through_the_api(test_db):
    from app.routers.settings import AppSettingsUpdate, update_settings

    assert (await AppSettingsRepository.get()).channels_kept is False
    await update_settings(AppSettingsUpdate(channels_kept=True))
    assert (await AppSettingsRepository.get()).channels_kept is True


async def test_connecting_clears_nothing_and_copies_the_channels(kept, link):
    radio = FakeChannelRadio(KEPT)
    writes = []
    radio.before = lambda what, idx: writes.append(idx) if what == "set" else None
    result = await _connect(radio)
    assert (writes, radio.held) == ([], KEPT)
    assert result == {"synced": 3, "cleared": 0}
    assert [await _name(c) for c in (FAMILY, WORK, CLUB)] == ["Family", "Work", "#club"]
    assert (await ChannelRepository.get_by_key(FAMILY[1])).on_radio is True


async def test_a_failed_copy_clears_nothing_and_sending_stays_safe(kept):
    radio = FakeChannelRadio(KEPT)
    with patch.object(ChannelRepository, "upsert", side_effect=OSError("disk full")):
        assert "error" in await _connect(radio)
    await _send(radio, chan("#new"))
    assert radio.held == {**KEPT, 3: chan("#new")}


async def test_switched_off_again_the_channels_are_cleared_at_the_next_connect(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await AppSettingsRepository.update(channels_kept=False)
    await _connect(radio)
    assert radio.held == {}
    assert (await ChannelRepository.get_by_key(FAMILY[1])).on_radio is False


async def test_without_a_sync_at_connect_sending_still_finds_the_slots(kept):
    radio = FakeChannelRadio(KEPT)
    await channel_keep.decide(radio_manager)  # MESHCORE_SKIP_POST_CONNECT_SYNC
    await _send(radio, chan("#new"))
    await _send(radio, WORK)
    assert radio.held == {**KEPT, 3: chan("#new")}
    assert radio.sent_on == [key_of("#new"), WORK[1]]


# -- sending --


async def test_sending_never_overwrites_a_kept_channel(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    for name in ("#a", "#b", "#a"):
        await _send(radio, chan(name))
    assert radio.held == {**KEPT, 3: chan("#a"), 4: chan("#b")}
    assert radio.sent_on == [key_of("#a"), key_of("#b"), key_of("#a")]


async def test_a_channel_on_the_radio_is_sent_from_its_own_slot(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, WORK)
    assert radio.log == [("get", 1), ("send", 1)]


async def test_a_new_channel_is_written_read_back_and_sent(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, chan("#a"))
    assert radio.log == [("get", 3), ("set", 3), ("get", 3), ("send", 3)]


async def test_a_hash_name_with_its_own_key_is_sent_on_that_key(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, ("#odd", key_of("not derived")))
    assert radio.sent_on == [key_of("not derived")]


async def test_another_client_replaced_the_channel_just_before_sending(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(1, "Theirs")
    await _send(radio, WORK)
    assert radio.held == {**KEPT, 1: chan("Theirs"), 3: WORK}
    assert radio.sent_on == [WORK[1]]


async def test_another_client_moved_the_channel_to_another_slot(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(1, "")
    radio.put(6, *WORK)
    await _send(radio, WORK)
    assert radio.log[-1] == ("send", 6)
    assert radio.held == {0: FAMILY, 2: CLUB, 6: WORK}


async def test_another_client_takes_the_free_slot_first(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(3, "Theirs")
    await _send(radio, chan("#a"))
    assert radio.held == {**KEPT, 3: chan("Theirs"), 4: chan("#a")}
    assert radio.sent_on == [key_of("#a")]


async def test_another_client_overwrites_our_channel_between_writing_and_sending(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    seen = []

    def meanwhile(what, idx):
        seen.append((what, idx))
        if seen == [("get", 3), ("set", 3), ("get", 3)]:
            radio.put(3, "Theirs")

    radio.before = meanwhile
    await _send(radio, chan("#a"))
    assert radio.held[3] == chan("Theirs")
    assert radio.sent_on == [key_of("#a")]


async def test_all_slots_full_gives_an_error_and_touches_nothing(kept, link):
    full = {i: chan(f"C{i}") for i in range(4)}
    radio = FakeChannelRadio(full, size=4)
    await _connect(radio)
    with pytest.raises(HTTPException) as err:
        await _send(radio, chan("#new"))
    assert err.value.status_code == 409
    assert "4 channel slots" in err.value.detail
    assert (radio.held, radio.sent_on) == (full, [])


async def test_when_full_only_what_rtfm_loaded_for_a_send_makes_room(kept, link):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK}, size=4)
    await _connect(radio)
    for name in ("#a", "#b", "#a", "#c"):
        await _send(radio, chan(name))
    assert radio.held == {0: FAMILY, 1: WORK, 2: chan("#a"), 3: chan("#c")}


async def test_what_rtfm_loaded_stays_its_own_after_a_reconnect(kept):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    await _connect(radio)
    await _send(radio, chan("#b"))
    assert radio.held == {0: FAMILY, 1: chan("#b")}


@pytest.mark.parametrize("restarted", [False, True], ids=["same run", "after a restart"])
async def test_what_a_send_loaded_before_the_option_was_on_is_rtfms(test_db, restarted):
    radio = FakeChannelRadio()
    await _connect(radio)
    await _send(radio, chan("#old"))
    if restarted:
        await channel_put_back.put_back_at_shutdown(radio_manager)
        channel_put_back.forget_connection()
    await AppSettingsRepository.update(channels_kept=True)
    await _connect(radio)
    assert await RadioChannelRepository.filled_for_sends(RADIO) == {0: key_of("#old")}


async def test_a_refused_write_leaves_what_was_there_rtfms(kept):
    radio = FakeChannelRadio({i: chan(f"u{i}") for i in range(7)})
    await _connect(radio)
    await _send(radio, chan("#a"))
    radio.refuse_writes_to = {7}
    with pytest.raises(HTTPException):
        await _send(radio, chan("#b"))
    radio.refuse_writes_to = set()
    await _send(radio, chan("#b"))
    assert radio.names[7] == "#b"


async def test_a_channel_the_user_put_back_is_no_longer_rtfms(kept):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    radio.put(1, "Theirs")
    await _connect(radio)
    radio.put(1, "#a")
    await _connect(radio)
    with pytest.raises(HTTPException):
        await _send(radio, chan("#b"))
    assert radio.held == {0: FAMILY, 1: chan("#a")}


async def test_an_unreadable_slot_or_one_without_a_name_is_not_free(kept):
    radio = FakeChannelRadio({0: FAMILY}, size=4)
    radio.slots[1] = ("", bytes.fromhex(key_of("nameless")))
    radio.unreadable.add(2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    assert radio.slots[1] == ("", bytes.fromhex(key_of("nameless")))
    assert radio.held == {0: FAMILY, 3: chan("#a")}


async def test_a_silent_radio_gives_an_error_soon(kept, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.05)
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.silent = True
    started = time.monotonic()
    with pytest.raises(HTTPException) as err:
        await _send(radio, WORK)
    assert err.value.status_code == 422
    assert time.monotonic() - started < 2
    assert radio.sent_on == []


async def test_a_refused_write_gives_an_error(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.refuse_writes_to = {3}
    with pytest.raises(HTTPException) as err:
        await _send(radio, chan("#a"))
    assert err.value.status_code == 422
    assert (radio.held, radio.sent_on) == (KEPT, [])


async def test_no_key_reaches_the_log(kept, caplog):
    caplog.set_level("DEBUG", logger="app")
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, chan("#a"))
    radio.put(1, "Theirs")
    await _send(radio, WORK)
    text = caplog.text.lower()
    for key in (FAMILY[1], WORK[1], CLUB[1], key_of("#a"), key_of("Theirs")):
        assert key.lower() not in text


# -- a radio that answers late --


async def test_a_late_answer_does_not_send_on_another_channel(kept, link, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.2)
    async with LateRadio(KEPT) as radio:
        await _connect(radio)
        radio.stalls = [("get", 1, 0.3)]
        await _send(radio, WORK)
        assert radio.sent_on == [WORK[1]]
        assert radio.held == KEPT


async def test_a_late_answer_does_not_make_a_taken_slot_look_free(kept, link, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.2)
    async with LateRadio(KEPT, size=6) as radio:
        await _connect(radio)
        radio.put(4, "Precious")
        # The empty slot 3 is given up on; its answer comes while slot 4 is being read.
        radio.stalls = [("get", 3, 0.3)]
        await _send(radio, chan("#new"))
        assert radio.held[4] == chan("Precious")
        assert radio.sent_on == [key_of("#new")]


# -- when RTFM-EV does not know what to do --


@pytest.mark.parametrize("failures", [1, 99])
async def test_unreadable_settings_clear_nothing(kept, failures):
    radio = FakeChannelRadio(KEPT)
    real = AppSettingsRepository.get
    left = [failures]

    async def locked():
        if left[0]:
            left[0] -= 1
            raise OSError("database is locked")
        return await real()

    with patch.object(AppSettingsRepository, "get", side_effect=locked):
        await _connect(radio)
    assert radio.held == KEPT
    await _send(radio, chan("#new"))
    assert radio.held == {**KEPT, 3: chan("#new")}


async def test_unreadable_settings_without_a_sync_overwrite_nothing(kept):
    radio = FakeChannelRadio(KEPT)
    with patch.object(AppSettingsRepository, "get", side_effect=OSError("database is locked")):
        await channel_keep.decide(radio_manager)
    await _send(radio, chan("#new"))
    assert radio.held == {**KEPT, 3: chan("#new")}


async def test_a_send_before_the_connect_setup_got_to_the_channels(kept, link):
    """The setup can run out of time first; the connection then stays usable."""
    radio = FakeChannelRadio(KEPT)
    radio_manager._meshcore = radio
    radio_manager._reset_connected_runtime_state()
    radio_manager.max_channels = len(radio.slots)
    await _send(radio, chan("#new"))
    assert radio.held == {**KEPT, 3: chan("#new")}


async def test_the_choice_counts_from_the_next_connect(test_db):
    """A full sync also runs while connected."""
    radio = FakeChannelRadio(KEPT)
    await AppSettingsRepository.update(channels_kept=True)
    await _connect(radio)
    await AppSettingsRepository.update(channels_kept=False)
    await sync_and_offload_channels(radio)
    assert radio.held == KEPT
    await _connect(radio)
    assert radio.held == {}


# -- a channel that makes room while a message waits to be stored --


async def _queue_then_send_on_b(radio, queued, handler, monkeypatch):
    monkeypatch.setattr(queue, "QUEUED_FRAME_GRACE_SECONDS", 0.05)
    with patch.object(queue, "broadcast_event"):
        await handler(SimpleNamespace(payload=queued))
        await _send(radio, chan("#b"))
        await asyncio.gather(*queue._pending)
    assert radio.held[1] == chan("#b")


async def test_a_message_stays_in_the_channel_it_came_in_on(kept, monkeypatch):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    queued = {"channel_idx": 1, "text": "Bob: hi", "sender_timestamp": int(time.time())}
    await _queue_then_send_on_b(radio, queued, queue.on_channel_message, monkeypatch)
    assert [m.conversation_key for m in await _messages()] == [key_of("#a")]


async def test_a_datagram_stays_in_the_channel_it_came_in_on(kept, monkeypatch):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    queued = {"channel_idx": 1, "data_type": 0x1234, "payload": "0102030405", "path_len": 0}
    await _queue_then_send_on_b(radio, queued, queue.on_channel_data, monkeypatch)
    assert [m.conversation_key for m in await _messages()] == [key_of("#a")]


async def _stored_on_a(text, ts):
    await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=key_of("#a"),
        sender_timestamp=ts,
        received_at=int(time.time()),
        sender_name="Bob",
    )


@pytest.mark.parametrize("body", ["hi", "x" * 162], ids=["short", "cut off by the frame"])
@pytest.mark.parametrize("way", ["event", "poll"])
async def test_a_copy_that_is_fetched_after_its_slot_changed(kept, body, way):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    now = int(time.time())
    await _send(radio, chan("#a"))
    await _stored_on_a(f"Bob: {body}", now)
    await _send(radio, chan("#b"))
    queued = {"channel_idx": 1, "text": f"Bob: {body}"[:165], "sender_timestamp": now}
    with patch.object(queue, "broadcast_event"), patch("app.radio_sync.broadcast_event"):
        if way == "event":
            await queue.store_channel_message(key_of("#b"), queued)
        else:
            await _store_pending_channel_message(radio, queued)
    assert [m.conversation_key for m in await _messages()] == [key_of("#a")]


async def test_a_datagram_copy_that_is_fetched_after_its_slot_changed(kept):
    from app import mcmp
    from tests.test_mco_text import _envelope

    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    await _stored_on_a("Bob: hello hello hello", None)
    await _send(radio, chan("#b"))
    blob = _envelope("Bob", mcmp.compress("hello hello hello"))
    queued = {"channel_idx": 1, "data_type": 0xFFF1, "payload": blob.hex(), "path_len": 0}
    with patch.object(queue, "broadcast_event"):
        await queue.store_channel_data(key_of("#b"), queued)
    assert [m.conversation_key for m in await _messages()] == [key_of("#a")]


# -- received messages: stored, shown and forwarded once --


async def test_queued_messages_find_their_channel_by_the_slot(kept, link):
    await _connect(FakeChannelRadio(KEPT))
    assert queue._channel_key_for_slot(1) == WORK[1]
    assert queue._channel_key_for_slot(5) == ""


@pytest.mark.parametrize("body", ["hello", "x" * 162], ids=["short", "cut off by the frame"])
async def test_a_message_heard_raw_and_queued_is_one_message(kept, body):
    from app.packet_processor import process_raw_packet
    from tests.test_packet_pipeline import TestHistoricalChannelDecryptIntegration as Packets

    await _connect(FakeChannelRadio(KEPT))
    now = int(time.time())
    packet = Packets._build_group_text_packet(bytes.fromhex(FAMILY[1]), now, "Bob", body)
    queued = {"channel_idx": 0, "text": f"Bob: {body}"[:165], "sender_timestamp": now}
    with (
        patch("app.packet_processor.broadcast_event") as raw_events,
        patch.object(queue, "broadcast_event") as queue_events,
    ):
        await process_raw_packet(packet, timestamp=now)
        await queue.store_channel_message(FAMILY[1], queued)
    assert len(await _messages()) == 1
    events = [c.args[0] for c in [*raw_events.mock_calls, *queue_events.mock_calls]]
    assert events.count("message") == 1


async def test_only_queued_it_is_stored_once(kept):
    await _connect(FakeChannelRadio(KEPT))
    queued = {"channel_idx": 0, "text": "Bob: hi", "sender_timestamp": int(time.time())}
    with patch.object(queue, "broadcast_event") as events:
        await queue.store_channel_message(FAMILY[1], queued)
        await queue.store_channel_message(FAMILY[1], queued)
    assert [m.conversation_key for m in await _messages()] == [FAMILY[1]]
    assert [c.args[0] for c in events.mock_calls].count("message") == 1


async def test_two_long_messages_of_different_people_are_two(kept):
    await _connect(FakeChannelRadio(KEPT))
    now = int(time.time())
    with patch.object(queue, "broadcast_event"):
        for who in ("Bob", "Eve"):
            text = f"{who}: {'x' * 160}"
            await queue.store_channel_message(
                FAMILY[1], {"channel_idx": 0, "text": text, "sender_timestamp": now}
            )
    assert len(await _messages()) == 2


async def test_a_datagram_without_a_time_heard_raw_and_queued_is_one(kept, captured_broadcasts):
    from app import mcmp
    from tests.test_mco_text import CHANNEL_KEY_HEX, _envelope, _receive

    _, broadcast = captured_broadcasts
    await _connect(FakeChannelRadio({**KEPT, 3: ("mco", CHANNEL_KEY_HEX)}))
    blob = _envelope("Bob", mcmp.compress("hello hello hello"))
    await _receive(broadcast, (blob, 0xFFF1), start=int(time.time()) - 3)
    queued = {"channel_idx": 3, "data_type": 0xFFF1, "payload": blob.hex(), "path_len": 0, "SNR": 1}
    with patch.object(queue, "broadcast_event"):
        await queue.store_channel_data(CHANNEL_KEY_HEX, queued)
    assert len(await _messages()) == 1


async def test_a_queued_message_of_a_slot_another_client_changed(kept):
    """It names slot 1, which holds another channel by now: read before it is stored."""
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(1, "Theirs")
    queued = {"channel_idx": 1, "text": "Bob: hi", "sender_timestamp": int(time.time())}
    with patch.object(queue, "broadcast_event"):
        await queue.store_channel_message(WORK[1], queued)
    assert [m.conversation_key for m in await _messages()] == [key_of("Theirs")]
    assert await _name(chan("Theirs")) == "Theirs"


@pytest.mark.parametrize("stored_already", [False, True])
@pytest.mark.parametrize("live", [True, False])
async def test_a_message_from_an_empty_slot_is_not_dropped_without_a_word(
    kept, caplog, monkeypatch, live, stored_already
):
    monkeypatch.setattr(queue, "QUEUED_FRAME_GRACE_SECONDS", 0.01)
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    now = int(time.time())
    if stored_already:
        await _stored_on_a("Bob: secret", now)
    queued = {"channel_idx": 5, "text": "Bob: secret", "sender_timestamp": now}
    with patch.object(queue, "broadcast_event"):
        if live:
            await queue.on_channel_message(SimpleNamespace(payload=queued))
            await asyncio.gather(*queue._pending)
        else:
            await _store_pending_channel_message(radio, queued)
    assert len(await _messages()) == stored_already
    warned = [r.getMessage() for r in caplog.records if "slot 5" in r.getMessage()]
    assert len(warned) == (not stored_already)
    assert "secret" not in caplog.text


async def test_a_message_from_a_slot_filled_since_the_last_check(kept, monkeypatch):
    monkeypatch.setattr(queue, "QUEUED_FRAME_GRACE_SECONDS", 0.01)
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(5, "Theirs")
    queued = {"channel_idx": 5, "text": "Bob: hi", "sender_timestamp": int(time.time())}
    with patch.object(queue, "broadcast_event"):
        await queue.on_channel_message(SimpleNamespace(payload=queued))
        await asyncio.gather(*queue._pending)
    assert [m.conversation_key for m in await _messages()] == [key_of("Theirs")]


# -- deleting and renaming in RTFM-EV --


async def test_a_deleted_channel_stays_on_the_radio_and_out_of_the_app(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await ChannelRepository.delete(WORK[1])
    queued = {"channel_idx": 1, "text": "Bob: hi", "sender_timestamp": int(time.time())}
    with patch.object(queue, "broadcast_event"):
        await queue.store_channel_message(WORK[1], queued)
    await _connect(radio)
    await _store_pending_channel_message(radio, queued)
    assert await _name(WORK) is None
    assert await _messages() == []
    assert radio.held == KEPT


async def test_adding_it_again_brings_it_back(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await ChannelRepository.delete(WORK[1])
    await ChannelRepository.upsert(key=WORK[1], name="Work")
    await _connect(radio)
    assert (await ChannelRepository.get_by_key(WORK[1])).on_radio is True


async def test_with_the_option_off_a_deleted_channel_comes_back_from_the_radio_as_before(test_db):
    await ChannelRepository.upsert(key=WORK[1], name="Work")
    await ChannelRepository.delete(WORK[1])
    await AppSettingsRepository.update(channels_kept=True)
    await _connect(FakeChannelRadio(KEPT))
    assert await _name(WORK) == "Work"


async def test_a_name_given_in_the_app_survives(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await ChannelRepository.upsert(key=WORK[1], name="The office")
    await _connect(radio)
    await _send(radio, ("The office", WORK[1]))
    assert await _name(WORK) == "The office"
    assert radio.held == KEPT


# -- the hourly check --


async def test_the_hourly_check_takes_over_changes_without_an_alarm(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    radio.put(1, "")
    radio.put(5, "Theirs")
    radio_manager.kept_slots.read_at = 0
    with patch("app.radio_sync.broadcast_error") as alarm:
        assert await audit_channel_send_cache(radio) is True
    alarm.assert_not_called()
    assert await _name(chan("Theirs")) == "Theirs"
    assert (await ChannelRepository.get_by_key(WORK[1])).on_radio is False
    assert radio_manager.kept_slots.held[5] == key_of("Theirs")
    radio.log.clear()
    await audit_channel_send_cache(radio)  # the poll fallback asks every 10 s
    assert radio.log == []


async def test_the_debug_report_accepts_kept_channels(kept):
    from app.routers.debug import _build_channel_audit

    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    audit = await _build_channel_audit(radio, 8)
    assert (audit.matched_slots, audit.wrong_slots) == (8, [])


# -- loadouts --


async def _apply(radio, *channels):
    from app.routers.channel_sets import apply_channel_set_to_radio

    entries = [ChannelSetEntry(key=k, name=n) for n, k in channels]
    new = ChannelSet(id="s", name="s", channels=entries, created_at=1, updated_at=1)
    await AppSettingsRepository.set_channel_sets([new])
    return [item.status for item in (await apply_channel_set_to_radio("s")).items]


async def test_a_loadout_sees_every_slot_and_leaves_the_others(kept, link):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    assert await _apply(radio, FAMILY, chan("#a")) == ["already_loaded", "loaded"]
    assert radio.held == {**KEPT, 3: chan("#a")}


async def test_a_loadout_does_not_take_a_slot_that_just_filled_up(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    reads = []

    def meanwhile(what, idx):
        reads.append(idx)
        if what == "get" and len(reads) == 9:  # after the first look at all 8 slots
            radio.put(3, "Theirs")

    radio.before = meanwhile
    assert await _apply(radio, chan("#a")) == ["loaded"]
    assert radio.held == {**KEPT, 3: chan("Theirs"), 4: chan("#a")}


async def test_a_loaded_loadout_is_not_replaced_by_a_send(kept):
    radio = FakeChannelRadio({0: FAMILY}, size=2)
    await _connect(radio)
    await _apply(radio, chan("#a"))
    with pytest.raises(HTTPException):
        await _send(radio, chan("#b"))
    assert radio.held == {0: FAMILY, 1: chan("#a")}


async def test_a_loadout_from_before_the_option_is_the_users_own(test_db):
    radio = FakeChannelRadio(size=2)
    await _connect(radio)
    await _apply(radio, chan("#a"), chan("#b"))
    await AppSettingsRepository.update(channels_kept=True, channels_put_back=True)
    await _connect(radio)
    with pytest.raises(HTTPException):
        await _send(radio, chan("#c"))
    await radio_manager.pause_connection()
    assert radio.held == {0: chan("#a"), 1: chan("#b")}


# -- together with "put channels back" --


async def test_disconnecting_with_both_on_removes_only_what_rtfm_loaded_for_sends(kept, link):
    await AppSettingsRepository.update(channels_put_back=True, channels_put_back_what="both")
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _apply(radio, chan("#loadout"))
    await AppSettingsRepository.update(channels_put_back_set="s")
    await _send(radio, chan("#a"))
    await _send(radio, WORK)
    result = await radio_manager.pause_connection()
    assert (result.restored, result.failed) == (0, [])
    assert radio.held == {**KEPT, 3: chan("#loadout")}
    assert await RadioChannelRepository.saved(RADIO) == []


async def test_disconnecting_with_only_keep_on_leaves_the_radio_as_it_is(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, chan("#a"))
    radio.log.clear()
    assert await radio_manager.pause_connection() is None
    assert radio.log == [("disconnect",)]


async def test_channels_still_waiting_from_before_go_back_after_all(test_db):
    await AppSettingsRepository.update(channels_put_back=True)
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    assert radio.held == {}  # and then RTFM-EV crashed
    await AppSettingsRepository.update(channels_kept=True)
    await _connect(radio)
    result = await radio_manager.pause_connection()
    assert (result.restored, radio.held) == (3, KEPT)


# -- second review --


async def test_a_named_channel_without_a_key_is_sent_from_its_own_slot(kept, link):
    before = {0: FAMILY, 1: ("Open", "0" * 32)}
    radio = FakeChannelRadio(before, size=6)
    await _connect(radio)
    await _send(radio, ("Open", "0" * 32))
    assert radio.names == {0: "Family", 1: "Open"} and radio.sent_on == ["0" * 32]


async def test_an_unconfirmed_write_is_not_repeated_in_every_free_slot(kept):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)

    def unreadable_once_written(what, idx):
        if what == "set":
            radio.unreadable = {idx}

    radio.before = unreadable_once_written
    with pytest.raises(HTTPException) as error:
        await _send(radio, chan("#a"))
    assert error.value.status_code == 422
    assert [entry for entry in radio.log if entry[0] in ("set", "send")] == [("set", 1)]


async def test_one_failed_settings_read_does_not_last_when_the_option_is_off(test_db):
    full = {i: chan(f"u{i}") for i in range(8)}
    radio = FakeChannelRadio(full)
    with patch.object(AppSettingsRepository, "get", side_effect=OSError("locked")):
        await _connect(radio)
    assert radio.held == full  # nothing is cleared while the choice is unknown
    await _send(radio, chan("#a"))
    assert radio.sent_on == [key_of("#a")]


async def test_a_failed_settings_read_does_not_stop_a_send_with_the_options_off(test_db):
    radio = FakeChannelRadio()
    await _connect(radio)
    with patch.object(AppSettingsRepository, "get", side_effect=OSError("locked")):
        await _send(radio, chan("#a"))
    assert radio.sent_on == [key_of("#a")]


async def test_deleting_after_switching_off_while_connected_still_hides_the_channel(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await AppSettingsRepository.update(channels_kept=False)
    await ChannelRepository.delete(WORK[1])
    radio_manager.kept_slots.read_at = 0
    await audit_channel_send_cache(radio)
    assert await ChannelRepository.get_by_key(WORK[1]) is None


async def test_a_waiting_message_of_an_unreadable_slot_is_logged(kept, caplog):
    radio = FakeChannelRadio(KEPT)
    radio.unreadable = {1}
    await _connect(radio)
    caplog.clear()
    await _store_pending_channel_message(
        radio, {"channel_idx": 1, "text": "Bob: secret text", "sender_timestamp": 1700000000}
    )
    logged = " ".join(r.getMessage() for r in caplog.records if r.levelname == "WARNING")
    assert "slot 1" in logged and "secret text" not in logged


async def test_two_waits_in_a_row_do_not_send_with_the_key_of_another_client(kept, monkeypatch):
    monkeypatch.setattr(radio_manager, "_connection_info", LINKS["tcp"])
    for name in ("COMMAND_SECONDS", "CONNECT_SECONDS"):
        monkeypatch.setattr(channel_put_back, name, 0.2)
    async with HeldLink({0: FAMILY, 1: WORK}) as radio:
        radio.commands.default_timeout = 0.6
        await _connect(radio)
        # The first read, and what comes after the read that follows it.
        radio.hold_answers({1: 0.3, 3: 0.75})
        with contextlib.suppress(HTTPException):
            await _send(radio, FAMILY)
        radio.put(0, *CLUB)
        with contextlib.suppress(HTTPException):
            await _send(radio, FAMILY)
        await asyncio.sleep(0.8)
        await _send(radio, FAMILY)
        assert set(radio.sent_on) == {FAMILY[1]}


async def test_the_debug_report_and_the_check_count_their_reads(kept):
    radio = LateRadio(KEPT)
    async with radio:
        await _connect(radio)
        radio.commands.default_timeout = 0.05
        radio.stalls = [("get", 0, 0.1)]
        await channel_put_back.get_channel(radio, 0)
        assert 0 in channel_put_back._connection.open_reads


async def test_a_channel_without_a_key_is_loaded_once(kept):
    radio = FakeChannelRadio()
    await _connect(radio)
    for _ in range(3):
        await _apply(radio, ("Open", "0" * 32))
    assert radio.names == {0: "Open"}


async def test_the_choice_to_put_back_is_made_again_at_every_connect(kept):
    radio = FakeChannelRadio(KEPT)
    await _connect(radio)
    await _send(radio, chan("#a"))
    await radio_manager.pause_connection()
    await AppSettingsRepository.update(channels_put_back=True)
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == KEPT


async def test_sending_works_again_after_many_lost_answers(kept, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.05)
    async with HeldLink(KEPT, size=4) as radio:
        await _connect(radio)
        radio.lose_answers(1000)
        for _ in range(4):
            with pytest.raises(HTTPException):
                await _send(radio, FAMILY)
        radio.lose_answers(0)
        monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 1)
        await _send(radio, FAMILY)
        assert radio.sent_on == [FAMILY[1]]


async def test_a_late_answer_never_names_the_channel_of_a_send(kept, monkeypatch):
    """Answers in order and nothing passed on by a proxy. The radio is asked four times
    without an answer; another app takes the slot; then the old answers come one by one."""
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.2)
    monkeypatch.setattr(channel_put_back, "CLOCK_GRACE_SECONDS", 0.1, raising=False)
    async with HeldLink({0: FAMILY, 1: WORK}) as radio:
        await _connect(radio)
        radio.hold_answers({1: 0.95, 3: 0.15})
        for _ in range(2):
            await channel_put_back.read_slot(radio, 1)
        with pytest.raises(HTTPException):
            await _send(radio, FAMILY)
        radio.put(0, *CLUB)
        for _ in range(3):
            with contextlib.suppress(HTTPException):
                await _send(radio, FAMILY)
        assert set(radio.sent_on) == {FAMILY[1]}
        assert radio.held[0] == CLUB


async def test_a_slow_radio_cannot_hold_a_send_for_long(kept, monkeypatch, caplog):
    """Every slot is read before a new channel is loaded, on a radio that others share."""
    monkeypatch.setattr(radio_manager, "_connection_info", LINKS["tcp"])
    monkeypatch.setattr(channel_keep, "FIND_SLOT_SECONDS", 0.3)
    async with HeldLink(KEPT, size=40) as radio:
        await _connect(radio)
        radio.hold_answers(dict.fromkeys(range(1, 100), 0.1))
        started = time.monotonic()
        with pytest.raises(HTTPException) as failure:
            await _send(radio, chan("#new"))
        assert time.monotonic() - started < 1
        assert "took too long" in failure.value.detail and "took too long" in caplog.text
        assert radio.held == KEPT and radio.sent_on == []
        # Not blocked afterwards.
        radio.hold_answers({})
        monkeypatch.setattr(channel_keep, "FIND_SLOT_SECONDS", 30)
        await _send(radio, chan("#new"))
        assert radio.sent_on == [chan("#new")[1]]


async def test_a_silent_radio_is_in_the_log(kept, monkeypatch, caplog):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.05)
    async with HeldLink(KEPT) as radio:
        await _connect(radio)
        radio.lose_answers(1000)
        with pytest.raises(HTTPException) as failure:
            await _send(radio, FAMILY)
    assert "did not answer" in caplog.text and FAMILY[1] not in caplog.text.upper()
    assert "disconnect the radio and connect it again" in failure.value.detail


@pytest.mark.parametrize("read_by", ["report", "queued message"])
async def test_a_read_before_the_choice_is_known_is_counted(kept, read_by):
    """The connect setup failed before the channels; the next send makes the choice."""
    async with HeldLink({0: FAMILY}) as radio:
        radio_manager._meshcore = radio
        radio_manager._reset_connected_runtime_state()
        radio_manager.max_channels = 8
        radio.commands.default_timeout = 0.05
        radio.hold_answers({1: 0.2})
        if read_by == "report":
            await channel_put_back.get_channel(radio, 0)
        else:
            await _store_pending_channel_message(
                radio, {"channel_idx": 0, "text": "Bob: hi", "sender_timestamp": 1, "txt_type": 0}
            )
        radio.commands.default_timeout = 1
        radio.put(0, *CLUB)
        await _send(radio, FAMILY)
        assert radio.sent_on == [FAMILY[1]] and radio.held[0] == CLUB


@pytest.mark.parametrize("seen_by", ["send", "queued message"])
async def test_known_limit_a_channel_another_app_puts_back_counts_as_ours(
    kept, monkeypatch, seen_by
):
    """In docs/troubleshooting.md. RTFM-EV loaded #a, another app replaced it and later put it
    back. Forgetting the slot when that is seen takes database work between the last look at a
    slot and the send, which must stay without any."""
    monkeypatch.setattr(radio_manager, "_connection_info", LINKS["tcp"])
    radio = FakeChannelRadio({0: WORK}, size=2)
    await _connect(radio)
    await _send(radio, chan("#a"))
    radio.put(1, *CLUB)
    if seen_by == "send":
        await _send(radio, CLUB)
    else:
        await channel_keep.channel_in_slot(1, chan("#a")[1], None)
    radio.put(1, *chan("#a"))
    await _send(radio, chan("#a"))
    await _send(radio, chan("#b"))
    assert radio.held == {0: WORK, 1: chan("#b")}
    assert radio.sent_on[-1] == chan("#b")[1]


async def test_a_slot_that_could_not_be_read_is_not_called_in_use(kept):
    radio = FakeChannelRadio({0: WORK, 1: CLUB}, size=3)
    radio.unreadable = {2}
    await _connect(radio)
    with pytest.raises(HTTPException) as failure:
        await _send(radio, chan("#a"))
    assert failure.value.status_code == 409
    assert "no usable answer about 1 of 3 channel slots" in failure.value.detail
    assert "disconnect the radio and connect it again" in failure.value.detail
