"""DM outbox ("Send later"): direct messages that wait for a moment to be sent.

A waiting message is released on a fresh sighting of its contact
(``when_heard``: a new incoming DM, or an advert newer than the ones already
received, see ``repository/dm_outbox.py``) or when its time arrives
(``at_time``). A release is one normal DM send through
``message_send.py``, so send spacing, ACK tracking and the normal retries of a
DM all apply. When that send ends without an ACK the message goes back to
waiting with a growing delay, up to ``MAX_ATTEMPTS`` tries, and is then failed.

Rules that keep this from flooding the air:

- nothing is released while the radio is disconnected or still being set up;
- one release per worker pass, and one message per contact on air at a time;
  a message between two tries holds back the contact's later messages;
- after a failed try the contact's ``when_heard`` messages wait for a new
  sighting, so a contact that did not answer is not tried again blind.

Everything is stored in ``dm_outbox`` (migration _194), so a restart loses
nothing: a try that was on air during the restart counts as failed.
"""

import asyncio
import logging
import time

from fastapi import HTTPException

from app.models import Contact, Message
from app.outbound_guard import OutboundPath, check_outbound
from app.radio import RadioOperationBusyError
from app.repository.contacts import ContactRepository
from app.repository.dm_outbox import ACTIVE_STATES, DmOutboxRepository, OutboxItem, OutboxMode
from app.repository.messages import MessageRepository
from app.services.radio_runtime import radio_runtime as radio_manager
from app.websocket import broadcast_error, broadcast_event

logger = logging.getLogger(__name__)

# Tries per message; each try is one normal DM send with its own retries.
MAX_ATTEMPTS = 5
# Wait after try 1, 2, 3 and 4 before the next one.
BACKOFF_SECONDS: tuple[int, ...] = (120, 300, 900, 1800)
TICK_SECONDS = 5.0
# A try that has no verdict after this long counts as failed (safety net; the
# send path normally marks the message failed well before).
SETTLE_TIMEOUT_SECONDS = 300
MAX_ITEMS_PER_CONTACT = 20

NO_ACK_ERROR = "No ACK"
RESTART_ERROR = "Interrupted by a restart"


def backoff_seconds(attempt_count: int) -> int:
    """Delay after the ``attempt_count``-th failed try (1-based)."""
    index = max(0, min(attempt_count, len(BACKOFF_SECONDS)) - 1)
    return BACKOFF_SECONDS[index]


def is_due(item: OutboxItem, now: int) -> bool:
    """True when a waiting message may be sent now."""
    if item.state != "waiting":
        return False
    if item.forced:
        return True
    if item.next_attempt_at is not None and now < item.next_attempt_at:
        return False
    if item.mode == "at_time":
        return item.send_at is not None and now >= item.send_at
    return item.heard_at is not None


async def _send_new(item: OutboxItem, contact: Contact) -> Message:
    from app.event_handlers import track_pending_ack
    from app.services.message_send import send_direct_message_to_contact

    return await send_direct_message_to_contact(
        contact=contact,
        text=item.text,
        radio_manager=radio_manager,
        broadcast_fn=broadcast_event,
        track_pending_ack_fn=track_pending_ack,
        now_fn=time.time,
        error_broadcast_fn=broadcast_error,
        smaz=item.smaz,
    )


async def _send_again(previous: Message, contact: Contact) -> Message:
    """Replace the chat row of the previous try with a new send."""
    from app.event_handlers import track_pending_ack
    from app.services import dm_ack_tracker
    from app.services.message_send import resend_direct_message_record

    # Should a retry loop of the previous try still run, it must not send again.
    dm_ack_tracker.mark_message_deleted(previous.id)
    response = await resend_direct_message_record(
        message=previous,
        contact=contact,
        radio_manager=radio_manager,
        broadcast_fn=broadcast_event,
        track_pending_ack_fn=track_pending_ack,
        now_fn=time.time,
    )
    return response.message


