"""Send MCOimg v3 pictures to a channel (GRP_DATA datagram) or a DM (``im3:`` text).

The browser encodes the picture with the vendored upstream encoder
(``frontend/src/vendor/mcoimg/``) and posts the bare v3 body
(``packetNonce | imageHeader | ...``, no ``0x13``). This module is the
authority: it decodes the body with our own decoder (``app/mcoimg_v3.py``),
checks it against the byte budget of the target, refreshes the per-send nonce,
builds the transport form and sends it through the existing send paths.

- Channel: MCO Advanced envelope ``senderNameLen(ULEB128) | senderName | 0x13 |
  body`` as data type ``0x0120``, at most ``MAX_CHANNEL_DATA_BYTES`` in total.
  The outgoing row keeps ``0x13 | body`` in ``messages.app_payload`` so the
  sender sees the picture at once; the echo, when heard, reconciles onto it.
- DM: ``im3:<Base91(0x13 | body)>`` text, at most ``RADIO_MAX_TEXT_BYTES``.
  Whether the MCO app sends DM pictures exactly this way is NOT VERIFIED; our
  decoder reads it either way.
"""

from __future__ import annotations

import base64
import binascii
import logging
import math
import secrets
import time
from typing import Literal

from fastapi import HTTPException

from app import mcoimg_v3
from app.decoder import TXT_TYPE_GROUP_DATA
from app.models import Message
from app.repository import ChannelRepository, ContactRepository, MessageRepository
from app.services.message_send import (
    MAX_CHANNEL_DATA_BYTES,
    RADIO_MAX_TEXT_BYTES,
    send_channel_data_to_channel,
    send_direct_message_to_contact,
)
from app.services.messages import (
    broadcast_message,
    build_message_model,
    format_picture_placeholder,
)
from app.websocket import broadcast_error, broadcast_event

logger = logging.getLogger(__name__)

PictureTarget = Literal["channel", "dm"]


def _uleb128_len(value: int) -> int:
    length = 1
    while value >= 0x80:
        value >>= 7
        length += 1
    return length


def channel_body_budget(sender_name: str) -> int:
    """Largest body (nonce included) that fits one channel datagram for this sender."""
    name_len = len(sender_name.encode("utf-8"))
    return MAX_CHANNEL_DATA_BYTES - _uleb128_len(name_len) - name_len - 1


def dm_body_budget() -> int:
    """Largest body that always fits ``im3:`` + Base91(0x13 | body) in one DM.

    Base91 worst case is 2 characters per 13 bits, so the bound holds for any
    body content, not only the one being sent.
    """
    room = RADIO_MAX_TEXT_BYTES - len(mcoimg_v3.TEXT_PREFIX)
    n = 0
    while 2 * math.ceil(8 * (n + 2) / 13) <= room:
        n += 1
    return n


def build_channel_payload(sender_name: str, body: bytes) -> bytes:
    name = sender_name.encode("utf-8")
    length = len(name)
    prefix = bytearray()
    while True:
        byte = length & 0x7F
        length >>= 7
        if length:
            prefix.append(byte | 0x80)
        else:
            prefix.append(byte)
            break
    return bytes(prefix) + name + bytes([mcoimg_v3.SUBTYPE_VERSION]) + body


def build_dm_text(body: bytes) -> str:
    return mcoimg_v3.text_from_app_payload(bytes([mcoimg_v3.SUBTYPE_VERSION]) + body)


def refresh_nonce(body: bytes) -> bytes:
    """New per-send nonce (first body byte), never equal to the one given."""
    nonce = (body[0] + 1 + secrets.randbelow(255)) & 0xFF
    return bytes([nonce]) + body[1:]


def _decode_body_or_422(body_b64: str) -> bytes:
    try:
        body = base64.b64decode(body_b64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="Picture body is not valid base64") from None
    try:
        mcoimg_v3.decode_body(body)
    except Exception as exc:  # noqa: BLE001 - any decoder fault means "not a v3 picture"
        raise HTTPException(
            status_code=422, detail=f"Picture body is not a valid MCOimg v3 image: {exc}"
        ) from None
    return body


