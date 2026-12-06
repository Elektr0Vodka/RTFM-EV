"""Scope audit: the regions a repeater says it floods versus what we heard it forward.

Pure module (no DB, no radio). Plan 37, the second half next to the Loop finder.

Observed side (:func:`tally_observed`): stored copies of transport-flood
packets (``packet_receptions``). In a flood path every relay appends its id,
so the last hop is the relay our radio heard the copy from. That relay gets
the copy when:

- the id is 2 bytes or more (1-byte ids collide too often), and
- exactly one known node has that id (otherwise the copy is ambiguous).

The copy's region comes from its transport code, recomputed per name in
``known_regions`` (:func:`app.region_resolver.resolve_region`). No match means
"unknown scope": the region is not in ``known_regions``.

Declared side: the last region answer the repeater gave to a request the user
started (``repeater_declared_regions``, migration _180). Nothing here asks a
repeater for its regions.

Per repeater (:func:`audit_repeater`) the flags are: declared (flood allowed)
but never seen; seen but not declared; and the share of its copies with an
unknown scope. Region names compare without a leading ``#`` and with case
kept, because the transport key hashes the exact name. The wildcard ``*`` is
listed but not compared.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol

from app.decoder import parse_packet
from app.path_utils import is_scoped
from app.region_resolver import resolve_region
from app.repository.declared_regions import DeclaredRegions, DeclaredSource
from app.services.loop_finder import NodeIndex

# Plan 37 decision: hops shorter than 2 bytes are not attributed.
MIN_HASH = 2

ScopeStatus = Literal["unknown", "no_traffic", "ok", "mismatch"]


class ScopeCopy(Protocol):
    """The fields of one stored transport-flood copy the audit reads."""

    @property
    def raw_packet_id(self) -> int | None: ...
    @property
    def payload_hash(self) -> bytes: ...
    @property
    def observed_at(self) -> int: ...
    @property
    def last_hop_hex(self) -> str: ...
    @property
    def data(self) -> bytes | None: ...


def region_key(name: str) -> str:
    """Compare form of a region name: no leading ``#``, surrounding space dropped."""
    stripped = name.strip()
    return stripped[1:] if stripped.startswith("#") else stripped


@dataclass
class ObservedRegion:
    name: str
    copies: int = 0
    packets: set[bytes] = field(default_factory=set)
    last_seen: int = 0


@dataclass
class RelayTally:
    """Transport-flood copies heard from one relay. ``unknown`` = scope not in known_regions."""

    public_key: str
    hop: str
    copies: int = 0
    unknown_copies: int = 0
    last_seen: int = 0
    regions: dict[str, ObservedRegion] = field(default_factory=dict)


@dataclass
class ScopeTally:
    scanned_copies: int = 0
    attributed_copies: int = 0
    ambiguous_copies: int = 0
    """Last hop matches several known nodes."""
    unattributed_copies: int = 0
    """Last hop matches no known node."""
    wildcard_copies: int = 0
    """Transport code 0: the firmware's wildcard, so no region to compare."""
    missing_packet_copies: int = 0
    """The stored packet is gone (``raw_packets`` pruned), so no transport code."""
    relays: dict[str, RelayTally] = field(default_factory=dict)


_UNKNOWN = object()
_WILDCARD = object()
_MISSING = object()


def _copy_region(data: bytes | None, known_regions: Sequence[str]) -> object:
    """Region name of a stored packet, or one of the sentinels above."""
    if data is None:
        return _MISSING
    info = parse_packet(data)
    if info is None:
        return _MISSING
    if not is_scoped(info.transport_codes):
        return _WILDCARD
    name = resolve_region(
        int(info.payload_type), info.payload, info.transport_codes[0], list(known_regions)
    )
    return _UNKNOWN if name is None else region_key(name)


def tally_observed(
    copies: Iterable[ScopeCopy], index: NodeIndex, known_regions: Sequence[str]
) -> ScopeTally:
    """Group transport-flood copies by the relay they were heard from, per region."""
    tally = ScopeTally()
    resolved: dict[object, object] = {}
    for copy in copies:
        tally.scanned_copies += 1
        hop = (copy.last_hop_hex or "").lower()
        if len(hop) < MIN_HASH * 2:
            tally.unattributed_copies += 1
            continue
        candidates = index.lookup(hop)
        if not candidates:
            tally.unattributed_copies += 1
            continue
        if len(candidates) > 1:
            tally.ambiguous_copies += 1
            continue
        cache_key: object = (
            copy.raw_packet_id if copy.raw_packet_id is not None else copy.payload_hash
        )
        region = resolved.get(cache_key)
        if region is None:
            region = _copy_region(copy.data, known_regions)
            resolved[cache_key] = region
        if region is _MISSING:
            tally.missing_packet_copies += 1
            continue
        if region is _WILDCARD:
            tally.wildcard_copies += 1
            continue
        node = candidates[0]
        relay = tally.relays.get(node.public_key)
        if relay is None:
            relay = RelayTally(public_key=node.public_key, hop=hop)
            tally.relays[node.public_key] = relay
        elif len(hop) > len(relay.hop):
            relay.hop = hop
        tally.attributed_copies += 1
        relay.copies += 1
        relay.last_seen = max(relay.last_seen, copy.observed_at)
        if region is _UNKNOWN:
            relay.unknown_copies += 1
            continue
        name = str(region)
        observed = relay.regions.get(name)
        if observed is None:
            observed = ObservedRegion(name=name)
            relay.regions[name] = observed
        observed.copies += 1
        observed.packets.add(copy.payload_hash)
        observed.last_seen = max(observed.last_seen, copy.observed_at)
    return tally


