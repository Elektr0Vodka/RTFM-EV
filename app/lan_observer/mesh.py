"""The mesh as LAN observers hear it: nodes from adverts, links from paths.

Filled from the stored packets together with the counts (``counts.py``), and from the
neighbour reports. Per observer, so a view of any choice of observers is a choice of
rows; the browser puts them together, and puts our own radio's nodes next to them.

An advert counts only when its signature is right, as for our own radio. A link ends in
what the path held: the first bytes of a key. Whose those are is not decided here,
because more than one node can have them.

A flood packet collects the relays it went over, so its path is what it travelled, and
the last relay is the one the observer heard. A direct packet carries the way it still
has to go and a trace carries signal levels: neither says who was heard. A report in
direction ``tx`` is a packet the observer sent, never one it heard; only its own advert
is read, for its name and position.
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass, replace

from app.database import db
from app.decoder import ParsedAdvertisement, parse_advertisement, verify_advert_signature
from app.lan_observer.models import LanLink, LanNeighbour, LanNode

ADVERT, TRACE = 4, 9
FLOOD_ROUTES = (0, 1)

PATH, HEARD, NEIGHBOUR = "path", "heard", "neighbour"

# Rows that stay, the ones heard last. Anyone can send adverts with made-up keys.
MAX_NODES = 50_000
MAX_LINKS = 200_000
PRUNE_CHUNK = 1000

# Same as for our own radio (``packet_processor``): how far a clock may be off before its
# time is not believed over a later advert with the right one.
CLOCK_MARGIN = 86400

# What ``read()`` needs of a report, on ``lan_receptions r JOIN lan_packets p``.
REPORT_COLUMNS = (
    "r.public_key, r.direction, r.head, r.snr, r.rssi, r.received_at, r.hash, "
    f"CASE WHEN p.payload_type = {ADVERT} THEN p.payload END AS advert"
)


@dataclass(frozen=True)
class Heard:
    """One advert in one report."""

    name: str | None
    role: int
    lat: float | None
    lon: float | None
    advert_at: int
    hops: int | None  # None: the observer's own advert
    snr: float | None
    rssi: int | None
    at: int


@dataclass(frozen=True)
class Link:
    kind: str
    from_id: str
    to_id: str
    at: int
    snr: float | None = None
    rssi: int | None = None


def path_of(head: bytes) -> list[str]:
    """The hops in the bytes before the payload, which were checked when they came in."""
    start = 6 if head[0] & 0x03 in (0, 3) else 2
    size = (head[start - 1] >> 6) + 1
    return [head[at : at + size].hex() for at in range(start, len(head), size)]


def read_advert(payload: bytes) -> ParsedAdvertisement | None:
    """The advert in this payload, or None when it is not one or its signature is wrong."""
    if not verify_advert_signature(payload):
        return None
    return parse_advertisement(payload, warn=False)


def says_who_was_heard(head: bytes) -> bool:
    """Whether the path in these bytes is the way the packet came."""
    route, kind, version = head[0] & 0x03, head[0] >> 2 & 0x0F, head[0] >> 6
    return not version and route in FLOOD_ROUTES and kind != TRACE


def links_of(row, origin: str | None) -> list[Link]:
    """The links one report proves, in the direction the packet went."""
    head = bytes(row["head"])
    if row["direction"] != "rx" or not says_who_was_heard(head):
        return []
    ends = [*([origin] if origin else []), *path_of(head)]
    if not ends:
        return []
    observer, at = row["public_key"], row["received_at"]
    found = [Link(PATH, a, b, at) for a, b in zip(ends, ends[1:], strict=False) if a != b]
    if ends[-1] != observer:
        found.append(Link(HEARD, ends[-1], observer, at, row["snr"], row["rssi"]))
    return found


async def add_reports(conn, rows: Sequence) -> None:
    """Take these reports (``REPORT_COLUMNS``) in, inside the caller's transaction."""
    adverts: dict[bytes, ParsedAdvertisement | None] = {}
    heard: list[tuple[str, str, Heard]] = []
    links: list[tuple[str, Link]] = []
    for row in rows:
        origin = None
        if row["advert"] is not None and not bytes(row["head"])[0] >> 6:
            packet_hash = bytes(row["hash"])
            if packet_hash not in adverts:
                adverts[packet_hash] = read_advert(bytes(row["advert"]))
            advert = adverts[packet_hash]
            if advert is None:
                continue  # a damaged or forged one: its path proves nothing either
            origin = advert.public_key
            own = origin == row["public_key"]
            if own or row["direction"] == "rx":
                heard.append(
                    (
                        row["public_key"],
                        origin,
                        Heard(
                            name=advert.name,
                            role=advert.device_role,
                            lat=advert.lat,
                            lon=advert.lon,
                            advert_at=advert.timestamp,
                            hops=None if own else len(path_of(bytes(row["head"]))),
                            snr=None if own else row["snr"],
                            rssi=None if own else row["rssi"],
                            at=row["received_at"],
                        ),
                    )
                )
        links += [(row["public_key"], link) for link in links_of(row, origin)]
    await _save_nodes(conn, heard)
    await _save_links(conn, links)


