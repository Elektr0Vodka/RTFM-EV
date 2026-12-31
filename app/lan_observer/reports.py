"""Answers worked out from the stored reports themselves, for the views that look
through an observer: who sent adverts, which relay delivered what, and the packets that
went over one link.

Nothing of it is stored, so it goes back as far as the packets do (``packet_days``), not
as far as the counts (``counts.py``) and the nodes and links (``mesh.py``). The newest
reports are read first, in pieces and up to a limit, so a big store does not hold up the
rest of the app. Each answer says from when on it covers everything.

Only what an observer heard counts, never what it sent. How a path is read, and which
packets have one, is in ``mesh.py``.
"""

import asyncio
from collections import OrderedDict
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass, field
from statistics import median

from app.database import db
from app.decoder import verify_advert_signature
from app.lan_observer import counts, mesh
from app.lan_observer.models import (
    LanAdvertCount,
    LanLink,
    LanLinkReport,
    LanRelay,
    LanRelayCopy,
    LanRelayFrequency,
    LanRelayPacket,
)

# Reports used for one answer, stored reports gone through for it, and those in one piece.
MAX_REPORTS = 100_000
MAX_LOOKED_AT = 500_000
CHUNK = 5_000
# Packets of the list "heard over more than one relay", and copies of each.
MAX_PACKETS = 50
MAX_COPIES = 50
# Signature checks that are remembered: an advert does not change.
MAX_CHECKED = 20_000

_checked: OrderedDict[bytes, bool] = OrderedDict()

# The first byte of a frame with an advert in it: header version 0, each of the routes.
_IS_ADVERT = "substr(r.head, 1, 1) IN (x'10', x'11', x'12', x'13')"


@dataclass
class Covered:
    """From when on an answer covers every stored report."""

    start: int
    since: int = 0

    async def begin(self) -> None:
        async with db.readonly() as conn:
            async with conn.execute("SELECT MIN(received_at) FROM lan_receptions") as cursor:
                row = await cursor.fetchone()
        oldest = row[0] if row else None
        self.since = self.start if oldest is None else max(self.start, oldest)


async def _heard(
    observers: list[str],
    *,
    start: int,
    end: int,
    covered: Covered,
    where: str = "",
    params: Sequence = (),
) -> AsyncIterator[list]:
    """What these observers heard in that time, the newest first, a piece at a time."""
    await covered.begin()
    marks = ",".join("?" * len(observers))
    # A piece is so many stored reports, whether they are wanted or not: with a filter that
    # few of them pass, one statement would otherwise go through the whole store.
    # Along the index on received_at, which has the id too: nothing to sort.
    before, read, looked_at = (end, 0), 0, 0
    while True:
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                "SELECT received_at, id FROM lan_receptions "
                "WHERE received_at >= ? AND (received_at, id) < (?, ?) "
                "ORDER BY received_at DESC, id DESC LIMIT 1 OFFSET ?",
                [start, *before, CHUNK - 1],
            ) as cursor:
                last = await cursor.fetchone()
            down_to = (last["received_at"], last["id"]) if last else (start, 0)
            async with conn.execute(
                "SELECT r.id, r.hash, r.public_key, r.direction, r.head, r.snr, r.rssi, "
                f"r.freq_error, r.received_at, p.own_radio, CASE WHEN {_IS_ADVERT} THEN p.payload END AS advert "
                "FROM lan_receptions r JOIN lan_packets p ON p.hash = r.hash "
                f"WHERE r.public_key IN ({marks}) AND r.direction = 'rx' AND r.received_at >= ? "
                "AND (r.received_at, r.id) >= (?, ?) AND (r.received_at, r.id) < (?, ?) "
                f"{where} ORDER BY r.received_at DESC, r.id DESC",
                [*observers, down_to[0], *down_to, *before, *params],
            ) as cursor:
                rows = list(await cursor.fetchall())
        if rows:
            yield rows
        if last is None:
            return
        before, read, looked_at = down_to, read + len(rows), looked_at + CHUNK
        if read >= MAX_REPORTS or looked_at >= MAX_LOOKED_AT:
            covered.since = max(covered.since, down_to[0])
            return


async def _signed(rows: list) -> set[bytes]:
    """The hashes of the adverts among these whose signature is right."""
    adverts = {bytes(row["hash"]): bytes(row["advert"]) for row in rows if row["advert"]}
    known = {number: _checked[number] for number in adverts if number in _checked}
    new = {number: advert for number, advert in adverts.items() if number not in known}
    if new:
        checks = await asyncio.to_thread(
            lambda: {number: verify_advert_signature(advert) for number, advert in new.items()}
        )
        known |= checks
        _checked.update(checks)
        while len(_checked) > MAX_CHECKED:
            _checked.popitem(last=False)
    return {number for number, right in known.items() if right}


# ── adverts ─────────────────────────────────────────────────────────────


