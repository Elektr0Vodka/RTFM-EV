import asyncio
import logging
import re
import time
from hashlib import sha256
from sqlite3 import OperationalError
from typing import Annotated

import aiosqlite
from fastapi import APIRouter, BackgroundTasks, HTTPException, Query, Response, status
from pydantic import BaseModel, ConfigDict, Field

from app.contact_location import shown_latlon
from app.database import db
from app.decoder import (
    OTHER_VERSION_PAYLOAD_TYPE,
    parse_packet,
    try_decrypt_group_data_with_channel_key,
    try_decrypt_packet_with_channel_key,
)
from app.fuota import FUOTA_PAYLOAD_TYPE_NAME
from app.meshcoreng import MESHCORENG_PAYLOAD_TYPE_NAME
from app.models import (
    AdvertLinkEdge,
    AdvertLinkNode,
    AnalyzerSite,
    RawPacketDecryptedInfo,
    RawPacketDetail,
    TrafficLinkEdge,
)
from app.packet_processor import (
    auto_scan_waiting_count,
    create_message_from_decrypted,
    run_historical_dm_decryption,
)
from app.path_utils import calculate_packet_hash, is_scoped, parse_packet_envelope
from app.region_resolver import resolve_region
from app.repository import (
    AdvertEventRepository,
    AppSettingsRepository,
    ChannelRepository,
    ContactRepository,
    MessageRepository,
    RawPacketRepository,
    RequestTrafficRepository,
)
from app.repository.advert_links import AdvertLinksRepository
from app.repository.fuota_traffic import FuotaTrafficRepository, aggregate_fuota
from app.repository.link_edges import LinkEdgesRepository, WindowEdge
from app.repository.packet_receptions import PacketReceptionRepository
from app.repository.packet_type_minutes import PacketTypeMinutesRepository
from app.repository.partial_resolution import PartialResolutionRepository
from app.repository.request_traffic import aggregate_request_traffic
from app.services.advert_links import (
    AdvertPathRow,
    LocatedNode,
    haversine_km,
    resolve_advert_edges,
)
from app.services.analyzer_packet_lookup import fetch_packet_observations
from app.services.analyzer_path_check import AnalyzerCheckError, analyzer_base_url
from app.services.clock_report import ClockReportResponse, build_clock_report
from app.services.historical_group_scan import (
    DEFAULT_PER_HASH,
    DEFAULT_ROUND_LIMIT,
    MAX_EXCLUDE_IDS,
    MAX_PER_HASH,
    MAX_SAMPLE_LIMIT,
    sample_undecrypted_group_text,
)
from app.services.host_repeater_engine import lora_airtime_ms
from app.services.host_repeater_link import radio_snapshot
from app.services.ingest_guard import IngestGuardSnapshot, ingest_guard
from app.services.mesh_health import MeshHealthResponse, build_mesh_health
from app.services.messages import backfill_message_regions, create_group_data_message
from app.services.prefix_collisions import compute_prefix_collisions
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.raw_feed_stats import compute_raw_feed_stats
from app.services.relay_reception import (
    aggregate_relay_receptions,
    merge_relay_stats,
    relay_frequency,
    resolve_relay,
    window_relay_stats,
)
from app.services.trackers import DatagramContext, handle_tracker_datagram
from app.websocket import broadcast_event, broadcast_success

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/packets", tags=["packets"])


class DecryptRequest(BaseModel):
    key_type: str = Field(description="Type of key: 'channel' or 'contact'")
    channel_key: str | None = Field(
        default=None, description="Channel key as hex (16 bytes = 32 chars)"
    )
    channel_name: str | None = Field(
        default=None, description="Channel name (for hashtag channels, key derived from name)"
    )
    # Fields for contact (DM) decryption
    private_key: str | None = Field(
        default=None,
        description="Our private key as hex (64 bytes = 128 chars, Ed25519 seed + pubkey)",
    )
    contact_public_key: str | None = Field(
        default=None, description="Contact's public key as hex (32 bytes = 64 chars)"
    )


class DecryptResult(BaseModel):
    started: bool
    total_packets: int
    message: str


def _bad_request(detail: str) -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=detail)


async def _run_historical_channel_decryption(
    channel_key_bytes: bytes, channel_key_hex: str, display_name: str | None = None
) -> None:
    """Background task to decrypt historical packets with a channel key."""
    total = await RawPacketRepository.get_undecrypted_count()
    decrypted_count = 0

    if total == 0:
        logger.info("No undecrypted packets to process")
        return

    logger.info("Starting historical channel decryption of %d packets", total)

    known_regions = (await AppSettingsRepository.get()).known_regions

    async for (
        packet_id,
        packet_data,
        packet_timestamp,
    ) in RawPacketRepository.stream_all_undecrypted():
        result = try_decrypt_packet_with_channel_key(packet_data, channel_key_bytes)
        group_data = (
            try_decrypt_group_data_with_channel_key(packet_data, channel_key_bytes)
            if result is None
            else None
        )

        if result is None and group_data is None:
            continue

        # Extract path from the raw packet for storage
        packet_info = parse_packet(packet_data)
        path_hex = packet_info.path.hex() if packet_info else None

        # Resolve regional flood-scope if this is a transport-routed packet.
        transport_code: int | None = None
        region: str | None = None
        if packet_info is not None and is_scoped(packet_info.transport_codes):
            transport_code = packet_info.transport_codes[0]
            region = resolve_region(
                int(packet_info.payload_type),
                packet_info.payload,
                transport_code,
                known_regions,
            )

        if group_data is not None:
            # ATAK (TAK-MESHCORE) / MeshCore SAR tracker datagrams are decoded,
            # not stored as placeholders (services/trackers).
            tracker_ctx = DatagramContext(
                packet_id=packet_id,
                channel_key=channel_key_hex.upper(),
                channel_name=display_name,
                received_at=packet_timestamp,
                path=path_hex,
                path_len=packet_info.path_length if packet_info else None,
                rssi=None,
                snr=None,
                packet_hash=None,
                transport_code=transport_code,
                region=region,
                realtime=False,
            )
            if await handle_tracker_datagram(group_data, tracker_ctx):
                continue
            # GRP_DATA placeholder (chunk metadata only, see services/messages).
            msg_id, _text, _sender = await create_group_data_message(
                packet_id=packet_id,
                channel_key=channel_key_hex,
                decrypted=group_data,
                received_at=packet_timestamp,
                path=path_hex,
                path_len=packet_info.path_length if packet_info else None,
                channel_name=display_name,
                realtime=False,
                broadcast_fn=broadcast_event,
                transport_code=transport_code,
                region=region,
            )
            if msg_id is not None:
                decrypted_count += 1

        elif result is not None:
            msg_id = await create_message_from_decrypted(
                packet_id=packet_id,
                channel_key=channel_key_hex,
                channel_name=display_name,
                sender=result.sender,
                message_text=result.message,
                timestamp=result.timestamp,
                received_at=packet_timestamp,
                path=path_hex,
                path_len=packet_info.path_length if packet_info else None,
                realtime=False,  # Historical decryption should not trigger fanout
                transport_code=transport_code,
                region=region,
            )

            if msg_id is not None:
                decrypted_count += 1

    logger.info(
        "Historical channel decryption complete: %d/%d packets decrypted", decrypted_count, total
    )

    # Notify frontend
    if decrypted_count > 0:
        name = display_name or channel_key_hex[:12]
        broadcast_success(
            f"Historical decrypt complete for {name}",
            f"Decrypted {decrypted_count} message{'s' if decrypted_count != 1 else ''}",
        )


@router.get("/undecrypted/count")
async def get_undecrypted_count() -> dict:
    """Get the count of undecrypted packets."""
    count = await RawPacketRepository.get_undecrypted_count()
    return {"count": count}


class HistoricalGroupSample(BaseModel):
    id: int
    timestamp: int
    data: str = Field(description="Raw packet bytes as hex")
    channel_hash: str = Field(description="The packet's 1-byte channel hash as hex")


class HistoricalGroupHash(BaseModel):
    channel_hash: str
    packets: int
    newest: int
    oldest: int
    sampled: int


class HistoricalGroupSamplesResponse(BaseModel):
    samples: list[HistoricalGroupSample]
    total_packets: int = Field(description="Undecrypted group messages in the range")
    remaining: int = Field(description="Of those, not handed out by an earlier round")
    groups: list[HistoricalGroupHash]


class HistoricalGroupSamplesRequest(BaseModel):
    hours: int | None = Field(default=None, ge=1, le=24 * 3650, description="None: everything")
    per_hash: int = Field(default=DEFAULT_PER_HASH, ge=1, le=MAX_PER_HASH)
    limit: int = Field(default=DEFAULT_ROUND_LIMIT, ge=1, le=MAX_SAMPLE_LIMIT)
    exclude_ids: list[int] = Field(
        default_factory=list,
        max_length=MAX_EXCLUDE_IDS,
        description="Packets earlier rounds of this scan already handed out",
    )


class StillUndecryptedRequest(BaseModel):
    ids: list[int] = Field(max_length=5000)


@router.post("/undecrypted/group-samples", response_model=HistoricalGroupSamplesResponse)
async def get_undecrypted_group_samples(
    request: HistoricalGroupSamplesRequest,
) -> HistoricalGroupSamplesResponse:
    """One round of the Channel Finder's historical scan over stored group messages.

    Undecrypted GROUP_TEXT only, at most ``per_hash`` of the newest per 1-byte
    channel hash, busiest hashes first, at most ``limit`` in all, leaving out
    ``exclude_ids`` (handed out by earlier rounds). Read only.
    """
    result = await sample_undecrypted_group_text(
        hours=request.hours,
        per_hash=request.per_hash,
        limit=request.limit,
        exclude_ids=set(request.exclude_ids),
    )
    picked: dict[str, int] = {}
    for sample in result.samples:
        picked[sample.channel_hash] = picked.get(sample.channel_hash, 0) + 1
    return HistoricalGroupSamplesResponse(
        samples=[
            HistoricalGroupSample(
                id=s.id, timestamp=s.timestamp, data=s.data, channel_hash=s.channel_hash
            )
            for s in result.samples
        ],
        total_packets=result.total_packets,
        remaining=result.remaining,
        groups=[
            HistoricalGroupHash(
                channel_hash=g.channel_hash,
                packets=g.packets,
                newest=g.newest,
                oldest=g.oldest,
                sampled=picked.get(g.channel_hash, 0),
            )
            for g in result.groups
        ],
    )


@router.post("/undecrypted/check")
async def check_still_undecrypted(request: StillUndecryptedRequest) -> dict[str, list[int]]:
    """Which of these stored packets still have no message (read only)."""
    return {"undecrypted": await RawPacketRepository.still_undecrypted(request.ids)}


# A page of packet rows asks in pieces of this size.
KNOWN_HASHES_MAX = 200