async def _save_nodes(conn, heard: list[tuple[str, str, Heard]]) -> None:
    pairs = list(dict.fromkeys((observer, node) for observer, node, _ in heard))
    stored: dict[tuple[str, str], LanNode] = {}
    for observer, node in pairs:
        async with conn.execute(
            f"{_NODES} WHERE public_key = ? AND node_key = ?", (observer, node)
        ) as cursor:
            row = await cursor.fetchone()
        if row is not None:
            stored[observer, node] = _to_node(row)
    for observer, node, advert in heard:
        stored[observer, node] = merged(stored.get((observer, node)), observer, node, advert)
    await conn.executemany(
        "INSERT OR REPLACE INTO lan_nodes (public_key, node_key, name, role, lat, lon, "
        "advert_at, clock_offset, hops, snr, rssi, first_seen, last_seen, reports) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
            (
                *(n.observer, n.node_key, n.name, n.role, n.lat, n.lon, n.advert_at),
                *(n.clock_offset, n.hops, n.snr, n.rssi, n.first_seen, n.last_seen, n.reports),
            )
            for n in stored.values()
        ],
    )


def merged(before: LanNode | None, observer: str, node: str, advert: Heard) -> LanNode:
    """What is known of a node after one more report of an advert of it.

    A newer advert, by its own time, replaces what the last one said. Of the copies of one
    advert the one over the fewest hops says how far the node is, and the first one what
    its clock said. An older one is a late copy, a replay, or from stored history that is
    read later: it only counts, and does not make the node heard more recently.
    """
    if before is None or _is_newer(advert, before):
        return LanNode(
            observer=observer,
            node_key=node,
            name=advert.name,
            role=advert.role,
            lat=advert.lat,
            lon=advert.lon,
            advert_at=advert.advert_at,
            clock_offset=advert.advert_at - advert.at,
            hops=advert.hops,
            snr=advert.snr,
            rssi=advert.rssi,
            first_seen=min(before.first_seen, advert.at) if before else advert.at,
            last_seen=max(before.last_seen, advert.at) if before else advert.at,
            reports=before.reports + 1 if before else 1,
        )
    changes: dict = {
        "reports": before.reports + 1,
        "first_seen": min(before.first_seen, advert.at),
    }
    if advert.advert_at == before.advert_at:
        changes["last_seen"] = max(before.last_seen, advert.at)
        changes["clock_offset"] = max(before.clock_offset, advert.advert_at - advert.at)
        if advert.hops is not None and before.hops is not None and advert.hops < before.hops:
            changes |= {"hops": advert.hops, "snr": advert.snr, "rssi": advert.rssi}
    return before.model_copy(update=changes)


