"""Distress alarms: which ones still sound during and after a run of alarms."""

import time
from unittest.mock import AsyncMock, patch

import pytest

from app.repository import ContactRepository, MessageRepository
from app.repository.distress import DistressRepository
from app.routers.distress import acknowledge as acknowledge_one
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
        msg_type="PRIV",
        text="hi",
        received_at=1,
        conversation_key=FRIEND,
        outgoing=True,
        sent_here=True,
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


@pytest.mark.asyncio
async def test_an_alarm_still_sounds_when_the_contact_cannot_be_looked_up(
    test_db, clock, push, monkeypatch
):
    await _friend(favorite=False)

    async def broken(_key):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(DistressRepository, "wrote_to", broken)

    event = await _alarm(sender="Friend", key=FRIEND, msg_type="PRIV")

    assert event is not None and not event.throttled
    assert push.await_count == 1


@pytest.mark.asyncio
async def test_alarms_dated_ahead_of_the_clock_are_not_counted_after_a_start(test_db, clock, push):
    # Stored while the clock was right; the server then starts with its clock behind.
    await _run_of_alarms(clock, HOUR_MAX)
    await test_db.conn.execute("UPDATE distress_events SET received_at = received_at + 5 * 86400")
    await test_db.conn.commit()
    distress_service.reset()

    clock.now += 13
    event = await _alarm(sender="AfterStart")

    assert event is not None and not event.throttled


@pytest.mark.asyncio
async def test_one_acknowledge_still_counts_after_a_restart(test_db, clock, push):
    events = await _run_of_alarms(clock, HOUR_MAX)
    await acknowledge_one(events[0].id)
    distress_service.reset()

    later = await _run_of_alarms(clock, 5, gap=61.0)

    assert [e.throttled for e in later] == [False] * 5


@pytest.mark.asyncio
async def test_posts_in_a_favourite_room_are_held_like_any_other(test_db, clock, push):
    room = "e3" * 32
    await ContactRepository.upsert({"public_key": room, "name": "Room", "type": 3})
    await ContactRepository.set_favorite(room, True)
    await _run_of_alarms(clock, HOUR_MAX + 2)

    clock.now += 30
    event = await _alarm(sender="Author", key=room, msg_type="PRIV")

    assert event is not None and event.throttled


@pytest.mark.asyncio
async def test_the_held_push_can_be_shown_in_the_users_language(test_db, clock, push):
    await _run_of_alarms(clock, HOUR_MAX + 1)

    held = [c for c in push.await_args_list if c.kwargs.get("tag") == "meshcore-distress-held"]
    assert held[0].kwargs["i18n"] == {
        "title": "push_distress_held_title",
        "body": "push_distress_held_body",
        "params": {"count": HOUR_MAX},
    }


@pytest.mark.asyncio
async def test_our_message_heard_on_air_gives_no_place_of_its_own(test_db, clock, push):
    await _friend(favorite=False)
    await MessageRepository.create(
        msg_type="PRIV", text="hi", received_at=1, conversation_key=FRIEND, outgoing=True
    )
    await _run_of_alarms(clock, HOUR_MAX + 5)

    clock.now += 30
    event = await _alarm(sender="Friend", key=FRIEND, msg_type="PRIV")

    assert event is not None and event.throttled


@pytest.mark.asyncio
async def test_only_the_apps_own_send_marks_a_message_as_sent_here(test_db):
    from app.services.messages import create_outgoing_direct_message

    await create_outgoing_direct_message(
        conversation_key=FRIEND,
        text="from the app",
        sender_timestamp=10,
        received_at=10,
        broadcast_fn=lambda *_a, **_k: None,
    )
    await MessageRepository.create(
        msg_type="PRIV",
        text="heard on air",
        received_at=11,
        conversation_key=STRANGER,
        outgoing=True,
    )

    assert await DistressRepository.wrote_to(FRIEND) is True
    assert await DistressRepository.wrote_to(STRANGER) is False


@pytest.mark.asyncio
async def test_an_ack_cannot_be_given_to_a_message_the_app_did_not_send(test_db):
    from app.services import dm_ack_tracker
    from app.services.dm_ack_apply import apply_dm_ack_code

    msg_id = await MessageRepository.create(
        msg_type="PRIV",
        text="heard on air",
        received_at=11,
        conversation_key=STRANGER,
        outgoing=True,
    )
    dm_ack_tracker._pending_acks.clear()

    # No send registered a code for this row, so any code is only buffered.
    assert await apply_dm_ack_code("deadbeef", broadcast_fn=lambda *_a, **_k: None) is False
    acked, _paths = await MessageRepository.get_ack_and_paths(msg_id)
    assert acked == 0


@pytest.mark.asyncio
async def test_a_failed_lookup_does_not_hold_a_direct_message_when_the_hour_is_full(
    test_db, clock, push, monkeypatch
):
    await _friend()
    await _run_of_alarms(clock, HOUR_MAX + 2)

    async def broken(_key):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(DistressRepository, "wrote_to", broken)
    await ContactRepository.set_favorite(FRIEND, False)

    clock.now += 30
    event = await _alarm(sender="Friend", key=FRIEND, msg_type="PRIV")

    assert event is not None and not event.throttled