PacketHash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class KnownPacketsRequest(BaseModel):
    hashes: list[PacketHash] = Field(max_length=KNOWN_HASHES_MAX)


class KnownPacketsResponse(BaseModel):
    known: dict[str, int] = Field(description="Packet id per hash; unknown hashes are left out")


@router.post("/known", response_model=KnownPacketsResponse)
async def known_packets(request: KnownPacketsRequest) -> KnownPacketsResponse:
    """Which of these packet hashes our own radio received (read only).

    Only for our own pages: it lets the Packets page mark a packet that came from
    somewhere else, without this router knowing where from.
    """
    found = await RawPacketRepository.ids_by_hash([bytes.fromhex(h) for h in request.hashes])
    return KnownPacketsResponse(known={h.hex(): packet_id for h, packet_id in found.items()})


@router.post("/region-backfill")
async def backfill_regions() -> dict:
    """Re-resolve region scope for stored channel messages that still have a raw packet.

    Region tagging normally happens at ingest, so messages stored before the feature
    (or before a region name was added to ``known_regions``) have no region. This
    recomputes them. Messages whose raw packet was already purged cannot be
    re-evaluated. Clients should refetch the conversation to see updated badges.
    """
    known_regions = (await AppSettingsRepository.get()).known_regions
    return await backfill_message_regions(known_regions)


# NOTE: literal-path GET routes (/recent, /timeseries, /historical-stats,
# /undecrypted/count) MUST be declared before the "/{packet_id}" route below,
# or FastAPI matches them as a packet_id and returns 422.


def _stored_radio_stamp(row) -> dict | None:
    """The LoRa settings stored with a packet (migration _160); None for older rows."""
    if row["radio_sf"] is None:
        return None
    return {
        "freq": row["radio_freq"],
        "bw": row["radio_bw"],
        "sf": row["radio_sf"],
        "cr": row["radio_cr"],
    }


_DECRYPTED_INFO_COLUMNS = """
               m.type AS msg_type, m.text AS msg_text, m.sender_name AS msg_sender_name,
               m.conversation_key AS msg_conversation_key, m.sender_key AS msg_sender_key,
               m.sender_timestamp AS msg_sender_timestamp, ch.name AS msg_channel_name"""

# 1:1 joins (message_id and channels.key are unique), so no row multiplication.
_DECRYPTED_INFO_JOINS = (
    " LEFT JOIN messages m ON m.id = {p}.message_id"
    " LEFT JOIN channels ch ON m.type = 'CHAN' AND ch.key = m.conversation_key"
)


def _stored_decrypted_info(row) -> dict | None:
    """decrypted_info for a stored packet, in the live broadcast shape.

    None when the packet has no linked message. Same fields as the single-packet
    detail endpoint: channel messages carry the channel, direct messages do not.
    """
    if row["message_id"] is None or row["msg_type"] is None:
        return None
    if row["msg_type"] == "CHAN":
        return {
            "channel_name": row["msg_channel_name"],
            "sender": row["msg_sender_name"],
            "channel_key": row["msg_conversation_key"],
            "contact_key": row["msg_sender_key"],
            "sender_timestamp": row["msg_sender_timestamp"],
            "message": row["msg_text"],
        }
    return {
        "channel_name": None,
        "sender": row["msg_sender_name"],
        "channel_key": None,
        "contact_key": row["msg_conversation_key"],
        "sender_timestamp": row["msg_sender_timestamp"],
        "message": row["msg_text"],
    }


def _stored_policy(row) -> dict | None:
    """The OpenHop policy verdict stored with a packet, in the broadcast shape."""
    if row["policy_action"] is None:
        return None
    return {"action": row["policy_action"], "rule": row["policy_rule"]}


@router.get("/recent")
async def get_recent_packets(
    limit: int = 500,
    after_ts: int | None = None,
    before_ts: int | None = None,
) -> list[dict]:
    """Return recent raw packets, oldest-first, in the raw_packet broadcast shape.

    Lets the frontend seed the packet feed on mount / after reconnect without
    losing history.

    - limit: max packets to return (1-5000, default 500)
    - after_ts / before_ts: optional inclusive Unix-second bounds on timestamp
    """
    limit = min(max(1, limit), 5000)

    conditions: list[str] = []
    params: list[int] = []
    if after_ts is not None:
        conditions.append("p.timestamp >= ?")
        params.append(after_ts)
    if before_ts is not None:
        conditions.append("p.timestamp <= ?")
        params.append(before_ts)
    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""

    # The linked message carries the malformed flag, so the feed's "Hide
    # malformed" toggle also holds for packets seeded from here.
    query = f"""
        SELECT p.id, p.timestamp, p.data, p.message_id, p.rssi, p.snr, p.freq_error, p.payload_type,
               p.policy_action, p.policy_rule,
               p.radio_freq, p.radio_bw, p.radio_sf, p.radio_cr,
               COALESCE(m.malformed, 0) AS malformed,{_DECRYPTED_INFO_COLUMNS}
        FROM raw_packets p{_DECRYPTED_INFO_JOINS.format(p="p")}
        {where}
        ORDER BY p.id DESC
        LIMIT ?
    """

    async with db.readonly() as conn:
        async with conn.execute(query, (*params, limit)) as cursor:
            rows = await cursor.fetchall()

    # Reverse so oldest-first for natural append order on the frontend.
    packets = []
    for row in reversed(list(rows)):
        packets.append(
            {
                "id": row["id"],
                # observation_id is not meaningful for historical rows - use id.
                "observation_id": row["id"],
                "timestamp": row["timestamp"],
                "data": bytes(row["data"]).hex(),
                "payload_type": row["payload_type"] or "Unknown",
                "snr": row["snr"],
                "rssi": row["rssi"],
                "freq_error": row["freq_error"],
                "decrypted": row["message_id"] is not None,
                "decrypted_info": _stored_decrypted_info(row),
                "malformed": bool(row["malformed"]),
                "policy": _stored_policy(row),
                "radio_stamp": _stored_radio_stamp(row),
            }
        )

    return packets


# Frontend KNOWN_PAYLOAD_TYPES bucket name -> stored payload_type column value.
# The column stores PayloadType(...).name (see packet_processor.py / decoder.py).
_PAYLOAD_TYPE_TO_ENUM: dict[str, str] = {
    "Advert": "ADVERT",
    "GroupText": "GROUP_TEXT",
    "TextMessage": "TEXT_MESSAGE",
    "Ack": "ACK",
    "Request": "REQUEST",
    "Response": "RESPONSE",
    "Trace": "TRACE",
    "Path": "PATH",
    "Control": "CONTROL",
    "OtherVersion": OTHER_VERSION_PAYLOAD_TYPE,
    "FUOTA": FUOTA_PAYLOAD_TYPE_NAME,
    "MeshCoreNG": MESHCORENG_PAYLOAD_TYPE_NAME,
}


_ROUTE_TYPE_LABELS = {"Flood", "TransportFlood", "Direct", "TransportDirect"}


@router.get("/history")
async def get_packet_history(
    limit: int = 500,
    after_ts: int | None = None,
    before_ts: int | None = None,
    before_id: int | None = None,
    payload_types: Annotated[list[str] | None, Query()] = None,
    hop_widths: Annotated[list[str] | None, Query()] = None,
    route_types: Annotated[list[str] | None, Query()] = None,
    hex: str | None = None,
    search: str | None = None,
    policy_only: bool = False,
    radio_sfs: Annotated[list[str] | None, Query()] = None,
) -> dict:
    """Page backward through persisted raw_packets for the history browser.

    - after_ts / before_ts: inclusive Unix-second window
    - before_id: cursor; returns rows with id < before_id (page backward)
    - payload_types: frontend bucket names, mapped to stored enum names.
      "Unknown" means the complement of the explicitly mapped names (incl. NULL).
    - hop_widths: frontend hop-byte-width bucket names, mapped to hop_count /
      hop_byte_width column predicates.
    - route_types: stored route labels (Flood, TransportFlood, Direct,
      TransportDirect); other names are ignored.
    - hex: lowercase hex substring match on the packet bytes (mirrors the feed).
    - search: case-insensitive substring over decrypted message content
      (message text, sender name, channel name) and the name of the stored
      policy rule. A packet with neither a linked message nor a stored rule
      cannot match and is excluded while a term is active.
    - policy_only: only packets with a stored OpenHop policy verdict (a rule
      decided them, or the default action dropped them).
    - radio_sfs: spreading factors ("5".."12") the packet was heard on;
      "Unknown" = no stored settings (rows from before migration _160);
      "none" alone = every SF unticked, so nothing matches.

    Returns ``{"packets": [...newest-first...], "next_cursor": <int|null>}``.
    ``next_cursor`` is the smallest id in the page, or null when the page was
    not full (no older rows).
    """
    limit = min(max(1, limit), 5000)

    conditions: list[str] = []
    params: list = []
    # The message and channel are always joined (1:1) so each packet carries its
    # decrypted_info; the search below reuses the same aliases (m, ch).
    joins = _DECRYPTED_INFO_JOINS.format(p="rp")

    if after_ts is not None:
        conditions.append("rp.timestamp >= ?")
        params.append(after_ts)
    if before_ts is not None:
        conditions.append("rp.timestamp <= ?")
        params.append(before_ts)
    if before_id is not None:
        conditions.append("rp.id < ?")
        params.append(before_id)

    # payload-type filter (bucket names -> enum names; "Unknown" = complement).
    if payload_types:
        wanted = set(payload_types)
        enum_names = [_PAYLOAD_TYPE_TO_ENUM[b] for b in wanted if b in _PAYLOAD_TYPE_TO_ENUM]
        clauses: list[str] = []
        if enum_names:
            clauses.append(f"rp.payload_type IN ({','.join('?' * len(enum_names))})")
            params.extend(enum_names)
        if "Unknown" in wanted:
            known = list(_PAYLOAD_TYPE_TO_ENUM.values())
            clauses.append(
                f"(rp.payload_type IS NULL OR rp.payload_type NOT IN ({','.join('?' * len(known))}))"
            )
            params.extend(known)
        if clauses:
            conditions.append("(" + " OR ".join(clauses) + ")")

    # hop-width filter (bucket names -> hop_count / hop_byte_width predicates).
    if hop_widths:
        hw_clauses: list[str] = []
        for bucket in hop_widths:
            if bucket == "No path":
                hw_clauses.append("(rp.hop_count = 0 OR rp.hop_count IS NULL)")
            elif bucket == "1 byte / hop":
                hw_clauses.append("(rp.hop_count > 0 AND rp.hop_byte_width = 1)")
            elif bucket == "2 bytes / hop":
                hw_clauses.append("(rp.hop_count > 0 AND rp.hop_byte_width = 2)")
            elif bucket == "3 bytes / hop":
                hw_clauses.append("(rp.hop_count > 0 AND rp.hop_byte_width = 3)")
            elif bucket == "Unknown width":
                hw_clauses.append(
                    "(rp.hop_count > 0 AND "
                    "(rp.hop_byte_width IS NULL OR rp.hop_byte_width NOT IN (1,2,3)))"
                )
        if hw_clauses:
            conditions.append("(" + " OR ".join(hw_clauses) + ")")

    # route filter (the labels stored in raw_packets.route_type).
    if route_types:
        routes = sorted(set(route_types) & _ROUTE_TYPE_LABELS)
        if routes:
            conditions.append(f"rp.route_type IN ({','.join('?' * len(routes))})")
            params.extend(routes)

    # hex substring filter (mirror the feed: lowercase includes()).
    if hex is not None and hex != "":
        cleaned = hex.strip().lower()
        if not re.fullmatch(r"[0-9a-f]+", cleaned):
            raise HTTPException(status_code=422, detail="hex must be hexadecimal")
        conditions.append("instr(lower(hex(rp.data)), ?) > 0")
        params.append(cleaned)

    if policy_only:
        conditions.append("rp.policy_action IS NOT NULL")

    # SF filter (the spreading factor stored with the packet, migration _160).
    if radio_sfs:
        sf_values = sorted({int(v) for v in radio_sfs if v.isdigit() and 5 <= int(v) <= 12})
        sf_clauses: list[str] = []
        if sf_values:
            sf_clauses.append(f"rp.radio_sf IN ({','.join('?' * len(sf_values))})")
            params.extend(sf_values)
        if "Unknown" in radio_sfs:
            sf_clauses.append("rp.radio_sf IS NULL")
        if sf_clauses:
            conditions.append("(" + " OR ".join(sf_clauses) + ")")
        else:
            # Every SF unticked ("none"): nothing matches, like the live feed.
            conditions.append("0 = 1")

    # message-content search: case-insensitive substring over the linked
    # message's text / sender name / channel name, and over the stored policy
    # rule name. Requires joining messages (1:1 via message_id) and channels
    # (1:1 via conversation_key), so no row multiplication. A packet with no
    # linked message can only match on its rule name (LEFT JOIN yields NULLs,
    # and instr(NULL, ...) is NULL -> not > 0).
    if search is not None and search.strip() != "":
        needle = search.strip().lower()
        conditions.append(
            "(instr(lower(m.text), ?) > 0"
            " OR instr(lower(m.sender_name), ?) > 0"
            " OR instr(lower(ch.name), ?) > 0"
            " OR instr(lower(rp.policy_rule), ?) > 0)"
        )
        params.extend([needle, needle, needle, needle])

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
    query = f"""
        SELECT rp.id, rp.timestamp, rp.data, rp.message_id, rp.rssi, rp.snr, rp.freq_error,
               rp.payload_type, rp.policy_action, rp.policy_rule,
               rp.radio_freq, rp.radio_bw, rp.radio_sf, rp.radio_cr,{_DECRYPTED_INFO_COLUMNS}
        FROM raw_packets rp{joins}
        {where}
        ORDER BY rp.id DESC
        LIMIT ?
    """

    async with db.readonly() as conn:
        async with conn.execute(query, (*params, limit)) as cursor:
            rows = await cursor.fetchall()

    packets = [
        {
            "id": row["id"],
            "observation_id": row["id"],
            "timestamp": row["timestamp"],
            "data": bytes(row["data"]).hex(),
            "payload_type": row["payload_type"] or "Unknown",
            "snr": row["snr"],
            "rssi": row["rssi"],
            "freq_error": row["freq_error"],
            "decrypted": row["message_id"] is not None,
            "decrypted_info": _stored_decrypted_info(row),
            "policy": _stored_policy(row),
            "radio_stamp": _stored_radio_stamp(row),
        }
        for row in rows
    ]
    next_cursor = packets[-1]["id"] if len(packets) == limit else None
    return {"packets": packets, "next_cursor": next_cursor}


