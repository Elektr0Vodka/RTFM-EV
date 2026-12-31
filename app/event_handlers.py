import logging
import time
from typing import TYPE_CHECKING

from meshcore import EventType

from app.models import CONTACT_TYPE_ROOM, Contact, ContactUpsert
from app.packet_processor import process_raw_packet
from app.repository import (
    ContactRepository,
)
from app.services import (
    dm_ack_tracker,
    kept_route,
    queued_channel_ingest,
    rx_frequency,
    send_pacer,
)
from app.services.contact_reconciliation import (
    promote_prefix_contacts_for_contact,
    record_contact_name_and_reconcile,
)
from app.services.dm_ack_apply import apply_dm_ack_code
from app.services.dm_ingest import (
    cli_permitted_for,
    ingest_fallback_direct_message,
    resolve_direct_message_sender_metadata,
    resolve_fallback_direct_message_context,
)
from app.services.host_repeater import host_repeater
from app.services.host_repeater_link import radio_snapshot
from app.services.new_node_notify import notify_new_node
from app.websocket import broadcast_error, broadcast_event

if TYPE_CHECKING:
    from meshcore.events import Event, Subscription

logger = logging.getLogger(__name__)

# Track active subscriptions so we can unsubscribe before re-registering
# This prevents handler duplication after reconnects
_active_subscriptions: list["Subscription"] = []


def track_pending_ack(expected_ack: str, message_id: int, timeout_ms: int) -> bool:
    """Compatibility wrapper for pending DM ACK tracking."""
    return dm_ack_tracker.track_pending_ack(expected_ack, message_id, timeout_ms)


def cleanup_expired_acks() -> None:
    """Compatibility wrapper for expiring stale DM ACK entries."""
    dm_ack_tracker.cleanup_expired_acks()


async def on_contact_message(event: "Event") -> None:
    """Handle incoming direct messages from MeshCore library.

    NOTE: DMs are primarily handled by the packet processor via RX_LOG_DATA,
    which decrypts using our exported private key. This handler exists as a
    fallback for cases where:
    1. The private key couldn't be exported (firmware without ENABLE_PRIVATE_KEY_EXPORT)
    2. The packet processor couldn't match the sender to a known contact

    The packet processor handles: decryption, storage, broadcast, fanout.
    This handler adapts CONTACT_MSG_RECV payloads into the shared DM ingest
    workflow, which reconciles duplicates against the packet pipeline when possible.
    """
    payload = event.payload

    # Skip CLI command responses (txt_type=1) - these are handled by the command endpoint
    txt_type = payload.get("txt_type", 0)
    if txt_type == 1:
        logger.debug("Skipping CLI response from %s (txt_type=1)", payload.get("pubkey_prefix"))
        return

    # Get full public key if available, otherwise use prefix
    sender_pubkey = payload.get("public_key") or payload.get("pubkey_prefix", "")
    received_at = int(time.time())

    context = await resolve_fallback_direct_message_context(
        sender_public_key=sender_pubkey,
        received_at=received_at,
        broadcast_fn=broadcast_event,
        contact_repository=ContactRepository,
        log=logger,
    )
    if context.skip_storage:
        logger.debug(
            "Skipping message from repeater %s (not stored in chat history)",
            context.conversation_key[:12],
        )
        return

    # Try to create or reconcile the message via the shared DM ingest service.
    ts = payload.get("sender_timestamp")
    sender_timestamp = ts if ts is not None else received_at
    path = payload.get("path")
    path_len = payload.get("path_len")
    sender_name = context.sender_name
    sender_key = context.sender_key
    signature = payload.get("signature")
    if (
        context.contact is not None
        and context.contact.type == CONTACT_TYPE_ROOM
        and txt_type == 2
        and isinstance(signature, str)
        and signature
    ):
        sender_name, sender_key = await resolve_direct_message_sender_metadata(
            sender_public_key=signature,
            received_at=received_at,
            broadcast_fn=broadcast_event,
            contact_repository=ContactRepository,
            log=logger,
        )
    message = await ingest_fallback_direct_message(
        conversation_key=context.conversation_key,
        text=payload.get("text", ""),
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        path=path,
        path_len=path_len,
        txt_type=txt_type,
        signature=signature,
        sender_name=sender_name,
        sender_key=sender_key,
        broadcast_fn=broadcast_event,
        update_last_contacted_key=context.contact.public_key.lower() if context.contact else None,
        cli_permitted=cli_permitted_for(context.contact, txt_type),
    )

    if message is None:
        # Already handled by packet processor (or exact duplicate) - nothing more to do
        logger.debug(
            "DM from %s already processed by packet processor", context.conversation_key[:12]
        )
        return

    # If we get here, the packet processor didn't handle this message
    # (likely because private key export is not available)
    logger.debug(
        "DM from %s handled by event handler (fallback path)", context.conversation_key[:12]
    )


