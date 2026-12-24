"""Observed links of one node, merged from evidence the app already stores.

Each source below is one async function that returns ``Evidence`` rows for the
node; ``merge_evidence`` joins them per peer. A new kind of evidence is one more
function in ``SOURCES``, its name in ``LinkEvidenceKind`` and, when it carries
SNR, a place in ``SNR_ORDER``. Nothing here transmits or writes.
"""

from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass

from app.models import (
    LinkEvidenceKind,
    LinkWalk,
    LinkWalkEvidence,
    LinkWalkLink,
    LinkWalkNode,
)
from app.repository.link_walk import LinkWalkRepository, StoredRoute
from app.repository.reach_calibration import ReachCalibrationRepository
from app.services.advert_links import haversine_km
from app.services.link_edges import current_self_node, known_node_context
from app.services.traffic_links import KnownNode, resolve_chain, split_hops

# Which evidence gives a link its SNR: our own measurement before a level
# another repeater reported. The kinds that are not listed carry no SNR.
SNR_ORDER: tuple[LinkEvidenceKind, ...] = ("signal", "neighbours")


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


SOURCES: tuple[Callable[[str, int], Awaitable[list[Evidence]]], ...] = (
    _measured,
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