class TimeseriesBin(BaseModel):
    start_ts: int
    packet_count: int
    byte_count: int
    avg_rssi: float | None = None
    avg_snr: float | None = None
    type_counts: dict[str, int] = Field(default_factory=dict)


class TimeseriesResponse(BaseModel):
    bins: list[TimeseriesBin]
    total_packets: int
    total_bytes: int
    start_ts: int
    end_ts: int
    bin_seconds: int
    has_signal_data: bool
    has_type_data: bool


@router.get("/timeseries", response_model=TimeseriesResponse)
async def get_packet_timeseries(
    start_ts: int,
    end_ts: int,
    bin_count: int = 40,
) -> TimeseriesResponse:
    """Return time-binned packet counts, byte totals, signal averages, and type
    breakdowns from raw_packets, for historical chart ranges.

    - start_ts / end_ts: Unix-second bounds (half-open ``[start_ts, end_ts)``)
    - bin_count: number of bars (1-200, default 40)
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    if bin_count < 1 or bin_count > 200:
        raise HTTPException(status_code=400, detail="bin_count must be 1-200")

    bin_seconds = max(1, (end_ts - start_ts) // bin_count)

    async with db.readonly() as conn:
        # Group by bin AND payload_type to get type breakdown + signal averages.
        async with conn.execute(
            """
            SELECT
                (:start_ts + (timestamp - :start_ts) / :bin_seconds * :bin_seconds) AS bin_start,
                payload_type,
                COUNT(*) AS packet_count,
                SUM(LENGTH(data)) AS byte_count,
                AVG(rssi) AS avg_rssi,
                AVG(snr) AS avg_snr
            FROM raw_packets
            WHERE timestamp >= :start_ts AND timestamp < :end_ts
            GROUP BY bin_start, payload_type
            ORDER BY bin_start
            """,
            {"start_ts": start_ts, "end_ts": end_ts, "bin_seconds": bin_seconds},
        ) as cursor:
            rows = await cursor.fetchall()

    # Aggregate rows into bins (multiple rows per bin when grouped by payload_type).
    bin_map: dict[int, dict] = {}
    for row in rows:
        t = int(row["bin_start"])
        ptype = row["payload_type"]
        count = int(row["packet_count"])
        nbytes = int(row["byte_count"]) if row["byte_count"] else 0
        avg_rssi = float(row["avg_rssi"]) if row["avg_rssi"] is not None else None
        avg_snr = float(row["avg_snr"]) if row["avg_snr"] is not None else None

        b = bin_map.setdefault(
            t,
            {
                "packet_count": 0,
                "byte_count": 0,
                "rssi_sum": 0.0,
                "rssi_count": 0,
                "snr_sum": 0.0,
                "snr_count": 0,
                "type_counts": {},
            },
        )
        b["packet_count"] += count
        b["byte_count"] += nbytes
        if avg_rssi is not None:
            b["rssi_sum"] += avg_rssi * count
            b["rssi_count"] += count
        if avg_snr is not None:
            b["snr_sum"] += avg_snr * count
            b["snr_count"] += count
        if ptype:
            b["type_counts"][ptype] = b["type_counts"].get(ptype, 0) + count

    bins: list[TimeseriesBin] = []
    total_packets = 0
    total_bytes = 0
    has_signal_data = False
    has_type_data = False

    for i in range(bin_count):
        t = start_ts + i * bin_seconds
        b = bin_map.get(t)
        if b is None:
            bins.append(TimeseriesBin(start_ts=t, packet_count=0, byte_count=0))
            continue

        avg_rssi_out = b["rssi_sum"] / b["rssi_count"] if b["rssi_count"] else None
        avg_snr_out = b["snr_sum"] / b["snr_count"] if b["snr_count"] else None
        if avg_rssi_out is not None or avg_snr_out is not None:
            has_signal_data = True
        if b["type_counts"]:
            has_type_data = True

        bins.append(
            TimeseriesBin(
                start_ts=t,
                packet_count=b["packet_count"],
                byte_count=b["byte_count"],
                avg_rssi=avg_rssi_out,
                avg_snr=avg_snr_out,
                type_counts=b["type_counts"],
            )
        )
        total_packets += b["packet_count"]
        total_bytes += b["byte_count"]

    return TimeseriesResponse(
        bins=bins,
        total_packets=total_packets,
        total_bytes=total_bytes,
        start_ts=start_ts,
        end_ts=end_ts,
        bin_seconds=bin_seconds,
        has_signal_data=has_signal_data,
        has_type_data=has_type_data,
    )


class HistoricalNeighbor(BaseModel):
    public_key: str
    name: str | None
    heard_count: int
    first_seen: int | None
    last_seen: int | None
    lat: float | None
    lon: float | None
    min_path_len: int | None
    best_rssi: float | None = None
    best_snr: float | None = None


def _neighbor_position(row, manual_first: bool) -> dict[str, float | None]:
    lat, lon = shown_latlon(
        row["lat"], row["lon"], row["manual_lat"], row["manual_lon"], manual_first
    )
    return {"lat": lat, "lon": lon}


class HistoricalBusiestChannel(BaseModel):
    channel_key: str
    channel_name: str | None
    message_count: int


class HistoricalStatsResponse(BaseModel):
    start_ts: int
    end_ts: int
    total_packets: int
    total_bytes: int
    packets_per_minute: float
    avg_rssi: float | None
    avg_snr: float | None
    best_rssi: float | None
    type_counts: dict[str, int]
    has_signal_data: bool
    has_type_data: bool
    neighbors_by_count: list[HistoricalNeighbor]
    neighbors_by_signal: list[HistoricalNeighbor]
    busiest_channels: list[HistoricalBusiestChannel] = Field(default_factory=list)


@router.get("/historical-stats", response_model=HistoricalStatsResponse)
async def get_historical_stats(start_ts: int, end_ts: int) -> HistoricalStatsResponse:
    """Return DB-computed aggregate stats for a time window (My Node history).

    Packet/byte totals and rate, signal averages, payload-type breakdown, top
    neighbors (by heard count and by best signal, from contact_advert_paths),
    and the busiest channels in the window.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")

    duration_seconds = max(end_ts - start_ts, 1)
    manual_first = (await AppSettingsRepository.get()).manual_location_first

    async with db.readonly() as conn:
        async with conn.execute(
            """
            SELECT COUNT(*) AS total_packets, SUM(LENGTH(data)) AS total_bytes
            FROM raw_packets
            WHERE timestamp >= ? AND timestamp < ?
            """,
            (start_ts, end_ts),
        ) as cur:
            row = await cur.fetchone()
            total_packets = int((row["total_packets"] if row else None) or 0)
            total_bytes = int((row["total_bytes"] if row else None) or 0)

        packets_per_minute = total_packets / max(duration_seconds / 60, 1 / 60)

        avg_rssi: float | None = None
        avg_snr: float | None = None
        best_rssi: float | None = None
        type_counts: dict[str, int] = {}
        has_signal_data = False
        has_type_data = False

        async with conn.execute(
            """
            SELECT AVG(rssi) AS avg_rssi, AVG(snr) AS avg_snr, MAX(rssi) AS best_rssi
            FROM raw_packets
            WHERE timestamp >= ? AND timestamp < ? AND rssi IS NOT NULL
            """,
            (start_ts, end_ts),
        ) as cur:
            row = await cur.fetchone()
            if row is not None and row["avg_rssi"] is not None:
                avg_rssi = float(row["avg_rssi"])
                avg_snr = float(row["avg_snr"]) if row["avg_snr"] is not None else None
                best_rssi = float(row["best_rssi"])
                has_signal_data = True

        async with conn.execute(
            """
            SELECT payload_type, COUNT(*) AS cnt
            FROM raw_packets
            WHERE timestamp >= ? AND timestamp < ? AND payload_type IS NOT NULL
            GROUP BY payload_type
            ORDER BY cnt DESC
            """,
            (start_ts, end_ts),
        ) as cur:
            rows = await cur.fetchall()
            if rows:
                type_counts = {row["payload_type"]: int(row["cnt"]) for row in rows}
                has_type_data = True

        # Top neighbors by total heard count (advert paths seen in the window).
        async with conn.execute(
            """
            SELECT
                c.public_key, c.name, c.last_seen,
                c.lat, c.lon, c.manual_lat, c.manual_lon,
                COALESCE(SUM(cap.heard_count), 0) AS heard_count,
                MIN(cap.first_seen) AS first_seen,
                MIN(cap.path_len) AS min_path_len,
                MAX(cap.best_rssi) AS best_rssi,
                MAX(cap.best_snr) AS best_snr
            FROM contacts c
            LEFT JOIN contact_advert_paths cap ON cap.public_key = c.public_key
                AND cap.last_seen >= ? AND cap.last_seen < ?
                AND cap.path_len = 0
            WHERE c.last_seen >= ? AND c.last_seen < ?
            GROUP BY c.public_key
            HAVING heard_count > 0
            ORDER BY heard_count DESC
            LIMIT 50
            """,
            (start_ts, end_ts, start_ts, end_ts),
        ) as cur:
            rows = await cur.fetchall()
            neighbors_by_count = [
                HistoricalNeighbor(
                    public_key=row["public_key"],
                    name=row["name"],
                    heard_count=int(row["heard_count"]),
                    first_seen=row["first_seen"],
                    last_seen=row["last_seen"],
                    **_neighbor_position(row, manual_first),
                    min_path_len=row["min_path_len"],
                    best_rssi=float(row["best_rssi"]) if row["best_rssi"] is not None else None,
                    best_snr=float(row["best_snr"]) if row["best_snr"] is not None else None,
                )
                for row in rows
            ]

        # Top neighbors by best stored advert-path signal.
        async with conn.execute(
            """
            SELECT
                c.public_key, c.name, c.last_seen,
                c.lat, c.lon, c.manual_lat, c.manual_lon,
                COALESCE(SUM(cap.heard_count), 0) AS heard_count,
                MAX(cap.best_rssi) AS best_rssi
            FROM contacts c
            JOIN contact_advert_paths cap ON cap.public_key = c.public_key
                AND cap.last_seen >= ? AND cap.last_seen < ?
                AND cap.best_rssi IS NOT NULL
                AND cap.path_len = 0
            WHERE c.last_seen >= ? AND c.last_seen < ?
            GROUP BY c.public_key
            HAVING heard_count > 0
            ORDER BY best_rssi DESC
            LIMIT 20
            """,
            (start_ts, end_ts, start_ts, end_ts),
        ) as cur:
            rows = await cur.fetchall()
            neighbors_by_signal = [
                HistoricalNeighbor(
                    public_key=row["public_key"],
                    name=row["name"],
                    heard_count=int(row["heard_count"]),
                    first_seen=None,
                    last_seen=row["last_seen"],
                    **_neighbor_position(row, manual_first),
                    min_path_len=None,
                    best_rssi=float(row["best_rssi"]) if row["best_rssi"] is not None else None,
                )
                for row in rows
            ]

        async with conn.execute(
            """
            SELECT m.conversation_key, ch.name AS channel_name, COUNT(*) AS message_count
            FROM messages m
            LEFT JOIN channels ch ON ch.key = m.conversation_key
            WHERE m.type = 'CHAN' AND m.received_at >= ? AND m.received_at < ?
            GROUP BY m.conversation_key
            ORDER BY message_count DESC
            LIMIT 10
            """,
            (start_ts, end_ts),
        ) as cur:
            rows = await cur.fetchall()
            busiest_channels = [
                HistoricalBusiestChannel(
                    channel_key=row["conversation_key"],
                    channel_name=row["channel_name"],
                    message_count=int(row["message_count"]),
                )
                for row in rows
            ]

    return HistoricalStatsResponse(
        start_ts=start_ts,
        end_ts=end_ts,
        total_packets=total_packets,
        total_bytes=total_bytes,
        packets_per_minute=packets_per_minute,
        avg_rssi=avg_rssi,
        avg_snr=avg_snr,
        best_rssi=best_rssi,
        type_counts=type_counts,
        has_signal_data=has_signal_data,
        has_type_data=has_type_data,
        neighbors_by_count=neighbors_by_count,
        neighbors_by_signal=neighbors_by_signal,
        busiest_channels=busiest_channels,
    )


