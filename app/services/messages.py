import hashlib
import logging
import time
from collections.abc import Callable
from typing import TYPE_CHECKING, Any, Literal

from app import mcoimg_v3, mcoimg_v4
from app.atak_payloads import envelope_body
from app.decoder import TXT_TYPE_GROUP_DATA
from app.malformed import (
    DEFAULT_CLOCK_AHEAD_MINUTES,
    is_malformed_channel_message,
    malformed_reason,
)
from app.mcotxt import McoTextMessage
from app.mesh_names import clean_mesh_name
from app.message_codec import decode_message, parse_mco_datagram
from app.models import Message, MessagePath, RadioStamp
from app.name_filter import name_matches, shown_sender
from app.repository import (
    AppSettingsRepository,
    ContactRepository,
    MessageRepository,
    RawPacketRepository,
)
from app.services import send_pacer
from app.services.radio_sightings import record_contact_sighting
from app.signed_posts import SignatureStatus, Verification, verify_channel

if TYPE_CHECKING:
    from app.decoder import DecryptedDirectMessage, DecryptedGroupData

logger = logging.getLogger(__name__)

BroadcastFn = Callable[..., Any]
MessageSendStatus = Literal["pending", "confirmed", "unknown"]


def _format_channel_log_target(channel_name: str | None) -> str:
    """Return a human-friendly channel label for logs. Never the key."""
    return channel_name or "an unnamed channel"


def format_contact_log_target(contact_name: str | None, public_key: str) -> str:
    """Return a human-friendly DM target label for logs."""
    return contact_name or public_key[:12]


def build_message_paths(
    path: str | None,
    received_at: int,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
) -> list[MessagePath] | None:
    """Build the single-path list used by message payloads."""
    return (
        [
            MessagePath(
                path=path or "", received_at=received_at, path_len=path_len, rssi=rssi, snr=snr
            )
        ]
        if path is not None
        else None
    )


def build_message_model(
    *,
    message_id: int,
    msg_type: str,
    conversation_key: str,
    text: str,
    sender_timestamp: int | None,
    received_at: int,
    paths: list[MessagePath] | None = None,
    txt_type: int = 0,
    signature: str | None = None,
    sender_key: str | None = None,
    outgoing: bool = False,
    acked: int = 0,
    send_status: MessageSendStatus = "confirmed",
    sender_name: str | None = None,
    channel_name: str | None = None,
    packet_id: int | None = None,
    transport_code: int | None = None,
    region: str | None = None,
    malformed: bool = False,
    name_filtered: bool = False,
    spam: bool = False,
    duplicate: bool = False,
    cli_permitted: bool | None = None,
    radio_stamp: RadioStamp | None = None,
    smaz: bool = False,
    app_payload: bytes | None = None,
    reply_to_id: int | None = None,
    reply_to_text: str | None = None,
    signature_status: SignatureStatus | None = None,
    signer_key: str | None = None,
) -> Message:
    """Build a Message model with the canonical backend payload shape.

    ``radio_stamp`` defaults to the radio's current settings, the same value
    ``MessageRepository.create`` stores for a new row.
    """
    if radio_stamp is None:
        from app import radio_stamp as radio_stamp_module

        radio_stamp = radio_stamp_module.current_radio_stamp()
    return Message(
        id=message_id,
        type=msg_type,
        conversation_key=conversation_key,
        text=text,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        paths=paths,
        txt_type=txt_type,
        signature=signature,
        sender_key=sender_key,
        outgoing=outgoing,
        acked=acked,
        send_status=send_status,
        sender_name=sender_name,
        channel_name=channel_name,
        packet_id=packet_id,
        transport_code=transport_code,
        region=region,
        malformed=malformed,
        name_filtered=name_filtered,
        spam=spam,
        duplicate=duplicate,
        cli_permitted=cli_permitted,
        radio_stamp=radio_stamp,
        smaz=smaz,
        app_payload=app_payload,
        reply_to_id=reply_to_id,
        reply_to_text=reply_to_text,
        signature_status=signature_status,
        signer_key=signer_key,
    )


def broadcast_message(
    *,
    message: Message,
    broadcast_fn: BroadcastFn,
    realtime: bool | None = None,
    packet_hash: str | None = None,
) -> None:
    """Broadcast a message payload, preserving the caller's broadcast signature."""
    payload = message.model_dump()
    if packet_hash is not None:
        payload["packet_hash"] = packet_hash
    if realtime is None:
        broadcast_fn("message", payload)
    else:
        broadcast_fn("message", payload, realtime=realtime)