@dataclass
class _Advert:
    node: str
    hops: int
    hash_size: int | None
    first: int


async def adverts(
    observers: list[str], *, start: int, end: int, extra: bool
) -> tuple[list[LanAdvertCount], int, int, dict[str, set[str]]]:
    """Adverts per node, each counted once: ``(nodes, covered since, left out, heard by)``.

    ``extra``: only those our own radio does not have. Left out then are those for which
    that is not known, as in the counts. The last part says for every node which observers
    heard an advert of it, counted or not.
    """
    found: dict[bytes, _Advert] = {}
    unknown: set[bytes] = set()
    heard_by: dict[str, set[str]] = {}
    covered = Covered(start)
    where = f"AND {_IS_ADVERT}" + (f" AND r.counted != {counts.WAITING}" if extra else "")
    async for rows in _heard(observers, start=start, end=end, covered=covered, where=where):
        right = await _signed(rows)
        for row in rows:
            packet_hash = bytes(row["hash"])
            if packet_hash not in right:
                continue
            node = bytes(row["advert"])[:32].hex()
            path = mesh.path_of(bytes(row["head"]))
            size = len(path[0]) // 2 if path else None
            heard_by.setdefault(node, set()).add(row["public_key"])
            if extra and row["own_radio"] != counts.NOT_OWN:
                if row["own_radio"] == counts.UNKNOWN:
                    unknown.add(packet_hash)
                continue
            advert = found.get(packet_hash)
            if advert is None:
                advert = found[packet_hash] = _Advert(node, len(path), size, row["received_at"])
            advert.hops = min(advert.hops, len(path))
            advert.hash_size = advert.hash_size or size
            advert.first = min(advert.first, row["received_at"])
    nodes: dict[str, list[_Advert]] = {}
    for advert in found.values():
        nodes.setdefault(advert.node, []).append(advert)
    answer = [
        LanAdvertCount(
            node_key=node,
            observers=sorted(heard_by[node]),
            adverts=len(sent),
            direct=sum(advert.hops == 0 for advert in sent),
            first_seen=min(advert.first for advert in sent),
            last_seen=max(advert.first for advert in sent),
            hops=min(advert.hops for advert in sent),
            hash_size=max((advert.hash_size or 0 for advert in sent), default=0) or None,
        )
        for node, sent in nodes.items()
    ]
    answer.sort(key=lambda node: (-node.adverts, node.node_key))
    return answer, covered.since, len(unknown), heard_by


# ── relays ──────────────────────────────────────────────────────────────


@dataclass
class _Relay:
    receptions: int = 0
    packets: int = 0
    first: int = 0
    only: int = 0
    snr: list[float] = field(default_factory=list)
    rssi: list[int] = field(default_factory=list)
    freq_errors: list[int] = field(default_factory=list)
    last_seen: int = 0


async def relays(
    observers: list[str], *, start: int, end: int
) -> tuple[list[LanRelay], list[LanRelayPacket], int]:
    """Which relay delivered the flood packets each observer heard, and the newest
    packets with more than one report: ``(relays, packets, covered since)``.

    A relay is the last hop of a path; none when the node itself was heard.
    """
    found: dict[tuple[str, str | None], _Relay] = {}
    ways: dict[tuple[str, bytes], list[str | None]] = {}
    reports: dict[bytes, int] = {}
    covered = Covered(start)
    async for rows in _heard(observers, start=start, end=end, covered=covered):
        for row in rows:
            head, observer, packet_hash = bytes(row["head"]), row["public_key"], bytes(row["hash"])
            if not mesh.says_who_was_heard(head):
                continue
            via = _last(head)
            relay = found.setdefault((observer, via), _Relay(last_seen=row["received_at"]))
            relay.receptions += 1
            if row["snr"] is not None:
                relay.snr.append(row["snr"])
            if row["rssi"] is not None:
                relay.rssi.append(row["rssi"])
            if row["freq_error"] is not None:
                relay.freq_errors.append(row["freq_error"])
            ways.setdefault((observer, packet_hash), []).append(via)
            reports[packet_hash] = reports.get(packet_hash, 0) + 1
    answer = await asyncio.to_thread(_relay_rows, found, ways)
    newest = [packet_hash for packet_hash, number in reports.items() if number > 1][:MAX_PACKETS]
    return answer, await _copies(newest, observers, start, end), covered.since


def _relay_rows(
    found: dict[tuple[str, str | None], _Relay],
    ways: dict[tuple[str, bytes], list[str | None]],
) -> list[LanRelay]:
    for (observer, _), vias in ways.items():
        # The newest was read first, so the copy that came first is the last one here.
        found[observer, vias[-1]].first += 1
        for via in set(vias):
            found[observer, via].packets += 1
        if len(set(vias)) == 1:
            found[observer, vias[0]].only += 1
    answer = [
        LanRelay(
            observer=observer,
            relay_id=via,
            receptions=relay.receptions,
            packets=relay.packets,
            first_arrivals=relay.first,
            only_way=relay.only,
            measured=len(relay.snr),
            best_snr=max(relay.snr, default=None),
            avg_snr=sum(relay.snr) / len(relay.snr) if relay.snr else None,
            best_rssi=max(relay.rssi, default=None),
            frequency=_frequency(relay.freq_errors) if via else None,
            last_seen=relay.last_seen,
        )
        for (observer, via), relay in found.items()
    ]
    answer.sort(key=lambda relay: (-relay.receptions, relay.observer, relay.relay_id or ""))
    return answer


