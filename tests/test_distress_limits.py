"""Distress alarms: which ones still sound during and after a run of alarms."""

import time
from unittest.mock import AsyncMock, patch

import pytest

from app.repository import ContactRepository, MessageRepository
from app.repository.distress import DistressRepository
from app.routers.distress import acknowledge_all
from app.services import distress as distress_module
from app.services.distress import HOUR_MAX, distress_service

CHAN_KEY = "AB" * 16
FRIEND = "c1" * 32
STRANGER = "d2" * 32


class Clock:
    def __init__(self) -> None:
        self.now = 10_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr(distress_module.time, "monotonic", clock)
    distress_service.reset()
    yield clock
    distress_service.reset()


@pytest.fixture
def push():
    with (
        patch("app.push.manager.push_manager.dispatch_alert", new_callable=AsyncMock) as push,
        patch("app.websocket.ws_manager.broadcast", new_callable=AsyncMock),
    ):
        yield push


_serial = iter(range(1, 1_000_000))


async def _alarm(*, sender: str, key: str = CHAN_KEY, msg_type: str = "CHAN"):
    n = next(_serial)
    text = f"MECP/0/M01 note {n}" if msg_type == "PRIV" else f"{sender}: MECP/0/M01 note {n}"
    received_at = int(time.time())
    msg_id = await MessageRepository.create(
        msg_type=msg_type,
        text=text,
        received_at=received_at,
        conversation_key=key,
        sender_name=sender if msg_type == "CHAN" else None,
    )
    return await distress_service.on_message(
        {
            "id": msg_id,
            "type": msg_type,
            "conversation_key": key,
            "text": text,
            "sender_name": sender if msg_type == "CHAN" else None,
            "received_at": received_at,
            "channel_name": "Public",
        }
    )


async def _run_of_alarms(clock: Clock, count: int, *, gap: float = 13.0) -> list:
    """``count`` channel alarms, each from another sender, ``gap`` seconds apart."""
    events = []
    for i in range(count):
        clock.now += gap
        events.append(await _alarm(sender=f"Name{next(_serial)}-{i}"))
    return events


async def _friend(favorite: bool = True) -> None:
    await ContactRepository.upsert({"public_key": FRIEND, "name": "Friend", "type": 1})
    if favorite:
        await ContactRepository.set_favorite(FRIEND, True)


@pytest.mark.asyncio
async def test_a_favourite_contact_still_sounds_after_a_run_of_alarms(test_db, clock, push):
    await _friend()
    events = await _run_of_alarms(clock, HOUR_MAX + 5)
    assert [e.throttled for e in events[-5:]] == [True] * 5

    clock.now += 30
    event = await _alarm(sender="Friend", key=FRIEND, msg_type="PRIV")

    assert event is not None and event.alarm and not event.throttled


@pytest.mark.asyncio
async def test_a_contact_we_wrote_to_still_sounds_too(test_db, clock, push):
    await _friend(favorite=False)
    await MessageRepository.create(
        msg_type="PRIV", text="hi", received_at=1, conversation_key=FRIEND, outgoing=True
    )
    await _run_of_alarms(clock, HOUR_MAX + 5)

    clock.now += 30
    event = await _alarm(sender="Friend", key=FRIEND, msg_type="PRIV")

    assert event is not None and not event.throttled


@pytest.mark.asyncio
async def test_a_direct_message_from_somebody_else_has_no_place_of_its_own(test_db, clock, push):
    await ContactRepository.upsert({"public_key": STRANGER, "name": "Stranger", "type": 1})
    await _run_of_alarms(clock, HOUR_MAX + 5)

    clock.now += 30
    event = await _alarm(sender="Stranger", key=STRANGER, msg_type="PRIV")

    assert event is not None and event.throttled


@pytest.mark.asyncio
async def test_alarms_sound_again_an_hour_after_a_run(test_db, clock, push):
    await _run_of_alarms(clock, 80)

    clock.now += 3700
    event = await _alarm(sender="Later")

    assert event is not None and not event.throttled


@pytest.mark.asyncio
async def test_a_long_run_does_not_silence_the_next_day(test_db, clock, push):
    # One alarm every 3 minutes for six hours: never 20 in an hour.
    events = await _run_of_alarms(clock, 120, gap=181.0)

    assert [i for i, e in enumerate(events) if e.throttled] == []


@pytest.mark.asyncio
async def test_acknowledging_lets_alarms_sound_again(test_db, clock, push):
    events = await _run_of_alarms(clock, HOUR_MAX + 3)
    assert events[-1].throttled

    await acknowledge_all()
    clock.now += 61
    event = await _alarm(sender="AfterAck")

    assert event is not None and not event.throttled


@pytest.mark.asyncio
async def test_one_push_says_that_further_alarms_are_silent(test_db, clock, push):
    await _run_of_alarms(clock, HOUR_MAX + 6)

    held = [c for c in push.await_args_list if c.kwargs.get("tag") == "meshcore-distress-held"]
    assert len(held) == 1
    assert push.await_count == HOUR_MAX + 1


@pytest.mark.asyncio
async def test_a_restart_does_not_forget_the_alarms_of_the_last_hour(test_db, clock, push):
    await _run_of_alarms(clock, HOUR_MAX)
    distress_service.reset()  # what a restart leaves: the stored alerts

    clock.now += 13
    event = await _alarm(sender="AfterRestart")

    assert event is not None and event.throttled
    assert len(await DistressRepository.list_events(open_only=True)) == HOUR_MAX + 1
