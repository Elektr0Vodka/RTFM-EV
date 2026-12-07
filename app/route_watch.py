"""Route watch (plan 46): pure matcher and judgement for user-defined routes.

A route is an ordered list of two or more relays (full public keys or hex
prefixes). A packet matches when the route's nodes appear in its stored path
as an in-order subsequence: other hops may sit between them, the first and
last route node may be at most ``max_hop_span`` hops apart, and the whole path
may be at most ``max_path_length`` hops long (None: no cap). With
``reversible`` the reverse order counts too. Copies of one packet (same
payload hash) count once.

Passive: every input is a path our radio already heard and stored
(``packet_receptions``). Nothing here, nor in ``app/services/route_watch.py``,
transmits.

Judgement over the window (the last ``window_hours``):

- ``healthy``: at least ``threshold`` distinct packets matched;
- ``no_coverage``: fewer, and at least one route node was not seen as a hop in
  any stored path in the window (our one radio cannot see that part of the
  route; the node may also be down);
- ``unhealthy``: fewer, while every route node was seen as a hop.

Quality: ``clear`` (at least ``clear_threshold``), ``marginal`` (at least
``threshold``), ``failing`` (unhealthy) or ``unknown`` (no coverage).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Literal

HOUR = 3600
DAY = 86400

DEFAULT_MATCH_WIDTH = 2
DEFAULT_WINDOW_HOURS = 6
MAX_WINDOW_HOURS = 24
DEFAULT_THRESHOLD = 5
DEFAULT_CLEAR_THRESHOLD = 15
DEFAULT_MAX_HOP_SPAN = 8
MAX_ROUTE_NODES = 16

# A route that turns bad again within this time of its previous alert is
# stored without push or Buddy (same cooldown as Node watch).
RE_ALERT_COOLDOWN = 6 * HOUR
# Day strip rows older than this are deleted.
DAY_ROWS_KEEP_DAYS = 90
# Recent matches returned per route.
RECENT_MATCHES = 20

RouteState = Literal["healthy", "unhealthy", "no_coverage"]
RouteQuality = Literal["clear", "marginal", "failing", "unknown"]

# Worse is higher: a day keeps the worst state and quality judged in it.
STATE_RANK: dict[str, int] = {"healthy": 0, "no_coverage": 1, "unhealthy": 2}
QUALITY_RANK: dict[str, int] = {"clear": 0, "marginal": 1, "unknown": 2, "failing": 3}
BAD_STATES = frozenset({"unhealthy", "no_coverage"})

_HEX = re.compile(r"[0-9a-f]+")


def normalize_node(text: str) -> str | None:
    """Lowercase hex of whole bytes, 1 to 32 bytes; None when it is not that."""
    value = text.strip().lower()
    if not value or len(value) % 2 or len(value) > 64 or not _HEX.fullmatch(value):
        return None
    return value


def split_hops(path_hex: str | None, hash_size: int, hop_count: int) -> list[str]:
    """The path's hops, origin side first (``hash_size`` bytes each)."""
    if not path_hex or hash_size <= 0 or hop_count <= 0:
        return []
    width = hash_size * 2
    value = path_hex.lower()
    if len(value) < width * hop_count:
        return []
    return [value[i * width : (i + 1) * width] for i in range(hop_count)]


def hop_matches(hop: str, node: str) -> bool:
    """A hop hash and a route node agree on the bytes both have."""
    n = min(len(hop), len(node))
    return n > 0 and hop[:n] == node[:n]


@dataclass(frozen=True)
class PathMatch:
    """Where the route sits in a path: first and last route node, and the order."""

    start: int
    end: int
    reversed: bool

    @property
    def span(self) -> int:
        return self.end - self.start


def _forward(hops: Sequence[str], nodes: Sequence[str], max_hop_span: int) -> PathMatch | None:
    """Tightest in-order subsequence match (smallest span), or None.

    For each place the first node occurs, the earliest later occurrence of each
    following node gives the earliest possible end, so the smallest span over
    all starts is the best match.
    """
    best: tuple[int, int] | None = None
    for start, hop in enumerate(hops):
        if not hop_matches(hop, nodes[0]):
            continue
        pos = start
        for node in nodes[1:]:
            pos += 1
            while pos < len(hops) and not hop_matches(hops[pos], node):
                pos += 1
            if pos >= len(hops):
                break
        else:
            if pos - start <= max_hop_span and (best is None or pos - start < best[1] - best[0]):
                best = (start, pos)
            continue
        break  # a later start cannot finish either
    if best is None:
        return None
    return PathMatch(best[0], best[1], False)


def match_path(
    hops: Sequence[str],
    nodes: Sequence[str],
    *,
    max_hop_span: int,
    max_path_length: int | None,
    reversible: bool,
) -> PathMatch | None:
    """The route in this path (in order, or reversed when allowed), or None."""
    if len(nodes) < 2 or len(hops) < len(nodes):
        return None
    if max_path_length is not None and len(hops) > max_path_length:
        return None
    found = _forward(hops, nodes, max_hop_span)
    if found is not None or not reversible:
        return found
    back = _forward(hops, list(reversed(nodes)), max_hop_span)
    return PathMatch(back.start, back.end, True) if back is not None else None


@dataclass(frozen=True)
class RouteSpec:
    """A route's nodes and knobs (what the matcher and the judgement read)."""

    nodes: tuple[str, ...]
    match_width: int = DEFAULT_MATCH_WIDTH
    window_hours: int = DEFAULT_WINDOW_HOURS
    threshold: int = DEFAULT_THRESHOLD
    clear_threshold: int = DEFAULT_CLEAR_THRESHOLD
    max_hop_span: int = DEFAULT_MAX_HOP_SPAN
    max_path_length: int | None = None
    reversible: bool = True