def _is_newer(advert: Heard, before: LanNode) -> bool:
    if advert.advert_at > before.advert_at:
        return True
    # The clock of the node was far ahead and is right again. Without this its adverts
    # would be left out until that time comes. A replay carries a time long past.
    return (
        advert.at >= before.last_seen
        and before.clock_offset > CLOCK_MARGIN
        and abs(advert.advert_at - advert.at) <= CLOCK_MARGIN
    )


async def _save_links(conn, links: Iterable[tuple[str, Link]]) -> None:
    together: dict[tuple[str, str, str, str], tuple[Link, int, int]] = {}
    for observer, link in links:
        key = (observer, link.kind, link.from_id, link.to_id)
        if key in together:
            last, first, reports = together[key]
            newest, other = (link, last) if link.at >= last.at else (last, link)
            if newest.snr is None:
                newest = replace(newest, snr=other.snr, rssi=other.rssi)
            together[key] = (newest, min(first, link.at), reports + 1)
        else:
            together[key] = (link, link.at, 1)
    await conn.executemany(
        "INSERT INTO lan_links (public_key, kind, from_id, to_id, snr, rssi, first_seen, "
        "last_seen, reports) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
        "ON CONFLICT DO UPDATE SET reports = reports + excluded.reports, "
        "first_seen = min(first_seen, excluded.first_seen), "
        "snr = CASE WHEN snr IS NULL OR (excluded.snr IS NOT NULL "
        "AND excluded.last_seen >= last_seen) THEN excluded.snr ELSE snr END, "
        "rssi = CASE WHEN snr IS NULL OR (excluded.snr IS NOT NULL "
        "AND excluded.last_seen >= last_seen) THEN excluded.rssi ELSE rssi END, "
        "last_seen = max(last_seen, excluded.last_seen)",
        [
            (*key, link.snr, link.rssi, first, link.at, reports)
            for key, (link, first, reports) in together.items()
        ],
    )


async def save_neighbours(observer: str, neighbours: list[LanNeighbour], *, now: int) -> None:
    """The newest neighbour report of an observer; it takes the place of the one before.

    A neighbour whose age the observer does not know counts from the report.
    """
    rows = [
        (observer, n.pubkey, observer, n.snr, seen, seen)
        for n in neighbours
        if n.pubkey != observer
        for seen in (now - (n.heard_secs_ago or 0),)
    ]
    async with db.tx() as conn:
        await conn.execute(
            "DELETE FROM lan_links WHERE public_key = ? AND kind = 'neighbour'", (observer,)
        )
        await conn.executemany(
            "INSERT OR REPLACE INTO lan_links (public_key, kind, from_id, to_id, snr, first_seen, "
            "last_seen, reports) VALUES (?, 'neighbour', ?, ?, ?, ?, ?, 1)",
            rows,
        )
        await conn.execute(
            "UPDATE lan_observers SET last_seen = ? WHERE public_key = ?", (now, observer)
        )


# ── reading ─────────────────────────────────────────────────────────────

_NODES = (
    "SELECT public_key, node_key, name, role, lat, lon, advert_at, clock_offset, hops, snr, "
    "rssi, first_seen, last_seen, reports FROM lan_nodes"
)


def _to_node(row) -> LanNode:
    fields = dict(row)
    return LanNode(observer=fields.pop("public_key"), **fields)


async def nodes(observers: list[str], *, since: int, limit: int) -> list[LanNode]:
    """Nodes these observers heard since then, the last heard first; a row per observer."""
    marks = ",".join("?" * len(observers))
    async with db.readonly() as conn:
        async with conn.execute(
            f"{_NODES} WHERE public_key IN ({marks}) AND last_seen >= ? "
            "ORDER BY last_seen DESC, node_key LIMIT ?",
            [*observers, since, limit],
        ) as cursor:
            return [_to_node(row) for row in await cursor.fetchall()]


