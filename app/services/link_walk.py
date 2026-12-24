"""Observed links of one node, merged from evidence the app already stores.

Each source below is one async function that returns ``Evidence`` rows for the
node; ``merge_evidence`` joins them per peer. A new kind of evidence is one more
function in ``SOURCES``, its name in ``LinkEvidenceKind`` and, when it carries
SNR, a place in ``SNR_ORDER``. Nothing here transmits or writes.
"""

from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass, replace

from app.models import (
    LinkEvidenceKind,
    LinkWalk,
    LinkWalkEvidence,
    LinkWalkLink,
    LinkWalkNode,
)
from app.repository.completed_traces import CompletedTraceRepository
from app.repository.link_walk import LinkWalkRepository, StoredRoute
from app.repository.reach_calibration import ReachCalibrationRepository
from app.services.advert_links import haversine_km
from app.services.link_edges import current_self_node, known_node_context
from app.services.traffic_links import KnownNode, pick_hop, resolve_chain, split_hops
from app.trace_scores import CompletedTrace, TraceHop, trace_legs

# Which evidence gives a link its SNR: our own measurement, then the levels a
# trace over the link brought back, then a level in a repeater's neighbour table.
# The kinds that are not listed carry no SNR.
SNR_ORDER: tuple[LinkEvidenceKind, ...] = ("signal", "trace", "neighbours")


@dataclass(frozen=True)
class Evidence:
    """What one source knows about the link between the node and ``peer``."""

    peer: str
    kind: LinkEvidenceKind
    count: int
    last_seen: int | None
    snr: float | None = None
    peer_is_prefix: bool = False


async def _measured(node: str, since: int) -> list[Evidence]:
    """Levels our radio measured, and neighbour tables fetched from repeaters."""
    out: list[Evidence] = []
    for r in await ReachCalibrationRepository.measured_links(node, since):
        if r["source"] is not None:
            count = max(r["snr_samples"], r["rssi_samples"])
            out.append(Evidence(r["peer"], "signal", count, r["signal_last_seen"], r["snr_mean"]))
        if r["neighbour_snr_samples"]:
            out.append(
                Evidence(
                    r["peer"],
                    "neighbours",
                    r["neighbour_snr_samples"],
                    r["neighbour_last_heard"],
                    r["neighbour_snr_mean"],
                    r["peer_is_prefix"],
                )
            )
    return out


async def _relayed(node: str, since: int) -> list[Evidence]:
    """Neighbouring hops in the paths of received packets and adverts."""
    rows = await LinkWalkRepository.relayed(node, since)
    return [Evidence(r["peer"], "relay", r["n"], r["last"]) for r in rows]


def route_evidence(
    node: str,
    routes: Iterable[StoredRoute],
    me: KnownNode,
    index: dict[str, list[KnownNode]],
    confirmed: dict[str, str],
) -> list[Evidence]:
    """The links of ``node`` inside stored contact routes. Pure."""
    found: dict[str, tuple[int, int | None]] = {}
    for route in routes:
        if route.public_key == me.pubkey:
            continue
        origin = next(
            (n for n in index.get(route.public_key[:6], []) if n.pubkey == route.public_key),
            KnownNode(route.public_key, None, None),
        )
        hops = split_hops(route.path_hex, route.hop_width)
        if len(hops) != route.path_len:
            continue
        # resolve_chain reads a chain towards us; a route runs away from us.
        chain = resolve_chain(hops[::-1], route.hop_width, origin, me, index, confirmed)
        for edge in chain:
            if node not in (edge.a_pubkey, edge.b_pubkey):
                continue
            peer = edge.b_pubkey if edge.a_pubkey == node else edge.a_pubkey
            count, last = found.get(peer, (0, None))
            seen = [ts for ts in (last, route.updated_at) if ts is not None]
            found[peer] = (count + 1, max(seen) if seen else None)
    return [Evidence(peer, "route", n, last) for peer, (n, last) in found.items()]


async def _routed(node: str, since: int) -> list[Evidence]:
    """Consecutive hops of the routes held for contacts."""
    me = current_self_node()
    if me is None:
        return []
    routes = await LinkWalkRepository.stored_routes(since)
    return route_evidence(node, routes, me, *await known_node_context())


def resolve_trace_hops(
    trace: CompletedTrace,
    index: dict[str, list[KnownNode]],
    confirmed: dict[str, str],
) -> CompletedTrace:
    """Fill in the key of hops stored only as a hash, by the rules of ``pick_hop``.

    Each one is judged next to a neighbour that is already known: from our radio
    backwards first, then forwards. A hop that stays ambiguous keeps no key. Pure.
    """

    def node_of(hop: TraceHop) -> KnownNode | None:
        if not hop.public_key:
            return None
        near = index.get(hop.public_key[:6], [])
        known = next((n for n in near if n.pubkey == hop.public_key), None)
        return known or KnownNode(hop.public_key, hop.lat, hop.lon)

    radio = (
        KnownNode(trace.radio_public_key, trace.radio_lat, trace.radio_lon)
        if trace.radio_public_key
        else None
    )
    nodes = [node_of(hop) for hop in trace.hops]
    for order in (range(len(nodes) - 1, -1, -1), range(len(nodes))):
        neighbour = radio
        for i in order:
            hop_hash = (trace.hops[i].hash or "").lower()
            if nodes[i] is None and neighbour is not None and hop_hash:
                # The index holds prefixes up to 3 bytes; a trace hash can be longer.
                fits = [n for n in index.get(hop_hash[:6], []) if n.pubkey.startswith(hop_hash)]
                hit = pick_hop(hop_hash, neighbour, {hop_hash: fits}, confirmed)
                nodes[i] = hit[0] if hit else None
            neighbour = nodes[i]
    hops = [
        replace(hop, public_key=node.pubkey) if node else hop
        for hop, node in zip(trace.hops, nodes, strict=True)
    ]
    return replace(trace, hops=hops)


