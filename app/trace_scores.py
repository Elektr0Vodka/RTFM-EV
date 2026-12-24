"""Trace records: the best completed traces on six boards.

Pure functions over stored traces (``CompletedTraceRepository``), computed on
every read, so changing a rule needs no migration. A hop is one repeater the
trace passed; a leg is one radio link, so a trace with N hops has N + 1 legs.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass, field, replace
from typing import Literal

from app.contact_location import is_placed
from app.services.advert_links import haversine_km

TraceSource = Literal["path", "direct"]
BoardKey = Literal[
    "longest_distance",
    "farthest_node",
    "longest_leg",
    "most_hops",
    "weakest_link",
    "largest_loop",
]
Position = tuple[float, float]

EARTH_RADIUS_KM = 6371.0


@dataclass(frozen=True)
class TraceHop:
    """One hop. ``snr`` is how well this hop heard the one before it."""

    public_key: str | None
    hash: str | None
    name: str | None
    snr: float | None
    lat: float | None = None
    lon: float | None = None


@dataclass(frozen=True)
class CompletedTrace:
    id: int
    completed_at: int
    source: TraceSource
    radio_public_key: str | None
    radio_name: str | None
    radio_lat: float | None
    radio_lon: float | None
    hop_hash_bytes: int
    hops: list[TraceHop]
    home_snr: float | None


@dataclass(frozen=True)
class TraceLeg:
    """One direction of one link. A key is None for a hop known only by its hash."""

    from_key: str | None
    to_key: str | None
    snr: float | None


@dataclass(frozen=True)
class TraceRecord:
    board: BoardKey
    value: float
    trace: CompletedTrace
    leg: int | None = None
    """0-based leg this record is about: leg N ends at hop N, the last one at the radio."""
    hop: int | None = None
    """0-based hop this record is about."""


@dataclass(frozen=True)
class TraceRecords:
    trace_count: int
    unplaced_count: int
    """Traces left out of the distance boards: the radio or a hop has no known position."""
    repeated_link_count: int
    """Traces left out of the walk boards: a link was used twice in the same direction."""
    records: list[TraceRecord] = field(default_factory=list)


def trace_legs(trace: CompletedTrace) -> list[TraceLeg]:
    """Every leg in travel order: radio to first hop, hop to hop, last hop to radio."""
    keys = [trace.radio_public_key, *(hop.public_key for hop in trace.hops), trace.radio_public_key]
    snrs = [*(hop.snr for hop in trace.hops), trace.home_snr]
    return [TraceLeg(from_key=keys[i], to_key=keys[i + 1], snr=snr) for i, snr in enumerate(snrs)]


def place_hops(trace: CompletedTrace, positions: dict[str, Position]) -> CompletedTrace:
    """Put hops where they are known to be now; a hop without a current position keeps its own."""
    hops = []
    for hop in trace.hops:
        now = positions.get(hop.public_key) if hop.public_key else None
        hops.append(replace(hop, lat=now[0], lon=now[1]) if now else hop)
    return replace(trace, hops=hops)


def _node_ids(trace: CompletedTrace) -> list[str]:
    """One id per node, radio first and last. A bare hash that fits one full key is that node."""
    known = {hop.public_key for hop in trace.hops if hop.public_key}
    ids = ["radio"]
    for hop in trace.hops:
        if hop.public_key:
            ids.append(hop.public_key)
            continue
        fits = [key for key in known if hop.hash and key.startswith(hop.hash)]
        ids.append(fits[0] if len(fits) == 1 else f"#{hop.hash}")
    return [*ids, "radio"]


def _points(trace: CompletedTrace) -> list[Position] | None:
    """Every node's position, radio first and last, or None when one is unknown."""
    points: list[Position] = []
    for lat, lon in (
        (trace.radio_lat, trace.radio_lon),
        *((hop.lat, hop.lon) for hop in trace.hops),
        (trace.radio_lat, trace.radio_lon),
    ):
        if lat is None or lon is None or not is_placed(lat, lon):
            return None
        points.append((lat, lon))
    return points


def repeats_a_link(trace: CompletedTrace) -> bool:
    ids = _node_ids(trace)
    links = list(zip(ids, ids[1:], strict=False))
    return len(set(links)) < len(links)


def _area_km2(points: list[Position]) -> float:
    """Area inside a closed ring, on a flat projection around its middle (mesh-sized rings)."""
    lat0, lon0 = points[0]
    scale = math.cos(math.radians(sum(lat for lat, _ in points) / len(points)))
    flat = [
        (
            math.radians((lon - lon0 + 540) % 360 - 180) * scale * EARTH_RADIUS_KM,
            math.radians(lat - lat0) * EARTH_RADIUS_KM,
        )
        for lat, lon in points
    ]
    ring = zip(flat, [*flat[1:], flat[0]], strict=True)
    return abs(sum(x1 * y2 - x2 * y1 for (x1, y1), (x2, y2) in ring)) / 2


def _largest_loop_km2(ids: list[str], points: list[Position]) -> float:
    """The largest loop in the walk: each return to a node closes one and cuts it out.

    An out-and-back stretch closes loops of two nodes, which enclose nothing.
    """
    best = 0.0
    walk: list[tuple[str, Position]] = []
    for node, point in zip(ids, points, strict=True):
        start = next((i for i, (seen, _) in enumerate(walk) if seen == node), None)
        if start is None:
            walk.append((node, point))
            continue
        ring = [p for _, p in walk[start:]]
        if len(ring) >= 3:
            best = max(best, _area_km2(ring))
        del walk[start + 1 :]
    return best


def score_traces(traces: Iterable[CompletedTrace]) -> TraceRecords:
    """The record per board. On a tie the oldest trace keeps it."""
    best: dict[BoardKey, TraceRecord] = {}
    trace_count = unplaced = repeated = 0

    def offer(record: TraceRecord, lowest: bool = False) -> None:
        held = best.get(record.board)
        if held is None or (record.value < held.value if lowest else record.value > held.value):
            best[record.board] = record

    def offer_distance(board: BoardKey, trace: CompletedTrace, km: float, **where: int) -> None:
        # Whole metres, so float noise cannot take a record from an equal older trace.
        if (value := round(km, 3)) > 0:
            offer(TraceRecord(board=board, value=value, trace=trace, **where))

    for trace in sorted(traces, key=lambda t: (t.completed_at, t.id)):
        trace_count += 1
        ids = _node_ids(trace)
        clean_walk = not repeats_a_link(trace)
        if clean_walk:
            offer(TraceRecord(board="most_hops", value=len(trace.hops), trace=trace))
        else:
            repeated += 1

        for index, leg in enumerate(trace_legs(trace)):
            if leg.snr is not None:
                offer(TraceRecord("weakest_link", leg.snr, trace, leg=index), lowest=True)

        points = _points(trace)
        if points is None:
            unplaced += 1
            continue
        for index, point in enumerate(points[1:-1]):
            offer_distance("farthest_node", trace, haversine_km(*points[0], *point), hop=index)
        lengths = [haversine_km(*a, *b) for a, b in zip(points, points[1:], strict=False)]
        for index, km in enumerate(lengths):
            offer_distance("longest_leg", trace, km, leg=index)
        if clean_walk:
            offer_distance("longest_distance", trace, sum(lengths))
            offer_distance("largest_loop", trace, _largest_loop_km2(ids, points))

    return TraceRecords(
        trace_count=trace_count,
        unplaced_count=unplaced,
        repeated_link_count=repeated,
        records=list(best.values()),
    )