@router.get("/raw-feed-stats")
async def get_raw_feed_stats(start_ts: int, end_ts: int) -> dict:
    """DB-computed Raw Packet Feed breakdowns for a time window (historical fill).

    Reproduces the in-memory session-stats breakdowns (payload/route/hop/hop-byte
    -width/RSSI buckets + counts) from persisted raw_packets columns, so the Raw
    Packet Feed can show long ranges the in-memory buffer cannot reach.
    Decryption-dependent cards (neighbor identity) stay live-only.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    return await compute_raw_feed_stats(start_ts, end_ts)


@router.get("/mesh-health", response_model=MeshHealthResponse)
async def get_mesh_health(start_ts: int, end_ts: int) -> MeshHealthResponse:
    """Advert-frequency health for all contacts heard in the window.

    Advert counts use ``last_primary_seen`` so relay copies are not counted as
    separate advert events. Only flood-routed adverts count toward the warning
    level (direct adverts are expected and cheap); contacts flooding too
    frequently are flagged HIGH (> 8/window) or MEDIUM (> 2/window). Direct and
    total counts are still reported for context.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")

    return await build_mesh_health(start_ts, end_ts)


@router.get("/mesh-health/ingest-limits", response_model=IngestGuardSnapshot)
async def get_ingest_limits() -> IngestGuardSnapshot:
    """Counters of the limits on received adverts, since the app started.

    New contacts made from adverts in the last hour against the hourly limit,
    adverts and route updates that were left out, and the state of the search
    for old direct messages of new contacts. Read-only.
    """
    settings = await AppSettingsRepository.get()
    return await ingest_guard.snapshot(
        settings.advert_new_contacts_per_hour, auto_scan_waiting_count()
    )


@router.get("/mesh-health/clocks", response_model=ClockReportResponse)
async def get_clock_report(start_ts: int) -> ClockReportResponse:
    """Clock offset of every node with an advert since ``start_ts``.

    Tracked repeaters are listed even without one. Read-only, nothing is sent.
    """
    return await build_clock_report(start_ts)


class HeardBin(BaseModel):
    start_ts: int
    keys: list[str]


class HeardBinsResponse(BaseModel):
    start_ts: int
    end_ts: int
    bin_seconds: int
    bins: list[HeardBin]


