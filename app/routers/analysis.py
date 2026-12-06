"""Read-only analyses over stored packets (plan 37): the Loop finder and the Scope audit.

Nothing here transmits. The Loop finder scans the stored copies in
``packet_receptions`` (kept 48 h by default) for paths that pass the same relay
twice; see ``app/services/loop_finder.py`` for the kinds and their rules. The
Scope audit compares each repeater's stored declared regions with the regions
of transport-flood copies heard from it; see ``app/services/scope_audit.py``.
"""

import asyncio
import time
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.repository import AppSettingsRepository, ContactRepository
from app.repository.declared_regions import RepeaterDeclaredRegionsRepository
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
from app.services.scope_audit import MIN_HASH as SCOPE_MIN_HASH
from app.services.scope_audit import (
    RepeaterAudit,
    ScopeTally,
    audit_all,
    audit_repeater,
    tally_observed,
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


# ─── Scope audit (plan 37, second half) ───────────────────────────────────────

ScopeStatusName = Literal["unknown", "no_traffic", "ok", "mismatch"]

_scope_cache: dict[tuple[int, int, tuple[str, ...]], tuple[float, ScopeTally]] = {}
_scope_cache_lock = asyncio.Lock()


class ScopeDeclaredModel(BaseModel):
    name: str = Field(description="Region name without '#' ('*' is the wildcard)")
    flood_allowed: bool
    is_home: bool
    copies: int = Field(description="Copies heard from the repeater in this region (0 = never)")
    known: bool = Field(description="In known_regions, so its traffic can be recognised")


class ScopeObservedModel(BaseModel):
    name: str
    copies: int
    packets: int
    last_seen: int
    declared: bool = Field(description="In the repeater's flood-allowed list")
    blocked: bool = Field(description="In its list with flood denied (CLI answers only)")


class RepeaterScopeAuditModel(BaseModel):
    public_key: str
    name: str | None
    status: ScopeStatusName = Field(
        description="unknown = no declared list stored; no_traffic = list but no copies heard"
    )
    source: Literal["cli", "anon"] | None = Field(description="Where the declared list came from")
    fetched_at: int | None = Field(description="When the declared list was received")
    truncated: bool
    declared: list[ScopeDeclaredModel]
    observed: list[ScopeObservedModel]
    copies: int = Field(description="Transport-flood copies heard from this repeater")
    unknown_copies: int = Field(description="Of those, copies whose region is not known")
    unknown_share: float | None
    last_seen: int | None
    declared_not_seen: list[str]
    seen_not_declared: list[str]
    not_checkable: list[str] = Field(
        description="Declared names not in known_regions: their traffic counts as unknown"
    )


class ScopeAuditTotals(BaseModel):
    scanned_copies: int
    attributed_copies: int
    ambiguous_copies: int
    unattributed_copies: int
    wildcard_copies: int
    missing_packet_copies: int


class ScopeAuditResponse(BaseModel):
    start_ts: int
    end_ts: int
    min_hash: int
    raw_since: int | None
    known_regions: int = Field(description="Names in known_regions used to resolve scopes")
    declared_repeaters: int = Field(description="Repeaters with a stored declared list")
    totals: ScopeAuditTotals
    repeaters: list[RepeaterScopeAuditModel]


class NodeScopeAuditResponse(BaseModel):
    start_ts: int
    end_ts: int
    min_hash: int
    raw_since: int | None
    known_regions: int
    audit: RepeaterScopeAuditModel


async def _scope_tally(start_ts: int, end_ts: int, known_regions: list[str]) -> ScopeTally:
    """Observed side for this window and region list, reused for a minute."""
    key = (start_ts, end_ts, tuple(known_regions))
    now = time.monotonic()
    async with _scope_cache_lock:
        cached = _scope_cache.get(key)
        if cached is not None and now - cached[0] < _CACHE_TTL_S:
            return cached[1]
        rows = await PacketReceptionRepository.transport_flood_last_hops(
            start_ts, end_ts, SCOPE_MIN_HASH
        )
        index = NodeIndex(await ContactRepository.full_key_identities())
        tally = await asyncio.to_thread(tally_observed, rows, index, known_regions)
        for stale in [k for k, (ts, _t) in _scope_cache.items() if now - ts >= _CACHE_TTL_S]:
            del _scope_cache[stale]
        while len(_scope_cache) >= _CACHE_MAX:
            del _scope_cache[min(_scope_cache, key=lambda k: _scope_cache[k][0])]
        _scope_cache[key] = (now, tally)
        return tally


def _clear_scope_cache() -> None:
    """Test hook."""
    _scope_cache.clear()


def _scope_model(audit: RepeaterAudit, name: str | None) -> RepeaterScopeAuditModel:
    return RepeaterScopeAuditModel(
        public_key=audit.public_key,
        name=name,
        status=audit.status,
        source=audit.source,
        fetched_at=audit.fetched_at,
        truncated=audit.truncated,
        declared=[
            ScopeDeclaredModel(
                name=d.name,
                flood_allowed=d.flood_allowed,
                is_home=d.is_home,
                copies=d.copies,
                known=d.known,
            )
            for d in audit.declared
        ],
        observed=[
            ScopeObservedModel(
                name=o.name,
                copies=o.copies,
                packets=o.packets,
                last_seen=o.last_seen,
                declared=o.declared,
                blocked=o.blocked,
            )
            for o in audit.observed
        ],
        copies=audit.copies,
        unknown_copies=audit.unknown_copies,
        unknown_share=audit.unknown_share,
        last_seen=audit.last_seen,
        declared_not_seen=list(audit.declared_not_seen),
        seen_not_declared=list(audit.seen_not_declared),
        not_checkable=list(audit.not_checkable),
    )


async def _names() -> dict[str, str | None]:
    return {
        public_key.lower(): name
        for public_key, name, _lat, _lon in await ContactRepository.full_key_identities()
    }


@router.get("/scope-audit", response_model=ScopeAuditResponse)
async def get_scope_audit(
    start_ts: int | None = None,
    end_ts: int | None = None,
) -> ScopeAuditResponse:
    """Scope audit (Mesh Health "Scope audit"): declared regions versus regions heard.

    Declared lists are the last region answers stored from the repeater
    dashboard, the ``region`` CLI command or the region discovery (nothing is
    requested here). Observed regions come from stored transport-flood copies
    whose last hop (2 bytes or more) resolves to one known node, named through
    ``known_regions``. Lists every repeater with a declared list, plus relays
    heard without one (status ``unknown``). The window defaults to 48 hours.
    """
    start, end = _window(start_ts, end_ts)
    known_regions = list((await AppSettingsRepository.get()).known_regions)
    tally = await _scope_tally(start, end, known_regions)
    declared = await RepeaterDeclaredRegionsRepository.get_all()
    names = await _names()
    audits = audit_all(declared, tally, known_regions)
    return ScopeAuditResponse(
        start_ts=start,
        end_ts=end,
        min_hash=SCOPE_MIN_HASH,
        raw_since=await PacketReceptionRepository.oldest_observed_at(),
        known_regions=len(known_regions),
        declared_repeaters=len(declared),
        totals=ScopeAuditTotals(
            scanned_copies=tally.scanned_copies,
            attributed_copies=tally.attributed_copies,
            ambiguous_copies=tally.ambiguous_copies,
            unattributed_copies=tally.unattributed_copies,
            wildcard_copies=tally.wildcard_copies,
            missing_packet_copies=tally.missing_packet_copies,
        ),
        repeaters=[_scope_model(a, names.get(a.public_key)) for a in audits],
    )


@router.get("/scope-audit/node/{public_key}", response_model=NodeScopeAuditResponse)
async def get_node_scope_audit(
    public_key: str,
    start_ts: int | None = None,
    end_ts: int | None = None,
) -> NodeScopeAuditResponse:
    """Scope audit of one repeater (contact page). ``unknown`` when no list is stored."""
    key = public_key.strip().lower()
    if len(key) != 64 or any(c not in "0123456789abcdef" for c in key):
        raise HTTPException(status_code=400, detail="public_key must be 64 hex characters")
    start, end = _window(start_ts, end_ts)
    known_regions = list((await AppSettingsRepository.get()).known_regions)
    tally = await _scope_tally(start, end, known_regions)
    declared = await RepeaterDeclaredRegionsRepository.get(key)
    audit = audit_repeater(key, declared, tally.relays.get(key), known_regions)
    contact = await ContactRepository.get_by_key(key)
    return NodeScopeAuditResponse(
        start_ts=start,
        end_ts=end,
        min_hash=SCOPE_MIN_HASH,
        raw_since=await PacketReceptionRepository.oldest_observed_at(),
        known_regions=len(known_regions),
        audit=_scope_model(audit, contact.name if contact is not None else None),
    )