def _require_budget(body: bytes, budget: int, where: str) -> None:
    if len(body) > budget:
        raise HTTPException(
            status_code=422,
            detail=f"Picture is too large for {where}: {len(body)} bytes, at most {budget}.",
        )


async def send_picture(
    *,
    target: PictureTarget,
    key: str,
    body_b64: str,
    radio_manager,
    track_pending_ack_fn,
    temp_radio_slot: int,
) -> Message:
    mc = radio_manager.require_connected()
    body = _decode_body_or_422(body_b64)

    if target == "dm":
        contact = await ContactRepository.get_by_key(key.lower())
        if contact is None or len(contact.public_key) < 64:
            raise HTTPException(status_code=404, detail=f"Contact not found: {key}")
        _require_budget(body, dm_body_budget(), "a direct message")
        text = build_dm_text(refresh_nonce(body))
        logger.info(
            "Sending MCOimg v3 picture to %s (%d bytes)", contact.public_key[:12], len(body)
        )
        return await send_direct_message_to_contact(
            contact=contact,
            text=text,
            radio_manager=radio_manager,
            broadcast_fn=broadcast_event,
            track_pending_ack_fn=track_pending_ack_fn,
            now_fn=time.time,
            error_broadcast_fn=broadcast_error,
            message_repository=MessageRepository,
            contact_repository=ContactRepository,
        )

    channel = await ChannelRepository.get_by_key(key)
    if channel is None:
        raise HTTPException(status_code=404, detail=f"Channel {key} not found in database")
    self_info = getattr(mc, "self_info", None) or {}
    sender_name = str(self_info.get("name") or "")
    our_key = self_info.get("public_key")
    _require_budget(body, channel_body_budget(sender_name), "this channel with your node name")
    body = refresh_nonce(body)
    payload = build_channel_payload(sender_name, body)
    channel_key_upper = key.upper()
    await send_channel_data_to_channel(
        channel=channel,
        channel_key_upper=channel_key_upper,
        key_bytes=bytes.fromhex(key),
        data_type=mcoimg_v3.APP_DATA_TYPE,
        payload=payload,
        radio_manager=radio_manager,
        error_broadcast_fn=broadcast_error,
        temp_radio_slot=temp_radio_slot,
    )

    app_payload = bytes([mcoimg_v3.SUBTYPE_VERSION]) + body
    text = format_picture_placeholder(sender_name or None, app_payload)
    if text is None:  # cannot happen: app_payload starts with SUBTYPE_VERSION
        raise HTTPException(status_code=500, detail="Picture placeholder could not be built")
    now = int(time.time())
    sender_key = str(our_key).lower() if our_key else None
    msg_id = await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=channel_key_upper,
        sender_timestamp=None,
        received_at=now,
        txt_type=TXT_TYPE_GROUP_DATA,
        outgoing=True,
        sender_name=sender_name or None,
        sender_key=sender_key,
        app_payload=app_payload,
    )
    if msg_id is None:
        # Same picture with the same nonce already stored (its echo came first).
        existing = await MessageRepository.get_by_content(
            msg_type="CHAN",
            conversation_key=channel_key_upper,
            text=text,
            sender_timestamp=None,
        )
        if existing is None:
            raise HTTPException(status_code=500, detail="Picture sent but could not be stored")
        return existing
    message = build_message_model(
        message_id=msg_id,
        msg_type="CHAN",
        conversation_key=channel_key_upper,
        text=text,
        sender_timestamp=None,
        received_at=now,
        txt_type=TXT_TYPE_GROUP_DATA,
        outgoing=True,
        sender_name=sender_name or None,
        sender_key=sender_key,
        channel_name=channel.name,
        app_payload=app_payload,
    )
    broadcast_message(message=message, broadcast_fn=broadcast_event)
    logger.info("Sent MCOimg v3 picture to channel %s (%d bytes)", channel.name, len(payload))
    return message
