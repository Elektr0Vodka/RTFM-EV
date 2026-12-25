"""Option B: the channels go back on the radio before a planned disconnect."""

import asyncio
import logging
import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.models import ChannelSet, ChannelSetEntry
from app.radio import radio_manager
from app.radio_sync import sync_and_offload_channels
from app.repository import AppSettingsRepository, ChannelRepository
from app.repository.radio_channels import RadioChannelRepository
from app.services import channel_put_back
from app.services.message_send import send_channel_message_with_effective_scope
from tests.fake_channel_radio import FakeChannelRadio, key_of

FAMILY = ("Family", key_of("own key of Family"))
WORK = ("Work", key_of("own key of Work"))
CLUB = ("#club", key_of("#club"))


@pytest.fixture(autouse=True)
def _manager(monkeypatch):
    def reset():
        radio_manager.reset_channel_send_cache()
        radio_manager.clear_pending_message_channel_slots()
        radio_manager._operation_lock = None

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
    radio_manager.max_channels = len(radio.slots)
    radio_manager.reset_channel_send_cache()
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