async def on_rx_log_data(event: "Event") -> None:
    """Store raw RF packet data and process via centralized packet processor.

    This is the unified entry point for all RF packets. The packet processor
    handles channel messages (GROUP_TEXT) and advertisements (ADVERT).
    """
    payload = event.payload
    logger.debug("Received RX log data packet")

    if "payload" not in payload:
        logger.warning("RX_LOG_DATA event missing 'payload' field")
        return

    raw_hex = payload["payload"]
    raw_bytes = bytes.fromhex(raw_hex)
    arrival = time.monotonic()
    send_pacer.note_rx()
    # Host repeater shadow mode (plan 29): read pending-ACK state before the
    # packet processor consumes it; judge the frame afterwards. Never transmits.
    pre = host_repeater.pre_observe(raw_bytes)

    result = await process_raw_packet(
        raw_bytes=raw_bytes,
        snr=payload.get("snr"),
        rssi=payload.get("rssi"),
        freq_error=rx_frequency.take(raw_bytes),
    )

    if pre is not None:
        await host_repeater.observe(
            raw_bytes,
            snr=payload.get("snr"),
            rssi=payload.get("rssi"),
            arrival=arrival,
            result=result,
            pre=pre,
            radio=radio_snapshot(),
        )


async def on_path_update(event: "Event") -> None:
    """Handle path update events."""
    payload = event.payload
    public_key = str(payload.get("public_key", "")).lower()
    pubkey_prefix = str(payload.get("pubkey_prefix", "")).lower()

    contact: Contact | None = None
    if public_key:
        logger.debug("Path update for %s", public_key[:12])
        contact = await ContactRepository.get_by_key(public_key)
    elif pubkey_prefix:
        # Legacy compatibility: older payloads may only include a prefix.
        logger.debug("Path update for prefix %s", pubkey_prefix)
        contact = await ContactRepository.get_by_key_prefix(pubkey_prefix)
    else:
        logger.debug("PATH_UPDATE missing public_key/pubkey_prefix, skipping")
        return

    if not contact:
        return

    if contact.has_route_override():
        kept_route.request_check(contact.public_key, path_updated_at=int(time.time()))

    # PATH_UPDATE is a serial control push event from firmware (not an RF packet).
    # Current meshcore payloads only include public_key for this event.
    # RF route/path bytes are handled via RX_LOG_DATA -> process_raw_packet,
    # so if path fields are absent here we treat this as informational only.
    path = payload.get("path")
    path_len = payload.get("path_len")
    path_hash_mode = payload.get("path_hash_mode")
    if path is None or path_len is None:
        logger.debug(
            "PATH_UPDATE for %s has no path payload, skipping DB update", contact.public_key[:12]
        )
        return

    try:
        normalized_path_len = int(path_len)
    except (TypeError, ValueError):
        logger.warning(
            "Invalid path_len in PATH_UPDATE for %s: %r", contact.public_key[:12], path_len
        )
        return

    normalized_path_hash_mode: int | None
    if path_hash_mode is None:
        # Legacy firmware/library payloads only support 1-byte hop hashes.
        normalized_path_hash_mode = -1 if normalized_path_len == -1 else 0
    else:
        try:
            normalized_path_hash_mode = int(path_hash_mode)
        except (TypeError, ValueError):
            logger.warning(
                "Invalid path_hash_mode in PATH_UPDATE for %s: %r",
                contact.public_key[:12],
                path_hash_mode,
            )
            normalized_path_hash_mode = None

    await ContactRepository.update_direct_path(
        contact.public_key,
        str(path),
        normalized_path_len,
        normalized_path_hash_mode,
        updated_at=int(time.time()),
    )


