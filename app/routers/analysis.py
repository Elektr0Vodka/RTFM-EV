"""Read-only analyses over stored packets (plan 37): the Loop finder.

Nothing here transmits. The Loop finder scans the stored copies in
``packet_receptions`` (kept 48 h by default) for paths that pass the same relay
twice; see ``app/services/loop_finder.py`` for the kinds and their rules.
"""

import asyncio
import time
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.repository import ContactRepository
from app.repository.packet_receptions import PacketReceptionRepository
from app.services.loop_finder import (
    DEFAULT_MAX_HOP_KM,
    DEFAULT_MIN_HASH,
    LoopPacket,
    LoopReport,
    NodeIndex,
    find_loops,
    kind_for_node,
)

router = APIRouter(prefix="/analysis", tags=["analysis"])

LoopKindName = Literal["loop", "probable", "possible"]

LOOP_PAGE_MAX = 200
NODE_RECENT_MAX = 50
_PREVIEW_CHARS = 80
_CACHE_TTL_S = 60.0
_CACHE_MAX = 8
_DEFAULT_WINDOW_S = 2 * 86400

_cache: dict[tuple[int, int, int, float], tuple[float, LoopReport]] = {}
_cache_lock = asyncio.Lock()


class LoopRepeatModel(BaseModel):
    hop: str = Field(description="The repeated relay id (public key prefix, lowercase hex)")
    positions: list[int] = Field(description="Where the id appears in the path (0 = first hop)")
    kind: LoopKindName
    public_key: str | None = Field(description="The node it resolved to (loop/probable only)")
    name: str | None
    candidates: int = Field(description="Known nodes whose key starts with the id")
    plausible: int = Field(description="Candidates left after the distance check")


class LoopPacketModel(BaseModel):
    payload_hash: str
    payload_type: str
    route_type: str
    kind: LoopKindName = Field(description="Strongest kind among the packet's repeats")
    first_seen: int
    last_seen: int
    looped_copies: int = Field(description="Stored copies of this packet with a repeated id")
    raw_packet_id: int | None
    path_hex: str = Field(description="Path of the strongest looped copy")
    hash_size: int
    hop_count: int
    repeats: list[LoopRepeatModel]
    preview: str | None = None
    message_id: int | None = None


class LoopNodeModel(BaseModel):
    public_key: str | None = Field(description="Full key, or null for an id no node resolves")
    hop: str = Field(description="Longest id seen for this node")
    name: str | None
    loop: int
    probable: int
    possible: int
    last_seen: int


class LoopKindCounts(BaseModel):
    loop: int
    probable: int
    possible: int


class LoopFinderResponse(BaseModel):
    start_ts: int
    end_ts: int
    min_hash: int
    max_hop_km: float
    raw_since: int | None = Field(
        description="Oldest stored copy; older parts of the window hold none"
    )
    scanned_copies: int = Field(description="Stored copies with 2+ hops at the hash size or more")
    scanned_packets: int
    looped_copies: int
    kinds: LoopKindCounts = Field(description="Looped packets per kind (whole window)")
    packets: list[LoopPacketModel]
    packet_offset: int
    packet_total: int = Field(description="Looped packets matching the kind filter")
    nodes: list[LoopNodeModel]


class NodeLoopsResponse(BaseModel):
    public_key: str
    start_ts: int
    end_ts: int
    min_hash: int
    max_hop_km: float
    raw_since: int | None
    kinds: LoopKindCounts = Field(description="Looped packets that point at this node, per kind")
    last_seen: int | None
    packets: list[LoopPacketModel] = Field(description="Most recent of those packets")


async def _report(start_ts: int, end_ts: int, min_hash: int, max_hop_km: float) -> LoopReport:
    """The scan for this window and these settings, reused for a minute (paging, refresh)."""
    key = (start_ts, end_ts, min_hash, max_hop_km)
    now = time.monotonic()
    async with _cache_lock:
        cached = _cache.get(key)
        if cached is not None and now - cached[0] < _CACHE_TTL_S:
            return cached[1]
        rows = await PacketReceptionRepository.multi_hop_paths(start_ts, end_ts, min_hash)
        index = NodeIndex(await ContactRepository.full_key_identities())
        report = await asyncio.to_thread(
            find_loops, rows, index, min_hash=min_hash, max_hop_km=max_hop_km
        )
        for stale in [k for k, (ts, _r) in _cache.items() if now - ts >= _CACHE_TTL_S]:
            del _cache[stale]
        while len(_cache) >= _CACHE_MAX:
            del _cache[min(_cache, key=lambda k: _cache[k][0])]
        _cache[key] = (now, report)
        return report


def _clear_cache() -> None:
    """Test hook."""
    _cache.clear()


