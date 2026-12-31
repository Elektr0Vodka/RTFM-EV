"""
Centralized packet processing for MeshCore messages.

This module handles:
- Storing raw packets
- Decrypting channel messages (GroupText) with stored channel keys
- Decrypting direct messages with stored contact keys (if private key available)
- Creating message entries for successfully decrypted packets
- Broadcasting updates via WebSocket

This is the primary path for message processing when channel/contact keys
are offloaded from the radio to the server.
"""

import asyncio
import logging
import time
from collections import OrderedDict
from dataclasses import dataclass
from itertools import count
from typing import Literal

from app import radio_stamp
from app.background_tasks import run_in_background
from app.decoder import (
    OTHER_VERSION_PAYLOAD_TYPE,
    DecryptedDirectMessage,
    PacketInfo,
    ParsedAdvertisement,
    PayloadType,
    RouteType,
    compute_shared_secrets,
    derive_public_key,
    get_dm_hashes,
    missing_shared_secrets,
    parse_advertisement,
    parse_packet,
    store_shared_secrets,
    try_decrypt_dm,
    try_decrypt_group_data_with_channel_key,
    try_decrypt_packet_with_channel_key,
    try_decrypt_path,
    verify_advert_signature,
)
from app.fuota import FUOTA_PAYLOAD_TYPE_NAME, detect_fuota
from app.keystore import get_private_key, get_public_key, has_private_key
from app.log_throttle import ThrottledLog
from app.malformed import is_malformed_channel_message
from app.meshcoreng import MESHCORENG_PAYLOAD_TYPE_NAME, meshcoreng_kind
from app.message_codec import decode_message_text
from app.models import (
    Contact,
    ContactUpsert,
    RawPacketBroadcast,
    RawPacketDecryptedInfo,
    RawPacketPolicyVerdict,
)
from app.path_utils import (
    calculate_packet_hash,
    is_scoped,
    normalize_contact_route,
    parse_packet_envelope,
)
from app.perf.recorders import pipeline as perf_pipeline
from app.region_resolver import resolve_region
from app.repository import (
    AdvertEventRepository,
    AppSettingsRepository,
    ChannelRepository,
    ContactAdvertPathRepository,
    ContactPathOutcomeRepository,
    ContactRepository,
    MessageRepository,
    RawPacketRepository,
)
from app.services.clock_drift import CONSENSUS_KNOWN_SECONDS
from app.services.contact_reconciliation import (
    promote_prefix_contacts_for_contact,
    record_contact_location,
    record_contact_name_and_reconcile,
)
from app.services.discovery_filter import should_skip_new_contact
from app.services.dm_ack_apply import apply_dm_ack_code
from app.services.dm_ingest import decode_own_dm
from app.services.ingest_guard import ingest_guard
from app.services.link_edges import record_packet_edges
from app.services.messages import (
    create_dm_message_from_decrypted as _create_dm_message_from_decrypted,
)
from app.services.messages import (
    create_group_data_message,
    malformed_rule,
)
from app.services.messages import (
    create_message_from_decrypted as _create_message_from_decrypted,
)
from app.services.new_node_notify import notify_new_node
from app.services.packet_decoded_fields import decoded_stat_fields, route_label
from app.services.policy_verdict import policy_verdicts
from app.services.radio_scan import radio_scan
from app.services.radio_sightings import record_contact_sighting
from app.services.relay_reception import record_packet_reception
from app.services.trackers import (
    DatagramContext,
    handle_meshcoreng_location,
    handle_tracker_datagram,
)
from app.websocket import broadcast_error, broadcast_event

logger = logging.getLogger(__name__)

# One line per packet would grow the log with the traffic on air.
_unparsed_warning = ThrottledLog(logger)
_bad_signature_warning = ThrottledLog(logger)

# Copies of one advert reach us over several paths. A copy that arrives within
# this long after the first one is the same transmission and still counts.
ADVERT_COPY_WINDOW_SECONDS = 120

# A stored advert time this far ahead of our own clock is not kept for ever: an
# advert whose time is within the same margin of our clock is then taken, and
# the stored time moves to it (see _check_advertisement).
ADVERT_CLOCK_MARGIN_SECONDS = 86400

# A path a contact returns without answering a message of ours does not replace
# a route that delivered a message this recently.
ROUTE_PROTECT_SECONDS = 600

# Looking for old direct messages of new contacts: new contacts are collected
# for a short while and searched in one pass, and two passes keep their distance.
AUTO_SCAN_BATCH_DELAY_SECONDS = 30.0
AUTO_SCAN_MIN_INTERVAL_SECONDS = 300.0
AUTO_SCAN_RECHECK_SECONDS = 60.0
AUTO_SCAN_MAX_WAITING = 256

_raw_observation_counter = count(1)


async def create_message_from_decrypted(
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
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
    packet_len: int | None = None,
) -> int | None:
    """Store a decrypted channel message via the shared message service."""
    return await _create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=channel_key,
        sender=sender,
        message_text=message_text,
        timestamp=timestamp,
        received_at=received_at,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        channel_name=channel_name,
        realtime=realtime,
        broadcast_fn=broadcast_event,
        packet_hash=packet_hash,
        transport_code=transport_code,
        region=region,
        packet_len=packet_len,
    )