async def on_new_contact(event: "Event") -> None:
    """Handle new contact from radio's internal contact database.

    This is different from RF advertisements - these are contacts synced
    from the radio's stored contact list.
    """
    payload = event.payload
    public_key = payload.get("public_key", "")

    if not public_key:
        logger.warning("Received new contact event with no public_key, skipping")
        return

    logger.debug("New contact: %s", public_key[:12])

    contact_upsert = ContactUpsert.from_radio_dict(public_key.lower(), payload, on_radio=False)

    # Skip new contacts whose type is blocked or that have no location while
    # their type requires one, matching the same guard in
    # _process_advertisement. Existing contacts (already in the DB) are always
    # updated. The radio reports 0,0 when it has no location, which counts as none.
    existing = await ContactRepository.get_by_key(public_key.lower())
    contact_type = contact_upsert.type or 0
    if existing is None and contact_type > 0:
        from app.repository import AppSettingsRepository
        from app.services.discovery_filter import should_skip_new_contact

        settings = await AppSettingsRepository.get()
        skip_reason = should_skip_new_contact(
            contact_type, contact_upsert.lat, contact_upsert.lon, settings
        )
        if skip_reason:
            logger.debug(
                "Skipping new contact %s (type %d): %s",
                public_key[:12],
                contact_type,
                skip_reason,
            )
            return

    # Intentionally do not set first_seen or last_seen here: NEW_CONTACT
    # fires from the radio's stored contact DB, not an RF observation.
    # Both first_seen and last_seen are RF-only timestamps - they track
    # the first and most recent time we actually heard this pubkey over
    # the air (adverts, messages, path updates). Contacts synced from the
    # radio's internal DB without any RF activity stay NULL until a real
    # RF observation fills them in.
    is_new = existing is None
    await ContactRepository.upsert(contact_upsert)

    if is_new:
        # The radio auto-added this contact from hearing its advert directly
        # (plan 28 item 1.5). This is distinct from sync_contacts_from_radio's
        # bulk startup pull, which upserts directly and never reaches here.
        notify_new_node(
            public_key=public_key.lower(),
            name=contact_upsert.name or "",
            contact_type=contact_type,
        )

    promoted_keys = await promote_prefix_contacts_for_contact(
        public_key=public_key,
        log=logger,
    )

    adv_name = payload.get("adv_name")
    await record_contact_name_and_reconcile(
        public_key=public_key,
        contact_name=adv_name,
        timestamp=int(time.time()),
        log=logger,
    )

    # Read back from DB so the broadcast includes all fields (last_contacted,
    # last_read_at, etc.) matching the REST Contact shape exactly.
    db_contact = await ContactRepository.get_by_key(public_key)
    broadcast_event(
        "contact",
        (
            db_contact.model_dump()
            if db_contact
            else Contact(**contact_upsert.model_dump(exclude_none=True)).model_dump()
        ),
    )
    if db_contact:
        for old_key in promoted_keys:
            broadcast_event(
                "contact_resolved",
                {
                    "previous_public_key": old_key,
                    "contact": db_contact.model_dump(),
                },
            )


async def on_ack(event: "Event") -> None:
    """Handle ACK events for direct messages."""
    payload = event.payload
    ack_code = payload.get("code", "")

    if not ack_code:
        logger.debug("Received ACK with no code")
        return

    logger.debug("Received ACK with code %s", ack_code)
    matched = await apply_dm_ack_code(ack_code, broadcast_fn=broadcast_event)
    if matched:
        logger.info("ACK received for code %s", ack_code)
    else:
        logger.debug("ACK code %s does not match any pending messages", ack_code)


