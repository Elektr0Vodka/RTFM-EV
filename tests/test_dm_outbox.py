"""DM outbox: release triggers, backoff, restart recovery, cancel, API, residency."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.migrations._194_create_dm_outbox import migrate
from app.radio import RadioOperationBusyError
from app.repository import dm_outbox as dm_outbox_repo
from app.repository.advert_events import AdvertEventRepository
from app.repository.contacts import ContactRepository
from app.repository.dm_outbox import DmOutboxRepository
from app.repository.messages import MessageRepository
from app.routers import dm_outbox as dm_outbox_router
from app.routers.dm_outbox import OutboxCreateRequest
from app.services import dm_outbox as dm_outbox_module
from app.services.dm_outbox import (
    BACKOFF_SECONDS,
    MAX_ATTEMPTS,
    MAX_ITEMS_PER_CONTACT,
    NO_ACK_ERROR,
    RESTART_ERROR,
    SETTLE_TIMEOUT_SECONDS,
    backoff_seconds,
    dm_outbox_service,
)

NOW = 1_800_000_000
ALICE = "a11ce0" + "0" * 58
BOB = "b0b000" + "1" * 58
REPEATER = "4e9ea7" + "2" * 58


@pytest.fixture
async def outbox(test_db):
    """Outbox on the test database, a connected fake radio, recorded sends."""
    original_db = dm_outbox_repo.db
    dm_outbox_repo.db = test_db
    dm_outbox_service.reset()
    sent: list[tuple[str, str, str]] = []

    async def send_new(item, contact):
        message_id = await MessageRepository.create(
            msg_type="PRIV",
            text=item.text,
            received_at=NOW,
            conversation_key=contact.public_key,
            sender_timestamp=NOW + len(sent),
            outgoing=True,
        )
        sent.append(("new", contact.public_key, item.text))
        return await MessageRepository.get_by_id(message_id)

    async def send_again(previous, contact):
        await MessageRepository.delete_by_id(previous.id)
        message_id = await MessageRepository.create(
            msg_type="PRIV",
            text=previous.text,
            received_at=NOW,
            conversation_key=contact.public_key,
            sender_timestamp=NOW + len(sent),
            outgoing=True,
        )
        sent.append(("again", contact.public_key, previous.text))
        return await MessageRepository.get_by_id(message_id)

    radio = SimpleNamespace(
        is_connected=True, is_setup_complete=True, require_connected=lambda: None
    )
    with (
        patch.object(dm_outbox_module, "_send_new", side_effect=send_new) as new_mock,
        patch.object(dm_outbox_module, "_send_again", side_effect=send_again),
        patch.object(dm_outbox_module, "radio_manager", radio),
        patch.object(dm_outbox_router, "radio_manager", radio),
        patch("app.websocket.ws_manager.broadcast", new_callable=AsyncMock) as ws,
    ):
        yield SimpleNamespace(sent=sent, radio=radio, ws=ws, send_new=new_mock)
    dm_outbox_repo.db = original_db


async def _contact(key: str, *, name: str = "Alice", type_: int = 1, last_seen=None) -> None:
    await ContactRepository.upsert(
        {"public_key": key, "name": name, "type": type_, "last_seen": last_seen}
    )


_transmissions = iter(range(1, 10_000))


async def _advert(key: str, *, heard: int, clock: int) -> None:
    """Store an advert of ``key``, received at ``heard``, with the node's own time ``clock``."""
    await AdvertEventRepository.record(
        transmission_id=next(_transmissions),
        public_key=key,
        timestamp=heard,
        path_len=0,
        path_hex="",
        sender_timestamp=clock,
    )


async def _incoming_dm(key: str, *, received: int, text: str = "hi") -> None:
    await MessageRepository.create(
        msg_type="PRIV",
        text=text,
        received_at=received,
        conversation_key=key,
        sender_timestamp=received,
        outgoing=False,
    )


async def _queue(key: str = ALICE, text: str = "hello", mode="when_heard", send_at=None):
    return await DmOutboxRepository.create(
        contact_key=key, text=text, smaz=False, mode=mode, send_at=send_at, now=NOW
    )


async def _only_item():
    items = await DmOutboxRepository.list_all()
    assert len(items) == 1
    return items[0]


# -- release triggers -------------------------------------------------------