async def build_stored_outgoing_channel_message(
    *,
    message_id: int,
    conversation_key: str,
    text: str,
    sender_timestamp: int,
    received_at: int,
    sender_name: str | None,
    sender_key: str | None,
    channel_name: str | None,
    send_status: MessageSendStatus = "confirmed",
    smaz: bool = False,
    message_repository=MessageRepository,
) -> Message:
    """Build the current payload for a stored outgoing channel message."""
    acked_count, paths = await message_repository.get_ack_and_paths(message_id)
    # The stamp it was stored with, not the radio's settings now.
    get_stamp = getattr(message_repository, "get_radio_stamp", None)
    stored_stamp = await get_stamp(message_id) if get_stamp is not None else None
    return build_message_model(
        message_id=message_id,
        msg_type="CHAN",
        conversation_key=conversation_key,
        text=text,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        paths=paths,
        outgoing=True,
        acked=acked_count,
        send_status=send_status,
        sender_name=sender_name,
        sender_key=sender_key,
        channel_name=channel_name,
        radio_stamp=stored_stamp,
        smaz=smaz,
    )


def broadcast_message_acked(
    *,
    message_id: int,
    ack_count: int,
    paths: list[MessagePath] | None,
    packet_id: int | None,
    broadcast_fn: BroadcastFn,
) -> None:
    """Broadcast a message_acked payload."""
    broadcast_fn(
        "message_acked",
        {
            "message_id": message_id,
            "ack_count": ack_count,
            "paths": [path.model_dump() for path in paths] if paths else [],
            "packet_id": packet_id,
        },
    )


async def increment_ack_and_broadcast(
    *,
    message_id: int,
    broadcast_fn: BroadcastFn,
) -> int:
    """Increment a message's ACK count and broadcast the update."""
    send_pacer.note_echo(message_id)
    ack_count = await MessageRepository.increment_ack_count(message_id)
    broadcast_fn("message_acked", {"message_id": message_id, "ack_count": ack_count})
    return ack_count


async def reconcile_duplicate_message(
    *,
    existing_msg: Message,
    packet_id: int | None,
    path: str | None,
    received_at: int,
    path_len: int | None,
    rssi: int | None = None,
    snr: float | None = None,
    broadcast_fn: BroadcastFn,
) -> None:
    logger.debug(
        "Duplicate %s for %s (msg_id=%d, outgoing=%s) - adding path",
        existing_msg.type,
        existing_msg.conversation_key[:12],
        existing_msg.id,
        existing_msg.outgoing,
    )

    new_route = True
    if path is not None and existing_msg.txt_type == TXT_TYPE_GROUP_DATA:
        # Image chunks share one row and each arrival is recorded, same route or not.
        paths = await MessageRepository.add_path(
            existing_msg.id, path, received_at, path_len, rssi=rssi, snr=snr
        )
    elif path is not None:
        paths, new_route = await MessageRepository.add_path_if_new(
            existing_msg.id, path, received_at, path_len, rssi=rssi, snr=snr
        )
    else:
        paths = existing_msg.paths or []

    # A route already stored is the same echo heard again: it is not counted twice.
    # A copy that came through no repeater is no echo: a repeater always adds
    # itself to the route, so nothing that repeats our message arrives without one.
    through_repeater = path_len is None or path_len > 0
    if existing_msg.outgoing and existing_msg.type == "CHAN" and new_route and through_repeater:
        send_pacer.note_echo(existing_msg.id)
        ack_count = await MessageRepository.increment_ack_count(existing_msg.id)
    else:
        ack_count = existing_msg.acked

    representative_packet_id = (
        existing_msg.packet_id if existing_msg.packet_id is not None else packet_id
    )

    if existing_msg.outgoing or path is not None:
        broadcast_message_acked(
            message_id=existing_msg.id,
            ack_count=ack_count,
            paths=paths,
            packet_id=representative_packet_id,
            broadcast_fn=broadcast_fn,
        )

    if packet_id is not None:
        await RawPacketRepository.mark_decrypted(packet_id, existing_msg.id)


async def handle_duplicate_message(
    *,
    packet_id: int | None,
    msg_type: str,
    conversation_key: str,
    text: str,
    sender_timestamp: int,
    outgoing: bool | None = None,
    path: str | None,
    received_at: int,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    broadcast_fn: BroadcastFn,
) -> None:
    """Handle a duplicate message by updating paths/acks on the existing record."""
    existing_msg = await MessageRepository.get_by_content(
        msg_type=msg_type,
        conversation_key=conversation_key,
        text=text,
        sender_timestamp=sender_timestamp,
        outgoing=outgoing,
    )
    if not existing_msg:
        label = "message" if msg_type == "CHAN" else "DM"
        logger.warning(
            "Duplicate %s for %s but couldn't find existing",
            label,
            conversation_key[:12],
        )
        return

    await reconcile_duplicate_message(
        existing_msg=existing_msg,
        packet_id=packet_id,
        path=path,
        received_at=received_at,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        broadcast_fn=broadcast_fn,
    )


