"""Armed mode across connection losses, on the real MeshCore, ConnectionManager and RadioManager.

Only the transport is a stand-in: ``Port`` is the cable, with a radio on it that can be
swapped, be slow or not answer. The library reconnects within a fraction of a scheduler
tick here, so nothing may depend on a tick that sees the loss.
"""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

import pytest
from meshcore import MeshCore, connection_manager

from app.radio import RadioManager
from app.services import host_repeater_link, host_repeater_tx, radio_lifecycle
from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_engine import Decision
from app.services.host_repeater_settings import HostRepeaterSettings
from app.services.host_repeater_tx import ArmRefused, HostRepeaterTx

A, B = bytes([1]) * 32, bytes([2]) * 32
RECONNECT_SECONDS = 0.04
APP_START, SEND_RAW = 1, 65


def self_info(key: bytes, freq_khz: int) -> bytearray:
    radio = freq_khz.to_bytes(4, "little") + (62500).to_bytes(4, "little") + bytes([8, 8])
    return bytearray(b"\x05\x01\x16\x16" + key + bytes(12) + radio + b"me")


class Port:
    def __init__(self) -> None:
        self.key, self.freq_khz = A, 869618
        self.answers_who = True
        self.answers_raw = True
        self.asked = 0
        self.sent: list[bytes] = []  # the key of the radio that got each raw send

    def set_disconnect_callback(self, callback) -> None:
        self.lost = callback

    def set_reader(self, reader) -> None:
        self.reader = reader

    async def connect(self) -> str:
        return "port"

    async def disconnect(self) -> None:
        pass

    async def send(self, data) -> None:
        if data[0] == APP_START:
            self.asked += 1
            if self.answers_who:
                await self.say_who()
        elif data[0] == SEND_RAW:
            self.sent.append(self.key)
            if self.answers_raw:
                await self.reader.handle_rx(bytearray(b"\x00"))

    async def say_who(self) -> None:
        await self.reader.handle_rx(self_info(self.key, self.freq_khz))

    async def drop(self) -> None:
        await self.lost("serial_disconnect")


class FastAsyncio:
    """The library's asyncio, with its fixed second before a reconnect cut short."""

    def __getattr__(self, name):
        return getattr(asyncio, name)

    @staticmethod
    async def sleep(_seconds):
        await asyncio.sleep(RECONNECT_SECONDS)


@pytest.fixture
async def world(monkeypatch):
    monkeypatch.setattr(connection_manager, "asyncio", FastAsyncio())
    port, manager = Port(), RadioManager()
    mc = MeshCore(port, auto_reconnect=True, default_timeout=5)

    async def open_port():
        await mc.connect()
        manager._meshcore = mc

    monkeypatch.setattr(manager, "_connect_serial", open_port)
    monkeypatch.setattr("app.radio.settings", SimpleNamespace(connection_type="serial"))
    await manager.connect()
    manager.firmware_ver_code, manager.client_repeat = 13, False
    manager.device_model = "T-Echo"
    monkeypatch.setattr(host_repeater_link, "radio_manager", SimpleNamespace(manager=manager))
    monkeypatch.setattr(host_repeater_tx, "radio_manager", manager)

    runtime = HostRepeaterRuntime()
    runtime.settings = HostRepeaterSettings(admin_enabled=True, auto_rearm_after_reconnect=True)
    runtime.loaded = True
    runtime.engine.configure(settings=runtime.settings)
    monkeypatch.setattr(HostRepeaterRuntime, "env_enabled", property(lambda self: True))
    monkeypatch.setattr(runtime, "broadcast", lambda: None)
    tx = HostRepeaterTx()
    tx.attach(runtime)
    tx.arm(confirm=True)
    yield SimpleNamespace(port=port, manager=manager, mc=mc, runtime=runtime, tx=tx)
    await tx.stop()
    await mc.disconnect()


def no_rearm(world) -> None:
    world.runtime.settings = world.runtime.settings.model_copy(
        update={"auto_rearm_after_reconnect": False}
    )