@router.get("/mesh-health/heard-bins", response_model=HeardBinsResponse)
async def get_mesh_health_heard_bins(
    start_ts: int,
    end_ts: int,
    bin_count: Annotated[int, Query(ge=1, le=200)] = 40,
) -> HeardBinsResponse:
    """Which contacts were heard (by advert) in each time bin of the window.

    Read-only; the same advert events ``/mesh-health`` counts. Used by the
    mesh summary share card to light nodes up hour by hour.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    # Never more bins than seconds; the remainder of an uneven split belongs to
    # the last bin, so no advert in the window is dropped.
    count = min(bin_count, end_ts - start_ts)
    bin_seconds = (end_ts - start_ts) // count
    rows = await AdvertEventRepository.heard_bins(start_ts, end_ts, bin_seconds)
    keys_by_bin: list[list[str]] = [[] for _ in range(count)]
    for bin_start, public_key in rows:
        idx = min(count - 1, (bin_start - start_ts) // bin_seconds)
        if public_key not in keys_by_bin[idx]:
            keys_by_bin[idx].append(public_key)
    bins = [
        HeardBin(start_ts=start_ts + i * bin_seconds, keys=keys_by_bin[i]) for i in range(count)
    ]
    return HeardBinsResponse(start_ts=start_ts, end_ts=end_ts, bin_seconds=bin_seconds, bins=bins)


class PrefixCollisionNode(BaseModel):
    name: str | None
    public_key: str
    lat: float | None = None
    lon: float | None = None


class PrefixCollisionGroup(BaseModel):
    prefix: str
    count: int
    max_distance_km: float | None = None
    located_count: int = 0
    assessment: str = "unknown"  # "local" | "regional" | "unknown"
    nodes: list[PrefixCollisionNode]


class PrefixCollisionWidth(BaseModel):
    width: int
    total_nodes: int
    distinct_prefixes: int
    colliding_prefixes: int
    colliding_nodes: int
    matrix: list[int]  # 256 entries: worst width-byte collision per first byte
    groups: list[PrefixCollisionGroup]


class PrefixCollisionsResponse(BaseModel):
    widths: list[PrefixCollisionWidth]


@router.get("/prefix-collisions", response_model=PrefixCollisionsResponse)
async def get_prefix_collisions() -> PrefixCollisionsResponse:
    """Public-key prefix collisions among local contacts at 1/2/3-byte widths.

    A hop hash in an advert path is a prefix of a node's public key, so two
    contacts sharing a prefix make that hop ambiguous. Point-in-time over the
    contacts table (not window-scoped); prefix-only placeholder contacts are
    excluded (full 64-hex keys only).
    """
    identities = await ContactRepository.full_key_identities()
    widths = compute_prefix_collisions(identities)
    return PrefixCollisionsResponse.model_validate({"widths": widths})


@router.get("/snr-rssi-scatter")
async def get_snr_rssi_scatter(
    start_ts: int | None = None,
    end_ts: int | None = None,
    limit: int = 2000,
) -> list[dict]:
    """Up to `limit` {rssi, snr, ts} points (newest-first) for an SNR vs RSSI scatter."""
    now = int(time.time())
    effective_start = start_ts if start_ts is not None else now - 7 * 86400
    effective_end = end_ts if end_ts is not None else now
    async with db.readonly() as conn:
        async with conn.execute(
            """
            SELECT rssi, snr, timestamp
            FROM raw_packets
            WHERE rssi IS NOT NULL AND snr IS NOT NULL
              AND timestamp >= :start_ts AND timestamp <= :end_ts
            ORDER BY timestamp DESC
            LIMIT :limit
            """,
            {"start_ts": effective_start, "end_ts": effective_end, "limit": min(limit, 5000)},
        ) as cur:
            rows = await cur.fetchall()
    return [
        {"rssi": int(r["rssi"]), "snr": float(r["snr"]), "ts": int(r["timestamp"])} for r in rows
    ]


@router.get("/hourly-heatmap")
async def get_hourly_heatmap(start_ts: int | None = None, end_ts: int | None = None) -> dict:
    """A 7x24 packet-count heatmap grouped by (day_of_week, hour_of_day), UTC.

    day_of_week: 0=Sunday .. 6=Saturday (SQLite strftime('%w')).
    """
    now = int(time.time())
    effective_start = start_ts if start_ts is not None else now - 30 * 86400
    effective_end = end_ts if end_ts is not None else now
    async with db.readonly() as conn:
        async with conn.execute(
            """
            SELECT
                CAST(strftime('%w', datetime(timestamp, 'unixepoch')) AS INTEGER) AS dow,
                CAST(strftime('%H', datetime(timestamp, 'unixepoch')) AS INTEGER) AS hour,
                COUNT(*) AS count
            FROM raw_packets
            WHERE timestamp >= :start_ts AND timestamp <= :end_ts
            GROUP BY dow, hour
            """,
            {"start_ts": effective_start, "end_ts": effective_end},
        ) as cur:
            rows = await cur.fetchall()
    cells = [{"dow": int(r["dow"]), "hour": int(r["hour"]), "count": int(r["count"])} for r in rows]
    max_count = max((c["count"] for c in cells), default=0)
    total = sum(c["count"] for c in cells)
    return {"cells": cells, "max_count": max_count, "total": total}


@router.get("/relay-pairs")
async def get_relay_pairs(limit: int = 20) -> list[dict]:
    """Most frequent consecutive node-pair co-occurrences across advert paths.

    Pairs come from contact_advert_paths where path_len >= 2. The per-hop hex
    width is derived from the stored path_hex length (RT does not store a
    per-path hash mode).
    """
    async with db.readonly() as conn:
        async with conn.execute(
            """
            SELECT path_hex, path_len, heard_count
            FROM contact_advert_paths
            WHERE path_len >= 2 AND path_hex IS NOT NULL AND path_hex != ''
            """,
        ) as cur:
            rows = await cur.fetchall()

    pair_counts: dict[tuple[str, str], int] = {}
    for row in rows:
        path_hex: str = row["path_hex"] or ""
        path_len: int = row["path_len"]
        heard: int = row["heard_count"] or 1
        if path_len <= 0 or len(path_hex) % path_len != 0:
            continue
        hex_per_hop = len(path_hex) // path_len
        if hex_per_hop == 0:
            continue
        hops = [
            path_hex[i : i + hex_per_hop] for i in range(0, path_len * hex_per_hop, hex_per_hop)
        ]
        for a, b in zip(hops, hops[1:], strict=False):
            pair_counts[(a, b)] = pair_counts.get((a, b), 0) + heard

    top = sorted(pair_counts.items(), key=lambda x: x[1], reverse=True)[: min(limit, 50)]
    return [{"hop_a": a, "hop_b": b, "count": count} for (a, b), count in top]


@router.get("/reachability-rings")
async def get_reachability_rings(
    start_ts: int | None = None,
    end_ts: int | None = None,
) -> list[dict]:
    """Unique contact counts grouped by minimum hop distance (reachability rings).

    Returns [{hops: 0|1|2|3|null, count, label}]; contacts with no known path
    are reported as hops=null.
    """
    now = int(time.time())
    effective_start = start_ts if start_ts is not None else 0
    effective_end = end_ts if end_ts is not None else now
    async with db.readonly() as conn:
        async with conn.execute(
            """
            SELECT c.public_key, MIN(cap.path_len) AS min_hops
            FROM contacts c
            LEFT JOIN contact_advert_paths cap
                ON cap.public_key = c.public_key
                AND (:start_ts = 0 OR cap.last_seen >= :start_ts)
                AND cap.last_seen <= :end_ts
            WHERE c.last_seen >= :start_ts AND c.last_seen <= :end_ts
            GROUP BY c.public_key
            """,
            {"start_ts": effective_start, "end_ts": effective_end},
        ) as cur:
            rows = await cur.fetchall()

    buckets: dict[int | None, int] = {}
    for row in rows:
        h = row["min_hops"]
        if h is not None:
            h = int(h)
            if h >= 3:
                h = 3
        buckets[h] = buckets.get(h, 0) + 1

    label_map = {0: "Direct (0-hop)", 1: "1 hop", 2: "2 hops", 3: "3+ hops", None: "Unknown"}
    order: list[int | None] = [0, 1, 2, 3, None]
    return [{"hops": h, "count": buckets[h], "label": label_map[h]} for h in order if h in buckets]


def _self_located_node() -> LocatedNode | None:
    """The app's own node as a located node, or None if unavailable.

    Never raises: if the radio is not connected or has no location, self edges
    are simply omitted from the advert-link graph.
    """
    try:
        if not getattr(radio_manager, "is_connected", False):
            return None
        mc = getattr(radio_manager, "meshcore", None)
        info = getattr(mc, "self_info", None) if mc else None
        if not info:
            return None
        pubkey = (info.get("public_key") or "").lower()
        lat = info.get("adv_lat")
        lon = info.get("adv_lon")
        if not pubkey or lat is None or lon is None:
            return None
        if not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
            return None
        if lat == 0.0 and lon == 0.0:
            return None
        return LocatedNode(pubkey=pubkey, lat=float(lat), lon=float(lon), kind="self")
    except Exception:
        return None


@router.get("/advert-links", response_model=list[AdvertLinkEdge])
async def get_advert_links(
    limit: int = 5000,
    heard_only: Annotated[
        bool, Query(description="Resolve hops only against contacts heard over RF")
    ] = False,
    max_km: Annotated[
        float | None, Query(gt=0, description="Drop edges longer than this many kilometres")
    ] = None,
    since: Annotated[
        int | None, Query(ge=0, description="Only adverts at/after this unix time")
    ] = None,
    until: Annotated[
        int | None, Query(ge=0, description="Only adverts at/before this unix time")
    ] = None,
) -> list[AdvertLinkEdge]:
    """Resolved advert-path edges for the map link layer (truth).

    Each edge is an undirected RF link derived from stored advert paths, carrying
    hop_width (confidence), count, last_seen (recency), and an ambiguous flag.
    Hop hashes are resolved against local contacts UNION analyzer nodes, or only
    against heard contacts when ``heard_only`` is set. ``max_km`` caps edge
    length so a hop cannot resolve to a node beyond radio range.
    """
    rows = await AdvertLinksRepository.recent_events(
        limit=min(max(limit, 1), 20000), since=since, until=until
    )
    located = await AdvertLinksRepository.located_nodes(heard_only=heard_only)
    self_node = _self_located_node()
    node_by_pk = {n.pubkey: n for n in located}
    if self_node is not None:
        node_by_pk[self_node.pubkey] = self_node

    # User-confirmed soft resolutions disambiguate hop hashes to a chosen node.
    confirmed = {
        r.prefix_hex: r.resolved_pubkey for r in await PartialResolutionRepository.list_all()
    }

    # Pure CPU work on plain data: resolve and build the models off the event loop.
    return await asyncio.to_thread(
        _build_advert_links, rows, located, self_node, node_by_pk, confirmed, max_km
    )


def _build_advert_links(
    rows: list[AdvertPathRow],
    located: list[LocatedNode],
    self_node: LocatedNode | None,
    node_by_pk: dict[str, LocatedNode],
    confirmed: dict[str, str],
    max_km: float | None,
) -> list[AdvertLinkEdge]:
    edges = resolve_advert_edges(rows, located, self_node, confirmed=confirmed, max_edge_km=max_km)

    def to_node(pubkey: str) -> AdvertLinkNode:
        n = node_by_pk[pubkey]
        return AdvertLinkNode(pubkey=n.pubkey, lat=n.lat, lon=n.lon, kind=n.kind)

    return [
        AdvertLinkEdge(
            a=to_node(e.a_pubkey),
            b=to_node(e.b_pubkey),
            hop_width=e.hop_width,
            count=e.count,
            last_seen=e.last_seen,
            ambiguous=e.ambiguous,
        )
        for e in edges
    ]


@router.get("/traffic-links", response_model=list[TrafficLinkEdge])
async def get_traffic_links(
    since: Annotated[int | None, Query(ge=0, description="Window start (unix seconds)")] = None,
    until: Annotated[int | None, Query(ge=0, description="Window end (unix seconds)")] = None,
    heard_only: Annotated[
        bool, Query(description="Only draw links whose endpoints this server heard over RF")
    ] = False,
    max_km: Annotated[
        float | None, Query(gt=0, description="Drop edges longer than this many kilometres")
    ] = None,
) -> list[TrafficLinkEdge]:
    """Links from the per-packet edge log (all flood traffic), aggregated over
    the window. Edges whose endpoints have no current location are omitted."""
    rows = await LinkEdgesRepository.window_edges(since, until)
    located = await AdvertLinksRepository.located_nodes(heard_only=heard_only)
    node_by_pk = {n.pubkey: n for n in located}
    self_node = _self_located_node()
    if self_node is not None:
        node_by_pk[self_node.pubkey] = self_node
    # Pure CPU work on plain data: build the models off the event loop.
    return await asyncio.to_thread(_build_traffic_links, rows, node_by_pk, max_km)


def _build_traffic_links(
    rows: list[WindowEdge], node_by_pk: dict[str, LocatedNode], max_km: float | None
) -> list[TrafficLinkEdge]:
    out: list[TrafficLinkEdge] = []
    for r in rows:
        a = node_by_pk.get(r.a_pubkey)
        b = node_by_pk.get(r.b_pubkey)
        if a is None or b is None:
            continue
        if max_km is not None and haversine_km(a.lat, a.lon, b.lat, b.lon) > max_km:
            continue
        out.append(
            TrafficLinkEdge(
                a=AdvertLinkNode(pubkey=a.pubkey, lat=a.lat, lon=a.lon, kind=a.kind),
                b=AdvertLinkNode(pubkey=b.pubkey, lat=b.lat, lon=b.lon, kind=b.kind),
                hop_width=r.hop_width,
                count=r.count,
                first_seen=r.first_seen,
                last_seen=r.last_seen,
                ambiguous=not r.confident,
            )
        )
    return out


class RequestTrafficTotals(BaseModel):
    requests: int
    anon_requests: int
    responses: int
    flood_requests: int
    direct_requests: int


class RequestTrafficBucket(BaseModel):
    bucket_ts: int
    flood: int
    direct: int
    responses: int


class RequestTrafficPair(BaseModel):
    src_hash: str
    dest_hash: str
    requests: int
    flood: int
    direct: int
    last_ts: int


class RequestTrafficResponse(BaseModel):
    start_ts: int
    end_ts: int
    totals: RequestTrafficTotals
    series: list[RequestTrafficBucket]
    pairs: list[RequestTrafficPair]


class FuotaTotals(BaseModel):
    offers: int
    requests: int
    data: int
    retracts: int
    senders: int
    airtime_ms: float | None = Field(
        description="Estimated airtime of the heard FUOTA packets; null when radio settings are unknown"
    )


class FuotaSender(BaseModel):
    sender: str = Field(description="Sender's 1-byte public key prefix, hex")
    count: int
    best_rssi: int | None
    best_snr: float | None
    kinds: list[str]


class FuotaCampaign(BaseModel):
    campaign: str = Field(description="Campaign ID: first 4 bytes of SHA-256 of the manifest, hex")
    first_seen: int
    last_seen: int
    build: int | None
    target: int | None
    patch_size: int | None
    manifest_len: int | None
    source_prefix: str | None
    offers: int
    requests: int
    data: int
    fragments_heard: list[int]
    senders: list[FuotaSender]
    providers_asked: list[str] = Field(
        description="First byte of each Request's target/nonce field, hex (split unpublished)"
    )
    airtime_ms: float | None


class FuotaRetract(BaseModel):
    ts: int
    sender: str
    count: int


class FuotaTrafficResponse(BaseModel):
    start_ts: int
    end_ts: int
    visibility_limit_bytes: int = Field(
        description="Longest raw packet a stock companion passes to the app (RX log push)"
    )
    totals: FuotaTotals
    campaigns: list[FuotaCampaign]
    retracts: list[FuotaRetract]


class RelayCellModel(BaseModel):
    last_hop_hex: str | None = Field(
        description="Delivering relay's path hash; null = heard from the origin"
    )
    count: int
    best_snr: float | None
    last_snr: float | None
    best_rssi: int | None
    last_rssi: int | None
    last_seen: int
    resolved_pubkey: str | None
    resolved_name: str | None
    candidates: int = Field(description="Contacts matching the hash prefix; >1 = collision")


class RelayPacketModel(BaseModel):
    payload_hash: str
    payload_type: str
    route_type: str
    first_seen: int
    last_seen: int
    copies: int
    relays: list[RelayCellModel]
    preview: str | None = None
    message_id: int | None = None


class RelayFrequencyModel(BaseModel):
    """Our own frequency minus that of the relay, in Hz, over the stored copies that have it."""

    model_config = ConfigDict(from_attributes=True)

    measured: int = Field(description="Copies that have a frequency error")
    median: float
    low: int
    high: int


class RelaySummaryModel(BaseModel):
    last_hop_hex: str | None
    relay_hexes: list[str] = Field(
        description=(
            "Last-hop hashes merged into this row (one relay seen with several path hash "
            "widths); '' = heard from the origin. Pass them to /relay-reception/relay."
        )
    )
    receptions: int
    packets: int
    first_arrivals: int = Field(description="Packets whose first copy came via this relay")
    unique_packets: int = Field(description="Packets heard only via this relay")
    best_snr: float | None
    avg_snr: float | None
    last_snr: float | None
    best_rssi: int | None
    avg_rssi: float | None
    last_rssi: int | None
    frequency: RelayFrequencyModel | None = Field(description="Null: not measured")
    last_seen: int
    resolved_pubkey: str | None
    resolved_name: str | None
    candidates: int


class RelayReceptionResponse(BaseModel):
    start_ts: int
    end_ts: int
    receptions: int
    total_packets: int = Field(description="Distinct packets in the window (all stores)")
    multi_relay_packets: int = Field(description="Packets delivered by more than one relay")
    packets: list[RelayPacketModel]
    packet_offset: int
    packet_total: int = Field(
        description="Packets available to the per-packet table (raw rows only, pageable)"
    )
    relays: list[RelaySummaryModel]
    raw_since: int | None = Field(
        description="Oldest stored per-copy row; older parts of the window are hourly history"
    )
    history_from: int | None = Field(
        description="Start of the part answered from the hourly history; null = none used"
    )


_PREVIEW_CHARS = 80
RELAY_PAGE_MAX = 200
RELAY_RECENT_LIMIT = 25
_RELAY_HEX = re.compile(r"^[0-9a-f]{0,16}$")
# Chart bucket sizes for the per-relay detail series (about 60 buckets per window).
_RELAY_BUCKETS = (60, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400)
_RELAY_TARGET_BUCKETS = 60


def _relay_bucket_seconds(span: int, hourly: bool) -> int:
    wanted = max(1, span // _RELAY_TARGET_BUCKETS)
    size = next((b for b in _RELAY_BUCKETS if b >= wanted), _RELAY_BUCKETS[-1])
    if span // size > _RELAY_TARGET_BUCKETS * 2:
        size = -(-span // (_RELAY_TARGET_BUCKETS * 86400)) * 86400
    # Hourly history cannot be split below an hour.
    return max(size, 3600) if hourly else size


async def _relay_resolver():
    identities = [
        (pk, name) for pk, name, _lat, _lon in await ContactRepository.full_key_identities()
    ]
    resolved: dict[str | None, tuple[str | None, str | None, int]] = {}

    def _resolve(hop: str | None) -> tuple[str | None, str | None, int]:
        if hop not in resolved:
            resolved[hop] = resolve_relay(hop or None, identities)
        return resolved[hop]

    return _resolve


def _frequency_model(
    frequencies: dict[str, list[tuple[int, int]]], relay_hexes: list[str]
) -> RelayFrequencyModel | None:
    found = relay_frequency(pair for hop in relay_hexes for pair in frequencies.get(hop, ()))
    return RelayFrequencyModel.model_validate(found) if found else None


@router.get("/relay-reception", response_model=RelayReceptionResponse)
async def get_relay_reception(
    start_ts: int,
    end_ts: int,
    limit: Annotated[int, Query(description="Packets per page (1-200)")] = 50,
    offset: Annotated[int, Query(ge=0, description="Packets to skip (paging)")] = 0,
) -> RelayReceptionResponse:
    """Per-relay reception of the same flooded packet (Mesh Health "Relay reception").

    The per-relay summary and the totals cover the whole window with no row
    cap: stored copies (``packet_receptions``) where they exist, the hourly
    history (``relay_reception_hourly``) for older hours. The per-packet table
    pages through the stored copies (``limit``/``offset``): for each packet the
    relays (last path hop) that delivered a copy with the best/last SNR and
    RSSI our radio measured. Relay hashes resolve to a contact only when
    exactly one full key matches; ``candidates`` > 1 flags a collision.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    page_size = max(1, min(limit, RELAY_PAGE_MAX))
    _resolve = await _relay_resolver()

    def relay_identity(hop: str | None) -> str | None:
        return _resolve(hop)[0] or hop

    stat_rows, sources, _origin = await window_relay_stats(start_ts, end_ts)
    # One summary row per relay: hashes of different widths that resolve to the
    # same contact are merged; unresolved hashes stay apart (no guessing).
    totals = sorted(
        merge_relay_stats(stat_rows, relay_identity=lambda hop: relay_identity(hop) or ""),
        key=lambda r: (r.receptions, r.last_seen),
        reverse=True,
    )

    page_hashes, packet_total = await PacketReceptionRepository.packet_page(
        start_ts, end_ts, page_size, offset
    )
    rows = await PacketReceptionRepository.rows_for_hashes(page_hashes, start_ts, end_ts)
    groups, _summaries = aggregate_relay_receptions(
        rows, limit_packets=page_size, relay_identity=relay_identity
    )

    previews = await PacketReceptionRepository.message_previews(
        [g.raw_packet_id for g in groups if g.raw_packet_id is not None]
    )

    packets: list[RelayPacketModel] = []
    for group in groups:
        cells: list[RelayCellModel] = []
        for cell in sorted(
            group.relays.values(), key=lambda c: (c.count, c.last_seen), reverse=True
        ):
            pk, name, candidates = _resolve(cell.last_hop_hex)
            cells.append(
                RelayCellModel(
                    last_hop_hex=cell.last_hop_hex,
                    count=cell.count,
                    best_snr=cell.best_snr,
                    last_snr=cell.last_snr,
                    best_rssi=cell.best_rssi,
                    last_rssi=cell.last_rssi,
                    last_seen=cell.last_seen,
                    resolved_pubkey=pk,
                    resolved_name=name,
                    candidates=candidates,
                )
            )
        preview_entry = previews.get(group.raw_packet_id) if group.raw_packet_id else None
        preview_text = preview_entry[1] if preview_entry else None
        packets.append(
            RelayPacketModel(
                payload_hash=group.payload_hash.hex(),
                payload_type=group.payload_type,
                route_type=group.route_type,
                first_seen=group.first_seen,
                last_seen=group.last_seen,
                copies=group.copies,
                relays=cells,
                preview=(preview_text[:_PREVIEW_CHARS] if preview_text else None),
                message_id=preview_entry[0] if preview_entry else None,
            )
        )

    frequencies = await PacketReceptionRepository.relay_frequencies(start_ts, end_ts)
    relays: list[RelaySummaryModel] = []
    for summary in totals:
        label = summary.label_hex or None
        pk, name, candidates = _resolve(label)
        relays.append(
            RelaySummaryModel(
                last_hop_hex=label,
                relay_hexes=sorted(summary.relay_hexes, key=len, reverse=True),
                receptions=summary.receptions,
                packets=summary.packets,
                first_arrivals=summary.first_arrivals,
                unique_packets=summary.unique_packets,
                best_snr=summary.best_snr,
                avg_snr=summary.avg_snr,
                last_snr=summary.last_snr,
                best_rssi=summary.best_rssi,
                avg_rssi=summary.avg_rssi,
                last_rssi=summary.last_rssi,
                frequency=_frequency_model(frequencies, summary.relay_hexes),
                last_seen=summary.last_seen,
                resolved_pubkey=pk,
                resolved_name=name,
                candidates=candidates,
            )
        )

    # Every packet has exactly one first copy, so first arrivals sum to the
    # packet count, and packets heard via one relay only are the unique ones.
    total_packets = sum(r.first_arrivals for r in totals)
    return RelayReceptionResponse(
        start_ts=start_ts,
        end_ts=end_ts,
        receptions=sum(r.receptions for r in totals),
        total_packets=total_packets,
        multi_relay_packets=total_packets - sum(r.unique_packets for r in totals),
        packets=packets,
        packet_offset=offset,
        packet_total=packet_total,
        relays=relays,
        raw_since=await PacketReceptionRepository.oldest_observed_at(),
        history_from=sources.rollup_from if sources.uses_rollup else None,
    )