def _make_contact_deleted_handler(meshcore):
    """Build the CONTACT_DELETED (0x8F) handler bound to this MeshCore instance.

    With the radio's overwrite-oldest preference on (``MESHCORE_LOAD_WITH_AUTOEVICT``,
    see ``radio_sync._enable_autoevict_on_radio``, or set by another client), the
    radio evicts contacts on its own and pushes 0x8F. The library dispatches the
    event but never prunes
    ``mc._contacts``; without this, ``get_contact_by_key_prefix()`` keeps
    finding the evicted contact and the reload path skips ``add_contact()``.
    """

    def on_contact_deleted(event: "Event") -> None:
        public_key = str(event.payload.get("pubkey") or "").lower()
        if not public_key:
            return
        if meshcore._contacts.pop(public_key, None) is not None:
            logger.info("Radio evicted contact %s; dropped from library cache", public_key[:12])

    return on_contact_deleted


# Seconds between two "contact table full" warnings to the UI.
CONTACTS_FULL_WARN_INTERVAL_SECONDS = 3600.0
_contacts_full_warned_at: float | None = None


def on_contacts_full(event: "Event") -> None:
    """The radio's contact table is full (0x90): new contacts are not stored on it.

    Warned once an hour at most; contacts stay in the app's database and are
    loaded again when room frees up.
    """
    global _contacts_full_warned_at
    now = time.monotonic()
    if (
        _contacts_full_warned_at is not None
        and now - _contacts_full_warned_at < CONTACTS_FULL_WARN_INTERVAL_SECONDS
    ):
        logger.debug("Radio contact table full (warned recently)")
        return
    _contacts_full_warned_at = now
    logger.warning("Radio reports its contact table is full")
    broadcast_error(
        "Radio contact table is full",
        "The radio cannot store more contacts. Remove contacts from the radio, or set "
        "MESHCORE_LOAD_WITH_AUTOEVICT=true so it replaces the oldest ones.",
    )


async def on_binary_response(event: "Event") -> None:
    """MeshCore 1.18 sensor telemetry pushes arrive as unsolicited binary responses."""
    from app.services import sensor_push

    try:
        await sensor_push.handle_binary_response(event)
    except Exception:
        logger.debug("Sensor push handling failed", exc_info=True)


def register_event_handlers(meshcore) -> None:
    """Register event handlers with the MeshCore instance.

    Note: ADVERTISEMENT events are NOT subscribed; adverts and channel
    messages are handled by the packet processor via RX_LOG_DATA. Queued
    CHANNEL_MSG_RECV / CHANNEL_DATA_RECV frames are subscribed only to store
    what never arrived as a raw packet; copies of stored rows are deduplicated.

    This function is safe to call multiple times (e.g., after reconnect).
    Existing handlers are unsubscribed before new ones are registered.
    """
    global _active_subscriptions

    # Unsubscribe existing handlers to prevent duplication after reconnects.
    # Try/except handles the case where the old dispatcher is in a bad state
    # (e.g., after reconnect with a new MeshCore instance).
    for sub in _active_subscriptions:
        try:
            sub.unsubscribe()
        except Exception:
            pass  # Old dispatcher may be gone, that's fine
    _active_subscriptions.clear()

    # Register handlers and track subscriptions
    _active_subscriptions.append(meshcore.subscribe(EventType.CONTACT_MSG_RECV, on_contact_message))
    _active_subscriptions.append(meshcore.subscribe(EventType.RX_LOG_DATA, on_rx_log_data))
    _active_subscriptions.append(meshcore.subscribe(EventType.PATH_UPDATE, on_path_update))
    _active_subscriptions.append(meshcore.subscribe(EventType.NEW_CONTACT, on_new_contact))
    _active_subscriptions.append(meshcore.subscribe(EventType.ACK, on_ack))
    _active_subscriptions.append(meshcore.subscribe(EventType.BINARY_RESPONSE, on_binary_response))
    _active_subscriptions.append(
        meshcore.subscribe(EventType.CONTACT_DELETED, _make_contact_deleted_handler(meshcore))
    )
    _active_subscriptions.append(meshcore.subscribe(EventType.CONTACTS_FULL, on_contacts_full))
    # Frames the library fetches from the radio's queue on its own; see
    # queued_channel_ingest for why these are stored as well.
    _active_subscriptions.append(
        meshcore.subscribe(EventType.CHANNEL_MSG_RECV, queued_channel_ingest.on_channel_message)
    )
    _active_subscriptions.append(
        meshcore.subscribe(EventType.CHANNEL_DATA_RECV, queued_channel_ingest.on_channel_data)
    )
    logger.info("Event handlers registered")