async def test_when_heard_waits_until_the_contact_is_heard_after_queueing(outbox):
    # Heard just before the message was queued: that reception does not count.
    await _contact(ALICE, last_seen=NOW - 5)
    await _advert(ALICE, heard=NOW - 5, clock=NOW - 5)
    await _incoming_dm(ALICE, received=NOW - 5, text="earlier")
    await _queue()

    await dm_outbox_service.tick(NOW + 10)
    assert outbox.sent == []

    await _advert(ALICE, heard=NOW + 20, clock=NOW + 20)
    await dm_outbox_service.tick(NOW + 21)
    assert outbox.sent == [("new", ALICE, "hello")]
    item = await _only_item()
    assert item.state == "sending"
    assert item.attempt_count == 1
    assert item.message_id is not None


async def test_an_incoming_dm_releases_a_when_heard_message(outbox):
    await _contact(ALICE)
    await _queue()
    await _incoming_dm(ALICE, received=NOW + 30)

    await dm_outbox_service.tick(NOW + 31)
    assert outbox.sent == [("new", ALICE, "hello")]


async def test_an_advert_that_is_not_newer_than_the_stored_ones_is_no_sighting(outbox):
    await _contact(ALICE)
    # The node's clock runs behind, as clocks without a time source do.
    await _advert(ALICE, heard=NOW - 3600, clock=NOW - 90_000)
    await _advert(ALICE, heard=NOW - 600, clock=NOW - 87_000)
    await _queue()

    # Received after queueing, but its own time is older than, or equal to, the newest stored.
    await _advert(ALICE, heard=NOW + 10, clock=NOW - 90_000)
    await _advert(ALICE, heard=NOW + 20, clock=NOW - 87_000)
    # Updating the contact row alone is not a sighting either.
    await ContactRepository.touch_last_seen(ALICE, NOW + 20)
    await dm_outbox_service.tick(NOW + 30)
    assert outbox.sent == []

    await _advert(ALICE, heard=NOW + 40, clock=NOW - 86_000)
    await dm_outbox_service.tick(NOW + 41)
    assert outbox.sent == [("new", ALICE, "hello")]


async def test_without_a_stored_advert_the_adverts_own_time_must_follow_the_queueing(outbox):
    await _contact(ALICE)
    await _queue()

    await _advert(ALICE, heard=NOW + 10, clock=NOW - 5000)
    await dm_outbox_service.tick(NOW + 11)
    assert outbox.sent == []

    await _advert(ALICE, heard=NOW + 20, clock=NOW + 15)
    await dm_outbox_service.tick(NOW + 21)
    assert len(outbox.sent) == 1


async def test_at_time_waits_for_its_time(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW + 600)

    await dm_outbox_service.tick(NOW + 599)
    assert outbox.sent == []
    await dm_outbox_service.tick(NOW + 600)
    assert outbox.sent == [("new", ALICE, "hello")]


async def test_nothing_is_sent_while_the_radio_is_disconnected_or_setting_up(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)

    outbox.radio.is_connected = False
    await dm_outbox_service.tick(NOW + 60)
    assert outbox.sent == []

    outbox.radio.is_connected = True
    outbox.radio.is_setup_complete = False
    await dm_outbox_service.tick(NOW + 61)
    assert outbox.sent == []
    assert (await _only_item()).attempt_count == 0

    # A missed time is sent late, once the radio is back.
    outbox.radio.is_setup_complete = True
    await dm_outbox_service.tick(NOW + 62)
    assert len(outbox.sent) == 1


async def test_one_release_per_pass_and_one_message_per_contact_on_air(outbox):
    await _contact(ALICE)
    await _contact(BOB, name="Bob")
    await _queue(ALICE, "a1", mode="at_time", send_at=NOW)
    await _queue(ALICE, "a2", mode="at_time", send_at=NOW)
    await _queue(BOB, "b1", mode="at_time", send_at=NOW)

    await dm_outbox_service.tick(NOW + 1)
    assert outbox.sent == [("new", ALICE, "a1")]

    # Alice has a message on air, so her second one waits; Bob's goes.
    await dm_outbox_service.tick(NOW + 2)
    assert outbox.sent[1:] == [("new", BOB, "b1")]
    await dm_outbox_service.tick(NOW + 3)
    assert len(outbox.sent) == 2

    # Alice's first message is delivered: it leaves the outbox and the next one goes.
    first = next(i for i in await DmOutboxRepository.list_all() if i.text == "a1")
    await MessageRepository.increment_ack_count(first.message_id)
    await dm_outbox_service.tick(NOW + 4)
    assert outbox.sent[2:] == [("new", ALICE, "a2")]
    assert "a1" not in {i.text for i in await DmOutboxRepository.list_all()}