class RelaySeriesPoint(BaseModel):
    ts: int = Field(description="Bucket start (unix seconds)")
    receptions: int
    packets: int
    first_arrivals: int
    avg_snr: float | None
    best_snr: float | None
    avg_rssi: float | None
    best_rssi: int | None


class RelayDetailTotals(BaseModel):
    receptions: int
    packets: int
    first_arrivals: int
    unique_packets: int
    window_packets: int = Field(description="Distinct packets heard via any relay in the window")
    best_snr: float | None
    avg_snr: float | None
    best_rssi: int | None
    avg_rssi: float | None
    frequency: RelayFrequencyModel | None = Field(description="Null: not measured")
    last_seen: int | None


class RelayCount(BaseModel):
    key: str
    count: int


class RelayRecentCopy(BaseModel):
    payload_hash: str
    observed_at: int
    payload_type: str
    route_type: str
    hop_count: int
    snr: float | None
    rssi: int | None
    freq_error: int | None
    path_hex: str | None
    first: bool = Field(description="This copy was the first of its packet to arrive")
    relays: int = Field(description="Relays that delivered the packet in the window")
    preview: str | None = None
    message_id: int | None = None


class RelayDetailResponse(BaseModel):
    start_ts: int
    end_ts: int
    relay_hexes: list[str]
    bucket_seconds: int
    totals: RelayDetailTotals
    series: list[RelaySeriesPoint]
    payload_types: list[RelayCount]
    hop_counts: list[RelayCount]
    recent: list[RelayRecentCopy]
    raw_since: int | None = Field(
        description="Breakdowns and recent copies cover stored copies only (from here)"
    )
    history_from: int | None