def forward(world, n: int = 1) -> None:
    for i in range(n):
        payload = bytes([0x15, 0x40, 1, 2, i])
        decision = Decision(
            forward=True,
            reason="flood",
            packet_hash="abcd",
            payload_type=0x05,
            route_type=1,
            hop_count=2,
            rx_len=5,
            forwarded=payload,
            priority=3,
            delay_ms=0.0,
            airtime_ms=1.0,
        )
        world.tx.enqueue(decision, arrival=time.monotonic())


async def until(condition, seconds: float = 2.0) -> None:
    end = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < end, "did not happen in time"
        await asyncio.sleep(0.005)


async def reconnected(world, asked: int) -> None:
    await until(lambda: world.mc.is_connected and world.port.asked >= asked)


async def keeps_offering(world, seconds: float) -> None:
    """Packets keep coming in, whatever the repeater does with them."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        forward(world)
        await asyncio.sleep(0.02)


@pytest.mark.asyncio
async def test_the_stand_in_port_forwards_while_armed(world):
    forward(world, 2)
    await until(lambda: len(world.port.sent) == 2)
    assert world.port.sent == [A, A]


@pytest.mark.parametrize("rearm", [True, False])
@pytest.mark.asyncio
async def test_a_loss_shorter_than_a_tick_disarms_at_once(world, rearm):
    if not rearm:
        no_rearm(world)
    await world.port.drop()
    assert not world.tx.armed and world.tx.disarm_reason == "radio_disconnected"
    assert world.tx.rearm_pending is rearm
    await reconnected(world, 2)
    await keeps_offering(world, 0.6)
    assert world.tx.armed is rearm  # the same radio, and only when asked for
    assert bool(world.port.sent) is rearm


@pytest.mark.parametrize("change", ["key", "frequency"])
@pytest.mark.asyncio
async def test_another_radio_or_frequency_after_a_short_loss(world, change):
    if change == "key":
        world.port.key = B
    else:
        world.port.freq_khz = 869525
    await world.port.drop()
    await keeps_offering(world, 0.6)
    reason = "identity_changed" if change == "key" else "radio_settings_changed"
    assert not world.tx.armed and not world.tx.rearm_pending and world.tx.disarm_reason == reason
    assert world.port.sent == []


@pytest.mark.parametrize("other_answers", [True, False])
@pytest.mark.asyncio
async def test_two_losses_while_the_rearm_is_blocked(world, other_answers):
    """The first radio is back and answered, but may not arm yet. Then the next one is there."""
    world.manager.client_repeat = True
    await world.port.drop()
    await reconnected(world, 2)
    await asyncio.sleep(0.3)
    assert world.tx.rearm_pending and not world.tx.armed

    world.port.key, world.port.answers_who = B, False
    await world.port.drop()
    world.manager.client_repeat = False
    await reconnected(world, 3)
    await keeps_offering(world, 0.6)
    assert not world.tx.armed and world.tx.rearm_pending
    if other_answers:
        await world.port.say_who()
        await keeps_offering(world, 0.4)
        assert not world.tx.rearm_pending and world.tx.disarm_reason == "identity_changed"
    assert world.port.sent == []


@pytest.mark.asyncio
async def test_two_losses_right_after_each_other(world):
    await world.port.drop()
    await reconnected(world, 2)
    world.port.key, world.port.answers_who = B, False
    await world.port.drop()
    await keeps_offering(world, 0.6)
    assert not world.tx.armed and world.port.sent == []


@pytest.mark.asyncio
async def test_an_answer_that_is_handled_after_the_loss_is_not_of_the_next_radio(world):
    world.port.answers_who = False
    await world.port.say_who()  # received, not handled yet
    await world.port.drop()
    world.port.key = B
    await reconnected(world, 2)
    await keeps_offering(world, 0.6)
    assert not world.tx.armed and world.tx.rearm_pending and world.port.sent == []


@pytest.mark.parametrize("rearm", [True, False])
@pytest.mark.parametrize("next_radio", ["same", "other", "silent"])
@pytest.mark.asyncio
async def test_a_loss_during_a_send(world, next_radio, rearm):
    if not rearm:
        no_rearm(world)
    world.port.answers_raw = False
    forward(world, 5)
    await until(lambda: len(world.port.sent) == 1)
    if next_radio != "same":
        world.port.key = B
    world.port.answers_who = next_radio != "silent"
    await world.port.drop()
    assert not world.tx.armed and world.tx.queued == 0
    world.port.answers_raw = True
    await reconnected(world, 2)
    # Not after the 5 seconds that the send would have waited for its answer.
    assert not world.manager._operation_lock.locked()
    await keeps_offering(world, 0.6)
    assert world.tx.armed is (rearm and next_radio == "same")
    assert B not in world.port.sent
    if not rearm:
        assert world.port.sent == [A]


@pytest.mark.asyncio
async def test_a_loss_that_the_send_itself_notices(world):
    """The library reports some losses from inside the send, in our own task."""

    async def send(data):
        await world.port.lost("tcp_no_response")

    world.port.send, plain = send, world.port.send
    forward(world, 3)
    await until(lambda: not world.tx.armed)
    world.port.send = plain
    await keeps_offering(world, 0.6)
    assert world.tx.armed and world.port.sent  # the same radio is back


@pytest.mark.asyncio
async def test_the_guard_runs_before_every_send(world):
    """Not once per tick: what changes during one send counts for the next."""
    send = world.port.send

    async def send_and_switch(data):
        world.manager.client_repeat = True
        await send(data)

    world.port.send = send_and_switch
    forward(world, 4)
    await until(lambda: not world.tx.armed)
    assert world.port.sent == [A] and world.tx.disarm_reason == "firmware_repeat_on"


@pytest.mark.asyncio
async def test_a_slow_answer_of_the_same_radio(world):
    world.port.answers_who = False
    await world.port.drop()
    await reconnected(world, 2)
    await keeps_offering(world, 0.5)
    assert not world.tx.armed and world.port.sent == []
    await world.port.say_who()
    await until(lambda: world.tx.armed)


@pytest.mark.asyncio
async def test_the_setup_after_a_reconnect_asks_again(world, monkeypatch):
    monkeypatch.setattr(radio_lifecycle, "IDENTIFY_TIMEOUT_SECONDS", 0.05)
    world.port.answers_who = False
    await world.port.drop()
    await reconnected(world, 2)
    with pytest.raises(RuntimeError, match="who it is"):
        await radio_lifecycle.identify_radio(world.manager, world.mc)
    assert not world.manager.radio_identified and not world.tx.armed
    world.port.answers_who = True
    await radio_lifecycle.identify_radio(world.manager, world.mc)
    await until(lambda: world.tx.armed)
    asked = world.port.asked
    await radio_lifecycle.identify_radio(world.manager, world.mc)
    assert world.port.asked == asked  # known by now


@pytest.mark.asyncio
async def test_arming_by_hand_waits_for_the_answer_too(world):
    """Until then the screen still shows the radio of before."""
    world.tx.disarm("user")
    world.port.key, world.port.answers_who = B, False
    await world.port.drop()
    await reconnected(world, 2)
    with pytest.raises(ArmRefused) as refused:
        world.tx.arm(confirm=True)
    assert refused.value.blockers == ["identity_unknown"]
    await world.port.say_who()
    await until(lambda: world.manager.radio_identified)
    world.tx.arm(confirm=True)
    assert world.tx.armed and host_repeater_link.radio_snapshot().public_key == B


@pytest.mark.asyncio
async def test_a_new_connection_counts_as_a_loss(world):
    """Disconnected and connected again by the app itself, between two ticks."""
    world.manager._watch_connection()
    await world.tx._tick(time.monotonic(), host_repeater_link.radio_snapshot())
    assert not world.tx.armed and world.tx.disarm_reason == "radio_disconnected"


@pytest.mark.asyncio
async def test_a_connection_that_is_gone_does_not_touch_the_next(world):
    number = world.manager.connection_number
    lost = world.port.lost
    world.manager._meshcore = None
    await lost("serial_disconnect")
    assert world.manager.connection_number == number
    world.manager._meshcore = world.mc