async def links(
    observers: list[str], *, since: int, limit: int, node: str | None = None
) -> list[LanLink]:
    """Links in what these observers reported since then, the most reported first.

    ``node``: only those with an end that can be this key, whole or its first bytes.
    """
    marks = ",".join("?" * len(observers))
    ends = _ends(node) if node else []
    only = "AND (from_id IN (?, ?, ?, ?) OR to_id IN (?, ?, ?, ?)) " if node else ""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT public_key AS observer, kind, from_id, to_id, snr, rssi, first_seen, "
            f"last_seen, reports FROM lan_links WHERE public_key IN ({marks}) AND last_seen >= ? "
            f"{only}ORDER BY reports DESC, last_seen DESC, from_id, to_id LIMIT ?",
            [*observers, since, *ends, *ends, limit],
        ) as cursor:
            return [LanLink(**dict(row)) for row in await cursor.fetchall()]


def _ends(key: str) -> list[str]:
    """How a link can name this key: whole, or its first bytes."""
    return [key, *(key[:size] for size in (2, 4, 6))]


async def links_between(observers: list[str], a: str, b: str, *, since: int) -> list[LanLink]:
    """The links that can be between these two, the most reported first."""
    marks = ",".join("?" * len(observers))
    x, y = _ends(a), _ends(b)
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT public_key AS observer, kind, from_id, to_id, snr, rssi, first_seen, "
            f"last_seen, reports FROM lan_links WHERE public_key IN ({marks}) AND last_seen >= ? "
            "AND ((from_id IN (?, ?, ?, ?) AND to_id IN (?, ?, ?, ?)) "
            "OR (from_id IN (?, ?, ?, ?) AND to_id IN (?, ?, ?, ?))) "
            "ORDER BY reports DESC, last_seen DESC, from_id, to_id",
            [*observers, since, *x, *y, *y, *x],
        ) as cursor:
            return [LanLink(**dict(row)) for row in await cursor.fetchall()]


# ── removal ─────────────────────────────────────────────────────────────


# Written out per table: which tables this package touches has to be readable from the source.
_COUNT_NODES = (
    "SELECT COUNT(*), (SELECT COUNT(*) FROM lan_nodes WHERE last_seen < ?) FROM lan_nodes"
)
_COUNT_LINKS = (
    "SELECT COUNT(*), (SELECT COUNT(*) FROM lan_links WHERE last_seen < ?) FROM lan_links"
)
_OLDEST_NODES = (
    "DELETE FROM lan_nodes WHERE (public_key, node_key) IN "
    "(SELECT public_key, node_key FROM lan_nodes ORDER BY last_seen LIMIT ?)"
)
_OLDEST_LINKS = (
    "DELETE FROM lan_links WHERE (public_key, kind, from_id, to_id) IN "
    "(SELECT public_key, kind, from_id, to_id FROM lan_links ORDER BY last_seen LIMIT ?)"
)


async def prune(before: int) -> None:
    """Remove what was last heard before then, and the oldest above the limits.

    A piece at a time, so others can write in between. The limits hold after each run and
    not at every insert: how much can come in between two runs is bounded by the rate limit
    of the observers, and a page never gets more than its own limit.
    """
    for count, delete, limit in (
        (_COUNT_NODES, _OLDEST_NODES, MAX_NODES),
        (_COUNT_LINKS, _OLDEST_LINKS, MAX_LINKS),
    ):
        async with db.readonly() as conn:
            async with conn.execute(count, (before,)) as cursor:
                row = await cursor.fetchone()
        rows, old = tuple(row) if row else (0, 0)
        # The oldest first, so what is too old goes before what is only too much.
        left = max(old, rows - limit)
        while left > 0:
            async with db.tx() as conn:
                await conn.execute(delete, (min(left, PRUNE_CHUNK),))
            left -= PRUNE_CHUNK


async def forget_observer(public_key: str) -> None:
    async with db.tx() as conn:
        await conn.execute("DELETE FROM lan_nodes WHERE public_key = ?", (public_key,))
        await conn.execute("DELETE FROM lan_links WHERE public_key = ?", (public_key,))