def stored_sender_name(sender: str | None) -> str | None:
    """A channel sender's name as it is stored, shown and compared, or None.

    The text of the row keeps the name as it was sent, so a repeat of the
    packet still finds the row; this is the name without what cannot be seen.
    """
    return clean_mesh_name(sender) or None


async def contact_key_by_name(name: str | None) -> str | None:
    """The key of the one contact with this name, else None.

    A match on a name: channel text carries no proof of its sender, so this
    says which contact has that name, not that the contact sent the message.
    """
    if not name:
        return None
    candidates = await ContactRepository.get_by_name(name)
    return candidates[0].public_key if len(candidates) == 1 else None


async def clock_ahead_minutes() -> int:
    """The malformed clock-ahead limit; a lookup problem falls back to the default."""
    try:
        return await AppSettingsRepository.get_malformed_clock_ahead_minutes()
    except Exception:
        logger.warning("Clock-ahead limit lookup failed", exc_info=True)
        return DEFAULT_CLOCK_AHEAD_MINUTES


async def is_name_filtered(sender_name: str | None, text: str) -> bool:
    """Whether a new channel row gets the flag. A lookup problem never costs a message."""
    try:
        name = shown_sender(sender_name, text)
        if not name:
            return False
        return name_matches(name, await AppSettingsRepository.get_name_filter_patterns())
    except Exception:
        logger.warning("Name filter check failed", exc_info=True)
        return False


async def _is_listed_bot(sender: str | None, sender_key: str | None) -> bool:
    """Whether the sender is on an enabled bot list right now.

    For ``messages.bot`` (statistics). A lookup problem never costs a message.
    """
    # Imported here: the bot list service hands names to Spam Guard, which
    # imports this module's callers.
    from app.services.bot_lists import bot_lists

    try:
        await bot_lists.ensure_loaded()
        return bot_lists.is_bot(sender, sender_key)
    except Exception:
        logger.warning("Bot list lookup failed for an incoming message", exc_info=True)
        return False


async def resolve_reply_anchor(
    conversation_key: str, author: str | None, reply_timestamp: int | None
) -> tuple[int, str] | None:
    """``(id, text)`` of the channel message an MCMP v3 reply anchor names, or None.

    The anchor is the replied message's author and ``sender_timestamp``; it
    resolves only when exactly one stored message in the channel matches both.
    """
    if not author or reply_timestamp is None:
        return None
    return await MessageRepository.find_reply_target(
        "CHAN", conversation_key, author, reply_timestamp
    )


async def verify_channel_signature(
    mcmp_v3: McoTextMessage | None, sender: str | None, channel_key: str
) -> Verification | None:
    """MCMP v3 signature check of a channel message (``app/signed_posts.py``).

    None when the body is not MCMP v3. Candidate keys: known contacts whose
    trimmed name equals the trimmed sender name.
    """
    if mcmp_v3 is None or mcmp_v3.flags is None:
        return None
    if mcmp_v3.signature is None:
        return Verification("unsigned")
    try:
        psk = bytes.fromhex(channel_key)
    except ValueError:
        return Verification("unverifiable")
    candidates = await ContactRepository.get_by_trimmed_name(sender) if sender else []
    return verify_channel(mcmp_v3, sender, psk, [(c.name, c.public_key) for c in candidates])