@dataclass(frozen=True)
class Reception:
    """One stored copy of a flood-routed packet with its path."""

    observed_at: int
    payload_hash: str
    hash_size: int
    hops: tuple[str, ...]
    raw_packet_id: int | None = None
    payload_type: str | None = None
    snr: float | None = None
    rssi: int | None = None


@dataclass
class MatchedPacket:
    """One packet (all its copies) that followed the route."""

    payload_hash: str
    first_seen: int
    last_seen: int
    copies: int
    raw_packet_id: int | None
    payload_type: str | None
    hops: tuple[str, ...]
    hash_size: int
    start: int
    end: int
    reversed: bool
    best_snr: float | None


@dataclass
class RouteResult:
    matched: int
    nodes_heard: list[bool]
    state: RouteState
    quality: RouteQuality
    receptions_in_window: int
    packets: list[MatchedPacket] = field(default_factory=list)
    """Matching packets in the window, newest first."""


def judge(
    matched: int, nodes_heard: Sequence[bool], threshold: int, clear_threshold: int
) -> tuple[RouteState, RouteQuality]:
    if matched >= threshold:
        return "healthy", "clear" if matched >= clear_threshold else "marginal"
    if not nodes_heard or not all(nodes_heard):
        return "no_coverage", "unknown"
    return "unhealthy", "failing"


def usable(reception: Reception, spec: RouteSpec) -> bool:
    """Paths with hashes narrower than the route's match width are ignored."""
    return reception.hash_size >= spec.match_width and bool(reception.hops)


def evaluate(spec: RouteSpec, receptions: Iterable[Reception], *, now: int) -> RouteResult:
    """Judge one route over its window from stored receptions (any order)."""
    window_start = now - spec.window_hours * HOUR
    heard = [False] * len(spec.nodes)
    packets: dict[str, MatchedPacket] = {}
    in_window = 0
    for rec in receptions:
        if rec.observed_at < window_start or rec.observed_at > now or not usable(rec, spec):
            continue
        in_window += 1
        for i, node in enumerate(spec.nodes):
            if not heard[i] and any(hop_matches(hop, node) for hop in rec.hops):
                heard[i] = True
        found = match_path(
            rec.hops,
            spec.nodes,
            max_hop_span=spec.max_hop_span,
            max_path_length=spec.max_path_length,
            reversible=spec.reversible,
        )
        if found is None:
            continue
        packet = packets.get(rec.payload_hash)
        if packet is None:
            packets[rec.payload_hash] = MatchedPacket(
                payload_hash=rec.payload_hash,
                first_seen=rec.observed_at,
                last_seen=rec.observed_at,
                copies=1,
                raw_packet_id=rec.raw_packet_id,
                payload_type=rec.payload_type,
                hops=rec.hops,
                hash_size=rec.hash_size,
                start=found.start,
                end=found.end,
                reversed=found.reversed,
                best_snr=rec.snr,
            )
            continue
        packet.copies += 1
        if rec.observed_at < packet.first_seen:
            # Show the first copy heard: it carries the shortest path so far.
            packet.first_seen = rec.observed_at
            packet.hops = rec.hops
            packet.hash_size = rec.hash_size
            packet.start, packet.end, packet.reversed = found.start, found.end, found.reversed
            if rec.raw_packet_id is not None:
                packet.raw_packet_id = rec.raw_packet_id
        packet.last_seen = max(packet.last_seen, rec.observed_at)
        if rec.snr is not None and (packet.best_snr is None or rec.snr > packet.best_snr):
            packet.best_snr = rec.snr
    state, quality = judge(len(packets), heard, spec.threshold, spec.clear_threshold)
    ordered = sorted(packets.values(), key=lambda p: p.first_seen, reverse=True)
    return RouteResult(
        matched=len(packets),
        nodes_heard=heard,
        state=state,
        quality=quality,
        receptions_in_window=in_window,
        packets=ordered,
    )


def utc_day(ts: int) -> str:
    return datetime.fromtimestamp(ts, UTC).strftime("%Y-%m-%d")


def day_start(ts: int) -> int:
    return ts - ts % DAY


def matched_per_day(
    spec: RouteSpec, receptions: Iterable[Reception], *, since: int, now: int
) -> dict[str, int]:
    """Distinct matching packets per UTC day from ``since`` (a packet counts on its first day)."""
    first: dict[str, int] = {}
    for rec in receptions:
        if rec.observed_at < since or rec.observed_at > now or not usable(rec, spec):
            continue
        seen = first.get(rec.payload_hash)
        if seen is not None and seen <= rec.observed_at:
            continue
        if (
            match_path(
                rec.hops,
                spec.nodes,
                max_hop_span=spec.max_hop_span,
                max_path_length=spec.max_path_length,
                reversible=spec.reversible,
            )
            is not None
        ):
            first[rec.payload_hash] = rec.observed_at
    out: dict[str, int] = {}
    for ts in first.values():
        day = utc_day(ts)
        out[day] = out.get(day, 0) + 1
    return out


def worse_state(a: str | None, b: str | None) -> str | None:
    if a is None:
        return b
    if b is None:
        return a
    return a if STATE_RANK.get(a, 0) >= STATE_RANK.get(b, 0) else b


def worse_quality(a: str | None, b: str | None) -> str | None:
    if a is None:
        return b
    if b is None:
        return a
    return a if QUALITY_RANK.get(a, 0) >= QUALITY_RANK.get(b, 0) else b
