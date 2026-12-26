"""What RTFM-EV sends to the radio's channel slots with every channel option off.

Written against the code from before the options existed: with both off, the same
commands must go out in the same order.
"""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.radio import radio_manager
from app.radio_sync import sync_and_offload_channels
from app.services.message_send import send_channel_message_with_effective_scope
from tests.fake_channel_radio import FakeChannelRadio, key_of


@pytest.fixture(autouse=True)
def _fresh_manager(monkeypatch):
    def reset():
        radio_manager.reset_channel_send_cache()
        radio_manager.clear_pending_message_channel_slots()

    reset()
    monkeypatch.setattr(radio_manager, "max_channels", 4)
    monkeypatch.setattr(radio_manager, "_meshcore", None)
    monkeypatch.setattr(radio_manager, "_connection_desired", True)
    yield
    reset()


async def _send(radio, name):
    await send_channel_message_with_effective_scope(
        mc=radio,
        channel=SimpleNamespace(name=name, flood_scope_override=None, path_hash_mode_override=None),
        channel_key=key_of(name),
        key_bytes=bytes.fromhex(key_of(name)),
        text="x",
        timestamp_bytes=bytes(4),
        action_label="test",
        radio_manager=radio_manager,
        temp_radio_slot=0,
        error_broadcast_fn=MagicMock(),
    )


async def test_connecting_reads_and_clears_slot_by_slot(test_db):
    radio = FakeChannelRadio({0: ("#a", key_of("#a")), 2: ("#b", key_of("#b"))}, size=4)
    await sync_and_offload_channels(radio)
    assert radio.log == [
        ("get", 0),
        ("set", 0),
        ("get", 1),
        ("get", 2),
        ("set", 2),
        ("get", 3),
    ]
    assert radio.held == {}


async def test_sending_over_usb_loads_each_channel_once(test_db, monkeypatch):
    monkeypatch.setattr(radio_manager, "_connection_info", "Serial: x")
    radio = FakeChannelRadio(size=4)
    for name in ("#a", "#b", "#a"):
        await _send(radio, name)
    assert radio.log == [("set", 0), ("send", 0), ("set", 1), ("send", 1), ("send", 0)]


async def test_sending_over_tcp_writes_slot_0_every_time(test_db, monkeypatch):
    monkeypatch.setattr(radio_manager, "_connection_info", "TCP: x:1")
    radio = FakeChannelRadio(size=4)
    for name in ("#a", "#b", "#b"):
        await _send(radio, name)
    assert radio.log == [("set", 0), ("send", 0)] * 3


@pytest.mark.parametrize("how", ["pause_connection", "disconnect"])
async def test_disconnecting_leaves_the_slots_alone(test_db, monkeypatch, how):
    monkeypatch.setattr(radio_manager, "_connection_info", "Serial: x")
    radio = FakeChannelRadio({0: ("#a", key_of("#a"))}, size=4)
    await sync_and_offload_channels(radio)
    radio.log.clear()
    monkeypatch.setattr(radio_manager, "_meshcore", radio)
    await getattr(radio_manager, how)()
    assert radio.log == [("disconnect",)]
    assert radio.held == {}