async def create_message_from_decrypted(
    *,
    packet_id: int,
    channel_key: str,
    sender: str | None,
    message_text: str,
    timestamp: int,
    received_at: int | None = None,
    path: str | None = None,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    channel_name: str | None = None,
    realtime: bool = True,
    broadcast_fn: BroadcastFn,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
    packet_len: int | None = None,
    reply_author: str | None = None,
    reply_timestamp: int | None = None,
    mcmp_v3: McoTextMessage | None = None,
) -> int | None:
    """Store and broadcast a decrypted channel message.

    ``reply_author`` / ``reply_timestamp``: an MCMP v3 reply anchor the caller
    already decoded (MCO Advanced datagrams); a ``mcmp3:`` text body carries its
    own, read here. Either resolves to ``reply_to_id``. ``mcmp_v3``: the decoded
    MCMP v3 datagram body, for the signature check (a ``mcmp3:`` text carries its
    own).
    """
    received = received_at or int(time.time())
    if (envelope := envelope_body(message_text)) is not None:
        from app.services.trackers import DatagramContext, handle_tracker_text

        ctx = DatagramContext(
            packet_id=packet_id,
            channel_key=channel_key.upper(),
            channel_name=channel_name,
            received_at=received,
            path=path,
            path_len=path_len,
            rssi=rssi,
            snr=snr,
            packet_hash=packet_hash,
            transport_code=transport_code,
            region=region,
            realtime=realtime,
        )
        if await handle_tracker_text(envelope, ctx):
            return None
    # Spam Guard reads the text as it was sent: that is what a forwarding
    # rule on the host repeater or an OpenHop node matches on.
    wire_text = message_text
    decoded = await decode_message(message_text)
    message_text, was_smaz = decoded.text, decoded.smaz
    text = f"{sender}: {message_text}" if sender else message_text
    channel_key_normalized = channel_key.upper()
    reply_target = await resolve_reply_anchor(
        channel_key_normalized,
        decoded.reply_author or reply_author,
        decoded.reply_timestamp if decoded.reply_author else reply_timestamp,
    )
    verification = await verify_channel_signature(
        decoded.mcmp_v3 or mcmp_v3, sender, channel_key_normalized
    )
    ahead = await clock_ahead_minutes()
    malformed = is_malformed_channel_message(message_text, timestamp, received, ahead)
    reason = malformed_reason(message_text, timestamp, received, ahead) if malformed else None
    sender_name = stored_sender_name(sender)
    name_filtered = await is_name_filtered(sender_name, text)
    resolved_sender_key = await contact_key_by_name(sender_name)

    msg_id = await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=channel_key_normalized,
        sender_timestamp=timestamp,
        received_at=received,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        sender_name=sender_name,
        sender_key=resolved_sender_key,
        transport_code=transport_code,
        region=region,
        malformed=malformed,
        malformed_reason=reason,
        name_filtered=name_filtered,
        smaz=was_smaz,
        bot=await _is_listed_bot(sender_name, resolved_sender_key),
        reply_to_id=reply_target[0] if reply_target else None,
        signature_status=verification.status if verification else None,
        signer_key=verification.signer_key if verification else None,
    )

    if msg_id is None:
        await handle_duplicate_message(
            packet_id=packet_id,
            msg_type="CHAN",
            conversation_key=channel_key_normalized,
            text=text,
            sender_timestamp=timestamp,
            outgoing=None,
            path=path,
            received_at=received,
            path_len=path_len,
            rssi=rssi,
            snr=snr,
            broadcast_fn=broadcast_fn,
        )
        return None

    # A name match says nothing about who was on the air, so it is no sighting
    # of that contact. A valid signature is: only the holder of the key makes one.
    if verification is not None and verification.status == "valid" and verification.signer_key:
        await record_contact_sighting(verification.signer_key, received)

    logger.info(
        "Stored channel message (%d characters) for %r (msg ID %d)",
        len(text),
        _format_channel_log_target(channel_name),
        msg_id,
    )
    await RawPacketRepository.mark_decrypted(packet_id, msg_id)

    verdict = None
    if realtime:
        # Before the broadcast, so a message caught by an existing block is
        # already flagged when it reaches chat, unread counts and Web Push.
        from app.services.spam_guard import spam_guard

        verdict = await spam_guard.on_channel_message(
            message_id=msg_id,
            channel_key=channel_key_normalized,
            sender=sender,
            text=wire_text,
            path=path,
            path_len=path_len,
            received_at=received,
            packet_len=packet_len,
            malformed=malformed,
            signer_key=verification.signer_key if verification else None,
        )

    broadcast_message(
        message=build_message_model(
            message_id=msg_id,
            msg_type="CHAN",
            conversation_key=channel_key_normalized,
            text=text,
            sender_timestamp=timestamp,
            received_at=received,
            paths=build_message_paths(path, received, path_len, rssi=rssi, snr=snr),
            sender_name=sender_name,
            sender_key=resolved_sender_key,
            channel_name=channel_name,
            packet_id=packet_id,
            transport_code=transport_code,
            region=region,
            malformed=malformed,
            name_filtered=name_filtered,
            smaz=was_smaz,
            spam=bool(verdict and verdict.spam),
            duplicate=bool(verdict and verdict.duplicate),
            reply_to_id=reply_target[0] if reply_target else None,
            reply_to_text=reply_target[1] if reply_target else None,
            signature_status=verification.status if verification else None,
            signer_key=verification.signer_key if verification else None,
        ),
        broadcast_fn=broadcast_fn,
        realtime=realtime,
        packet_hash=packet_hash,
    )

    return msg_id


# subtypeVersion -> MCOimg version of the pictures we draw.
_PICTURE_VERSIONS = {mcoimg_v3.SUBTYPE_VERSION: 3, mcoimg_v4.SUBTYPE_VERSION: 4}


