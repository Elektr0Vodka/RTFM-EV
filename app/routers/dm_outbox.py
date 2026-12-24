"""DM outbox ("Send later"): queue a direct message, list, cancel, send now.

Queueing, listing and cancelling never transmit. A queued message goes on air
later, from the worker in ``app/services/dm_outbox.py``, through the normal DM
send path.
"""

import logging
import re
import time

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app import message_codec
from app.meshcomod_contact import is_meshcomod_command_contact
from app.models import CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM, CONTACT_TYPE_SENSOR
from app.repository.contacts import ContactRepository
from app.repository.dm_outbox import DmOutboxRepository, OutboxItem, OutboxMode
from app.services.dm_outbox import MAX_ITEMS_PER_CONTACT, dm_outbox_service
from app.services.message_send import _require_text_fits_radio
from app.services.radio_runtime import radio_runtime as radio_manager

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/dm-outbox", tags=["dm-outbox"])

_HEX_KEY = re.compile(r"[0-9a-f]{64}")
# A set time may lie this far in the past (clock differences, a slow click).
_PAST_TOLERANCE_SECONDS = 60


class OutboxCreateRequest(BaseModel):
    contact_key: str = Field(description="Recipient public key (64-char hex)")
    text: str = Field(min_length=1)
    mode: OutboxMode = Field(description="when_heard or at_time")
    send_at: int | None = Field(default=None, description="Unix time to send at (at_time only)")
    smaz: bool = Field(default=False, description="Send compressed when that is smaller")


@router.get("", response_model=list[OutboxItem])
async def list_outbox() -> list[OutboxItem]:
    """Every message in the outbox, for all contacts, oldest first."""
    return await dm_outbox_service.list_items()


@router.post("", response_model=OutboxItem)
async def create_outbox_item(request: OutboxCreateRequest) -> OutboxItem:
    """Queue a direct message to be sent later. Nothing is transmitted by this call."""
    key = request.contact_key.strip().lower()
    if not _HEX_KEY.fullmatch(key):
        raise HTTPException(status_code=422, detail="contact_key must be 64-char hex")
    contact = await ContactRepository.get_by_key(key)
    if contact is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    if is_meshcomod_command_contact(key) or contact.type in (
        CONTACT_TYPE_REPEATER,
        CONTACT_TYPE_ROOM,
    ):
        raise HTTPException(
            status_code=422,
            detail="Send later is for messages to people, not commands or room posts",
        )

    text = request.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Message text is empty")
    wire_text = text
    if request.smaz and contact.type != CONTACT_TYPE_SENSOR:
        wire_text = message_codec.compress_outgoing(text)
    _require_text_fits_radio(wire_text)

    send_at: int | None = None
    if request.mode == "at_time":
        if request.send_at is None:
            raise HTTPException(status_code=422, detail="send_at is required for at_time")
        if request.send_at < int(time.time()) - _PAST_TOLERANCE_SECONDS:
            raise HTTPException(status_code=422, detail="send_at lies in the past")
        send_at = request.send_at

    if await DmOutboxRepository.count_for_contact(key) >= MAX_ITEMS_PER_CONTACT:
        raise HTTPException(
            status_code=409,
            detail=f"The outbox holds at most {MAX_ITEMS_PER_CONTACT} messages per contact",
        )

    return await dm_outbox_service.create(
        contact_key=key, text=text, smaz=request.smaz, mode=request.mode, send_at=send_at
    )


@router.delete("/{item_id}")
async def cancel_outbox_item(item_id: int) -> dict:
    """Remove a message from the outbox. A try already on air is not recalled."""
    if not await dm_outbox_service.cancel(item_id):
        raise HTTPException(status_code=404, detail="Outbox message not found")
    return {"status": "ok"}


@router.post("/{item_id}/send-now", response_model=OutboxItem)
async def send_outbox_item_now(item_id: int) -> OutboxItem:
    """Send a waiting or failed message as soon as the send slot is free."""
    radio_manager.require_connected()
    if await DmOutboxRepository.get(item_id) is None:
        raise HTTPException(status_code=404, detail="Outbox message not found")
    if not await dm_outbox_service.send_now(item_id):
        raise HTTPException(status_code=409, detail="This message is being sent already")
    item = next((i for i in await dm_outbox_service.list_items() if i.id == item_id), None)
    if item is None:
        raise HTTPException(status_code=404, detail="Outbox message not found")
    return item