def _frequency(errors: list[int]) -> LanRelayFrequency | None:
    if not errors:
        return None
    return LanRelayFrequency(
        measured=len(errors), median=median(errors), low=min(errors), high=max(errors)
    )


def _last(head: bytes) -> str | None:
    path = mesh.path_of(head)
    return path[-1] if path else None


async def _copies(
    hashes: list[bytes], observers: list[str], start: int, end: int
) -> list[LanRelayPacket]:
    if not hashes:
        return []
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT hash, public_key, head, snr, rssi, received_at FROM lan_receptions "
            f"WHERE hash IN ({','.join('?' * len(hashes))}) "
            f"AND public_key IN ({','.join('?' * len(observers))}) AND direction = 'rx' "
            "AND received_at >= ? AND received_at < ? ORDER BY id",
            [*hashes, *observers, start, end],
        ) as cursor:
            rows = await cursor.fetchall()
    copies: dict[bytes, list] = {packet_hash: [] for packet_hash in hashes}
    for row in rows:
        copies[bytes(row["hash"])].append(row)
    return [
        LanRelayPacket(
            hash=packet_hash.hex(),
            payload_type=counts.kind_name(bytes(rows[0]["head"])),
            first_seen=rows[0]["received_at"],
            reports=len(rows),
            copies=[
                LanRelayCopy(
                    observer=row["public_key"],
                    relay_id=_last(bytes(row["head"])),
                    snr=row["snr"],
                    rssi=row["rssi"],
                    received_at=row["received_at"],
                )
                for row in rows[:MAX_COPIES]
            ],
        )
        for packet_hash, rows in copies.items()
        if rows
    ]


# ── one link ────────────────────────────────────────────────────────────


def _starts(key: str) -> list[bytes]:
    return [bytes.fromhex(key)[:size] for size in (1, 2, 3)]


async def link(
    observers: list[str], a: str, b: str, *, since: int, end: int, limit: int
) -> tuple[list[LanLink], list[LanLinkReport], int]:
    """What these observers reported about the link between two nodes, both directions:
    ``(totals, packets, covered since)``, the newest packets first, ``limit`` at most.

    A path has the first bytes of a key only, so some of it can be about another node.
    The ends are given as they were reported; whose they are, the browser decides.
    """
    wanted, params = [], []
    for x, y in zip(_starts(a), _starts(b), strict=True):
        wanted.append("instr(r.head, ?) > 0 OR instr(r.head, ?) > 0")
        params += [x + y, y + x]
        for observer, other in ((a, y), (b, x)):
            wanted.append(f"(r.public_key = ? AND substr(r.head, -{len(other)}) = ?)")
            params += [observer, other]
    from_path = " OR ".join(wanted)
    # First what the report alone can tell: that saves looking up nearly every packet.
    where = (
        f"AND ({from_path} OR {_IS_ADVERT}) "
        f"AND ({from_path} OR ({_IS_ADVERT} AND substr(p.payload, 1, 32) IN (?, ?)))"
    )
    params = [*params, *params, bytes.fromhex(a), bytes.fromhex(b)]

    def between(x: str, y: str) -> bool:
        return (a.startswith(x) and b.startswith(y)) or (b.startswith(x) and a.startswith(y))

    found: list[LanLinkReport] = []
    covered = Covered(since)
    async for rows in _heard(
        observers,
        start=since,
        end=end,
        covered=covered,
        where=where,
        params=params,
    ):
        right = await _signed(rows)
        for row in rows:
            origin = None
            if row["advert"] is not None:
                if bytes(row["hash"]) not in right:
                    continue
                origin = bytes(row["advert"])[:32].hex()
            found += [
                LanLinkReport(
                    observer=row["public_key"],
                    hash=bytes(row["hash"]).hex(),
                    payload_type=counts.kind_name(bytes(row["head"])),
                    kind="heard" if hop.kind == mesh.HEARD else "path",
                    from_id=hop.from_id,
                    to_id=hop.to_id,
                    snr=hop.snr,
                    rssi=hop.rssi,
                    received_at=hop.at,
                )
                for hop in mesh.links_of(row, origin)
                if between(hop.from_id, hop.to_id)
            ]
        if len(found) > limit:
            covered.since = max(covered.since, found[limit - 1].received_at)
            found = found[:limit]
            break
    return await mesh.links_between(observers, a, b, since=since), found, covered.since