def format_picture_placeholder(sender_label: str | None, app_payload: bytes) -> str | None:
    """Stored text for an MCOimg picture row, or None when it is not a picture.

    A digest of the whole app payload: its first body byte is a per-send nonce,
    so a resend is a new row while repeats of one send collapse onto one row.
    Used for received pictures and for our own sent ones (``mcoimg_send``), so
    the echo of a sent picture reconciles onto the stored outgoing row.
    """
    if not app_payload or app_payload[0] not in _PICTURE_VERSIONS:
        return None
    version = _PICTURE_VERSIONS[app_payload[0]]
    body = f"[image] MCOimg v{version} sha={hashlib.sha256(app_payload).hexdigest()[:8]}"
    return f"{sender_label}: {body}" if sender_label else body


def format_group_data_placeholder(
    decrypted: "DecryptedGroupData",
    sender_label: str | None,
    app_payload: bytes | None = None,
    subtype_version: int | None = None,
) -> str:
    """Build the stored text for a GRP_DATA placeholder row.

    The text is deliberately stable across the chunks of one image (it omits the
    chunk index), so every chunk of the same ``(channel, sender prefix, image id,
    chunk count)`` reconciles onto one row via the messages dedup index and shows
    up as one placeholder with one path per received chunk. Non-image datagrams
    get a per-blob digest instead so distinct blobs stay distinct rows.

    An MCOimg picture (``app_payload`` set) gets a digest of the whole app
    payload. Its first body byte is a per-send nonce, so a resend is a new row
    while repeats of one send collapse onto one row. Any other MCO Advanced
    datagram names its ``subtypeVersion``.
    """
    if app_payload is not None:
        picture = format_picture_placeholder(sender_label, app_payload)
        if picture is not None:
            return picture
    chunk = decrypted.image_chunk
    if chunk is not None:
        body = f"[image] id={chunk.img_id:02x} chunks={chunk.total}"
        return f"{sender_label}: {body}" if sender_label else body
    digest = hashlib.sha256(decrypted.data).hexdigest()[:8]
    subtype = f" sub=0x{subtype_version:02X}" if subtype_version is not None else ""
    body = (
        f"[data] type=0x{decrypted.data_type:04X}{subtype} len={len(decrypted.data)} sha={digest}"
    )
    return f"{sender_label}: {body}" if sender_label else body


async def _create_mco_text_message(
    *,
    packet_id: int | None,
    channel_key: str,
    sender: str | None,
    message_text: str,
    timestamp: int | None,
    received_at: int,
    path: str | None,
    path_len: int | None,
    rssi: int | None,
    snr: float | None,
    channel_name: str | None,
    realtime: bool,
    broadcast_fn: BroadcastFn,
    packet_hash: str | None,
    transport_code: int | None,
    region: str | None,
    reply_author: str | None = None,
    reply_timestamp: int | None = None,
    mcmp_v3: McoTextMessage | None = None,
) -> int | None:
    """Store the text of an MCOtxt or MCMP datagram as a normal channel message."""
    if packet_id is None:
        message = await create_fallback_channel_message(
            conversation_key=channel_key,
            message_text=message_text,
            sender_timestamp=timestamp if timestamp is not None else received_at,
            received_at=received_at,
            path=path,
            path_len=path_len,
            txt_type=0,
            sender_name=sender,
            channel_name=channel_name,
            broadcast_fn=broadcast_fn,
            reply_author=reply_author,
            reply_timestamp=reply_timestamp,
            mcmp_v3=mcmp_v3,
        )
        return message.id if message is not None else None
    if timestamp is None:
        # MCMP v2 carries no time. A repeat of the packet has the same raw packet
        # row, so it finds the stored message there instead of by timestamp.
        linked = await RawPacketRepository.get_linked_message_id(packet_id)
        existing = await MessageRepository.get_by_id(linked) if linked is not None else None
        if existing is not None:
            await reconcile_duplicate_message(
                existing_msg=existing,
                packet_id=packet_id,
                path=path,
                received_at=received_at,
                path_len=path_len,
                rssi=rssi,
                snr=snr,
                broadcast_fn=broadcast_fn,
            )
            return None
    return await create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=channel_key,
        sender=sender,
        message_text=message_text,
        timestamp=timestamp if timestamp is not None else received_at,
        received_at=received_at,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        channel_name=channel_name,
        realtime=realtime,
        broadcast_fn=broadcast_fn,
        packet_hash=packet_hash,
        transport_code=transport_code,
        region=region,
        reply_author=reply_author,
        reply_timestamp=reply_timestamp,
        mcmp_v3=mcmp_v3,
    )