def trace_evidence(
    node: str,
    traces: Iterable[CompletedTrace],
    index: dict[str, list[KnownNode]],
    confirmed: dict[str, str],
) -> list[Evidence]:
    """The links of ``node`` that completed traces went over, both directions. Pure.

    ``count`` is the number of traces, not of legs: a trace out and back over one
    link uses it twice. The SNR is the mean of every leg that reported one.
    """
    counts: dict[str, int] = {}
    last: dict[str, int] = {}
    snrs: dict[str, list[float]] = {}
    for trace in traces:
        peers = set()
        for leg in trace_legs(resolve_trace_hops(trace, index, confirmed)):
            if leg.from_key is None or leg.to_key is None or leg.from_key == leg.to_key:
                continue
            if node not in (leg.from_key, leg.to_key):
                continue
            peer = leg.to_key if leg.from_key == node else leg.from_key
            peers.add(peer)
            if leg.snr is not None:
                snrs.setdefault(peer, []).append(leg.snr)
        for peer in peers:
            counts[peer] = counts.get(peer, 0) + 1
            last[peer] = max(last.get(peer, 0), trace.completed_at)
    return [
        Evidence(
            peer,
            "trace",
            n,
            last[peer],
            sum(snrs[peer]) / len(snrs[peer]) if peer in snrs else None,
        )
        for peer, n in counts.items()
    ]


async def _traced(node: str, since: int) -> list[Evidence]:
    """Legs of the traces that came home. Reads stored ones, never sends one."""
    traces = await CompletedTraceRepository.list_since(since)
    if not traces:
        return []
    return trace_evidence(node, traces, *await known_node_context())


SOURCES: tuple[Callable[[str, int], Awaitable[list[Evidence]]], ...] = (
    _measured,
    _traced,
    _relayed,
    _routed,
)


def merge_evidence(node: str, rows: Iterable[Evidence]) -> dict[str, list[Evidence]]:
    """Evidence per peer; a node is never its own peer. Pure."""
    by_peer: dict[str, list[Evidence]] = {}
    for row in rows:
        if row.peer and row.peer != node:
            by_peer.setdefault(row.peer, []).append(row)
    return by_peer


def best_snr(rows: list[Evidence]) -> float | None:
    for kind in SNR_ORDER:
        for row in rows:
            if row.kind == kind and row.snr is not None:
                return row.snr
    return None


def _distance(a: LinkWalkNode, b: LinkWalkNode) -> float | None:
    if a.lat is None or a.lon is None or b.lat is None or b.lon is None:
        return None
    return haversine_km(a.lat, a.lon, b.lat, b.lon)


async def links_of(node: str, days: int, since: int) -> LinkWalk:
    """The observed links of ``node`` (lowercase 64 hex), strongest first."""
    rows = [row for source in SOURCES for row in await source(node, since)]
    by_peer = merge_evidence(node, rows)
    prefixes = {row.peer for row in rows if row.peer_is_prefix}

    known = await LinkWalkRepository.endpoints([node, *(p for p in by_peer if p not in prefixes)])
    me = current_self_node()

    def endpoint(pubkey: str) -> LinkWalkNode:
        info = {"kind": "unknown", **known.get(pubkey, {})}
        if me is not None and pubkey == me.pubkey:
            info["kind"] = "self"
            if me.lat is not None and me.lon is not None:
                info.update(lat=me.lat, lon=me.lon)
        return LinkWalkNode(pubkey=pubkey, is_prefix=pubkey in prefixes, **info)

    centre = endpoint(node)
    links: list[LinkWalkLink] = []
    for peer, evidence in by_peer.items():
        other = endpoint(peer)
        seen = [e.last_seen for e in evidence if e.last_seen]
        links.append(
            LinkWalkLink(
                peer=other,
                snr=best_snr(evidence),
                distance_km=_distance(centre, other),
                last_seen=max(seen) if seen else None,
                evidence=[
                    LinkWalkEvidence(
                        kind=e.kind, count=e.count, snr=e.snr, last_seen=e.last_seen or None
                    )
                    for e in evidence
                ],
            )
        )
    links.sort(
        key=lambda x: (
            x.snr is None,
            -(x.snr or 0.0),
            -sum(e.count for e in x.evidence),
            x.peer.pubkey,
        )
    )
    return LinkWalk(node=centre, days=days, since=since, links=links)