@dataclass(frozen=True)
class DeclaredItem:
    name: str
    flood_allowed: bool
    is_home: bool
    copies: int
    """Copies heard from this repeater in this region (0 = never seen)."""
    known: bool
    """The name is in ``known_regions``, so its traffic can be recognised."""


@dataclass(frozen=True)
class ObservedItem:
    name: str
    copies: int
    packets: int
    last_seen: int
    declared: bool
    """In the repeater's flood-allowed list."""
    blocked: bool
    """In its list with flood denied (CLI answers only)."""


@dataclass(frozen=True)
class RepeaterAudit:
    public_key: str
    status: ScopeStatus
    source: DeclaredSource | None
    fetched_at: int | None
    truncated: bool
    declared: tuple[DeclaredItem, ...]
    observed: tuple[ObservedItem, ...]
    copies: int
    unknown_copies: int
    last_seen: int | None
    declared_not_seen: tuple[str, ...]
    seen_not_declared: tuple[str, ...]
    not_checkable: tuple[str, ...]
    """Flood-allowed names missing from ``known_regions``: their traffic shows as unknown."""

    @property
    def unknown_share(self) -> float | None:
        return self.unknown_copies / self.copies if self.copies else None


def audit_repeater(
    public_key: str,
    declared: DeclaredRegions | None,
    relay: RelayTally | None,
    known_regions: Sequence[str],
) -> RepeaterAudit:
    """Compare one repeater's declared list with what it was heard forwarding."""
    known = {region_key(name) for name in known_regions if region_key(name)}
    observed_regions = relay.regions if relay is not None else {}

    allowed: set[str] = set()
    blocked: set[str] = set()
    declared_items: list[DeclaredItem] = []
    if declared is not None:
        for entry in declared.regions:
            key = region_key(entry.name)
            if not key:
                continue
            if key != "*":
                (allowed if entry.flood_allowed else blocked).add(key)
            seen = observed_regions.get(key)
            declared_items.append(
                DeclaredItem(
                    name=key,
                    flood_allowed=entry.flood_allowed,
                    is_home=entry.is_home,
                    copies=seen.copies if seen is not None else 0,
                    known=key == "*" or key in known,
                )
            )

    observed_items = tuple(
        sorted(
            (
                ObservedItem(
                    name=o.name,
                    copies=o.copies,
                    packets=len(o.packets),
                    last_seen=o.last_seen,
                    declared=o.name in allowed,
                    blocked=o.name in blocked,
                )
                for o in observed_regions.values()
            ),
            key=lambda item: (-item.copies, item.name),
        )
    )

    if declared is None:
        declared_not_seen: tuple[str, ...] = ()
        seen_not_declared: tuple[str, ...] = ()
        not_checkable: tuple[str, ...] = ()
    else:
        declared_not_seen = tuple(
            sorted(n for n in allowed if n in known and n not in observed_regions)
        )
        seen_not_declared = tuple(sorted(n for n in observed_regions if n not in allowed))
        not_checkable = tuple(sorted(n for n in allowed if n not in known))

    copies = relay.copies if relay is not None else 0
    status: ScopeStatus
    if declared is None:
        status = "unknown"
    elif copies == 0:
        status = "no_traffic"
    elif declared_not_seen or seen_not_declared:
        status = "mismatch"
    else:
        status = "ok"

    return RepeaterAudit(
        public_key=public_key,
        status=status,
        source=declared.source if declared is not None else None,
        fetched_at=declared.fetched_at if declared is not None else None,
        truncated=declared.truncated if declared is not None else False,
        declared=tuple(declared_items),
        observed=observed_items,
        copies=copies,
        unknown_copies=relay.unknown_copies if relay is not None else 0,
        last_seen=relay.last_seen if relay is not None and relay.copies else None,
        declared_not_seen=declared_not_seen,
        seen_not_declared=seen_not_declared,
        not_checkable=not_checkable,
    )


_STATUS_ORDER: dict[ScopeStatus, int] = {"mismatch": 0, "ok": 1, "no_traffic": 2, "unknown": 3}


def audit_all(
    declared_lists: Iterable[DeclaredRegions],
    tally: ScopeTally,
    known_regions: Sequence[str],
) -> list[RepeaterAudit]:
    """Every repeater with a declared list, plus every relay heard without one ("unknown").

    Mismatches first, then OK, no traffic, unknown; busiest first within each.
    """
    by_key = {d.public_key.lower(): d for d in declared_lists}
    keys = set(by_key) | set(tally.relays)
    audits = [
        audit_repeater(key, by_key.get(key), tally.relays.get(key), known_regions) for key in keys
    ]
    audits.sort(key=lambda a: (_STATUS_ORDER[a.status], -a.copies, a.public_key))
    return audits