async def create_group_data_message(
    *,
    packet_id: int | None,
    channel_key: str,
    decrypted: "DecryptedGroupData",
    received_at: int | None = None,
    path: str | None = None,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    channel_name: str | None = None,
    realtime: bool = True,
    broadcast_fn: BroadcastFn,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> tuple[int | None, str, str | None]:
    """Store and broadcast a placeholder row for a decrypted GRP_DATA packet.

    Only chunk metadata is stored (sender prefix, image id, chunk count, or the
    data type, length and a short digest); the blob itself is not persisted and
    is never decoded. Exception: MCO Advanced datagrams (``app/message_codec.py``).
    Their sender name comes from the envelope; MCOtxt and MCMP become a normal
    channel message, and any other ``0x0120`` subtype (MCOimg v3 and v4 pictures,
    or one we cannot read) keeps ``subtypeVersion | body`` in
    ``messages.app_payload``. Returns ``(message_id, text, sender_label)``;
    ``message_id`` is None when the row already existed (a further chunk or a
    repeat), in which case the arrival is added as a path on the existing row.
    """
    received = received_at or int(time.time())
    channel_key_normalized = channel_key.upper()

    sender_label: str | None = None
    resolved_sender_key: str | None = None
    chunk = decrypted.image_chunk
    if chunk is not None:
        contact = await ContactRepository.get_by_key_prefix(chunk.sender_prefix)
        if contact is not None:
            sender_label = contact.name
            resolved_sender_key = contact.public_key
        else:
            sender_label = chunk.sender_prefix.upper()

    app_payload: bytes | None = None
    subtype_version: int | None = None
    mco = await parse_mco_datagram(decrypted.data_type, decrypted.data) if chunk is None else None
    if mco is not None:
        if mco.text:
            msg_id = await _create_mco_text_message(
                packet_id=packet_id,
                channel_key=channel_key_normalized,
                sender=mco.sender_name,
                message_text=mco.text,
                timestamp=mco.timestamp,
                received_at=received,
                path=path,
                path_len=path_len,
                rssi=rssi,
                snr=snr,
                channel_name=channel_name,
                realtime=realtime,
                broadcast_fn=broadcast_fn,
                packet_hash=packet_hash,
                transport_code=transport_code,
                region=region,
                reply_author=mco.reply_author,
                reply_timestamp=mco.reply_timestamp,
                mcmp_v3=mco.mcmp_v3,
            )
            return msg_id, mco.text, mco.sender_name
        app_payload = mco.app_payload
        subtype_version = mco.subtype_version
        sender_label = mco.sender_name
        resolved_sender_key = await contact_key_by_name(stored_sender_name(sender_label))

    text = format_group_data_placeholder(decrypted, sender_label, app_payload, subtype_version)
    if mco is not None:
        sender_name = stored_sender_name(sender_label)
    else:
        sender_name = sender_label if resolved_sender_key else None
    name_filtered = await is_name_filtered(sender_name, text)

    msg_id = await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=channel_key_normalized,
        sender_timestamp=None,
        received_at=received,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        txt_type=TXT_TYPE_GROUP_DATA,
        sender_name=sender_name,
        sender_key=resolved_sender_key,
        transport_code=transport_code,
        region=region,
        name_filtered=name_filtered,
        app_payload=app_payload,
    )

    if msg_id is None:
        existing = await MessageRepository.get_by_content(
            msg_type="CHAN",
            conversation_key=channel_key_normalized,
            text=text,
            sender_timestamp=None,
        )
        if existing is None:
            logger.warning(
                "Duplicate GRP_DATA placeholder for %s but couldn't find existing",
                channel_key_normalized[:12],
            )
            return None, text, sender_label
        await reconcile_duplicate_message(
            existing_msg=existing,
            packet_id=packet_id,
            path=path,
            received_at=received,
            path_len=path_len,
            rssi=rssi,
            snr=snr,
            broadcast_fn=broadcast_fn,
        )
        return None, text, sender_label

    logger.info(
        "Stored channel data placeholder for %r (msg ID %d, type 0x%04X, %d bytes)",
        _format_channel_log_target(channel_name),
        msg_id,
        decrypted.data_type,
        len(decrypted.data),
    )
    if packet_id is not None:
        await RawPacketRepository.mark_decrypted(packet_id, msg_id)

    broadcast_message(
        message=build_message_model(
            message_id=msg_id,
            msg_type="CHAN",
            conversation_key=channel_key_normalized,
            text=text,
            sender_timestamp=None,
            received_at=received,
            paths=build_message_paths(path, received, path_len, rssi=rssi, snr=snr),
            txt_type=TXT_TYPE_GROUP_DATA,
            sender_name=sender_name,
            sender_key=resolved_sender_key,
            channel_name=channel_name,
            packet_id=packet_id,
            transport_code=transport_code,
            region=region,
            name_filtered=name_filtered,
            app_payload=app_payload,
        ),
        broadcast_fn=broadcast_fn,
        realtime=realtime,
        packet_hash=packet_hash,
    )

    return msg_id, text, sender_label