class DmOutboxService:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._wake: asyncio.Event | None = None
        # False once a pass found nothing waiting; the loop then idles without
        # touching the database until something is queued.
        self._active = True

    def reset(self) -> None:
        """Forget the idle flag (tests)."""
        self._active = True

    # -- API side -----------------------------------------------------------

    async def list_items(self) -> list[OutboxItem]:
        items = await DmOutboxRepository.list_all()
        for item in items:
            item.max_attempts = MAX_ATTEMPTS
        return items

    async def create(
        self, *, contact_key: str, text: str, smaz: bool, mode: OutboxMode, send_at: int | None
    ) -> OutboxItem:
        # The worker that sends it is another task, so check on the way in.
        check_outbound(OutboundPath.DM_OUTBOX)
        item = await DmOutboxRepository.create(
            contact_key=contact_key,
            text=text,
            smaz=smaz,
            mode=mode,
            send_at=send_at,
            now=int(time.time()),
        )
        item.max_attempts = MAX_ATTEMPTS
        logger.info(
            "DM outbox: queued message %d for %s (%s)", item.id, item.contact_key[:12], mode
        )
        self._kick()
        await self.broadcast()
        return item

    async def cancel(self, item_id: int) -> bool:
        removed = await DmOutboxRepository.delete(item_id)
        if removed:
            logger.info("DM outbox: message %d cancelled", item_id)
            await self.broadcast()
        return removed

    async def send_now(self, item_id: int) -> bool:
        """Make a waiting or failed message due at once. False when it is on air already."""
        check_outbound(OutboundPath.DM_OUTBOX)
        forced = await DmOutboxRepository.force(item_id)
        if forced:
            self._kick()
            await self.broadcast()
        return forced

    async def broadcast(self) -> None:
        items = await self.list_items()
        broadcast_event("dm_outbox", {"items": [item.model_dump(mode="json") for item in items]})

    # -- Worker -------------------------------------------------------------

    def _kick(self) -> None:
        self._active = True
        if self._wake is not None:
            self._wake.set()

    async def recover(self, now: int | None = None) -> None:
        """After a start: a try that was on air has no retry loop left to settle it."""
        now = int(time.time()) if now is None else now
        changed = False
        for item in await DmOutboxRepository.list_all():
            if item.state != "sending":
                continue
            message = (
                await MessageRepository.get_by_id(item.message_id) if item.message_id else None
            )
            if message is not None and message.acked > 0:
                await DmOutboxRepository.delete(item.id)
            else:
                await self._fail_try(item, RESTART_ERROR, now)
            changed = True
        if changed:
            await self.broadcast()

    async def tick(self, now: int | None = None) -> None:
        """One worker pass: settle tries that got a verdict, then release at most one message."""
        now = int(time.time()) if now is None else now
        changed = await self._settle(now)
        items = await DmOutboxRepository.list_all()
        self._active = any(item.state in ACTIVE_STATES for item in items)
        if radio_manager.is_connected and radio_manager.is_setup_complete:
            # Contacts whose oldest unfinished message is on air or between two
            # tries: their later messages wait, so the order is kept.
            held = {item.contact_key for item in items if item.state == "sending"}
            for item in items:
                if item.contact_key in held:
                    continue
                if is_due(item, now):
                    changed = await self._release(item, now) or changed
                    break
                if item.state == "waiting" and item.attempt_count > 0:
                    held.add(item.contact_key)
        if changed:
            await self.broadcast()

    async def _settle(self, now: int) -> bool:
        changed = False
        for item in await DmOutboxRepository.list_all():
            if item.message_id is None:
                continue
            message = await MessageRepository.get_by_id(item.message_id)
            if message is not None and message.acked > 0:
                # Delivered, also when the ACK came in late after a failed try.
                await DmOutboxRepository.delete(item.id)
                logger.info("DM outbox: message %d delivered", item.id)
                changed = True
                continue
            if item.state != "sending":
                continue
            if message is None:
                # The chat row of the try was deleted: the message is not wanted any more.
                await DmOutboxRepository.delete(item.id)
                changed = True
            elif (
                message.failed_at is not None
                or now - (item.last_attempt_at or 0) > SETTLE_TIMEOUT_SECONDS
            ):
                await self._fail_try(item, NO_ACK_ERROR, now)
                changed = True
        return changed

    async def _fail_try(self, item: OutboxItem, error: str, now: int) -> None:
        count = item.attempt_count
        if count >= MAX_ATTEMPTS:
            await DmOutboxRepository.mark_try_failed(
                item.id,
                state="failed",
                attempt_count=count,
                next_attempt_at=None,
                last_error=error,
                now=now,
            )
            logger.info("DM outbox: message %d failed after %d tries (%s)", item.id, count, error)
        else:
            await DmOutboxRepository.mark_try_failed(
                item.id,
                state="waiting",
                attempt_count=count,
                next_attempt_at=now + backoff_seconds(count),
                last_error=error,
                now=now,
            )
            logger.info(
                "DM outbox: try %d of %d for message %d failed (%s)",
                count,
                MAX_ATTEMPTS,
                item.id,
                error,
            )
        await DmOutboxRepository.rearm_when_heard(item.contact_key, now=now)

    async def _release(self, item: OutboxItem, now: int) -> bool:
        contact = await ContactRepository.get_by_key(item.contact_key)
        if contact is None:
            await DmOutboxRepository.delete(item.id)
            return True
        previous = await MessageRepository.get_by_id(item.message_id) if item.message_id else None
        logger.info(
            "DM outbox: sending message %d to %s (try %d of %d)",
            item.id,
            item.contact_key[:12],
            item.attempt_count + 1,
            MAX_ATTEMPTS,
        )
        counted = item.model_copy(update={"attempt_count": item.attempt_count + 1})
        try:
            if previous is not None and previous.outgoing and previous.acked == 0:
                message = await _send_again(previous, contact)
            else:
                message = await _send_new(item, contact)
        except RadioOperationBusyError:
            # Not a try: the radio was doing something else. Next pass.
            return False
        except HTTPException as exc:
            await self._fail_try(counted, str(exc.detail), now)
            return True
        except Exception as exc:
            logger.exception("DM outbox: sending message %d failed", item.id)
            await self._fail_try(counted, str(exc) or type(exc).__name__, now)
            return True

        if message.acked > 0:
            await DmOutboxRepository.delete(item.id)
        else:
            await DmOutboxRepository.mark_sending(item.id, message_id=message.id, now=now)
        return True

    async def _loop(self) -> None:
        self._wake = asyncio.Event()
        try:
            await self.recover()
        except Exception:
            logger.exception("DM outbox: recovery after start failed")
        while True:
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=TICK_SECONDS)
            except TimeoutError:
                pass
            self._wake.clear()
            if not self._active:
                continue
            try:
                await self.tick()
            except Exception:
                logger.exception("DM outbox: worker pass failed")

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None


dm_outbox_service = DmOutboxService()