async def create_dm_message_from_decrypted(
    packet_id: int,
    decrypted: DecryptedDirectMessage,
    their_public_key: str,
    our_public_key: str | None,
    received_at: int | None = None,
    path: str | None = None,
    path_len: int | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    outgoing: bool = False,
    realtime: bool = True,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> int | None:
    """Store a decrypted direct message via the shared message service."""
    return await _create_dm_message_from_decrypted(
        packet_id=packet_id,
        decrypted=decrypted,
        their_public_key=their_public_key,
        our_public_key=our_public_key,
        received_at=received_at,
        path=path,
        path_len=path_len,
        rssi=rssi,
        snr=snr,
        outgoing=outgoing,
        realtime=realtime,
        broadcast_fn=broadcast_event,
        packet_hash=packet_hash,
        transport_code=transport_code,
        region=region,
    )


async def run_historical_dm_decryption_batch(
    private_key_bytes: bytes,
    contacts: list[tuple[bytes, str, str | None]],
) -> dict[str, int]:
    """Decrypt stored DM packets of several contacts in one pass over the packets.

    ``contacts`` holds ``(public key bytes, public key hex, display name)``.
    Only packets whose sender hash is the first key byte of one of them are
    read, and each contact's shared secret is derived once (``app.decoder``
    keeps it). Returns the number of messages recovered per contact key.
    """
    from app.websocket import broadcast_success

    total = 0
    decrypted_counts: dict[str, int] = {key_hex: 0 for _, key_hex, _ in contacts}
    by_first_byte: dict[int, list[tuple[bytes, str]]] = {}
    for key_bytes, key_hex, _name in contacts:
        if key_bytes:
            by_first_byte.setdefault(key_bytes[0], []).append((key_bytes, key_hex))
    if not by_first_byte:
        return decrypted_counts

    logger.info(
        "Starting historical DM decryption scan for %d contact%s",
        len(contacts),
        "" if len(contacts) == 1 else "s",
    )

    # Derive our public key from the private key
    our_public_key_bytes = derive_public_key(private_key_bytes)
    # Key agreements run off the event loop, once per contact.
    await _warm_shared_secrets(
        private_key_bytes, [key for keys in by_first_byte.values() for key, _ in keys]
    )

    async for (
        packet_id,
        packet_data,
        packet_timestamp,
    ) in RawPacketRepository.stream_undecrypted_text_messages(source_bytes=set(by_first_byte)):
        total += 1
        if total % 200 == 0:
            # Let reception and requests run between stretches of a long scan.
            await asyncio.sleep(0)
        hashes = get_dm_hashes(packet_data)
        if hashes is None:
            continue
        for contact_public_key_bytes, contact_public_key_hex in by_first_byte.get(hashes[1], ()):
            # Note: passing our_public_key=None disables the outbound hash check in
            # try_decrypt_dm (only the inbound check src_hash == their_first_byte runs).
            # For the 255/256 case where our first byte differs from the contact's,
            # outgoing packets fail the inbound check and are skipped - which is correct
            # since outgoing DMs are stored directly by the send endpoint.
            # For the 1/256 case where bytes match, an outgoing packet may decrypt
            # successfully, but the dual-hash direction check below correctly identifies
            # it and the DB dedup constraint prevents a duplicate insert.
            result = try_decrypt_dm(
                packet_data,
                private_key_bytes,
                contact_public_key_bytes,
                our_public_key=None,
            )
            if result is None:
                continue

            # Determine direction using both hashes (mirrors _process_direct_message)
            # to handle the 1/256 case where our first public key byte matches the
            # contact's.
            src_hash = result.src_hash.lower()
            dest_hash = result.dest_hash.lower()
            our_first_byte = format(our_public_key_bytes[0], "02x").lower()

            if src_hash == our_first_byte and dest_hash != our_first_byte:
                # Reads as sent by us. What we send is stored when it is sent;
                # a packet found later is no proof that we wrote it.
                break
            # Incoming, ambiguous (both match), or neither matches: incoming.
            outgoing = False

            # Extract path from the raw packet for storage
            packet_info = parse_packet(packet_data)
            path_hex = packet_info.path.hex() if packet_info else None
            path_len = packet_info.path_length if packet_info else None

            msg_id = await create_dm_message_from_decrypted(
                packet_id=packet_id,
                decrypted=result,
                their_public_key=contact_public_key_hex,
                our_public_key=our_public_key_bytes.hex(),
                received_at=packet_timestamp,
                path=path_hex,
                path_len=path_len,
                outgoing=outgoing,
                realtime=False,  # Historical decryption should not trigger fanout
            )

            if msg_id is not None:
                decrypted_counts[contact_public_key_hex] += 1
            break

    if total == 0:
        logger.info("No undecrypted TEXT_MESSAGE packets to process")
        return decrypted_counts

    logger.info(
        "Historical DM decryption complete: %d/%d packets decrypted",
        sum(decrypted_counts.values()),
        total,
    )

    # Notify frontend
    for _key_bytes, key_hex, display_name in contacts:
        decrypted_count = decrypted_counts[key_hex]
        if decrypted_count > 0:
            name = display_name or key_hex[:12]
            broadcast_success(
                f"Historical decrypt complete for {name}",
                f"Decrypted {decrypted_count} message{'s' if decrypted_count != 1 else ''}",
            )
    return decrypted_counts


async def run_historical_dm_decryption(
    private_key_bytes: bytes,
    contact_public_key_bytes: bytes,
    contact_public_key_hex: str,
    display_name: str | None = None,
) -> None:
    """Background task to decrypt historical DM packets with contact's key."""
    await run_historical_dm_decryption_batch(
        private_key_bytes,
        [(contact_public_key_bytes, contact_public_key_hex, display_name)],
    )


# Historical scans run one at a time, and a contact already being scanned (or
# waiting) is not queued twice.
_historical_scans_pending: set[str] = set()
_historical_scan_slot: tuple[asyncio.AbstractEventLoop, asyncio.Semaphore] | None = None

# New contacts whose old direct messages are still to be looked for
# (key -> display name), oldest first, and whether the worker that searches
# them is running.
_auto_scan_waiting: OrderedDict[str, str | None] = OrderedDict()
_auto_scan_worker_running = False


def auto_scan_waiting_count() -> int:
    return len(_auto_scan_waiting)


def reset_auto_scan_state() -> None:
    """Forget the waiting contacts (tests)."""
    global _auto_scan_worker_running
    _auto_scan_waiting.clear()
    _auto_scan_worker_running = False


def _historical_scan_semaphore() -> asyncio.Semaphore:
    global _historical_scan_slot
    loop = asyncio.get_running_loop()
    if _historical_scan_slot is None or _historical_scan_slot[0] is not loop:
        _historical_scan_slot = (loop, asyncio.Semaphore(1))
    return _historical_scan_slot[1]


async def _run_historical_dm_decryption_bounded(
    private_key_bytes: bytes,
    contact_public_key_bytes: bytes,
    contact_public_key_hex: str,
    display_name: str | None = None,
) -> None:
    try:
        async with _historical_scan_semaphore():
            await run_historical_dm_decryption(
                private_key_bytes,
                contact_public_key_bytes,
                contact_public_key_hex,
                display_name,
            )
    except Exception:
        logger.exception("Historical DM decryption failed for %s", contact_public_key_hex[:12])
    finally:
        _historical_scans_pending.discard(contact_public_key_hex)


async def _auto_scan_worker() -> None:
    """Search old direct messages for the waiting new contacts, one pass for all.

    Waits a moment so contacts that arrive together share a pass, holds off
    while new contacts keep arriving quickly, and leaves time between passes.
    """
    global _auto_scan_worker_running
    try:
        await asyncio.sleep(AUTO_SCAN_BATCH_DELAY_SECONDS)
        while _auto_scan_waiting:
            if ingest_guard.auto_scan_paused(int(time.time())):
                ingest_guard.auto_scans_paused += 1
                await asyncio.sleep(AUTO_SCAN_RECHECK_SECONDS)
                continue
            batch = list(_auto_scan_waiting.items())
            _auto_scan_waiting.clear()
            private_key_bytes = get_private_key()
            if private_key_bytes is None:
                return
            ingest_guard.auto_scans_run += 1
            try:
                async with _historical_scan_semaphore():
                    await run_historical_dm_decryption_batch(
                        private_key_bytes,
                        [(bytes.fromhex(key), key, name) for key, name in batch],
                    )
            except Exception:
                logger.exception("Automatic historical DM decryption failed")
            await asyncio.sleep(AUTO_SCAN_MIN_INTERVAL_SECONDS)
    finally:
        _auto_scan_worker_running = False


def _queue_automatic_scan(key: str, display_name: str | None) -> None:
    global _auto_scan_worker_running
    if key not in _auto_scan_waiting:
        _auto_scan_waiting[key] = display_name
        while len(_auto_scan_waiting) > AUTO_SCAN_MAX_WAITING:
            _auto_scan_waiting.popitem(last=False)
    if not _auto_scan_worker_running:
        _auto_scan_worker_running = True
        run_in_background(_auto_scan_worker())


async def start_historical_dm_decryption(
    background_tasks,
    contact_public_key_hex: str,
    display_name: str | None = None,
    *,
    automatic: bool = False,
) -> None:
    """Start historical DM decryption using the stored private key.

    ``automatic`` is set for the scan a new contact's advert starts: a missing
    private key is then expected (firmware without key export) and only logged,
    instead of a warning toast for every new contact heard. An automatic scan
    does not start at once: the contact joins the waiting set and is searched
    together with the others in the next pass (``_auto_scan_worker``). A scan
    the user asks for starts right away.
    """
    if not has_private_key():
        if automatic:
            logger.debug(
                "Skipping automatic historical DM decryption for %s: no private key",
                contact_public_key_hex[:12],
            )
            return
        logger.warning(
            "Cannot start historical DM decryption: private key not available. "
            "Ensure radio firmware has ENABLE_PRIVATE_KEY_EXPORT=1."
        )
        broadcast_error(
            "Cannot decrypt historical DMs",
            "Private key not available. Radio firmware may need ENABLE_PRIVATE_KEY_EXPORT=1.",
        )
        return

    private_key_bytes = get_private_key()
    if private_key_bytes is None:
        return

    try:
        contact_public_key_bytes = bytes.fromhex(contact_public_key_hex)
    except ValueError:
        logger.warning(
            "Cannot start historical DM decryption: invalid contact key %s",
            contact_public_key_hex,
        )
        return

    key = contact_public_key_hex.lower()
    if automatic:
        _queue_automatic_scan(key, display_name)
        return

    if key in _historical_scans_pending:
        logger.debug("Historical DM decryption for %s already queued", key[:12])
        return
    _historical_scans_pending.add(key)

    logger.info("Starting historical DM decryption for contact %s", key[:12])
    if background_tasks is None:
        run_in_background(
            _run_historical_dm_decryption_bounded(
                private_key_bytes,
                contact_public_key_bytes,
                key,
                display_name,
            )
        )
    else:
        background_tasks.add_task(
            _run_historical_dm_decryption_bounded,
            private_key_bytes,
            contact_public_key_bytes,
            key,
            display_name,
        )


async def _warm_shared_secrets(private_key: bytes, public_keys: list[bytes]) -> None:
    """Derive the shared secrets that are not cached yet, off the event loop.

    A key agreement is the expensive step of reading a direct message. It runs
    once per contact; afterwards a packet costs one short MAC check per
    candidate.
    """
    missing = missing_shared_secrets(private_key, public_keys)
    if not missing:
        return
    derived = await asyncio.to_thread(compute_shared_secrets, private_key, missing)
    store_shared_secrets(private_key, derived)


def _candidate_keys(contacts: list[Contact]) -> list[tuple[Contact, bytes]]:
    """Contacts with a usable full public key, as ``(contact, key bytes)``."""
    usable: list[tuple[Contact, bytes]] = []
    for contact in contacts:
        if len(contact.public_key) != 64:
            continue
        try:
            usable.append((contact, bytes.fromhex(contact.public_key)))
        except ValueError:
            continue
    return usable


AdvertVerdict = Literal["take", "invalid", "older", "repeat"]


@dataclass
class _AdvertCheck:
    """What to do with a received advert, decided before anything is stored about it."""

    advert: ParsedAdvertisement
    verdict: AdvertVerdict
    existing: Contact | None


async def _check_advertisement(
    raw_bytes: bytes,
    timestamp: int,
    packet_info: PacketInfo,
    *,
    is_new_packet: bool,
    packet_id: int | None,
) -> _AdvertCheck | None:
    """Parse an advert, check its signature and whether it is newer than the last one.

    None when the payload is no advert. ``take`` is the only verdict that lets
    the advert change anything; the raw packet is stored either way.
    """
    advert = parse_advertisement(packet_info.payload, raw_packet=raw_bytes)
    if not advert:
        logger.debug("Failed to parse advertisement payload")
        return None

    # Reject adverts whose Ed25519 signature does not verify against the embedded
    # public key. MeshCore firmware (Mesh.cpp onRecvPacket) drops forged/corrupted
    # adverts at exactly this check; without it a bit-flipped advert would be
    # ingested as a phantom contact with a mangled public key (issue #315). The raw
    # packet is already stored (see process_raw_packet) and still surfaces in the
    # debug feed - only contact creation/update is gated here, matching firmware.
    if not verify_advert_signature(packet_info.payload):
        _bad_signature_warning.log(
            "Dropping advertisement with invalid signature from %s (packet %s, %d bytes)",
            advert.public_key[:12],
            packet_id if packet_id is not None else "?",
            len(raw_bytes),
        )
        return _AdvertCheck(advert, "invalid", None)

    existing = await ContactRepository.get_by_key(advert.public_key.lower())
    newest = existing.advert_timestamp if existing else None
    if newest is None or advert.timestamp > newest:
        return _AdvertCheck(advert, "take", existing)

    if advert.timestamp == newest:
        # The same transmission again. Shortly after the first copy it is one
        # of the copies that arrive over other paths; later it adds nothing.
        if packet_id is None or await _is_recent_copy(packet_id, timestamp, is_new_packet):
            return _AdvertCheck(advert, "take", existing)
        ingest_guard.repeated_adverts_ignored += 1
        logger.debug("Ignoring repeated advert from %s", advert.public_key[:12])
        return _AdvertCheck(advert, "repeat", existing)

    if _stored_time_is_ahead(newest, advert.timestamp, timestamp):
        # The node's clock ran ahead for a while and was put right since. The
        # stored time would otherwise leave out every advert until our clock
        # passes it. An advert is only taken this way when its own time is
        # close to our clock, so an advert from an earlier day still is not,
        # and only while the mesh and our clock agree (a server whose own clock
        # is off decides nothing here and keeps the plain rule below).
        ingest_guard.advert_clocks_corrected += 1
        logger.info(
            "Stored advert time of %s was ahead of this server's clock; taking its advert",
            advert.public_key[:12],
        )
        return _AdvertCheck(advert, "take", existing)

    # Older than the newest advert already taken from this node: firmware
    # refuses these too. Noted on the contact, so the user can see it and
    # allow adverts again when the node's clock was set back.
    ingest_guard.older_adverts_ignored += 1
    logger.debug(
        "Ignoring advert from %s: its time %d is not newer than %d",
        advert.public_key[:12],
        advert.timestamp,
        newest,
    )
    if existing is not None:
        await ContactRepository.record_advert_left_out(
            existing.public_key, at=timestamp, advert_timestamp=advert.timestamp
        )
        if existing.advert_stale_count == 0:
            noted = await ContactRepository.get_by_key(existing.public_key)
            if noted is not None:
                broadcast_event("contact", noted.model_dump())
    return _AdvertCheck(advert, "older", existing)


def _known_for_a_day(existing: Contact | None, now: int) -> bool:
    """Whether this contact was first heard more than a day ago."""
    return (
        existing is not None
        and existing.first_seen is not None
        and existing.first_seen <= now - CONSENSUS_KNOWN_SECONDS
    )


def _stored_time_is_ahead(stored: int, advert_time: int, now: int) -> bool:
    """True when the stored advert time is far ahead of our clock and this advert
    carries a time close to our clock, while our clock agrees with the mesh."""
    return (
        stored - now > ADVERT_CLOCK_MARGIN_SECONDS
        and abs(advert_time - now) <= ADVERT_CLOCK_MARGIN_SECONDS
        and ingest_guard.clock_agrees_with_mesh(ADVERT_CLOCK_MARGIN_SECONDS)
    )


async def _is_recent_copy(packet_id: int, timestamp: int, is_new_packet: bool) -> bool:
    """True for a further copy of a packet first stored a short while ago."""
    if is_new_packet:
        return False
    stored = await RawPacketRepository.get_by_id(packet_id)
    if stored is None:
        return False
    return 0 <= timestamp - stored[2] <= ADVERT_COPY_WINDOW_SECONDS


async def process_raw_packet(
    raw_bytes: bytes,
    timestamp: int | None = None,
    snr: float | None = None,
    rssi: int | None = None,
    freq_error: int | None = None,
) -> dict:
    """
    Process an incoming raw packet.

    This is the main entry point for all incoming RF packets.

    Note: Packets are deduplicated by payload hash in the database. If we receive
    a duplicate payload (same payload, different path), we still broadcast it to
    the frontend for realtime packet-feed fidelity. Some payload types are also
    intentionally reprocessed on duplicate arrival so message-level dedup/path
    merge logic and advert/path-history tracking still see each observation.
    """
    ts = timestamp or int(time.time())
    observation_id = next(_raw_observation_counter)
    # Stage timings for the Performance page (parse, store, process, broadcast).
    t_start = time.perf_counter()

    # Parse packet FIRST so the payload type is known before the row is stored,
    # letting the signal metadata (rssi/snr/payload_type) persist on raw_packets.
    parsed_info = parse_packet(raw_bytes, any_version=True)
    # Header version 1-3: firmware drops these, so store and show them but
    # never process them as the inner payload type (see OTHER_VERSION_PAYLOAD_TYPE).
    other_version = parsed_info is not None and parsed_info.payload_version != 0
    packet_info = None if other_version else parsed_info
    payload_type = packet_info.payload_type if packet_info else None
    # `PayloadType.REQUEST` is 0x00, which is falsy: a bare `if payload_type`
    # misclassifies every REQUEST packet as "Unknown". Guard on `is not None`.
    if other_version:
        payload_type_name = OTHER_VERSION_PAYLOAD_TYPE
    else:
        payload_type_name = payload_type.name if payload_type is not None else "Unknown"

    # Route and hop fields come from the header and path byte, which the
    # version bits leave as they are.
    decoded_fields = decoded_stat_fields(parsed_info)
    # meshcore_fuota uses the unassigned payload type 0x0E, so parse_packet
    # returns None; recognise it by its strict header and length rules.
    fuota = detect_fuota(raw_bytes) if parsed_info is None else None
    if fuota is not None:
        payload_type_name = FUOTA_PAYLOAD_TYPE_NAME
        decoded_fields = {
            "route_type": route_label(RouteType.DIRECT),
            "hop_count": 0,
            "hop_byte_width": 0,
            "path_signature": None,
        }
    # MeshCoreNG's own types 0x0C (Atlas) / 0x0D (Location), strict like FUOTA.
    meshcoreng = None
    meshcoreng_location: tuple[bytes, int] | None = None  # (MCL1 body, hop count)
    if parsed_info is None and fuota is None:
        envelope = parse_packet_envelope(raw_bytes)
        meshcoreng = meshcoreng_kind(envelope) if envelope is not None else None
        if envelope is not None and meshcoreng is not None:
            payload_type_name = MESHCORENG_PAYLOAD_TYPE_NAME
            decoded_fields = {
                "route_type": route_label(RouteType(envelope.route_type)),
                "hop_count": envelope.hop_count,
                "hop_byte_width": envelope.hash_size if envelope.hop_count > 0 else 0,
                "path_signature": envelope.path.hex() if envelope.hop_count > 0 else None,
            }
            if meshcoreng == "location":
                meshcoreng_location = (envelope.payload, envelope.hop_count)
    # On an OpenHop node: the policy rule that decides this packet (an
    # indication). Stored with the packet, so Packet History can show it.
    verdict = policy_verdicts.verdict_for(packet_info, rssi=rssi, snr=snr)
    t_parsed = time.perf_counter()
    # The LoRa settings this copy was heard on (migration _160): SF pills and filters.
    heard_on = radio_stamp.current_radio_stamp()
    packet_id, is_new_packet = await RawPacketRepository.create(
        raw_bytes,
        ts,
        rssi=rssi,
        snr=snr,
        freq_error=freq_error,
        payload_type=payload_type_name,
        route_type=decoded_fields["route_type"],
        hop_count=decoded_fields["hop_count"],
        hop_byte_width=decoded_fields["hop_byte_width"],
        path_signature=decoded_fields["path_signature"],
        policy_action=verdict["action"] if verdict else None,
        policy_rule=verdict["rule"] if verdict else None,
        radio_stamp=heard_on,
    )
    # A running scan list holds the current entry while traffic comes in. Never raises.
    radio_scan.on_activity()
    # An advert is checked first: one that fails its signature or is not newer
    # than the last one from that node proves no link either.
    advert_check: _AdvertCheck | None = None
    if payload_type == PayloadType.ADVERT and packet_info is not None:
        advert_check = await _check_advertisement(
            raw_bytes, ts, packet_info, is_new_packet=is_new_packet, packet_id=packet_id
        )
    advert_left_out = payload_type == PayloadType.ADVERT and (
        advert_check is None or advert_check.verdict != "take"
    )
    # Per-copy link edge log (map traffic links + link history). Never raises.
    await record_packet_edges(packet_id, ts, None if advert_left_out else packet_info, snr, rssi)
    # Per-copy relay reception (Mesh Health "Relay reception", plan 21 S1). Never raises.
    relay_capture = await record_packet_reception(
        packet_id, ts, packet_info, snr, rssi, raw_bytes, freq_error
    )
    t_stored = time.perf_counter()
    raw_hex = raw_bytes.hex()

    if parsed_info is None and fuota is None and meshcoreng is None and len(raw_bytes) > 2:
        _unparsed_warning.log(
            "Failed to parse %d-byte packet (id=%d); stored undecrypted",
            len(raw_bytes),
            packet_id,
        )

    # Log packet arrival at debug level
    path_hex = packet_info.path.hex() if packet_info and packet_info.path else ""
    route_type_name = (
        getattr(packet_info.route_type, "name", packet_info.route_type)
        if packet_info
        else "Unknown"
    )
    logger.debug(
        "Packet received: type=%s, route=%s, hops=%s, is_new=%s, packet_id=%d, path='%s'",
        payload_type_name,
        route_type_name,
        packet_info.path_length if packet_info else "?",
        is_new_packet,
        packet_id,
        path_hex[:8] if path_hex else "(direct)",
    )

    result = {
        "packet_id": packet_id,
        "timestamp": ts,
        "raw_hex": raw_hex,
        "payload_type": payload_type_name,
        "snr": snr,
        "rssi": rssi,
        "decrypted": False,
        "message_id": None,
        "channel_name": None,
        "sender": None,
        "region": None,
    }

    # Compute packet hash once for threading into message broadcasts (used by fanout).
    pkt_hash = calculate_packet_hash(raw_bytes)

    # Resolve regional flood-scope for transport-routed packets. The transport code
    # is a keyed MAC over the payload, so we recompute it for each known region name
    # and keep the first match. Only transport-routed packets carry codes, so this is
    # skipped for the common (unscoped) flood/direct case.
    transport_code: int | None = None
    region: str | None = None
    if packet_info is not None and is_scoped(packet_info.transport_codes):
        transport_code = packet_info.transport_codes[0]
        try:
            settings = await AppSettingsRepository.get()
            region = resolve_region(
                int(packet_info.payload_type),
                packet_info.payload,
                transport_code,
                settings.known_regions,
            )
        except Exception:
            logger.debug("Region resolution failed for packet %d", packet_id, exc_info=True)
        result["region"] = region

    if meshcoreng_location is not None:
        # Plaintext MeshCoreNG tracker report: a tracker position, no message.
        await handle_meshcoreng_location(
            meshcoreng_location[0],
            packet_id=packet_id,
            path_len=meshcoreng_location[1],
            received_at=ts,
        )

    # Process packets based on payload type
    # For GROUP_TEXT, we always try to decrypt even for duplicate packets - the message
    # deduplication in create_message_from_decrypted handles adding paths to existing messages.
    # This is more reliable than trying to look up the message via raw packet linking.
    if payload_type == PayloadType.GROUP_TEXT:
        decrypt_result = await _process_group_text(
            raw_bytes,
            packet_id,
            ts,
            packet_info,
            rssi=rssi,
            snr=snr,
            packet_hash=pkt_hash,
            transport_code=transport_code,
            region=region,
        )
        if decrypt_result:
            result.update(decrypt_result)

    elif payload_type == PayloadType.GROUP_DATA:
        # Channel datagrams (meshcore-open image chunks). Decrypted with the
        # channel key like GROUP_TEXT; stored as a placeholder row only.
        decrypt_result = await _process_group_data(
            raw_bytes,
            packet_id,
            ts,
            packet_info,
            rssi=rssi,
            snr=snr,
            packet_hash=pkt_hash,
            transport_code=transport_code,
            region=region,
        )
        if decrypt_result:
            result.update(decrypt_result)

    elif payload_type == PayloadType.ADVERT:
        # Process all advert arrivals (even payload-hash duplicates) so the
        # advert-history table retains recent path observations.
        await _process_advertisement(
            raw_bytes,
            ts,
            packet_info,
            rssi=rssi,
            snr=snr,
            is_new_packet=is_new_packet,
            packet_id=packet_id,
            check=advert_check,
        )

    elif payload_type == PayloadType.TEXT_MESSAGE:
        # Try to decrypt direct messages using stored private key and known contacts
        decrypt_result = await _process_direct_message(
            raw_bytes,
            packet_id,
            ts,
            packet_info,
            rssi=rssi,
            snr=snr,
            packet_hash=pkt_hash,
            transport_code=transport_code,
            region=region,
        )
        if decrypt_result:
            result.update(decrypt_result)

    elif payload_type == PayloadType.PATH:
        await _process_path_packet(
            raw_bytes, ts, packet_info, is_new_packet=is_new_packet, packet_id=packet_id
        )

    # Standalone ACK packets carry the 4-byte ack code in cleartext (the
    # firmware just memcpy's the uint32 into the payload). A contact answers
    # a *direct*-routed DM with one of these, whereas a *flood*-routed DM is
    # answered with a PATH-return that has the ACK embedded (handled above in
    # _process_path_packet). We match directly from the raw RF packet so DM
    # delivery confirmation does not depend on the radio also surfacing a
    # separate EventType.ACK host control frame, which some companion
    # firmwares (e.g. pyMC over TCP) do not reliably emit for direct ACKs.
    elif (
        payload_type == PayloadType.ACK
        and packet_info is not None
        and len(packet_info.payload) >= 4
    ):
        ack_code = packet_info.payload[:4].hex()
        matched = await apply_dm_ack_code(ack_code, broadcast_fn=broadcast_event)
        if matched:
            logger.info("Applied standalone ACK %s from raw packet", ack_code)
        else:
            logger.debug("Buffered/ignored standalone ACK %s from raw packet", ack_code)

    # Always broadcast raw packet for the packet feed UI (even duplicates)
    # This enables the frontend cracker to see all incoming packets in real-time
    t_processed = time.perf_counter()
    broadcast_payload = RawPacketBroadcast(
        id=packet_id,
        observation_id=observation_id,
        timestamp=ts,
        data=raw_hex,
        payload_type=payload_type_name,
        snr=snr,
        rssi=rssi,
        freq_error=freq_error,
        decrypted=result["decrypted"],
        decrypted_info=RawPacketDecryptedInfo(
            channel_name=result["channel_name"],
            sender=result["sender"],
            channel_key=result.get("channel_key"),
            contact_key=result.get("contact_key"),
            sender_timestamp=result.get("sender_timestamp"),
            message=result.get("message"),
        )
        if result["decrypted"]
        else None,
        transport_code=transport_code,
        region=region,
        malformed=bool(result.get("malformed")),
        policy=RawPacketPolicyVerdict(**verdict) if verdict else None,
        relay_reception=relay_capture is not None,
        last_hop_hex=relay_capture.last_hop_hex if relay_capture else None,
        radio_stamp=heard_on,
    )
    broadcast_event("raw_packet", broadcast_payload.model_dump())

    perf_pipeline.record(
        payload_type=payload_type_name,
        parse_ms=(t_parsed - t_start) * 1000,
        store_ms=(t_stored - t_parsed) * 1000,
        process_ms=(t_processed - t_stored) * 1000,
        broadcast_ms=(time.perf_counter() - t_processed) * 1000,
        is_new=is_new_packet,
        decrypted=bool(result["decrypted"]),
        malformed=bool(result.get("malformed")),
    )
    return result


async def _process_group_text(
    raw_bytes: bytes,
    packet_id: int,
    timestamp: int,
    packet_info: PacketInfo | None,
    rssi: int | None = None,
    snr: float | None = None,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> dict | None:
    """
    Process a GroupText (channel message) packet.

    Tries all known channel keys to decrypt.
    Creates a message entry if successful (or adds path to existing if duplicate).
    """
    # Try to decrypt with all known channel keys
    channels = await ChannelRepository.get_all()

    for channel in channels:
        # Convert hex key to bytes for decryption
        try:
            channel_key_bytes = bytes.fromhex(channel.key)
        except ValueError:
            continue

        decrypted = try_decrypt_packet_with_channel_key(raw_bytes, channel_key_bytes)
        if not decrypted:
            continue

        # Successfully decrypted!
        logger.debug(
            "Decrypted GroupText for channel %s (%d characters)",
            channel.name,
            len(decrypted.message),
        )

        # Create message (or add path to existing if duplicate)
        # This handles both new messages and echoes of our own outgoing messages
        msg_id = await create_message_from_decrypted(
            packet_id=packet_id,
            channel_key=channel.key,
            channel_name=channel.name,
            sender=decrypted.sender,
            message_text=decrypted.message,
            timestamp=decrypted.timestamp,
            received_at=timestamp,
            path=packet_info.path.hex() if packet_info else None,
            path_len=packet_info.path_length if packet_info else None,
            rssi=rssi,
            snr=snr,
            packet_hash=packet_hash,
            transport_code=transport_code,
            region=region,
            packet_len=len(raw_bytes),
        )

        return {
            "decrypted": True,
            "channel_name": channel.name,
            "sender": decrypted.sender,
            "message_id": msg_id,  # None if duplicate, msg_id if new
            "channel_key": channel.key,
            "sender_timestamp": decrypted.timestamp,
            "message": decrypted.message,
            # Same rule and same decoded text as the chat flag (services/messages.py).
            "malformed": is_malformed_channel_message(
                await decode_message_text(decrypted.message),
                decrypted.timestamp,
                timestamp,
                strict_text=(await malformed_rule()).strict_text,
            ),
        }

    # Couldn't decrypt with any known key
    return None


async def _process_group_data(
    raw_bytes: bytes,
    packet_id: int,
    timestamp: int,
    packet_info: PacketInfo | None,
    rssi: int | None = None,
    snr: float | None = None,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> dict | None:
    """
    Process a GRP_DATA (channel datagram) packet.

    Tries all known channel keys to decrypt. On success a placeholder message
    row is stored (chunk metadata only; the blob is neither kept nor decoded).
    Further chunks of the same image, and repeats, add a path to that row.
    """
    channels = await ChannelRepository.get_all()

    for channel in channels:
        try:
            channel_key_bytes = bytes.fromhex(channel.key)
        except ValueError:
            continue

        decrypted = try_decrypt_group_data_with_channel_key(raw_bytes, channel_key_bytes)
        if not decrypted:
            continue

        logger.debug(
            "Decrypted GRP_DATA for channel %s: type 0x%04X, %d bytes",
            channel.name,
            decrypted.data_type,
            len(decrypted.data),
        )

        # ATAK (TAK-MESHCORE), MeshCore SAR and MeshCoreNG tracker datagrams get decoded
        # instead of stored as a placeholder row.
        tracker_ctx = DatagramContext(
            packet_id=packet_id,
            channel_key=channel.key.upper(),
            channel_name=channel.name,
            received_at=timestamp,
            path=packet_info.path.hex() if packet_info else None,
            path_len=packet_info.path_length if packet_info else None,
            rssi=rssi,
            snr=snr,
            packet_hash=packet_hash,
            transport_code=transport_code,
            region=region,
        )
        if await handle_tracker_datagram(decrypted, tracker_ctx):
            return {
                "decrypted": True,
                "channel_name": channel.name,
                "sender": None,
                "message_id": None,
                "channel_key": channel.key,
            }

        msg_id, text, sender_label = await create_group_data_message(
            packet_id=packet_id,
            channel_key=channel.key,
            decrypted=decrypted,
            received_at=timestamp,
            path=packet_info.path.hex() if packet_info else None,
            path_len=packet_info.path_length if packet_info else None,
            rssi=rssi,
            snr=snr,
            channel_name=channel.name,
            broadcast_fn=broadcast_event,
            packet_hash=packet_hash,
            transport_code=transport_code,
            region=region,
        )

        return {
            "decrypted": True,
            "channel_name": channel.name,
            "sender": sender_label,
            "message_id": msg_id,  # None if duplicate/further chunk, msg_id if new
            "channel_key": channel.key,
            "sender_timestamp": None,
            "message": text,
        }

    return None


async def _maybe_record_traffic_signal(
    subject_pubkey: str,
    path_length: int | None,
    rssi: int | None,
    snr: float | None,
    timestamp: int,
) -> None:
    """Persist a my-node 0-hop signal sample from regular advert traffic (X2b).

    Only direct (path_length == 0) receptions are recorded. Best-effort: never
    disrupts packet processing. Pruning is done by the retention service.
    """
    if path_length != 0 or snr is None or not subject_pubkey:
        return
    from app.repository.link_signal import LinkSignalRepository

    own = get_public_key()
    observer = own.hex() if own else "self"
    try:
        await LinkSignalRepository.record_traffic_sample(
            observer_pubkey=observer,
            subject_pubkey=subject_pubkey.lower(),
            snr=snr,
            rssi=rssi,
            observed_at=timestamp,
        )
    except Exception as e:  # noqa: BLE001 - best-effort telemetry
        logger.debug("link_signal traffic capture failed: %s", e)


async def _process_advertisement(
    raw_bytes: bytes,
    timestamp: int,
    packet_info: PacketInfo | None = None,
    rssi: int | None = None,
    snr: float | None = None,
    is_new_packet: bool = True,
    packet_id: int | None = None,
    check: _AdvertCheck | None = None,
) -> None:
    """
    Process an advertisement packet.

    Extracts contact info and updates the database/broadcasts to clients. Only
    an advert with a valid signature that is newer than the last one taken from
    its node changes anything (``_check_advertisement``).
    """
    # Parse packet to get path info if not already provided
    if packet_info is None:
        packet_info = parse_packet(raw_bytes)
    if packet_info is None:
        logger.debug("Failed to parse advertisement packet")
        return

    if check is None:
        check = await _check_advertisement(
            raw_bytes, timestamp, packet_info, is_new_packet=is_new_packet, packet_id=packet_id
        )
    if check is None or check.verdict != "take":
        return
    advert = check.advert
    existing = check.existing

    new_path_len = packet_info.path_length
    new_path_hex = packet_info.path.hex() if packet_info.path else ""

    logger.debug(
        "Parsed advertisement from %s: %s (role=%d, lat=%s, lon=%s, advert_path_len=%d)",
        advert.public_key[:12],
        advert.name,
        advert.device_role,
        advert.lat,
        advert.lon,
        new_path_len,
    )

    # Use device_role from advertisement for contact type (1=Chat, 2=Repeater, 3=Room, 4=Sensor).
    # Persist advert freshness fields using the server receive wall clock so
    # route selection is not affected by sender clock skew.
    contact_type = (
        advert.device_role if advert.device_role > 0 else (existing.type if existing else 0)
    )

    # Skip new contacts whose type is blocked (discovery_blocked_types) or that
    # carry no location while their type requires one
    # (discovery_require_location_types). Existing contacts are always updated
    # (location, name, last_seen, etc.).
    if existing is None and contact_type > 0:
        settings = await AppSettingsRepository.get()
        skip_reason = should_skip_new_contact(contact_type, advert.lat, advert.lon, settings)
        if skip_reason:
            logger.debug(
                "Skipping new contact %s (type %d): %s",
                advert.public_key[:12],
                contact_type,
                skip_reason,
            )
            return

    if existing is None:
        # A cap on new contacts per hour, whatever their type. The node is added
        # when a later advert of it arrives; known contacts are always updated.
        settings = await AppSettingsRepository.get()
        if not await ingest_guard.allow_new_contact(
            int(time.time()), settings.advert_new_contacts_per_hour
        ):
            logger.debug("Not adding new contact %s: hourly limit reached", advert.public_key[:12])
            return

    # X2b: passively record our own SNR/RSSI to a directly-heard (0-hop) node.
    # Guarded on is_new_packet so relayed duplicate copies do not each record.
    if is_new_packet:
        await _maybe_record_traffic_signal(
            subject_pubkey=advert.public_key,
            path_length=new_path_len,
            rssi=rssi,
            snr=snr,
            timestamp=timestamp,
        )

    contact_upsert = ContactUpsert(
        public_key=advert.public_key.lower(),
        name=advert.name,
        type=contact_type,
        lat=advert.lat,
        lon=advert.lon,
        last_advert=timestamp,
        last_seen=timestamp,
        first_seen=timestamp,  # COALESCE in upsert preserves existing value
    )

    # Upsert the contact BEFORE recording advert paths so the parent row
    # exists when foreign key enforcement is enabled.
    await ContactRepository.upsert(contact_upsert)
    # The clock of this advert: one that is not newer changes nothing from here on.
    await ContactRepository.record_advert_taken(advert.public_key, advert.timestamp)
    ingest_guard.note_advert_clock(
        advert.public_key.lower(),
        advert.timestamp,
        timestamp,
        known=_known_for_a_day(existing, timestamp),
    )
    await record_contact_sighting(advert.public_key.lower(), timestamp)

    if existing is None:
        ingest_guard.note_new_contact(int(time.time()))
        # First advert ever heard for this public key (plan 28 item 1.5).
        notify_new_node(
            public_key=advert.public_key.lower(),
            name=advert.name or "",
            contact_type=contact_type,
        )

    # Keep recent unique advert paths for all contacts (count is a setting).
    advert_paths_per_contact = (await AppSettingsRepository.get()).advert_paths_per_contact
    await ContactAdvertPathRepository.record_observation(
        public_key=advert.public_key.lower(),
        path_hex=new_path_hex,
        timestamp=timestamp,
        max_paths=advert_paths_per_contact,
        hop_count=new_path_len,
        rssi=rssi,
        snr=snr,
        is_new_packet=is_new_packet,
    )

    # Record a deduped advert-transmission event. All copies of one payload share
    # the same raw_packets.id (packet_id), so it is the transmission id; a later
    # direct copy (is_new_packet=False) lowers min_path_len to 0. Recorded on every
    # reception, not only is_new_packet, so direct/flood classification is accurate.
    if packet_id is not None:
        await AdvertEventRepository.record(
            transmission_id=packet_id,
            public_key=advert.public_key.lower(),
            timestamp=timestamp,
            path_len=new_path_len,
            path_hex=new_path_hex,
            # The sender's own clock, kept next to our receive time so its
            # offset can be read later. It stays out of last_seen/last_advert.
            sender_timestamp=advert.timestamp,
        )
    promoted_keys = await promote_prefix_contacts_for_contact(
        public_key=advert.public_key,
        log=logger,
    )
    await record_contact_name_and_reconcile(
        public_key=advert.public_key,
        contact_name=advert.name,
        timestamp=timestamp,
        log=logger,
    )
    await record_contact_location(
        public_key=advert.public_key,
        lat=advert.lat,
        lon=advert.lon,
        timestamp=timestamp,
    )

    # Read back from DB so the broadcast includes all fields (last_contacted,
    # last_read_at, flags, on_radio, etc.) matching the REST Contact shape exactly.
    db_contact = await ContactRepository.get_by_key(advert.public_key.lower())
    if db_contact:
        broadcast_event("contact", db_contact.model_dump())
        for old_key in promoted_keys:
            broadcast_event(
                "contact_resolved",
                {
                    "previous_public_key": old_key,
                    "contact": db_contact.model_dump(),
                },
            )
    else:
        broadcast_event(
            "contact",
            Contact(**contact_upsert.model_dump(exclude_none=True)).model_dump(),
        )

    # For new contacts, optionally attempt to decrypt any historical DMs we may have stored
    # This is controlled by the auto_decrypt_dm_on_advert setting
    if existing is None:
        settings = await AppSettingsRepository.get()
        if settings.auto_decrypt_dm_on_advert:
            await start_historical_dm_decryption(
                None, advert.public_key.lower(), advert.name, automatic=True
            )


async def _process_direct_message(
    raw_bytes: bytes,
    packet_id: int,
    timestamp: int,
    packet_info: PacketInfo | None,
    rssi: int | None = None,
    snr: float | None = None,
    packet_hash: str | None = None,
    transport_code: int | None = None,
    region: str | None = None,
) -> dict | None:
    """
    Process a TEXT_MESSAGE (direct message) packet.

    Uses the stored private key and tries to decrypt with known contacts.
    The src_hash (first byte of sender's public key) is used to narrow down
    candidate contacts for decryption.
    """
    if not has_private_key():
        # No private key available - can't decrypt DMs
        return None

    private_key = get_private_key()
    our_public_key = get_public_key()
    if private_key is None or our_public_key is None:
        return None

    # Parse packet to get the payload for src_hash extraction
    if packet_info is None:
        packet_info = parse_packet(raw_bytes)
    if packet_info is None or packet_info.payload is None:
        return None

    # Extract src_hash from payload (second byte: [dest_hash:1][src_hash:1][MAC:2][ciphertext])
    if len(packet_info.payload) < 4:
        return None

    dest_hash = format(packet_info.payload[0], "02x").lower()
    src_hash = format(packet_info.payload[1], "02x").lower()

    # Check if this message involves us (either as sender or recipient)
    our_first_byte = format(our_public_key[0], "02x").lower()

    # Determine direction based on which hash matches us:
    # - dest_hash == us AND src_hash != us -> incoming (addressed to us from someone else)
    # - src_hash == us AND dest_hash != us -> outgoing (we sent to someone else)
    # - Both match us -> ambiguous (our first byte matches contact's), default to incoming
    # - Neither matches us -> not our message
    if dest_hash == our_first_byte and src_hash != our_first_byte:
        is_outgoing = False  # Definitely incoming
    elif src_hash == our_first_byte and dest_hash != our_first_byte:
        is_outgoing = True  # Definitely outgoing
    elif dest_hash == our_first_byte and src_hash == our_first_byte:
        # Ambiguous: our first byte matches contact's first byte (1/256 chance)
        # Default to incoming since dest_hash matching us is more indicative
        is_outgoing = False
        logger.debug("Ambiguous DM direction (first bytes match), defaulting to incoming")
    else:
        # Neither hash matches us - not our message
        return None

    # Find candidate contacts based on the relevant hash
    # For incoming: match src_hash (sender's first byte)
    # For outgoing: match dest_hash (recipient's first byte)
    match_hash = dest_hash if is_outgoing else src_hash

    # Contacts whose key starts with that byte: a fixed number at most
    # (favourites, then direct message partners, then the most recently heard).
    candidate_contacts = await ContactRepository.get_by_pubkey_first_byte(match_hash)

    if not candidate_contacts:
        logger.debug(
            "No contacts found matching hash %s for DM decryption",
            match_hash,
        )
        return None

    candidates = _candidate_keys(candidate_contacts)
    await _warm_shared_secrets(private_key, [key for _, key in candidates])

    # Try decrypting with each candidate contact
    for contact, contact_public_key in candidates:
        # For incoming messages, pass our_public_key to enable the dest_hash filter
        # For outgoing messages, skip the filter (dest_hash is the recipient, not us)
        result = try_decrypt_dm(
            raw_bytes,
            private_key,
            contact_public_key,
            our_public_key=our_public_key if not is_outgoing else None,
        )

        if result is not None:
            # In the ambiguous direction case (both first bytes match), we
            # defaulted to incoming.  Check if a matching outgoing message
            # already exists - if so, this is actually our own outgoing echo
            # and should be treated as such instead of creating a duplicate
            # incoming row.
            effective_outgoing = is_outgoing
            if not is_outgoing and dest_hash == src_hash:
                sent_text, _ = await decode_own_dm(
                    contact.public_key.lower(), result.message, result.timestamp
                )
                existing_outgoing = await MessageRepository.get_by_content(
                    msg_type="PRIV",
                    conversation_key=contact.public_key.lower(),
                    text=sent_text,
                    sender_timestamp=result.timestamp,
                    outgoing=True,
                )
                if existing_outgoing is not None:
                    effective_outgoing = True
                    logger.debug(
                        "Ambiguous DM resolved as outgoing echo (matched existing sent msg %d)",
                        existing_outgoing.id,
                    )

            logger.debug(
                "Decrypted DM %s contact %s (%d characters)",
                "to" if effective_outgoing else "from",
                contact.name or contact.public_key[:12],
                len(result.message or ""),
            )

            # Create message (or add path to existing if duplicate)
            msg_id = await create_dm_message_from_decrypted(
                packet_id=packet_id,
                decrypted=result,
                their_public_key=contact.public_key,
                our_public_key=our_public_key.hex(),
                received_at=timestamp,
                path=packet_info.path.hex() if packet_info else None,
                path_len=packet_info.path_length if packet_info else None,
                rssi=rssi,
                snr=snr,
                outgoing=effective_outgoing,
                packet_hash=packet_hash,
                transport_code=transport_code,
                region=region,
            )

            return {
                "decrypted": True,
                "contact_name": contact.name,
                "sender": contact.name or contact.public_key[:12],
                "message_id": msg_id,
                "contact_key": contact.public_key,
                "sender_timestamp": result.timestamp,
                "message": result.message,
            }

    # Couldn't decrypt with any known contact
    logger.debug("Could not decrypt DM with any of %d candidate contacts", len(candidate_contacts))
    return None


async def _process_path_packet(
    raw_bytes: bytes,
    timestamp: int,
    packet_info: PacketInfo | None,
    *,
    is_new_packet: bool = True,
    packet_id: int | None = None,
) -> None:
    """Process a PATH packet and update the learned direct route.

    A PATH payload that was stored before changes nothing: its first copy was
    already applied. A path that does not answer a message of ours does not
    replace a route that delivered a message a short while ago.
    """
    if not has_private_key():
        return

    private_key = get_private_key()
    our_public_key = get_public_key()
    if private_key is None or our_public_key is None:
        return

    if packet_info is None:
        packet_info = parse_packet(raw_bytes)
    if packet_info is None or packet_info.payload is None or len(packet_info.payload) < 4:
        return

    dest_hash = format(packet_info.payload[0], "02x").lower()
    src_hash = format(packet_info.payload[1], "02x").lower()
    our_first_byte = format(our_public_key[0], "02x").lower()
    if dest_hash != our_first_byte:
        return

    candidate_contacts = await ContactRepository.get_by_pubkey_first_byte(src_hash)
    if not candidate_contacts:
        logger.debug("No contacts found matching hash %s for PATH decryption", src_hash)
        return

    candidates = _candidate_keys(candidate_contacts)
    await _warm_shared_secrets(private_key, [key for _, key in candidates])

    for contact, contact_public_key in candidates:
        result = try_decrypt_path(
            raw_packet=raw_bytes,
            our_private_key=private_key,
            their_public_key=contact_public_key,
            our_public_key=our_public_key,
        )
        if result is None:
            continue

        if not is_new_packet:
            # This payload was applied when its first copy arrived. A copy over
            # another path shortly after is normal; one that comes later is counted.
            if packet_id is None or not await _is_recent_copy(packet_id, timestamp, False):
                ingest_guard.route_updates_ignored += 1
                logger.debug(
                    "Ignoring a PATH packet from %s that was received before",
                    contact.public_key[:12],
                )
            return

        # The bundled ACK first: a path that comes with the ACK of a message
        # we are waiting on answers that message.
        answers_our_message = False
        if result.extra_type == PayloadType.ACK and len(result.extra) >= 4:
            ack_code = result.extra[:4].hex()
            answers_our_message = await apply_dm_ack_code(ack_code, broadcast_fn=broadcast_event)
            if answers_our_message:
                logger.info(
                    "Applied bundled PATH ACK for %s via contact %s",
                    ack_code,
                    contact.public_key[:12],
                )
            else:
                logger.debug(
                    "Buffered bundled PATH ACK %s via contact %s",
                    ack_code,
                    contact.public_key[:12],
                )
        elif result.extra_type == PayloadType.RESPONSE and len(result.extra) > 0:
            logger.debug(
                "Observed bundled PATH RESPONSE from %s (%d bytes)",
                contact.public_key[:12],
                len(result.extra),
            )

        returned_path_hex = result.returned_path.hex()
        if not answers_our_message and await _route_is_protected(
            contact, returned_path_hex, result.returned_path_len, result.returned_path_hash_mode
        ):
            ingest_guard.route_updates_ignored += 1
            logger.debug(
                "Keeping the route to %s: it delivered a message recently",
                contact.public_key[:12],
            )
            return

        await ContactRepository.update_direct_path(
            contact.public_key,
            returned_path_hex,
            result.returned_path_len,
            result.returned_path_hash_mode,
            updated_at=timestamp,
        )

        refreshed_contact = await ContactRepository.get_by_key(contact.public_key)
        if refreshed_contact is not None:
            broadcast_event("contact", refreshed_contact.model_dump())
        return

    logger.debug("Could not decrypt PATH packet with any of %d candidate contacts", len(candidates))


async def _route_is_protected(
    contact: Contact, new_path_hex: str, new_path_len: int, new_hash_mode: int
) -> bool:
    """True when the contact's stored route delivered a message a short while ago
    and the offered route is another one."""
    if contact.direct_path_len < 0:
        return False
    current = normalize_contact_route(
        contact.direct_path, contact.direct_path_len, contact.direct_path_hash_mode
    )
    offered = normalize_contact_route(new_path_hex, new_path_len, new_hash_mode)
    if (current[0], current[1]) == (offered[0], offered[1]):
        return False
    last_success = await ContactPathOutcomeRepository.last_success_at(
        contact.public_key, current[0], current[1]
    )
    return last_success is not None and time.time() - last_success <= ROUTE_PROTECT_SECONDS