async def backfill_message_regions(known_regions: list[str]) -> dict[str, int]:
    """Re-resolve region scope for stored channel messages that still have a raw packet.

    Region is normally resolved at ingest, so messages stored before the feature
    existed (or before a region was added to the list) carry no region. This walks
    every CHAN message that still has a retained raw packet, recomputes its
    transport code, and persists the resolved region.

    Messages whose raw packet has been purged cannot be re-evaluated.

    Returns counts: ``scanned`` (messages examined), ``scoped`` (transport-routed),
    and ``named`` (matched a known region).
    """
    from app.path_utils import parse_packet_envelope
    from app.region_resolver import resolve_region

    scanned = scoped = named = 0
    async for message_id, raw_bytes in MessageRepository.stream_chan_messages_with_raw():
        scanned += 1
        env = parse_packet_envelope(raw_bytes)
        if env is None or env.transport_codes is None:
            continue
        scoped += 1
        transport_code = env.transport_codes[0]
        region = resolve_region(int(env.payload_type), env.payload, transport_code, known_regions)
        if region:
            named += 1
        await MessageRepository.set_transport_scope(message_id, transport_code, region)

    logger.info("Region backfill complete: scanned=%d scoped=%d named=%d", scanned, scoped, named)
    return {"scanned": scanned, "scoped": scoped, "named": named}


async def create_dm_message_from_decrypted(
    *,
    packet_id: int,
    decrypted: "DecryptedDirectMessage",
    their_public_key: str,
    our_public_key: str | None,
    received_at: int | None = None,
    path: str | None = None,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    outgoing: bool = False,
    realtime: bool = True,
    broadcast_fn: BroadcastFn,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> int | None:
    """Store and broadcast a decrypted direct message."""
    from app.services.dm_ingest import ingest_decrypted_direct_message

    message = await ingest_decrypted_direct_message(
        packet_id=packet_id,
        decrypted=decrypted,
        their_public_key=their_public_key,
        received_at=received_at,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        outgoing=outgoing,
        realtime=realtime,
        broadcast_fn=broadcast_fn,
        packet_hash=packet_hash,
        transport_code=transport_code,
        region=region,
    )
    return message.id if message is not None else None


async def create_fallback_channel_message(
    *,
    conversation_key: str,
    message_text: str,
    sender_timestamp: int,
    received_at: int,
    path: str | None,
    path_len: int | None,
    txt_type: int,
    sender_name: str | None,
    channel_name: str | None,
    broadcast_fn: BroadcastFn,
    message_repository=MessageRepository,
    reply_author: str | None = None,
    reply_timestamp: int | None = None,
    mcmp_v3: McoTextMessage | None = None,
) -> Message | None:
    """Store and broadcast a CHANNEL_MSG_RECV fallback channel message.

    Reply anchors and the MCMP v3 signature check work as in
    ``create_message_from_decrypted``.
    """
    conversation_key_normalized = conversation_key.upper()
    if (envelope := envelope_body(message_text)) is not None:
        from app.services.trackers import DatagramContext, handle_tracker_text

        ctx = DatagramContext(
            packet_id=None,
            channel_key=conversation_key_normalized,
            channel_name=channel_name,
            received_at=received_at,
            path=path,
            path_len=path_len,
            rssi=None,
            snr=None,
            packet_hash=None,
            transport_code=None,
            region=None,
        )
        if await handle_tracker_text(envelope, ctx):
            return None
    wire_text = message_text  # what Spam Guard reads, as in create_message_from_decrypted
    decoded = await decode_message(message_text)
    message_text, was_smaz = decoded.text, decoded.smaz
    text = f"{sender_name}: {message_text}" if sender_name else message_text
    reply_target = await resolve_reply_anchor(
        conversation_key_normalized,
        decoded.reply_author or reply_author,
        decoded.reply_timestamp if decoded.reply_author else reply_timestamp,
    )
    verification = await verify_channel_signature(
        decoded.mcmp_v3 or mcmp_v3, sender_name, conversation_key_normalized
    )
    ahead = await clock_ahead_minutes()
    malformed = is_malformed_channel_message(message_text, sender_timestamp, received_at, ahead)
    reason = (
        malformed_reason(message_text, sender_timestamp, received_at, ahead) if malformed else None
    )
    # From here on the name as it reads; the text above keeps it as it was sent.
    wire_sender = sender_name
    sender_name = stored_sender_name(sender_name)
    name_filtered = await is_name_filtered(sender_name, text)
    resolved_sender_key = await contact_key_by_name(sender_name)

    msg_id = await message_repository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=conversation_key_normalized,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        path=path,
        path_len=path_len,
        txt_type=txt_type,
        sender_name=sender_name,
        sender_key=resolved_sender_key,
        malformed=malformed,
        malformed_reason=reason,
        name_filtered=name_filtered,
        smaz=was_smaz,
        bot=await _is_listed_bot(sender_name, resolved_sender_key),
        reply_to_id=reply_target[0] if reply_target else None,
        signature_status=verification.status if verification else None,
        signer_key=verification.signer_key if verification else None,
    )
    if msg_id is None:
        await handle_duplicate_message(
            packet_id=None,
            msg_type="CHAN",
            conversation_key=conversation_key_normalized,
            text=text,
            sender_timestamp=sender_timestamp,
            outgoing=None,
            path=path,
            received_at=received_at,
            path_len=path_len,
            broadcast_fn=broadcast_fn,
        )
        return None

    # No raw packet came with this message, so the host repeater never judged
    # (or forwarded) it: Spam Guard reads it for chat flagging and learning only.
    from app.services.spam_guard import spam_guard

    verdict = await spam_guard.on_channel_message(
        message_id=msg_id,
        channel_key=conversation_key_normalized,
        sender=wire_sender,
        text=wire_text,
        path=path,
        path_len=path_len,
        received_at=received_at,
        raw_frame=False,
        malformed=malformed,
        signer_key=verification.signer_key if verification else None,
    )

    message = build_message_model(
        message_id=msg_id,
        msg_type="CHAN",
        conversation_key=conversation_key_normalized,
        text=text,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        paths=build_message_paths(path, received_at, path_len),
        txt_type=txt_type,
        sender_name=sender_name,
        sender_key=resolved_sender_key,
        channel_name=channel_name,
        malformed=malformed,
        name_filtered=name_filtered,
        smaz=was_smaz,
        spam=verdict.spam,
        duplicate=verdict.duplicate,
        reply_to_id=reply_target[0] if reply_target else None,
        reply_to_text=reply_target[1] if reply_target else None,
        signature_status=verification.status if verification else None,
        signer_key=verification.signer_key if verification else None,
    )
    broadcast_message(message=message, broadcast_fn=broadcast_fn)
    return message