async def _packet_models(packets: list[LoopPacket]) -> list[LoopPacketModel]:
    previews = await PacketReceptionRepository.message_previews(
        [p.raw_packet_id for p in packets if p.raw_packet_id is not None]
    )
    models: list[LoopPacketModel] = []
    for packet in packets:
        entry = previews.get(packet.raw_packet_id) if packet.raw_packet_id is not None else None
        models.append(
            LoopPacketModel(
                payload_hash=packet.payload_hash.hex(),
                payload_type=packet.payload_type,
                route_type=packet.route_type,
                kind=packet.kind,
                first_seen=packet.first_seen,
                last_seen=packet.last_seen,
                looped_copies=packet.looped_copies,
                raw_packet_id=packet.raw_packet_id,
                path_hex=packet.path_hex,
                hash_size=packet.hash_size,
                hop_count=packet.hop_count,
                repeats=[
                    LoopRepeatModel(
                        hop=v.hop,
                        positions=list(v.positions),
                        kind=v.kind,
                        public_key=v.public_key,
                        name=v.name,
                        candidates=v.candidates,
                        plausible=v.plausible,
                    )
                    for v in packet.repeats
                ],
                preview=entry[1][:_PREVIEW_CHARS] if entry and entry[1] else None,
                message_id=entry[0] if entry else None,
            )
        )
    return models


def _window(start_ts: int | None, end_ts: int | None) -> tuple[int, int]:
    end = end_ts if end_ts is not None else int(time.time())
    start = start_ts if start_ts is not None else end - _DEFAULT_WINDOW_S
    if end <= start:
        raise HTTPException(status_code=400, detail="end_ts must be greater than start_ts")
    return start, end


MinHash = Annotated[
    int, Query(ge=1, le=3, description="Smallest path hash size (bytes) that is scanned")
]
MaxHopKm = Annotated[
    float,
    Query(gt=0, le=1000, description="Longest radio hop (km) for the Probable distance check"),
]


@router.get("/loops", response_model=LoopFinderResponse)
async def get_loops(
    start_ts: int | None = None,
    end_ts: int | None = None,
    min_hash: MinHash = DEFAULT_MIN_HASH,
    max_hop_km: MaxHopKm = DEFAULT_MAX_HOP_KM,
    kind: Annotated[
        LoopKindName | None, Query(description="Only list packets of this kind")
    ] = None,
    limit: Annotated[int, Query(description="Packets per page (1-200)")] = 50,
    offset: Annotated[int, Query(ge=0, description="Packets to skip (paging)")] = 0,
) -> LoopFinderResponse:
    """Loop finder (Mesh Health "Loops"): stored paths that pass the same relay twice.

    Scans the stored copies (``packet_receptions``) in the window. Each repeated
    id is classified ``loop`` (one known node has it), ``probable`` (one is left
    after the distance check against its neighbours in the path) or
    ``possible`` (1-byte id, no known node, or several candidates). The packet
    list is newest first and paged; the per-node counts and kind totals cover
    the whole window. The window defaults to the last 48 hours.
    """
    start, end = _window(start_ts, end_ts)
    page_size = max(1, min(limit, LOOP_PAGE_MAX))
    report = await _report(start, end, min_hash, max_hop_km)
    listed = [p for p in report.packets if kind is None or p.kind == kind]
    page = listed[offset : offset + page_size]
    kinds = report.kind_counts()
    return LoopFinderResponse(
        start_ts=start,
        end_ts=end,
        min_hash=min_hash,
        max_hop_km=max_hop_km,
        raw_since=await PacketReceptionRepository.oldest_observed_at(),
        scanned_copies=report.scanned_copies,
        scanned_packets=report.scanned_packets,
        looped_copies=report.looped_copies,
        kinds=LoopKindCounts(**kinds),
        packets=await _packet_models(page),
        packet_offset=offset,
        packet_total=len(listed),
        nodes=[
            LoopNodeModel(
                public_key=n.public_key,
                hop=n.hop,
                name=n.name,
                loop=n.loop,
                probable=n.probable,
                possible=n.possible,
                last_seen=n.last_seen,
            )
            for n in report.nodes
        ],
    )


@router.get("/loops/node/{public_key}", response_model=NodeLoopsResponse)
async def get_node_loops(
    public_key: str,
    start_ts: int | None = None,
    end_ts: int | None = None,
    min_hash: MinHash = DEFAULT_MIN_HASH,
    max_hop_km: MaxHopKm = DEFAULT_MAX_HOP_KM,
    limit: Annotated[int, Query(description="Recent packets to return (1-50)")] = 10,
) -> NodeLoopsResponse:
    """Looped packets that point at one node (contact and repeater pages).

    A packet points at the node when a repeat resolved to its key
    (``loop``/``probable``), or when a ``possible`` id is a prefix of its key.
    """
    key = public_key.strip().lower()
    if len(key) != 64 or any(c not in "0123456789abcdef" for c in key):
        raise HTTPException(status_code=400, detail="public_key must be 64 hex characters")
    start, end = _window(start_ts, end_ts)
    report = await _report(start, end, min_hash, max_hop_km)
    counts = {"loop": 0, "probable": 0, "possible": 0}
    matched: list[LoopPacket] = []
    for packet in report.packets:
        node_kind = kind_for_node(packet, key)
        if node_kind is None:
            continue
        counts[node_kind] += 1
        matched.append(packet)
    recent = matched[: max(1, min(limit, NODE_RECENT_MAX))]
    return NodeLoopsResponse(
        public_key=key,
        start_ts=start,
        end_ts=end,
        min_hash=min_hash,
        max_hop_km=max_hop_km,
        raw_since=await PacketReceptionRepository.oldest_observed_at(),
        kinds=LoopKindCounts(**counts),
        last_seen=matched[0].last_seen if matched else None,
        packets=await _packet_models(recent),
    )
