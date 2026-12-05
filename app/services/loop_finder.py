"""Loop finder: stored packet paths that pass the same relay more than once.

Pure module (no DB, no radio): it takes stored reception rows and the known
nodes and returns what the Mesh Health "Loops" tab and the contact page show.

A flood path lists the relays that forwarded a packet, each as a prefix of its
public key (1, 2 or 3 bytes). When the same id shows up twice in one path,
the packet came back through a relay it had already passed: a routing loop.
A short id can belong to several nodes, so each repeat gets a kind:

- ``loop``: the id is 2 bytes or longer and exactly one known node has it.
- ``probable``: the id is 2 bytes or longer, several known nodes have it, and
  exactly one is left after dropping every located candidate that is farther
  than ``max_hop_km`` from all known neighbours in the path (the hops just
  before and after each place the id appears, when that hop resolves to one
  located node).
- ``possible``: anything else. A 1-byte id, no known node with the id, or more
  than one candidate left.

A packet takes the strongest kind of its repeats. Only paths whose hash size
is at least ``min_hash`` are scanned (the endpoint defaults to 2 bytes).
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from typing import Literal, Protocol

from app.services.advert_links import haversine_km

LoopKind = Literal["loop", "probable", "possible"]
KIND_RANK: dict[LoopKind, int] = {"loop": 3, "probable": 2, "possible": 1}
LOOP_KINDS: tuple[LoopKind, ...] = ("loop", "probable", "possible")

# Defaults agreed for plan 37 phase 1 (decision D2): ids shorter than 2 bytes
# collide too often to say anything, and 80 km is the longest radio hop that
# still counts as a plausible neighbour.
DEFAULT_MIN_HASH = 2
DEFAULT_MAX_HOP_KM = 80.0

# TRACE paths hold SNR bytes, not relay ids.
_SKIPPED_PAYLOAD_TYPES = frozenset({"TRACE"})


@dataclass(frozen=True)
class KnownNode:
    """A node with a full public key; ``lat``/``lon`` None = no usable location."""

    public_key: str
    name: str | None
    lat: float | None
    lon: float | None


class NodeIndex:
    """Known nodes looked up by hop id (a 1, 2 or 3 byte public key prefix)."""

    def __init__(self, nodes: Iterable[tuple[str, str | None, float | None, float | None]]):
        self._by_prefix: dict[str, list[KnownNode]] = {}
        for public_key, name, lat, lon in nodes:
            # (0, 0) is the "never advertised a position" placeholder.
            if lat is None or lon is None or (lat == 0.0 and lon == 0.0):
                lat, lon = None, None
            node = KnownNode(public_key.lower(), name, lat, lon)
            for width in (1, 2, 3):
                self._by_prefix.setdefault(node.public_key[: width * 2], []).append(node)

    def lookup(self, hop: str) -> list[KnownNode]:
        return self._by_prefix.get(hop.lower(), [])


class ReceptionPath(Protocol):
    """The fields of one stored reception (a ``packet_receptions`` row) the finder reads."""

    @property
    def id(self) -> int: ...
    @property
    def raw_packet_id(self) -> int | None: ...
    @property
    def payload_hash(self) -> bytes: ...
    @property
    def observed_at(self) -> int: ...
    @property
    def payload_type(self) -> str: ...
    @property
    def route_type(self) -> str: ...
    @property
    def hash_size(self) -> int: ...
    @property
    def path_hex(self) -> str | None: ...


@dataclass(frozen=True)
class RepeatVerdict:
    """One id seen more than once in a path, and what it most likely is."""

    hop: str
    positions: tuple[int, ...]
    kind: LoopKind
    public_key: str | None
    name: str | None
    candidates: int
    plausible: int


@dataclass
class LoopPacket:
    """A packet with at least one looped copy; path fields are of its strongest copy."""

    payload_hash: bytes
    payload_type: str
    route_type: str
    kind: LoopKind
    first_seen: int
    last_seen: int
    looped_copies: int
    raw_packet_id: int | None
    reception_id: int
    path_hex: str
    hash_size: int
    hop_count: int
    repeats: list[RepeatVerdict]
    node_kinds: dict[str, LoopKind] = field(default_factory=dict)
    """Strongest kind per node this packet's looped copies point at.

    Keyed by full public key for ``loop``/``probable``, by the bare id for ``possible``.
    """


@dataclass
class NodeLoopCount:
    """Looped packets per node. Unresolved ids are their own row (``public_key`` None)."""

    public_key: str | None
    hop: str
    name: str | None
    loop: int = 0
    probable: int = 0
    possible: int = 0
    last_seen: int = 0

    @property
    def total(self) -> int:
        return self.loop + self.probable + self.possible


@dataclass
class LoopReport:
    scanned_copies: int = 0
    scanned_packets: int = 0
    looped_copies: int = 0
    packets: list[LoopPacket] = field(default_factory=list)
    nodes: list[NodeLoopCount] = field(default_factory=list)

    def kind_counts(self) -> dict[LoopKind, int]:
        counts: dict[LoopKind, int] = dict.fromkeys(LOOP_KINDS, 0)
        for packet in self.packets:
            counts[packet.kind] += 1
        return counts


def split_path(path_hex: str | None, hash_size: int) -> list[str]:
    """Hop ids of a stored path; [] when the path is empty or does not split evenly."""
    if not path_hex or hash_size not in (1, 2, 3):
        return []
    step = hash_size * 2
    if len(path_hex) % step:
        return []
    path = path_hex.lower()
    return [path[i : i + step] for i in range(0, len(path), step)]


def find_repeats(hops: Sequence[str]) -> list[tuple[str, tuple[int, ...]]]:
    """Ids that appear more than once, with every position, in order of first appearance."""
    positions: dict[str, list[int]] = {}
    for index, hop in enumerate(hops):
        positions.setdefault(hop, []).append(index)
    return [(hop, tuple(where)) for hop, where in positions.items() if len(where) > 1]


def _anchor(hop: str, index: NodeIndex) -> tuple[float, float] | None:
    """Position of a neighbour hop, when exactly one node has the id and it is located."""
    matches = index.lookup(hop)
    if len(matches) == 1:
        node = matches[0]
        if node.lat is not None and node.lon is not None:
            return node.lat, node.lon
    return None


def _ruled_out(
    candidate: KnownNode,
    anchors_per_position: list[list[tuple[float, float]]],
    max_hop_km: float,
) -> bool:
    """True when, at some place the id appears, the candidate is too far from every anchor."""
    if candidate.lat is None or candidate.lon is None:
        return False
    lat, lon = candidate.lat, candidate.lon
    for anchors in anchors_per_position:
        if anchors and all(
            haversine_km(lat, lon, a_lat, a_lon) > max_hop_km for a_lat, a_lon in anchors
        ):
            return True
    return False


def classify_repeat(
    hops: Sequence[str],
    hop: str,
    positions: Sequence[int],
    hash_size: int,
    index: NodeIndex,
    *,
    max_hop_km: float = DEFAULT_MAX_HOP_KM,
) -> RepeatVerdict:
    """Kind of one repeated id (see the module docstring for the rules)."""
    candidates = index.lookup(hop)
    if hash_size < 2:
        # No distance check for 1-byte ids: every candidate stays plausible.
        return RepeatVerdict(
            hop, tuple(positions), "possible", None, None, len(candidates), len(candidates)
        )
    if len(candidates) == 1:
        node = candidates[0]
        return RepeatVerdict(hop, tuple(positions), "loop", node.public_key, node.name, 1, 1)
    if not candidates:
        return RepeatVerdict(hop, tuple(positions), "possible", None, None, 0, 0)

    anchors_per_position: list[list[tuple[float, float]]] = []
    for pos in positions:
        anchors: list[tuple[float, float]] = []
        for neighbour in (pos - 1, pos + 1):
            if 0 <= neighbour < len(hops) and hops[neighbour] != hop:
                anchor = _anchor(hops[neighbour], index)
                if anchor is not None:
                    anchors.append(anchor)
        anchors_per_position.append(anchors)

    plausible = [c for c in candidates if not _ruled_out(c, anchors_per_position, max_hop_km)]
    if len(plausible) == 1:
        node = plausible[0]
        return RepeatVerdict(
            hop, tuple(positions), "probable", node.public_key, node.name, len(candidates), 1
        )
    return RepeatVerdict(
        hop, tuple(positions), "possible", None, None, len(candidates), len(plausible)
    )


def _strongest(verdicts: Iterable[RepeatVerdict]) -> LoopKind:
    return max((v.kind for v in verdicts), key=lambda kind: KIND_RANK[kind])


def find_loops(
    rows: Iterable[ReceptionPath],
    index: NodeIndex,
    *,
    min_hash: int = DEFAULT_MIN_HASH,
    max_hop_km: float = DEFAULT_MAX_HOP_KM,
) -> LoopReport:
    """Scan stored copies for repeated ids; packets newest first, nodes most loops first.

    Per node, each packet counts once, under the strongest kind it got for that
    node. Resolved repeats (``loop``/``probable``) count for the node's full
    key; ``possible`` repeats count for the bare id, since the node is unknown.
    """
    report = LoopReport()
    packets: dict[bytes, LoopPacket] = {}
    seen_hashes: set[bytes] = set()
    node_rows: dict[str, NodeLoopCount] = {}

    for row in rows:
        if row.hash_size < min_hash or row.payload_type in _SKIPPED_PAYLOAD_TYPES:
            continue
        hops = split_path(row.path_hex, row.hash_size)
        report.scanned_copies += 1
        seen_hashes.add(row.payload_hash)
        repeats = find_repeats(hops)
        if not repeats:
            continue
        verdicts = [
            classify_repeat(hops, hop, where, row.hash_size, index, max_hop_km=max_hop_km)
            for hop, where in repeats
        ]
        kind = _strongest(verdicts)
        report.looped_copies += 1

        packet = packets.get(row.payload_hash)
        if packet is None:
            packet = LoopPacket(
                payload_hash=row.payload_hash,
                payload_type=row.payload_type,
                route_type=row.route_type,
                kind=kind,
                first_seen=row.observed_at,
                last_seen=row.observed_at,
                looped_copies=0,
                raw_packet_id=row.raw_packet_id,
                reception_id=row.id,
                path_hex=(row.path_hex or "").lower(),
                hash_size=row.hash_size,
                hop_count=len(hops),
                repeats=verdicts,
            )
            packets[row.payload_hash] = packet
        elif (KIND_RANK[kind], row.observed_at) > (KIND_RANK[packet.kind], packet.last_seen):
            packet.kind = kind
            packet.reception_id = row.id
            packet.path_hex = (row.path_hex or "").lower()
            packet.hash_size = row.hash_size
            packet.hop_count = len(hops)
            packet.repeats = verdicts
        packet.looped_copies += 1
        packet.first_seen = min(packet.first_seen, row.observed_at)
        packet.last_seen = max(packet.last_seen, row.observed_at)
        if packet.raw_packet_id is None:
            packet.raw_packet_id = row.raw_packet_id

        for verdict in verdicts:
            key = verdict.public_key or verdict.hop
            previous = packet.node_kinds.get(key)
            if previous is None or KIND_RANK[verdict.kind] > KIND_RANK[previous]:
                packet.node_kinds[key] = verdict.kind
            node = node_rows.get(key)
            if node is None:
                node = NodeLoopCount(public_key=verdict.public_key, hop=verdict.hop, name=None)
                node_rows[key] = node
            if verdict.public_key:
                node.name = verdict.name
            if len(verdict.hop) > len(node.hop):
                node.hop = verdict.hop
            node.last_seen = max(node.last_seen, row.observed_at)

    for packet in packets.values():
        for key, kind in packet.node_kinds.items():
            node = node_rows[key]
            setattr(node, kind, getattr(node, kind) + 1)

    report.scanned_packets = len(seen_hashes)
    report.packets = sorted(
        packets.values(), key=lambda p: (p.last_seen, p.reception_id), reverse=True
    )
    report.nodes = sorted(
        node_rows.values(),
        key=lambda n: (n.loop, n.probable, n.possible, n.last_seen),
        reverse=True,
    )
    return report


def kind_for_node(packet: LoopPacket, public_key: str) -> LoopKind | None:
    """Strongest kind this packet has for a node, or None when it does not point at it.

    It points at the node when a repeat resolved to its key, or when a
    ``possible`` id is a prefix of its key (the node is one of the candidates).
    """
    key = public_key.lower()
    kinds: list[LoopKind] = [
        kind
        for node_key, kind in packet.node_kinds.items()
        if node_key == key or (len(node_key) < len(key) and key.startswith(node_key))
    ]
    return max(kinds, key=KIND_RANK.__getitem__) if kinds else None