async def create_outgoing_direct_message(
    *,
    conversation_key: str,
    text: str,
    sender_timestamp: int,
    received_at: int,
    send_status: MessageSendStatus = "confirmed",
    broadcast_fn: BroadcastFn,
    broadcast: bool = True,
    smaz: bool = False,
    message_repository=MessageRepository,
) -> Message | None:
    """Store and broadcast an outgoing direct message (``smaz``: sent compressed)."""
    msg_id = await message_repository.create(
        msg_type="PRIV",
        text=text,
        conversation_key=conversation_key,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        outgoing=True,
        send_status=send_status,
        smaz=smaz,
    )
    if msg_id is None:
        return None

    message = build_message_model(
        message_id=msg_id,
        msg_type="PRIV",
        conversation_key=conversation_key,
        text=text,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        outgoing=True,
        acked=0,
        send_status=send_status,
        smaz=smaz,
    )
    if broadcast:
        broadcast_message(message=message, broadcast_fn=broadcast_fn)
    return message


async def create_outgoing_channel_message(
    *,
    conversation_key: str,
    text: str,
    sender_timestamp: int,
    received_at: int,
    sender_name: str | None,
    sender_key: str | None,
    channel_name: str | None,
    broadcast_fn: BroadcastFn,
    broadcast: bool = True,
    send_status: MessageSendStatus = "confirmed",
    smaz: bool = False,
    message_repository=MessageRepository,
) -> Message | None:
    """Store and broadcast an outgoing channel message (``smaz``: sent compressed)."""
    msg_id = await message_repository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=conversation_key,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        outgoing=True,
        send_status=send_status,
        sender_name=sender_name,
        sender_key=sender_key,
        smaz=smaz,
    )
    if msg_id is None:
        return None

    message = await build_stored_outgoing_channel_message(
        message_id=msg_id,
        conversation_key=conversation_key,
        text=text,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        sender_name=sender_name,
        sender_key=sender_key,
        channel_name=channel_name,
        send_status=send_status,
        smaz=smaz,
        message_repository=message_repository,
    )
    if broadcast:
        broadcast_message(message=message, broadcast_fn=broadcast_fn)
    return message
