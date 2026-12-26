"""Option B: the channels go back on the radio before a planned disconnect."""

import asyncio
import contextlib
import logging
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from meshcore import EventType

from app.models import ChannelSet, ChannelSetEntry
from app.radio import radio_manager
from app.radio_sync import (
    _query_radio_time,
    _store_pending_channel_message,
    sync_and_offload_channels,
)
from app.repository import AppSettingsRepository, ChannelRepository, MessageRepository
from app.repository.radio_channels import RadioChannelRepository
from app.services import channel_put_back
from app.services.channel_set_apply import apply_channel_set
from app.services.message_send import send_channel_message_with_effective_scope
from tests.fake_channel_radio import FakeChannelRadio, HeldLink, LateRadio, key_of

FAMILY = ("Family", key_of("own key of Family"))
WORK = ("Work", key_of("own key of Work"))
CLUB = ("#club", key_of("#club"))


@pytest.fixture(autouse=True)
def _manager(monkeypatch):
    def reset():
        radio_manager.reset_channel_send_cache()
        radio_manager.clear_pending_message_channel_slots()
        radio_manager._operation_lock = None
        channel_put_back.forget_connection()

    reset()
    monkeypatch.setattr(radio_manager, "max_channels", 8)
    monkeypatch.setattr(radio_manager, "_connection_info", "Serial: x")
    monkeypatch.setattr(radio_manager, "_meshcore", None)
    monkeypatch.setattr(radio_manager, "_connection_desired", True)
    yield
    reset()


@pytest.fixture
async def on(test_db):
    await AppSettingsRepository.update(channels_put_back=True)


def _over_tcp(monkeypatch):
    monkeypatch.setattr(radio_manager, "_connection_info", "TCP: x:1")


async def _connect(radio):
    radio.is_connected = True
    radio_manager._meshcore = radio
    radio_manager._reset_connected_runtime_state()
    radio_manager.max_channels = len(radio.slots)
    return await sync_and_offload_channels(radio)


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


async def _loadout(name, *channels, set_id="set1"):
    for channel_name, key in channels:
        await ChannelRepository.upsert(key=key, name=channel_name)
    sets = await AppSettingsRepository.get_channel_sets()
    entries = [ChannelSetEntry(key=k, name=n) for n, k in channels]
    new = ChannelSet(id=set_id, name=name, channels=entries, created_at=1, updated_at=1)
    await AppSettingsRepository.set_channel_sets([*sets, new])


def _reasons(result):
    return {f.name: f.reason for f in result.failed}


# -- the settings --


async def test_off_by_default_and_saved_through_the_api(test_db):
    from app.routers.settings import AppSettingsUpdate, update_settings

    before = await AppSettingsRepository.get()
    assert (before.channels_put_back, before.channels_put_back_what) == (False, "original")
    assert before.channels_put_back_set == ""
    await update_settings(
        AppSettingsUpdate(
            channels_put_back=True, channels_put_back_what="both", channels_put_back_set="abc"
        )
    )
    after = await AppSettingsRepository.get()
    assert (after.channels_put_back, after.channels_put_back_what) == (True, "both")
    assert after.channels_put_back_set == "abc"


# -- going back --


@pytest.mark.parametrize("tcp", [False, True], ids=["usb", "tcp"])
async def test_channels_return_to_their_slots_and_ours_are_removed(on, monkeypatch, tcp):
    if tcp:
        _over_tcp(monkeypatch)
    before = {0: FAMILY, 2: WORK, 5: CLUB}
    radio = FakeChannelRadio(before)
    await _connect(radio)
    assert radio.held == {}
    for name in ("#a", "#b", "#c"):
        await _send(radio, (name, key_of(name)))
    result = await radio_manager.pause_connection()
    assert radio.held == before
    assert (result.restored, result.failed, result.timed_out) == (3, [], False)
    assert radio.closed


async def test_a_hash_name_with_its_own_key_keeps_that_key(on):
    odd = ("#odd", key_of("not derived from the name"))
    radio = FakeChannelRadio({1: odd})
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {1: odd}