@router.get("/relay-reception/relay", response_model=RelayDetailResponse)
async def get_relay_reception_detail(
    start_ts: int,
    end_ts: int,
    relay: Annotated[
        list[str],
        Query(description="Last-hop hash(es) of one relay ('' = heard from the origin)"),
    ],
) -> RelayDetailResponse:
    """History of one relay (Mesh Health "Relay reception", expanded summary row).

    Totals and the time series cover the whole window (stored copies plus the
    hourly history); the payload-type and hop-count breakdowns and the recent
    copies come from stored copies only (``raw_since``).
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    hexes = sorted({h.strip().lower() for h in relay})
    if not hexes or len(hexes) > 8 or any(not _RELAY_HEX.match(h) for h in hexes):
        raise HTTPException(status_code=400, detail="relay must be 1-8 hex hashes or ''")

    raw_since = await PacketReceptionRepository.oldest_observed_at()
    all_rows, sources, _origin = await window_relay_stats(start_ts, end_ts)
    bucket = _relay_bucket_seconds(end_ts - start_ts, sources.uses_rollup)
    window_packets = sum(r.first_arrivals for r in all_rows)
    relay_rows = [r for r in all_rows if r.relay_hex in hexes]
    merged = merge_relay_stats(relay_rows, relay_identity=lambda _hop: "relay")
    total = merged[0] if merged else None

    series_rows, _sources, origin = await window_relay_stats(
        start_ts, end_ts, relay_hexes=hexes, bucket_seconds=bucket
    )
    by_bucket = {
        t.bucket_ts: t for t in merge_relay_stats(series_rows, relay_identity=lambda _hop: "relay")
    }
    series: list[RelaySeriesPoint] = []
    ts = origin
    while ts <= end_ts:
        point = by_bucket.get(ts)
        series.append(
            RelaySeriesPoint(
                ts=ts,
                receptions=point.receptions if point else 0,
                packets=point.packets if point else 0,
                first_arrivals=point.first_arrivals if point else 0,
                avg_snr=point.avg_snr if point else None,
                best_snr=point.best_snr if point else None,
                avg_rssi=point.avg_rssi if point else None,
                best_rssi=point.best_rssi if point else None,
            )
        )
        ts += bucket

    by_type, by_hops = await PacketReceptionRepository.relay_breakdowns(start_ts, end_ts, hexes)
    recent_rows = await PacketReceptionRepository.relay_recent(
        start_ts, end_ts, hexes, RELAY_RECENT_LIMIT
    )
    previews = await PacketReceptionRepository.message_previews(
        [r.raw_packet_id for r, _first, _n in recent_rows if r.raw_packet_id is not None]
    )
    recent: list[RelayRecentCopy] = []
    for row, is_first, n_relays in recent_rows:
        preview_entry = previews.get(row.raw_packet_id) if row.raw_packet_id else None
        recent.append(
            RelayRecentCopy(
                payload_hash=row.payload_hash.hex(),
                observed_at=row.observed_at,
                payload_type=row.payload_type,
                route_type=row.route_type,
                hop_count=row.hop_count,
                snr=row.snr,
                rssi=row.rssi,
                freq_error=row.freq_error,
                path_hex=row.path_hex,
                first=is_first,
                relays=n_relays,
                preview=preview_entry[1][:_PREVIEW_CHARS] if preview_entry else None,
                message_id=preview_entry[0] if preview_entry else None,
            )
        )

    return RelayDetailResponse(
        start_ts=start_ts,
        end_ts=end_ts,
        relay_hexes=hexes,
        bucket_seconds=bucket,
        totals=RelayDetailTotals(
            receptions=total.receptions if total else 0,
            packets=total.packets if total else 0,
            first_arrivals=total.first_arrivals if total else 0,
            unique_packets=total.unique_packets if total else 0,
            window_packets=window_packets,
            best_snr=total.best_snr if total else None,
            avg_snr=total.avg_snr if total else None,
            best_rssi=total.best_rssi if total else None,
            avg_rssi=total.avg_rssi if total else None,
            frequency=_frequency_model(
                await PacketReceptionRepository.relay_frequencies(start_ts, end_ts), hexes
            ),
            last_seen=total.last_seen if total else None,
        ),
        series=series,
        payload_types=[
            RelayCount(key=k, count=n)
            for k, n in sorted(by_type.items(), key=lambda kv: kv[1], reverse=True)
        ],
        hop_counts=[RelayCount(key=str(k), count=n) for k, n in sorted(by_hops.items())],
        recent=recent,
        raw_since=raw_since,
        history_from=sources.rollup_from if sources.uses_rollup else None,
    )


class PacketTypeTrafficCell(BaseModel):
    bucket: int = Field(description="Bucket index from start_ts")
    payload_type: str = Field(description="Stored payload type name; UNKNOWN when not parsed")
    route_type: str = Field(description="Flood, Direct, TransportFlood, TransportDirect or Unknown")
    hash_size: int = Field(description="Bytes per path hash from the path byte (1-3); 0 = unknown")
    count: int


class PacketTypeTrafficResponse(BaseModel):
    start_ts: int
    end_ts: int
    bucket_seconds: int
    bucket_count: int
    total_packets: int
    cells: list[PacketTypeTrafficCell]


# Longest window the Packet types chart accepts (the selector offers 30 days).
_PACKET_TYPE_TRAFFIC_MAX_DAYS = 31


@router.get("/type-traffic", response_model=PacketTypeTrafficResponse)
async def get_packet_type_traffic(start_ts: int, end_ts: int) -> PacketTypeTrafficResponse:
    """Received packets over time by payload type, route and path hash size.

    For the Mesh Health "Packet types" tab, read from the per-minute rollup
    (migration _181), so the window starts at the minute holding start_ts.
    Counts stored packets: one per payload, so a copy heard again through
    another repeater counts once. Read-only.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    if end_ts - start_ts > _PACKET_TYPE_TRAFFIC_MAX_DAYS * 86400:
        raise HTTPException(
            status_code=400,
            detail=f"The window can be {_PACKET_TYPE_TRAFFIC_MAX_DAYS} days at most",
        )
    bucket_seconds = _relay_bucket_seconds(end_ts - start_ts, hourly=False)
    return PacketTypeTrafficResponse(
        **await PacketTypeMinutesRepository.window(start_ts, end_ts, bucket_seconds)
    )