async def test_radio_busy_is_not_a_try(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    outbox.send_new.side_effect = RadioOperationBusyError("busy")

    await dm_outbox_service.tick(NOW + 1)
    item = await _only_item()
    assert item.state == "waiting"
    assert item.attempt_count == 0
    assert item.next_attempt_at is None


# -- backoff ----------------------------------------------------------------


def test_backoff_grows_and_stops_at_the_last_step():
    assert [backoff_seconds(n) for n in range(1, MAX_ATTEMPTS)] == list(BACKOFF_SECONDS)
    assert list(BACKOFF_SECONDS) == sorted(BACKOFF_SECONDS)
    assert backoff_seconds(99) == BACKOFF_SECONDS[-1]


async def test_no_ack_retries_with_growing_backoff_then_fails(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    now = NOW

    for attempt in range(1, MAX_ATTEMPTS + 1):
        await dm_outbox_service.tick(now)
        item = await _only_item()
        assert item.state == "sending"
        assert item.attempt_count == attempt
        assert len(outbox.sent) == attempt
        # A retry replaces the failed chat row instead of adding a second one.
        assert outbox.sent[-1][0] == ("new" if attempt == 1 else "again")

        await MessageRepository.mark_failed(item.message_id, now + 30)
        now += 31
        await dm_outbox_service.tick(now)
        item = await _only_item()
        assert item.last_error == NO_ACK_ERROR
        if attempt < MAX_ATTEMPTS:
            assert item.state == "waiting"
            assert item.next_attempt_at == now + BACKOFF_SECONDS[attempt - 1]
            # Not before the backoff is over.
            await dm_outbox_service.tick(item.next_attempt_at - 1)
            assert len(outbox.sent) == attempt
            now = item.next_attempt_at

    item = await _only_item()
    assert item.state == "failed"
    assert item.next_attempt_at is None
    await dm_outbox_service.tick(now + 86_400)
    assert len(outbox.sent) == MAX_ATTEMPTS


async def test_when_heard_retry_needs_a_new_reception_after_the_backoff(outbox):
    await _contact(ALICE)
    await _queue()
    await _queue(text="second")
    await _advert(ALICE, heard=NOW + 5, clock=NOW + 5)

    await dm_outbox_service.tick(NOW + 6)
    first = next(i for i in await DmOutboxRepository.list_all() if i.text == "hello")
    await MessageRepository.mark_failed(first.message_id, NOW + 40)
    await dm_outbox_service.tick(NOW + 41)

    # The old reception does not release the retry, nor the contact's second message.
    await dm_outbox_service.tick(NOW + 41 + BACKOFF_SECONDS[0] + 1)
    assert len(outbox.sent) == 1

    # Heard again during the backoff: still waits for the backoff to end.
    await _advert(ALICE, heard=NOW + 60, clock=NOW + 60)
    await dm_outbox_service.tick(NOW + 61)
    assert len(outbox.sent) == 1
    await dm_outbox_service.tick(NOW + 41 + BACKOFF_SECONDS[0])
    assert outbox.sent[-1] == ("again", ALICE, "hello")


async def test_a_send_error_counts_as_a_try(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    outbox.send_new.side_effect = HTTPException(status_code=422, detail="Failed to send message")

    await dm_outbox_service.tick(NOW + 1)
    item = await _only_item()
    assert item.state == "waiting"
    assert item.attempt_count == 1
    assert item.last_error == "Failed to send message"
    assert item.next_attempt_at == NOW + 1 + BACKOFF_SECONDS[0]


async def test_a_try_without_a_verdict_times_out(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    await dm_outbox_service.tick(NOW)

    await dm_outbox_service.tick(NOW + SETTLE_TIMEOUT_SECONDS)
    assert (await _only_item()).state == "sending"
    await dm_outbox_service.tick(NOW + SETTLE_TIMEOUT_SECONDS + 1)
    assert (await _only_item()).state == "waiting"


async def test_a_late_ack_after_a_failed_try_removes_the_message(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    await dm_outbox_service.tick(NOW)
    item = await _only_item()
    await MessageRepository.mark_failed(item.message_id, NOW + 30)
    await dm_outbox_service.tick(NOW + 31)
    assert (await _only_item()).state == "waiting"

    await MessageRepository.increment_ack_count(item.message_id)
    await dm_outbox_service.tick(NOW + 40)
    assert await DmOutboxRepository.list_all() == []
    assert len(outbox.sent) == 1


# -- restart recovery -------------------------------------------------------


async def test_waiting_messages_survive_a_restart(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW + 600)

    # A new process: a fresh service object over the same stored rows.
    restarted = dm_outbox_module.DmOutboxService()
    await restarted.recover(NOW + 100)
    assert (await _only_item()).state == "waiting"
    await restarted.tick(NOW + 600)
    assert outbox.sent == [("new", ALICE, "hello")]


async def test_a_try_on_air_during_a_restart_counts_as_failed(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    await dm_outbox_service.tick(NOW)

    restarted = dm_outbox_module.DmOutboxService()
    await restarted.recover(NOW + 50)
    item = await _only_item()
    assert item.state == "waiting"
    assert item.attempt_count == 1
    assert item.last_error == RESTART_ERROR
    assert item.next_attempt_at == NOW + 50 + BACKOFF_SECONDS[0]


async def test_a_try_acked_before_the_restart_is_removed(outbox):
    await _contact(ALICE)
    await _queue(mode="at_time", send_at=NOW)
    await dm_outbox_service.tick(NOW)
    await MessageRepository.increment_ack_count((await _only_item()).message_id)

    await dm_outbox_module.DmOutboxService().recover(NOW + 50)
    assert await DmOutboxRepository.list_all() == []


# -- cancel, send now, API --------------------------------------------------


async def test_cancel_removes_a_waiting_message_and_nothing_is_sent(outbox):
    await _contact(ALICE)
    item = await _queue(mode="at_time", send_at=NOW + 60)

    assert await dm_outbox_router.cancel_outbox_item(item.id) == {"status": "ok"}
    await dm_outbox_service.tick(NOW + 120)
    assert outbox.sent == []
    assert await DmOutboxRepository.list_all() == []

    with pytest.raises(HTTPException) as exc:
        await dm_outbox_router.cancel_outbox_item(item.id)
    assert exc.value.status_code == 404


async def test_send_now_releases_at_once_and_restarts_a_failed_message(outbox):
    await _contact(ALICE)
    item = await _queue()

    forced = await dm_outbox_router.send_outbox_item_now(item.id)
    assert forced.forced is True
    await dm_outbox_service.tick(NOW + 1)
    assert len(outbox.sent) == 1

    # On air already: refused.
    with pytest.raises(HTTPException) as exc:
        await dm_outbox_router.send_outbox_item_now(item.id)
    assert exc.value.status_code == 409

    await DmOutboxRepository.mark_try_failed(
        item.id,
        state="failed",
        attempt_count=MAX_ATTEMPTS,
        next_attempt_at=None,
        last_error=NO_ACK_ERROR,
        now=NOW + 2,
    )
    again = await dm_outbox_router.send_outbox_item_now(item.id)
    assert (again.state, again.attempt_count) == ("waiting", 0)
    await dm_outbox_service.tick(NOW + 3)
    assert len(outbox.sent) == 2


async def test_create_validates_and_broadcasts(outbox):
    await _contact(ALICE)
    await _contact(REPEATER, name="Hill", type_=2)

    with patch("app.routers.dm_outbox.time.time", return_value=NOW):
        created = await dm_outbox_router.create_outbox_item(
            OutboxCreateRequest(contact_key=ALICE.upper(), text="  see you  ", mode="when_heard")
        )
        assert (created.text, created.state, created.max_attempts) == (
            "see you",
            "waiting",
            MAX_ATTEMPTS,
        )
        assert created.contact_name == "Alice"
        event_type, payload = outbox.ws.call_args.args
        assert event_type == "dm_outbox"
        assert [i["id"] for i in payload["items"]] == [created.id]
        assert "heard_after" not in payload["items"][0]

        bad = [
            (OutboxCreateRequest(contact_key="zz", text="x", mode="when_heard"), 422),
            (OutboxCreateRequest(contact_key=BOB, text="x", mode="when_heard"), 404),
            (OutboxCreateRequest(contact_key=REPEATER, text="x", mode="when_heard"), 422),
            (OutboxCreateRequest(contact_key=ALICE, text="   ", mode="when_heard"), 422),
            (OutboxCreateRequest(contact_key=ALICE, text="x" * 400, mode="when_heard"), 422),
            (OutboxCreateRequest(contact_key=ALICE, text="x", mode="at_time"), 422),
            (
                OutboxCreateRequest(
                    contact_key=ALICE, text="x", mode="at_time", send_at=NOW - 3600
                ),
                422,
            ),
        ]
        for request, status in bad:
            with pytest.raises(HTTPException) as exc:
                await dm_outbox_router.create_outbox_item(request)
            assert exc.value.status_code == status, request

        for _ in range(MAX_ITEMS_PER_CONTACT - 1):
            await _queue()
        with pytest.raises(HTTPException) as exc:
            await dm_outbox_router.create_outbox_item(
                OutboxCreateRequest(contact_key=ALICE, text="x", mode="when_heard")
            )
        assert exc.value.status_code == 409

    assert len(await dm_outbox_router.list_outbox()) == MAX_ITEMS_PER_CONTACT
    assert outbox.sent == []


async def test_deleting_the_contact_removes_its_waiting_messages(outbox):
    await _contact(ALICE)
    await _queue()
    await ContactRepository.delete(ALICE)
    assert await DmOutboxRepository.list_all() == []


# -- radio residency --------------------------------------------------------


async def test_a_contact_with_a_waiting_message_stays_in_the_radio_working_set(outbox):
    from app.radio_sync import RESIDENCY_OUTBOX, get_radio_residency

    # Never DM-active and never advertised: not selected on its own.
    await _contact(ALICE)
    assert [c.public_key for c, _ in await get_radio_residency()] == []

    item = await _queue(mode="at_time", send_at=NOW + 600)
    assert [(c.public_key, r) for c, r in await get_radio_residency()] == [
        (ALICE, RESIDENCY_OUTBOX)
    ]

    await DmOutboxRepository.mark_try_failed(
        item.id,
        state="failed",
        attempt_count=MAX_ATTEMPTS,
        next_attempt_at=None,
        last_error=NO_ACK_ERROR,
        now=NOW,
    )
    assert await get_radio_residency() == []


# -- migration --------------------------------------------------------------


async def test_migration_194_is_idempotent(test_db):
    async with test_db.tx() as conn:
        await migrate(conn)
        await migrate(conn)
        async with conn.execute("PRAGMA table_info(dm_outbox)") as cursor:
            columns = {row[1] for row in await cursor.fetchall()}
    assert {"contact_key", "mode", "send_at", "state", "attempt_count", "next_attempt_at"} <= (
        columns
    )


async def test_after_a_failed_try_only_an_advert_newer_than_any_seen_releases_again(outbox):
    await _contact(ALICE)
    await _advert(ALICE, heard=NOW - 600, clock=NOW - 600)
    await _queue()
    await _advert(ALICE, heard=NOW + 10, clock=NOW + 10)
    await dm_outbox_service.tick(NOW + 11)
    item = await _only_item()
    await MessageRepository.mark_failed(item.message_id, NOW + 40)
    await dm_outbox_service.tick(NOW + 41)
    after_backoff = NOW + 41 + BACKOFF_SECONDS[0]

    # Received again later, with the time of the advert that released the first try.
    await _advert(ALICE, heard=after_backoff + 5, clock=NOW + 10)
    await dm_outbox_service.tick(after_backoff + 6)
    assert len(outbox.sent) == 1

    await _advert(ALICE, heard=after_backoff + 20, clock=after_backoff + 20)
    await dm_outbox_service.tick(after_backoff + 21)
    assert len(outbox.sent) == 2


async def test_send_now_and_a_set_time_need_no_sighting(outbox):
    await _contact(ALICE)
    waiting = await _queue()
    await _queue(text="timed", mode="at_time", send_at=NOW + 60)

    await dm_outbox_service.tick(NOW + 60)
    assert outbox.sent == [("new", ALICE, "timed")]
    timed = next(i for i in await DmOutboxRepository.list_all() if i.text == "timed")
    await MessageRepository.increment_ack_count(timed.message_id)

    await dm_outbox_router.send_outbox_item_now(waiting.id)
    await dm_outbox_service.tick(NOW + 61)
    assert outbox.sent[-1] == ("new", ALICE, "hello")