async def test_nothing_uses_the_slots_between_putting_back_and_closing(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    release = asyncio.Event()

    async def sender():
        async with radio_manager.radio_operation("send"):
            await release.wait()

    async def late_sender():
        async with radio_manager.radio_operation("late send") as mc:
            mc.put(0, "#late")

    first = asyncio.create_task(sender())
    await asyncio.sleep(0)
    pause = asyncio.create_task(radio_manager.pause_connection())
    await asyncio.sleep(0.02)
    late = asyncio.create_task(late_sender())
    await asyncio.sleep(0.02)
    assert radio.held == {}
    release.set()
    await asyncio.gather(first, pause)
    with pytest.raises(Exception, match="disconnected"):
        await late
    assert radio.held == {0: FAMILY}


async def test_messages_waiting_on_the_radio_are_fetched_before_the_slots_change(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    radio.log.clear()
    await radio_manager.pause_connection()
    assert (
        radio.log.index(("stop_fetch",)) < radio.log.index(("msg",)) < radio.log.index(("set", 0))
    )


async def test_off_puts_nothing_back(test_db):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    assert await radio_manager.pause_connection() is None
    assert radio.held == {}


async def test_an_internal_disconnect_puts_nothing_back(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    radio.log.clear()
    await radio_manager.disconnect()
    assert radio.log == [("disconnect",)]
    # Still there for the next planned disconnect.
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


async def test_a_link_that_is_gone_is_not_written_to(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    radio.is_connected = False
    radio.log.clear()
    assert await radio_manager.pause_connection() is None
    assert radio.log == [("disconnect",)]


async def test_a_new_name_given_in_the_app_goes_back(on):
    radio = FakeChannelRadio({3: FAMILY})
    await _connect(radio)
    await ChannelRepository.upsert(key=FAMILY[1], name="The family")
    await radio_manager.pause_connection()
    assert radio.names == {3: "The family"}


async def test_a_long_name_is_cut_between_characters(on):
    radio = FakeChannelRadio({3: FAMILY})
    await _connect(radio)
    await ChannelRepository.upsert(key=FAMILY[1], name="a" * 30 + "é")
    await radio_manager.pause_connection()
    assert radio.names == {3: "a" * 30}


# -- the saved list --


async def test_the_list_is_stored_before_the_first_slot_is_cleared(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    seen = []

    def before(what, idx):
        if what == "set":
            seen.append(radio.log.count(("get", 7)))

    radio.before = before
    with patch.object(
        RadioChannelRepository, "remember_found", side_effect=RuntimeError("disk full")
    ):
        await _connect(radio)
    assert seen == [] and radio.held == {0: FAMILY, 1: WORK}  # not saved, so not cleared
    radio.log.clear()
    await _connect(radio)
    assert seen == [1, 1]  # every slot was read before the first write


async def test_a_crash_keeps_the_list_and_what_is_found_wins_its_slot(on, monkeypatch):
    _over_tcp(monkeypatch)
    radio = FakeChannelRadio({0: FAMILY, 2: WORK})
    await _connect(radio)
    await _send(radio, ("#a", key_of("#a")))  # slot 0 now holds ours
    # Crash: no put back. A phone puts another channel in slot 2.
    radio.put(2, *CLUB)
    await _connect(radio)
    assert radio.held == {}
    result = await radio_manager.pause_connection()
    assert radio.held[0] == FAMILY
    assert radio.held[2] == CLUB
    assert WORK in radio.held.values()
    assert len(radio.held) == 3 and result.restored == 3  # "#a" was ours, not the user's


async def test_a_channel_removed_elsewhere_after_putting_back_does_not_return(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    await radio_manager.pause_connection()
    radio.put(1, "")
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


async def test_a_sync_during_the_session_keeps_the_list(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await _send(radio, ("#a", key_of("#a")))
    await sync_and_offload_channels(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


async def test_two_radios_keep_separate_lists(on):
    one, two = FakeChannelRadio({0: FAMILY}, pub="aa"), FakeChannelRadio({0: WORK}, pub="bb")
    await _connect(one)
    await _connect(two)
    await radio_manager.pause_connection()
    assert (one.held, two.held) == ({}, {0: WORK})
    await _connect(one)
    await radio_manager.pause_connection()
    assert one.held == {0: FAMILY}


async def test_a_channel_deleted_in_the_app_does_not_return(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    await _send(radio, FAMILY)
    await ChannelRepository.delete(FAMILY[1].lower())
    await radio_manager.pause_connection()
    assert radio.held == {1: WORK}


# -- other clients --


async def test_a_channel_another_client_put_there_stays(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    radio.put(0, *CLUB)
    result = await radio_manager.pause_connection()
    assert radio.held == {0: CLUB, 1: WORK, 2: FAMILY}
    assert result.restored == 2


async def test_a_change_just_before_writing_is_seen(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)

    def other_client(what, idx):
        if what == "msg":
            radio.put(0, *CLUB)

    radio.before = other_client
    await radio_manager.pause_connection()
    assert radio.held == {0: CLUB, 1: FAMILY}


async def test_our_own_slot_that_another_client_took_is_not_cleared(on, monkeypatch):
    _over_tcp(monkeypatch)
    radio = FakeChannelRadio({4: FAMILY})
    await _connect(radio)
    await _send(radio, ("#a", key_of("#a")))
    radio.put(0, *CLUB)
    await radio_manager.pause_connection()
    assert radio.held == {0: CLUB, 4: FAMILY}


async def test_an_unreadable_slot_is_not_written(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    radio.unreadable = {0}
    radio.log.clear()
    await radio_manager.pause_connection()
    assert ("set", 0) not in radio.log
    assert radio.held == {1: FAMILY}


async def test_no_room_is_reported_and_tried_again_next_time(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK}, size=2)
    await _connect(radio)
    radio.put(0, *CLUB)
    result = await radio_manager.pause_connection()
    assert result.restored == 1 and _reasons(result) == {"Family": "no_free_slot"}
    radio.put(0, "")
    await _connect(radio)
    await radio_manager.pause_connection()
    assert set(radio.held.values()) == {FAMILY, WORK}


async def test_a_refused_write_is_reported_and_kept(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    radio.refuse_writes_to = {0}
    result = await radio_manager.pause_connection()
    assert result.restored == 1 and _reasons(result) == {"Family": "radio_error"}
    assert [c.name for c in await RadioChannelRepository.saved("aa" * 32)] == ["Family"]


# -- a radio that does not answer --


async def test_a_silent_radio_does_not_hold_up_the_disconnect(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.05)
    monkeypatch.setattr(channel_put_back, "DRAIN_SECONDS", 0.2)
    radio = FakeChannelRadio({i: (f"c{i}", key_of(f"c{i}")) for i in range(8)})
    await _connect(radio)
    radio.silent = True
    started = time.monotonic()
    result = await radio_manager.pause_connection()
    assert time.monotonic() - started < 2
    assert radio.closed and result.restored == 0
    assert set(_reasons(result).values()) == {"no_answer"} and len(result.failed) == 8


async def test_the_whole_step_has_one_time_limit(on, monkeypatch):
    radio = FakeChannelRadio({i: (f"c{i}", key_of(f"c{i}")) for i in range(8)})
    await _connect(radio)
    monkeypatch.setattr(channel_put_back, "DISCONNECT_SECONDS", 0.3)
    real_send = radio.send

    async def slow_send(*args, **kwargs):
        await asyncio.sleep(0.1)
        return await real_send(*args, **kwargs)

    radio.send = slow_send
    result = await radio_manager.pause_connection()
    assert result.timed_out and radio.closed
    assert 0 < result.restored < 8 and result.restored + len(result.failed) == 8
    # What did not make it is still saved.
    assert len(await RadioChannelRepository.saved("aa" * 32)) == len(result.failed)


# -- shutdown --


async def test_shutdown_puts_back_and_closes(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await channel_put_back.put_back_at_shutdown(radio_manager)
    assert radio.held == {0: FAMILY} and radio.closed
    assert radio_manager.connection_desired is False


async def test_shutdown_with_the_option_off_does_nothing_early(test_db):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    radio.log.clear()
    await channel_put_back.put_back_at_shutdown(radio_manager)
    assert radio.log == []


async def test_shutdown_does_not_wait_for_a_busy_radio(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "SHUTDOWN_LOCK_SECONDS", 0.05)
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    release = asyncio.Event()

    async def busy():
        async with radio_manager.radio_operation("busy"):
            await release.wait()

    task = asyncio.create_task(busy())
    await asyncio.sleep(0)
    await asyncio.wait_for(channel_put_back.put_back_at_shutdown(radio_manager), 2)
    assert not radio.closed
    release.set()
    await task
    # The normal end of the shutdown still does it.
    await radio_manager.disconnect(put_back_seconds=channel_put_back.SHUTDOWN_SECONDS)
    assert radio.held == {0: FAMILY}


# -- the default loadout --


async def test_a_default_loadout_replaces_the_original_channels(on):
    await _loadout("Trip", CLUB, WORK)
    await AppSettingsRepository.update(
        channels_put_back_what="loadout", channels_put_back_set="set1"
    )
    radio = FakeChannelRadio({3: FAMILY})
    await _connect(radio)
    result = await radio_manager.pause_connection()
    assert radio.held == {0: CLUB, 1: WORK} and result.restored == 2
    # The original one is not lost: it returns once the choice changes.
    await _connect(radio)
    await AppSettingsRepository.update(channels_put_back_what="original")
    await radio_manager.pause_connection()
    assert radio.held == {3: FAMILY}


async def test_both_puts_originals_first_and_a_new_default_replaces_the_old(on):
    await _loadout("Trip", CLUB)
    await _loadout("Home", WORK, set_id="set2")
    await AppSettingsRepository.update(channels_put_back_what="both", channels_put_back_set="set1")
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY, 1: CLUB}
    await AppSettingsRepository.update(channels_put_back_set="set2")
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY, 1: WORK}


async def test_a_deleted_channel_in_the_default_loadout_does_not_return(on):
    await _loadout("Trip", CLUB, WORK)
    await AppSettingsRepository.update(
        channels_put_back_what="loadout", channels_put_back_set="set1"
    )
    await ChannelRepository.delete(CLUB[1])
    radio = FakeChannelRadio()
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: WORK}


async def test_a_default_loadout_that_is_gone_means_the_original_channels(on):
    await AppSettingsRepository.update(
        channels_put_back_what="loadout", channels_put_back_set="gone"
    )
    radio = FakeChannelRadio({3: FAMILY})
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {3: FAMILY}


async def test_a_loadout_loaded_by_hand_stays_next_to_the_originals(on):
    from app.routers.channel_sets import apply_channel_set_to_radio

    await _loadout("Trip", CLUB)
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    with patch.object(FakeChannelRadio, "get_contacts", create=True):
        applied = await apply_channel_set_to_radio("set1")
    assert applied.items[0].slot == 0  # where Family was
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY, 1: CLUB}


# -- telling the user --


async def test_the_disconnect_answer_says_what_happened(on):
    from app.routers.radio import disconnect_radio

    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    radio.refuse_writes_to = {1}
    with patch("app.routers.radio.broadcast_health"):
        answer = await disconnect_radio()
    assert answer["channels_put_back"] == {
        "restored": 1,
        "failed": [{"name": "Work", "reason": "radio_error"}],
        "timed_out": False,
    }


async def test_no_key_is_logged(on, caplog):
    caplog.set_level(logging.DEBUG)
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    radio.refuse_writes_to = {1}
    await radio_manager.pause_connection()
    # The app caps the database and radio libraries at INFO (setup_logging).
    ours = [r.getMessage() for r in caplog.records if r.name.startswith("app.")]
    logged = "\n".join(ours).upper()
    assert "CHANNELS PUT BACK" in logged
    assert FAMILY[1] not in logged and WORK[1] not in logged


async def test_a_failing_close_does_not_stop_the_shutdown(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    with patch.object(radio, "disconnect", side_effect=OSError("port gone")):
        await channel_put_back.put_back_at_shutdown(radio_manager)
    assert radio.held == {0: FAMILY}


# -- answers that come late --


async def _saved_names(radio="aa" * 32):
    return [c.name for c in await RadioChannelRepository.saved(radio)]


async def test_a_late_answer_is_not_taken_for_another_slot(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.2)
    async with LateRadio({0: FAMILY, 1: WORK}) as radio:
        await _connect(radio)
        radio.put(1, *CLUB)  # another client
        radio.stalls = [("get", 0, 0.25)]
        await radio_manager.pause_connection()
        assert radio.held[1] == CLUB
        assert WORK in radio.held.values() and FAMILY in radio.held.values()


async def test_a_late_confirmation_does_not_count_for_the_next_write(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.2)
    async with LateRadio({0: FAMILY, 1: WORK}) as radio:
        await _connect(radio)
        radio.stalls = [("set", 0, 0.3)]
        real = radio._write

        async def lost(idx, name, secret):
            # The radio says OK to slot 1 but does not keep it.
            return (
                await real(idx, name, secret)
                if idx == 0
                else SimpleNamespace(type=EventType.OK, payload={})
            )

        radio._write = lost
        await radio_manager.pause_connection()
        assert WORK not in radio.held.values()
        assert "Work" in await _saved_names()


async def test_slots_are_not_mixed_up_when_connecting(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "CONNECT_SECONDS", 0.2, raising=False)
    monkeypatch.setattr("meshcore.commands.base.CommandHandlerBase.DEFAULT_TIMEOUT", 0.2)
    before = {0: FAMILY, 1: WORK, 2: CLUB}
    async with LateRadio(before) as radio:
        # The second answer for slot 0 comes while slot 1 is being read.
        radio.stalls = [("get", 0, 0.3), ("get", 0, 0.05)]
        await _connect(radio)
        saved = await RadioChannelRepository.saved("aa" * 32)
        assert {c.slot: c.name for c in saved} == {0: "Family", 1: "Work", 2: "#club"}


# -- after a close that failed --


async def test_after_a_failed_close_a_send_goes_out_on_its_own_channel(on):
    secret = ("#private", key_of("#private"))
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await _send(radio, secret)
    with patch.object(radio, "disconnect", side_effect=TimeoutError("still unsettled")):
        with pytest.raises(TimeoutError):
            await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}
    await _send(radio, secret)
    assert radio.sent_on[-1] == secret[1]
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


async def test_a_put_back_that_is_cancelled_leaves_sending_right(on):
    secret = ("#private", key_of("#private"))
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await _send(radio, secret)

    async def slow(*args, **kwargs):
        await asyncio.sleep(5)

    with patch.object(RadioChannelRepository, "is_back", slow):
        task = asyncio.create_task(radio_manager.pause_connection())
        while radio.held != {0: FAMILY}:
            await asyncio.sleep(0.01)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
    await _send(radio, secret)
    assert radio.sent_on[-1] == secret[1]


# -- messages still on the radio --


async def _stored_in():
    return [
        ((await ChannelRepository.get_by_key(m.conversation_key)).name, m.text)
        for m in await MessageRepository.get_all(msg_type="CHAN")
    ]


def _queue(radio):
    waiting = []

    async def get_msg(timeout=None):
        await radio._arrive("msg", None)
        kind = EventType.CHANNEL_MSG_RECV if waiting else EventType.NO_MORE_MSGS
        return SimpleNamespace(type=kind, payload=waiting.pop(0) if waiting else {})

    radio.get_msg = get_msg
    return waiting


async def test_a_message_that_comes_in_while_putting_back_stays_in_its_channel(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await _send(radio, ("#a", key_of("#a")))
    waiting, heard = _queue(radio), []

    def hear(what, idx):
        # As long as "#a" is in slot 0 the radio queues its messages as "slot 0".
        if what in ("get", "set") and not heard and radio.names.get(0) == "#a":
            heard.append(1)
            waiting.append({"channel_idx": 0, "text": "Bob: on a", "sender_timestamp": 1700000000})

    radio.before = hear
    with patch("app.radio_sync.broadcast_event"):
        await radio_manager.pause_connection()
        radio.before = None
        assert radio.held == {0: FAMILY} and heard
        await _connect(radio)
        from app.radio_sync import drain_pending_messages

        await drain_pending_messages(radio)
    assert await _stored_in() == [("#a", "Bob: on a")]


@pytest.mark.parametrize("body", ["hi", "x" * 162], ids=["whole", "cut by the radio"])
async def test_a_left_over_message_is_not_stored_again_in_another_channel(on, body):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await ChannelRepository.upsert(key=key_of("#a"), name="#a")
    now = int(time.time())
    await MessageRepository.create(
        msg_type="CHAN",
        text=f"Bob: {body}",
        conversation_key=key_of("#a"),
        sender_timestamp=now - 7200,
        received_at=now - 7200,
        sender_name="Bob",
    )
    radio.put(0, *FAMILY)
    payload = {"channel_idx": 0, "text": f"Bob: {body}"[:165], "sender_timestamp": now - 7200}
    with patch("app.radio_sync.broadcast_event"):
        await _store_pending_channel_message(radio, payload)
    assert [name for name, _ in await _stored_in()] == ["#a"]


# -- sends keep off channels that are not saved --


async def _send_and_disconnect(radio):
    await _send(radio, ("#a", key_of("#a")))
    await radio_manager.pause_connection()


async def test_a_slot_unreadable_at_connect_is_saved_before_a_send_uses_it(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    radio.unreadable = {0}
    await _connect(radio)
    radio.unreadable = set()
    await _send_and_disconnect(radio)
    assert radio.held == {0: FAMILY, 1: WORK}


async def test_channels_that_could_not_be_saved_at_connect_are_saved_before_a_send(on):
    radio = FakeChannelRadio({0: FAMILY})
    with patch.object(RadioChannelRepository, "remember_found", side_effect=OSError("locked")):
        await _connect(radio)
    await _send_and_disconnect(radio)
    assert radio.held == {0: FAMILY}


@pytest.mark.parametrize("tcp", [False, True], ids=["usb", "tcp"])
async def test_a_channel_another_client_adds_is_saved_before_a_send(on, monkeypatch, tcp):
    if tcp:
        _over_tcp(monkeypatch)
    radio = FakeChannelRadio()
    await _connect(radio)
    radio.put(0, *FAMILY)
    await _send(radio, ("#b", key_of("#b")))
    await _send_and_disconnect(radio)
    assert radio.held == {0: FAMILY}


async def test_a_slot_that_cannot_be_read_is_not_sent_on(on):
    radio = FakeChannelRadio({0: FAMILY})
    radio.unreadable = {0}
    await _connect(radio)
    with pytest.raises(HTTPException):
        await _send(radio, ("#a", key_of("#a")))
    assert radio.held == {0: FAMILY} and radio.sent_on == []


async def test_a_channel_put_there_while_connecting_is_saved_before_clearing(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})

    def other_client(what, idx):
        if what == "get" and idx == 7:
            radio.put(1, *CLUB)

    radio.before = other_client
    await _connect(radio)
    assert "#club" in await _saved_names()


async def test_with_the_option_off_a_send_reads_no_slot(test_db):
    radio = FakeChannelRadio()
    await _connect(radio)
    radio.log.clear()
    await _send(radio, ("#a", key_of("#a")))
    assert radio.log == [("set", 0), ("send", 0)]


async def test_the_same_channel_in_the_same_slot_is_recorded_once(test_db, monkeypatch):
    _over_tcp(monkeypatch)
    radio = FakeChannelRadio()
    await _connect(radio)
    await _send(radio, ("#a", key_of("#a")))
    with patch.object(RadioChannelRepository, "set_filled") as write:
        await _send(radio, ("#a", key_of("#a")))
    write.assert_not_called()


# -- an old list --


async def test_a_list_from_before_the_option_was_off_does_not_come_back(on):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    await AppSettingsRepository.update(channels_put_back=False)
    await radio_manager.pause_connection()
    await _connect(radio)
    await radio_manager.pause_connection()
    radio.put(3, *CLUB)
    await AppSettingsRepository.update(channels_put_back=True)
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {3: CLUB}


async def test_switching_off_and_on_again_by_mistake_loses_nothing(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await AppSettingsRepository.update(channels_put_back=False)
    await AppSettingsRepository.update(channels_put_back=True)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


# -- the time a shutdown has --


async def test_waiting_for_the_radio_counts_in_the_shutdown_time(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "SHUTDOWN_SECONDS", 1.5)
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    given = []

    async def put_back(mc, limit, seconds, **_):
        given.append(seconds)

    async def busy():
        async with radio_manager.radio_operation("busy"):
            await asyncio.sleep(0.3)

    task = asyncio.create_task(busy())
    await asyncio.sleep(0)
    with patch.object(channel_put_back, "put_back", put_back):
        await channel_put_back.put_back_at_shutdown(radio_manager)
    await task
    assert given[0] <= 1.25


def test_the_end_of_a_shutdown_only_gets_the_time_that_is_left():
    now = time.monotonic()
    assert channel_put_back.seconds_left(now) == pytest.approx(
        channel_put_back.SHUTDOWN_SECONDS, abs=0.1
    )
    assert channel_put_back.seconds_left(now - 20) is None


async def test_a_waiting_message_is_not_put_in_a_channel_after_a_late_answer(on):
    now = int(time.time())
    for name, key in (FAMILY, WORK):
        await ChannelRepository.upsert(key=key, name=name)
    async with LateRadio({0: FAMILY, 1: WORK}) as radio:
        radio.commands.default_timeout = 0.2
        radio.stalls = [("get", 0, 0.3)]
        await radio.commands.get_channel(0)
        await _store_pending_channel_message(
            radio, {"channel_idx": 1, "text": "Bob: hi", "sender_timestamp": now}
        )
    assert [m.conversation_key for m in await MessageRepository.get_all(msg_type="CHAN")] == [
        WORK[1]
    ]


# -- loading a loadout by hand --


async def test_a_loadout_is_not_written_over_a_channel_after_a_late_answer(on):
    from app.routers.channel_sets import apply_channel_set_to_radio

    await _loadout("Trip", CLUB)
    async with LateRadio(size=4) as radio:
        await _connect(radio)
        radio.put(1, *FAMILY)
        radio.commands.default_timeout = 0.2
        # The empty slot 0 is given up on; its answer comes while slot 1 is being read.
        radio.stalls = [("get", 0, 0.3)]
        await apply_channel_set_to_radio("set1")
        assert radio.held[1] == FAMILY
        assert CLUB in radio.held.values()


async def test_a_loadout_loads_a_hash_name_with_its_own_key(on):
    from app.routers.channel_sets import apply_channel_set_to_radio

    odd = ("#odd", key_of("not derived from the name"))
    await _loadout("Trip", odd)
    radio = FakeChannelRadio()
    await _connect(radio)
    await apply_channel_set_to_radio("set1")
    assert radio.held == {0: odd}


async def test_the_wait_at_the_end_of_a_shutdown_counts_too(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    given = []

    async def put_back(mc, limit, seconds, **_):
        given.append(seconds)

    async def busy():
        async with radio_manager.radio_operation("busy"):
            await asyncio.sleep(0.3)

    task = asyncio.create_task(busy())
    await asyncio.sleep(0)
    with patch.object(channel_put_back, "put_back", put_back):
        await radio_manager.disconnect(put_back_seconds=1.5)
    await task
    assert given[0] <= 1.25


# -- answers that come after the app gave up on them --


@pytest.fixture
def impatient(monkeypatch):
    for name in ("COMMAND_SECONDS", "SEND_SECONDS"):
        monkeypatch.setattr(channel_put_back, name, 0.2, raising=False)


A, B = ("#a", key_of("#a")), ("#b", key_of("#b"))


async def test_a_loadout_reads_the_right_slots_after_a_late_answer(on, impatient):
    async with LateRadio() as radio:
        await _connect(radio)
        await _send(radio, B)
        await _send(radio, A)
        radio.stalls = [("get", 2, 0.25)]
        with pytest.raises(HTTPException):
            await _send(radio, CLUB)
        items = await apply_channel_set(
            radio,
            [ChannelSetEntry(key=B[1], name="#b"), ChannelSetEntry(key=A[1], name="#a")],
            channel_limit=8,
            reuse_enabled=True,
            check_before_write=True,
        )
        assert [(i.name, i.slot) for i in items] == [("#b", 0), ("#a", 1)]


async def test_an_old_answer_about_the_same_slot_is_not_the_current_one(on, impatient, monkeypatch):
    _over_tcp(monkeypatch)
    async with HeldLink() as radio:
        await _connect(radio)
        await _send(radio, A)
        radio.hold_answers({1: 0.3})
        with pytest.raises(HTTPException):
            await _send(radio, A)
        radio.put(0, *CLUB)  # another client, before the old answer comes in
        await _send(radio, A)
        assert await _saved_names() == ["#club"]
        await radio_manager.pause_connection()
        assert radio.held == {0: CLUB}


@pytest.mark.parametrize(
    "seconds,theirs", [(0.3, {}), (0.45, {0: CLUB})], ids=["alone", "another client writes"]
)
async def test_the_answers_to_extra_reads_are_not_taken_later(
    on, impatient, monkeypatch, seconds, theirs
):
    _over_tcp(monkeypatch)
    async with HeldLink() as radio:
        await _connect(radio)
        radio.commands.default_timeout = 0.2
        # Two waits in a row: the first read, and what comes after the second one.
        radio.hold_answers({1: 0.25, 3: seconds})
        for _ in range(2):
            with contextlib.suppress(HTTPException):
                await _send(radio, WORK)
        for slot, channel in theirs.items():
            radio.put(slot, *channel)
        for _ in range(2):
            with contextlib.suppress(HTTPException):
                await _send(radio, WORK)
        await asyncio.sleep(0.4)
        await radio_manager.pause_connection()
        assert radio.held == theirs


async def test_answers_that_never_come_do_not_block_a_slot(on, impatient):
    async with HeldLink({3: FAMILY}) as radio:
        await _connect(radio)
        radio.lose_answers(2)
        for _ in range(2):
            with pytest.raises(HTTPException):
                await _send(radio, A)
        await _send(radio, A)
        assert radio.sent_on == [A[1]]


async def test_a_read_that_is_cancelled_still_has_its_answer_to_come(on, impatient):
    async with HeldLink({0: FAMILY}) as radio:
        radio_manager._meshcore = radio
        radio.hold_answers({1: 0.1})
        task = asyncio.create_task(channel_put_back.read_slot(radio, 0))
        await asyncio.sleep(0.03)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        radio.put(0, *CLUB)
        event = await channel_put_back.read_slot(radio, 0, 1)
        assert channel_put_back.content_of(event) == CLUB


async def test_a_slow_answer_does_not_stop_a_send(on, monkeypatch):
    monkeypatch.setattr(channel_put_back, "COMMAND_SECONDS", 0.1)
    async with LateRadio() as radio:
        await _connect(radio)
        radio.stalls = [("get", 0, 0.2)]
        await _send(radio, A)
        assert radio.sent_on == [A[1]]


# -- a write of which the answer got lost --


@pytest.mark.parametrize("retry", [True, False], ids=["sent again", "not sent again"])
async def test_our_channel_stays_ours_when_the_confirmation_is_late(on, retry):
    before = {i: (f"U{i}", key_of(f"own key {i}")) for i in range(8)}
    async with LateRadio(before) as radio:
        await _connect(radio)
        radio.commands.default_timeout = 0.2
        radio.stalls = [("set", 0, 0.3)]
        with pytest.raises(HTTPException):
            await _send(radio, A)
        assert radio.names == {0: "#a"}
        if retry:
            await _send(radio, A)
        result = await radio_manager.pause_connection()
        assert radio.held == before and result.failed == []


async def test_the_channel_that_was_there_stays_ours_when_a_write_is_refused(on, monkeypatch):
    _over_tcp(monkeypatch)
    radio = FakeChannelRadio({3: FAMILY})
    await _connect(radio)
    await _send(radio, A)
    radio.refuse_writes_to = {0}
    with pytest.raises(HTTPException):
        await _send(radio, B)
    radio.refuse_writes_to = set()
    await _send(radio, B)
    await radio_manager.pause_connection()
    assert radio.held == {3: FAMILY}


async def test_nothing_is_loaded_when_it_cannot_be_noted_as_ours(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    with patch.object(RadioChannelRepository, "set_filled", side_effect=OSError("locked")):
        with pytest.raises(HTTPException):
            await _send(radio, A)
    assert radio.held == {}
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


async def test_a_default_loadout_stays_ours_when_the_confirmation_is_late(on, impatient):
    await _loadout("Trip", CLUB)
    await AppSettingsRepository.update(channels_put_back_what="both", channels_put_back_set="set1")
    async with LateRadio({0: FAMILY}) as radio:
        await _connect(radio)
        radio.stalls = [("set", 1, 0.3)]
        await radio_manager.pause_connection()
        await asyncio.sleep(0.2)
        assert radio.held == {0: FAMILY, 1: CLUB}
        await AppSettingsRepository.update(channels_put_back_what="original")
        await _connect(radio)
        await radio_manager.pause_connection()
        assert radio.held == {0: FAMILY}


# -- the option off: a send costs nothing extra --


async def test_with_the_option_off_a_send_does_no_extra_database_work(test_db, monkeypatch):
    _over_tcp(monkeypatch)
    radio = FakeChannelRadio()
    await _connect(radio)
    await _send(radio, A)
    await _send(radio, B)
    with (
        patch.object(RadioChannelRepository, "set_filled") as write,
        patch.object(RadioChannelRepository, "filled") as read,
        patch.object(AppSettingsRepository, "get") as settings,
    ):
        await _send(radio, A)
        await _send(radio, B)
    write.assert_not_called()
    read.assert_not_called()
    settings.assert_not_called()


@pytest.mark.parametrize("ending", ["link lost", "app stopped"])
async def test_what_was_sent_with_the_option_off_is_not_the_users_later(test_db, ending):
    radio = FakeChannelRadio()
    await _connect(radio)
    await _send(radio, A)
    if ending == "app stopped":
        await channel_put_back.put_back_at_shutdown(radio_manager)
        channel_put_back.forget_connection()
    radio.put(3, *FAMILY)  # with the phone
    await AppSettingsRepository.update(channels_put_back=True)
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {3: FAMILY}


# -- the same text in two channels --


@pytest.mark.parametrize("body", ["storm warning", "x" * 162], ids=["whole", "cut by the radio"])
async def test_the_same_text_waiting_in_two_channels_is_stored_in_both(on, body):
    radio = FakeChannelRadio({0: FAMILY, 1: WORK})
    await _connect(radio)
    await radio_manager.pause_connection()
    sent = int(time.time()) - 3600
    with patch("app.radio_sync.broadcast_event"):
        for slot in (0, 1):
            await _store_pending_channel_message(
                radio,
                {"channel_idx": slot, "text": f"Bot: {body}"[:165], "sender_timestamp": sent},
            )
    assert sorted(name for name, _ in await _stored_in()) == ["Family", "Work"]


# -- when the choice counts --


async def test_turned_off_while_connected_the_channels_still_go_back(on):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await AppSettingsRepository.update(channels_put_back=False)
    result = await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY} and result.restored == 1


async def test_turned_on_while_connected_it_starts_at_the_next_connect(test_db):
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await _send(radio, A)
    await AppSettingsRepository.update(channels_put_back=True)
    assert await radio_manager.pause_connection() is None
    await _connect(radio)
    await radio_manager.pause_connection()
    assert radio.held == {}  # "#a" was RTFM-EV's


async def test_one_failed_settings_read_at_connect_does_not_turn_the_option_on(test_db):
    radio = FakeChannelRadio({0: FAMILY})
    with patch.object(AppSettingsRepository, "get", side_effect=OSError("locked")):
        await _connect(radio)
    radio.log.clear()
    await _send(radio, A)
    assert radio.log == [("set", 0), ("send", 0)]


async def test_a_channel_without_a_key_is_loaded_once(on):
    radio = FakeChannelRadio()
    await _connect(radio)
    for _ in range(3):
        items = await apply_channel_set(
            radio,
            [ChannelSetEntry(key="0" * 32, name="Open")],
            channel_limit=8,
            reuse_enabled=True,
            check_before_write=True,
        )
    assert radio.names == {0: "Open"} and items[0].status == "already_loaded"


async def test_the_choice_stands_when_the_contacts_are_synced_in_between(on):
    """A full contact sync, at any time while connected, syncs the channels too."""
    radio = FakeChannelRadio({0: FAMILY})
    await _connect(radio)
    await AppSettingsRepository.update(channels_put_back=False)
    await sync_and_offload_channels(radio)
    await radio_manager.pause_connection()
    assert radio.held == {0: FAMILY}


# -- a radio that answers again --


@pytest.mark.parametrize("size", [2, 8])
async def test_sending_works_again_after_many_lost_answers(on, impatient, monkeypatch, size):
    _over_tcp(monkeypatch)
    async with HeldLink(size=size) as radio:
        await _connect(radio)
        radio.commands.default_timeout = 0.05
        monkeypatch.setattr(channel_put_back, "SEND_SECONDS", 0.05)
        radio.lose_answers(1000)
        for _ in range(size + 2):
            with pytest.raises(HTTPException):
                await _send(radio, A)
        radio.lose_answers(0)
        radio.commands.default_timeout = 1
        monkeypatch.setattr(channel_put_back, "SEND_SECONDS", 1)
        await _send(radio, A)
        assert radio.sent_on == [A[1]]


async def test_a_read_before_the_choice_is_known_is_counted_too(on, impatient):
    async with HeldLink({0: FAMILY}) as radio:
        radio_manager._meshcore = radio
        radio_manager._reset_connected_runtime_state()
        radio.commands.default_timeout = 0.05
        radio.hold_answers({1: 0.15})
        with patch.object(AppSettingsRepository, "get", side_effect=OSError("locked")):
            await channel_put_back.get_channel(radio, 0)
        radio.put(0, *CLUB)
        radio.commands.default_timeout = 1
        event = await channel_put_back.read_slot(radio, 0, 1)
        assert channel_put_back.content_of(event) == CLUB


async def test_a_late_answer_does_not_cost_another_app_its_channel(on, impatient, monkeypatch):
    """Answers in order and nothing passed on by a proxy: a read of the clock and one of the
    slot stay unanswered, another app takes the slot, then the old answers come one by one."""
    monkeypatch.setattr(channel_put_back, "SEND_SECONDS", 0.4)
    monkeypatch.setattr(channel_put_back, "CLOCK_GRACE_SECONDS", 0.1, raising=False)
    async with HeldLink() as radio:
        await _connect(radio)
        radio.commands.default_timeout = 0.4
        radio.hold_answers({1: 0.9, 2: 0.15})
        assert await _query_radio_time(radio) is None
        with pytest.raises(HTTPException):
            await _send(radio, A)
        radio.put(0, *CLUB)
        with contextlib.suppress(HTTPException):
            await _send(radio, A)
        await radio_manager.pause_connection()
        assert CLUB in radio.held.values()


@pytest.mark.parametrize("size", [2, 3])
async def test_with_every_slot_waiting_an_old_answer_is_still_not_the_current_one(on, size):
    """The old answers come in while the slot is asked again."""
    async with HeldLink({0: FAMILY}, size=size) as radio:
        await _connect(radio)
        radio.put(0, *FAMILY)
        radio.hold_answers({1: 0.05 * (2 * size + 2), size: 0.08, size + 1: 0.08})
        for _ in range(size + 1):
            event = await channel_put_back.read_slot(radio, 0, 0.05)
            assert channel_put_back.unanswered(event)
        radio.put(0, *CLUB)
        contents = []
        for _ in range(6):
            event = await channel_put_back.read_slot(radio, 0, 0.12)
            contents.append(channel_put_back.content_of(event))
        assert contents[-1] == CLUB and FAMILY not in contents


async def test_two_open_reads_of_one_slot_need_two_answers(on):
    async with HeldLink(size=2) as radio:
        await _connect(radio)
        radio.put(1, *FAMILY)
        radio.hold_answers({1: 0.3, 3: 0.3})
        for _ in range(3):  # reads slot 0, then slot 1 twice
            await channel_put_back.read_slot(radio, 0, 0.05)
        radio.put(1, *CLUB)
        await asyncio.sleep(0.25)  # the first two answers are in
        event = await channel_put_back.read_slot(radio, 1, 1)
        assert channel_put_back.content_of(event) == CLUB


async def test_a_send_that_cannot_read_the_slot_is_in_the_log(on, impatient, caplog):
    async with HeldLink() as radio:
        await _connect(radio)
        radio.lose_answers(1000)
        with caplog.at_level(logging.WARNING), pytest.raises(HTTPException) as failure:
            await _send(radio, A)
    assert "slot 0 could not be read" in caplog.text and A[1] not in caplog.text.upper()
    assert "disconnect the radio and connect it again" in failure.value.detail