@router.get("/request-traffic", response_model=RequestTrafficResponse)
async def get_request_traffic(
    start_ts: int,
    end_ts: int,
    buckets: int = 32,
    pair_limit: int = 20,
) -> RequestTrafficResponse:
    """Single-node REQUEST/RESPONSE traffic heard over RF in the window.

    Reports request volume (REQUEST + ANON_REQUEST), flood vs direct split,
    responses heard, a time-bucketed series, and the top src->dest 1-byte hash
    pairs. Makes no answered/unanswered judgment: responses routed around this
    node are never heard here.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")

    bucket_count = max(1, min(buckets, 200))
    pair_cap = max(1, min(pair_limit, 100))

    packets = await RequestTrafficRepository.window_packets(start_ts, end_ts)
    agg = aggregate_request_traffic(packets, start_ts, end_ts, bucket_count, pair_cap)
    return RequestTrafficResponse(start_ts=start_ts, end_ts=end_ts, **agg)


# Companion firmware 1.18.0 pushes an RX-log frame only when len + 3 <= 176.
_RX_LOG_VISIBILITY_LIMIT_BYTES = 173


@router.get("/fuota-traffic", response_model=FuotaTrafficResponse)
async def get_fuota_traffic(start_ts: int, end_ts: int) -> FuotaTrafficResponse:
    """meshcore_fuota firmware-update traffic heard over RF in the window.

    Grouped by campaign. FUOTA packets are never forwarded, so every sender is a
    direct neighbour. Full Data fragments (186 raw bytes) exceed what a stock
    companion passes to the app, so mostly Offers, Requests and Retracts show.
    Passive: nothing is sent.
    """
    if end_ts <= start_ts:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")

    observations = await FuotaTrafficRepository.window_observations(start_ts, end_ts)
    radio = radio_snapshot().radio
    airtime = (lambda n: lora_airtime_ms(n, radio)) if radio is not None else None
    agg = aggregate_fuota(observations, airtime)
    return FuotaTrafficResponse(
        start_ts=start_ts,
        end_ts=end_ts,
        visibility_limit_bytes=_RX_LOG_VISIBILITY_LIMIT_BYTES,
        **agg,
    )


class PacketWhoHeardRequest(BaseModel):
    data: str = Field(description="Raw packet as hex", max_length=1024)
    lookup: bool = Field(
        default=False,
        description=(
            "False: only compute the hash and the analyzer links (nothing leaves this "
            "server). True: also ask the analyzer which observers heard the packet."
        ),
    )


class PacketAnalyzerLink(BaseModel):
    name: str = Field(description="Analyzer site name from the analyzer_sites setting")
    url: str = Field(description="That site's packet page for this hash")


class PacketObserverModel(BaseModel):
    observer_id: str | None = Field(default=None, description="Observer public key")
    observer_name: str | None = None
    region: str | None = Field(default=None, description="Observer region code (IATA)")
    heard_at: float | None = Field(default=None, description="Epoch seconds")
    rssi: int | None = None
    snr: float | None = None


class PacketWhoHeardResponse(BaseModel):
    packet_hash: str = Field(description="Firmware packet hash, 16 hex characters, lower case")
    analyzer_url: str = Field(description="scheme://host that is, or would be, asked")
    links: list[PacketAnalyzerLink] = Field(default_factory=list)
    looked_up: bool = Field(default=False, description="Whether the analyzer was asked")
    found: bool = Field(default=False, description="Whether the analyzer knows the packet")
    observation_count: int = 0
    observer_count: int = 0
    truncated: bool = Field(default=False, description="More observations exist than returned")
    observers: list[PacketObserverModel] = Field(default_factory=list)


def _analyzer_packet_links(sites: list[AnalyzerSite], packet_hash: str) -> list[PacketAnalyzerLink]:
    """Packet pages of the configured analyzer sites that have a packet template."""
    links: list[PacketAnalyzerLink] = []
    for site in sites:
        template = (site.packet_url_template or "").strip()
        if not re.match(r"https?://", template, re.IGNORECASE) or "{hash}" not in template:
            continue
        links.append(
            PacketAnalyzerLink(name=site.name, url=template.replace("{hash}", packet_hash))
        )
    return links


@router.post("/who-heard", response_model=PacketWhoHeardResponse)
async def packet_who_heard(request: PacketWhoHeardRequest) -> PacketWhoHeardResponse:
    """Hash a raw packet and, on request, ask the analyzer who else heard it.

    Works on raw hex so a pasted packet can be checked too. With ``lookup``
    false nothing leaves this server. With ``lookup`` true the packet hash (not
    the packet) is sent to the host of the external map sync URL; an unreachable
    or unusable analyzer is a 502.
    """
    try:
        raw = bytes.fromhex(request.data.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Packet data is not valid hex") from exc
    if parse_packet_envelope(raw) is None:
        raise HTTPException(status_code=400, detail="Not a MeshCore packet")
    packet_hash = calculate_packet_hash(raw).lower()

    settings = await AppSettingsRepository.get()
    try:
        base_url = analyzer_base_url(settings.analyzer_url)
    except AnalyzerCheckError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    response = PacketWhoHeardResponse(
        packet_hash=packet_hash,
        analyzer_url=base_url,
        links=_analyzer_packet_links(settings.analyzer_sites, packet_hash),
    )
    if not request.lookup:
        return response

    try:
        result = await fetch_packet_observations(base_url, packet_hash)
    except AnalyzerCheckError as exc:
        logger.warning("Analyzer packet lookup failed for %s: %s", packet_hash, exc)
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    response.looked_up = True
    response.found = result.found
    response.observation_count = result.observation_count
    response.observer_count = result.observer_count
    response.truncated = result.truncated
    response.observers = [
        PacketObserverModel(
            observer_id=o.observer_id,
            observer_name=o.observer_name,
            region=o.region,
            heard_at=o.heard_at,
            rssi=o.rssi,
            snr=o.snr,
        )
        for o in result.observations
    ]
    return response


@router.get("/{packet_id}", response_model=RawPacketDetail)
async def get_raw_packet(packet_id: int) -> RawPacketDetail:
    """Fetch one stored raw packet by row ID for on-demand inspection."""
    packet_row = await RawPacketRepository.get_by_id(packet_id)
    if packet_row is None:
        raise HTTPException(status_code=404, detail="Raw packet not found")

    stored_packet_id, packet_data, packet_timestamp, message_id = packet_row
    packet_info = parse_packet(packet_data)
    payload_type_name = packet_info.payload_type.name if packet_info else "Unknown"

    # Resolve regional flood-scope for transport-routed packets against the
    # current known-region list (we have the raw payload here, so this stays
    # accurate even if the stored message predates a region-list change).
    transport_code: int | None = None
    region: str | None = None
    if packet_info is not None and is_scoped(packet_info.transport_codes):
        transport_code = packet_info.transport_codes[0]
        settings = await AppSettingsRepository.get()
        region = resolve_region(
            int(packet_info.payload_type),
            packet_info.payload,
            transport_code,
            settings.known_regions,
        )

    decrypted_info: RawPacketDecryptedInfo | None = None
    if message_id is not None:
        message = await MessageRepository.get_by_id(message_id)
        if message is not None:
            if message.type == "CHAN":
                channel = await ChannelRepository.get_by_key(message.conversation_key)
                decrypted_info = RawPacketDecryptedInfo(
                    channel_name=channel.name if channel else None,
                    sender=message.sender_name,
                    channel_key=message.conversation_key,
                    contact_key=message.sender_key,
                    sender_timestamp=message.sender_timestamp,
                    message=message.text,
                )
            else:
                decrypted_info = RawPacketDecryptedInfo(
                    sender=message.sender_name,
                    contact_key=message.conversation_key,
                    sender_timestamp=message.sender_timestamp,
                    message=message.text,
                )

    return RawPacketDetail(
        id=stored_packet_id,
        timestamp=packet_timestamp,
        data=packet_data.hex(),
        payload_type=payload_type_name,
        decrypted=message_id is not None,
        decrypted_info=decrypted_info,
        transport_code=transport_code,
        region=region,
    )


@router.post("/decrypt/historical", response_model=DecryptResult)
async def decrypt_historical_packets(
    request: DecryptRequest, background_tasks: BackgroundTasks, response: Response
) -> DecryptResult:
    """
    Attempt to decrypt historical packets with the provided key.
    Runs in the background. Multiple decrypt jobs can run concurrently.
    """
    if request.key_type == "channel":
        # Channel decryption
        if request.channel_key:
            try:
                channel_key_bytes = bytes.fromhex(request.channel_key)
                if len(channel_key_bytes) != 16:
                    raise _bad_request("Channel key must be 16 bytes (32 hex chars)")
                channel_key_hex = request.channel_key.upper()
            except ValueError:
                raise _bad_request("Invalid hex string for channel key") from None
        elif request.channel_name:
            channel_key_bytes = sha256(request.channel_name.encode("utf-8")).digest()[:16]
            channel_key_hex = channel_key_bytes.hex().upper()
        else:
            raise _bad_request("Must provide channel_key or channel_name")

        # Get count and lookup channel name for display
        count = await RawPacketRepository.get_undecrypted_count()
        if count == 0:
            return DecryptResult(
                started=False, total_packets=0, message="No undecrypted packets to process"
            )

        # Try to find channel name for display
        channel = await ChannelRepository.get_by_key(channel_key_hex)
        display_name = channel.name if channel else request.channel_name

        background_tasks.add_task(
            _run_historical_channel_decryption, channel_key_bytes, channel_key_hex, display_name
        )
        response.status_code = status.HTTP_202_ACCEPTED

        return DecryptResult(
            started=True,
            total_packets=count,
            message=f"Started channel decryption of {count} packets in background",
        )

    elif request.key_type == "contact":
        # DM decryption
        if not request.private_key:
            raise _bad_request("Must provide private_key for contact decryption")
        if not request.contact_public_key:
            raise _bad_request("Must provide contact_public_key for contact decryption")

        try:
            private_key_bytes = bytes.fromhex(request.private_key)
            if len(private_key_bytes) != 64:
                raise _bad_request("Private key must be 64 bytes (128 hex chars)")
        except ValueError:
            raise _bad_request("Invalid hex string for private key") from None

        try:
            contact_public_key_bytes = bytes.fromhex(request.contact_public_key)
            if len(contact_public_key_bytes) != 32:
                raise _bad_request("Contact public key must be 32 bytes (64 hex chars)")
            contact_public_key_hex = request.contact_public_key.lower()
        except ValueError:
            raise _bad_request("Invalid hex string for contact public key") from None

        count = await RawPacketRepository.count_undecrypted_text_messages()
        if count == 0:
            return DecryptResult(
                started=False,
                total_packets=0,
                message="No undecrypted TEXT_MESSAGE packets to process",
            )

        # Try to find contact name for display
        from app.repository import ContactRepository

        contact = await ContactRepository.get_by_key(contact_public_key_hex)
        display_name = contact.name if contact else None

        background_tasks.add_task(
            run_historical_dm_decryption,
            private_key_bytes,
            contact_public_key_bytes,
            contact_public_key_hex,
            display_name,
        )
        response.status_code = status.HTTP_202_ACCEPTED

        return DecryptResult(
            started=True,
            total_packets=count,
            message=f"Started DM decryption of {count} TEXT_MESSAGE packets in background",
        )

    raise _bad_request("key_type must be 'channel' or 'contact'")


class MaintenanceRequest(BaseModel):
    prune_undecrypted_days: int | None = Field(
        default=None, ge=1, description="Delete undecrypted packets older than this many days"
    )
    purge_linked_raw_packets: bool = Field(
        default=False,
        description="Delete raw packets already linked to a stored message",
    )


class MaintenanceResult(BaseModel):
    packets_deleted: int
    vacuumed: bool


@router.post("/maintenance", response_model=MaintenanceResult)
async def run_maintenance(request: MaintenanceRequest) -> MaintenanceResult:
    """
    Run packet maintenance tasks and reclaim disk space.

    - Optionally deletes undecrypted packets older than the specified number of days
    - Optionally deletes raw packets already linked to stored messages
    - Runs VACUUM to reclaim disk space
    """
    deleted = 0

    if request.prune_undecrypted_days is not None:
        logger.info(
            "Running maintenance: pruning undecrypted packets older than %d days",
            request.prune_undecrypted_days,
        )
        pruned_undecrypted = await RawPacketRepository.prune_old_undecrypted(
            request.prune_undecrypted_days
        )
        deleted += pruned_undecrypted
        logger.info("Deleted %d old undecrypted packets", pruned_undecrypted)

    if request.purge_linked_raw_packets:
        logger.info("Running maintenance: purging raw packets linked to stored messages")
        purged_linked = await RawPacketRepository.purge_linked_to_messages()
        deleted += purged_linked
        logger.info("Deleted %d linked raw packets", purged_linked)

    # Run VACUUM to reclaim space on a dedicated connection.
    # VACUUM requires exclusive access - if the main connection is actively
    # writing (background sync, message processing, etc.) it fails with
    # SQLITE_BUSY. This is expected; we just report vacuumed=False.
    vacuumed = False
    try:
        async with aiosqlite.connect(db.db_path) as vacuum_conn:
            await vacuum_conn.executescript("VACUUM;")
        vacuumed = True
        logger.info("Database vacuumed")
    except OperationalError as e:
        logger.warning("VACUUM skipped (database busy): %s", e)
    except Exception as e:
        logger.error("VACUUM failed unexpectedly: %s", e)

    return MaintenanceResult(packets_deleted=deleted, vacuumed=vacuumed)
