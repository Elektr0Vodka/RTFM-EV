"""Hourly counts of what LAN observers heard, for the views that look through one.

A packet is counted in the hour it was first reported, once per *set* of observers
that heard it (``lan_packets.heard_by``). When another observer reports it, or our
own radio turns out to have it, it moves to another row: one off the old, one on
the new. So any choice of observers adds up without counting a packet twice, and
the packets our own radio lacks can be told apart. ``lan_receptions.counted`` says
which reports are in, so counting can stop, start and be repeated at any time. The nodes
and links of a report (``mesh.py``) are stored in the same transaction as its counts.

A report in direction ``tx`` is a packet the observer sent itself: marked as
counted, and in no count.

The caller says what our own radio has; nothing here can look that up. When our own
packets of that time are no longer all stored, "no" may be wrong: such a packet is
``UNKNOWN``, and a merged view leaves it out instead of counting it twice.
"""

from collections import Counter
from collections.abc import Collection

from app.database import db
from app.lan_observer import mesh
from app.lan_observer.models import LanTrafficCell

HOUR = 3600
# Rows of ``lan_hourly_packets`` that stay, the newest hours first: about 40 bytes each.
MAX_ROWS = 200_000
# Our own radio may store a packet after an observer reported it: how long after the
# report it is still asked for.
LATE_SECONDS = 15 * 60
# ``own_radio`` of a packet: as last asked, our own radio lacks it, has it, or it is not
# known, because some of our own packets of that time were deleted before the question.
NOT_OWN, OWN, UNKNOWN = 0, 1, 2
# ``lan_receptions.counted``: not yet, in the counts alone (before ``mesh.py`` existed), or
# in the counts and in the nodes and links.
WAITING, COUNTED, DONE = 0, 1, 2
# Packets changed per transaction when an observer goes.
CHUNK = 500

# The kind of a packet: its payload type, or this for a header version the firmware
# drops, which our own packets have as a kind of its own.
OTHER_VERSION = 16
# As ``GET /packets/type-traffic`` names them; tests hold them against the decoder and
# the packet processor. Types in between are "Unknown": telling FUOTA and MeshCoreNG
# packets apart, as is done for our own, would mean reading them.
KINDS = {
    0: "REQUEST",
    1: "RESPONSE",
    2: "TEXT_MESSAGE",
    3: "ACK",
    4: "ADVERT",
    5: "GROUP_TEXT",
    6: "GROUP_DATA",
    7: "ANON_REQUEST",
    8: "PATH",
    9: "TRACE",
    10: "MULTIPART",
    11: "CONTROL",
    15: "RAW_CUSTOM",
    OTHER_VERSION: "OTHER_VERSION",
}
ROUTES = {0: "TransportFlood", 1: "Flood", 2: "Direct", 3: "TransportDirect"}

_RECEPTION = (
    f"SELECT r.id, r.counted, {mesh.REPORT_COLUMNS} "
    "FROM lan_receptions r JOIN lan_packets p ON p.hash = r.hash "
)


def token(public_key: str) -> str:
    """How an observer is written in ``heard_by``: a fixed length, ended by a comma."""
    return f"{public_key[:16]},"


def _kind_route_size(head: bytes) -> tuple[int, int, int]:
    """From the bytes before the payload, which were checked when they came in."""
    header = head[0]
    route = header & 0x03
    path_byte = head[5 if route in (0, 3) else 1]
    kind = OTHER_VERSION if header >> 6 else header >> 2 & 0x0F
    return kind, route, (path_byte >> 6) + 1


def kind_name(head: bytes) -> str:
    """The kind of the packet these bytes start, as ``cells()`` names it."""
    return KINDS.get(_kind_route_size(head)[0], "Unknown")


async def count_receptions(
    conn, receptions: list, own: set[bytes], unknown: Collection[bytes] = ()
) -> None:
    """Count these reports and take their nodes and links in, inside the caller's
    transaction. One that is in the counts already is only read for its nodes and links.

    ``own``: which of their packets our own radio has. ``unknown``: for which of the
    others that cannot be told.
    """
    await mesh.add_reports(conn, receptions)
    await conn.executemany(
        f"UPDATE lan_receptions SET counted = {DONE} WHERE id = ?",
        [(row["id"],) for row in receptions],
    )
    receptions = [row for row in receptions if row["counted"] == WAITING]
    if not receptions:
        return
    reports: Counter[tuple[str, int]] = Counter()
    heard: dict[bytes, set[str]] = {}
    heads: dict[bytes, bytes] = {}
    for row in receptions:
        packet_hash = bytes(row["hash"])
        tokens = heard.setdefault(packet_hash, set())
        if row["direction"] == "rx":
            reports[row["public_key"], row["received_at"] // HOUR * HOUR] += 1
            tokens.add(token(row["public_key"]))
            heads.setdefault(packet_hash, bytes(row["head"]))
    await _move_packets(conn, heard, heads, own, unknown)
    await conn.executemany(
        "INSERT INTO lan_hourly_receptions (public_key, hour, receptions) VALUES (?, ?, ?) "
        "ON CONFLICT DO UPDATE SET receptions = receptions + excluded.receptions",
        [(key, hour, number) for (key, hour), number in reports.items()],
    )


def _own_state(before: int, own: bool, unknown: bool) -> int:
    if own or before == OWN:
        return OWN
    return UNKNOWN if unknown or before == UNKNOWN else NOT_OWN


async def _move_packets(
    conn,
    heard: dict[bytes, set[str]],
    heads: dict[bytes, bytes],
    own: set[bytes],
    unknown: Collection[bytes],
) -> None:
    """Add observers and the own-radio mark to these packets, and move their counts."""
    marks = ",".join("?" * len(heard))
    async with conn.execute(
        "SELECT hash, first_seen, own_radio, heard_by, counted_kind, counted_route, "
        f"counted_hash_size FROM lan_packets WHERE hash IN ({marks})",
        list(heard),
    ) as cursor:
        packets = await cursor.fetchall()
    change: Counter[tuple] = Counter()
    updates = []
    for row in packets:
        packet_hash = bytes(row["hash"])
        before, was_own = row["heard_by"], row["own_radio"]
        tokens = {f"{part}," for part in before.split(",") if part} | heard[packet_hash]
        after = "".join(sorted(tokens))
        is_own = _own_state(was_own, packet_hash in own, packet_hash in unknown)
        if (before, was_own) == (after, is_own):
            continue
        what = (row["counted_kind"], row["counted_route"], row["counted_hash_size"])
        if what[0] is None and packet_hash in heads:
            what = _kind_route_size(heads[packet_hash])
        hour = row["first_seen"] // HOUR * HOUR
        if before:
            change[hour, before, was_own, *what] -= 1
        if after:
            change[hour, after, is_own, *what] += 1
        updates.append((after, is_own, *what, packet_hash))
    await conn.executemany(
        "UPDATE lan_packets SET heard_by = ?, own_radio = ?, counted_kind = ?, "
        "counted_route = ?, counted_hash_size = ? WHERE hash = ?",
        updates,
    )
    await conn.executemany(
        "INSERT INTO lan_hourly_packets "
        "(hour, heard_by, own_radio, kind, route, hash_size, packets) "
        "VALUES (?, ?, ?, ?, ?, ?, ?) "
        "ON CONFLICT DO UPDATE SET packets = packets + excluded.packets",
        [(*where, number) for where, number in change.items() if number],
    )
    # Also a row that was pruned meanwhile and came back as less than nothing.
    await conn.executemany(
        "DELETE FROM lan_hourly_packets WHERE hour = ? AND heard_by = ? AND own_radio = ? "
        "AND kind = ? AND route = ? AND hash_size = ? AND packets <= 0",
        [where for where, number in change.items() if number < 0],
    )


async def count_new(conn, after_id: int, own: set[bytes]) -> None:
    """Count what this transaction stored."""
    async with conn.execute(f"{_RECEPTION} WHERE r.id > ? ORDER BY r.id", (after_id,)) as cursor:
        await count_receptions(conn, list(await cursor.fetchall()), own)


# ── the packets that were stored before ─────────────────────────────────


async def unfinished(after_id: int, limit: int) -> list[tuple[int, bytes, int, bool]]:
    """Stored reports that are not in everything yet, oldest first: ``(id, hash, time,
    counted)``, the last one for those that only miss the nodes and links."""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT id, hash, received_at, counted FROM lan_receptions "
            "WHERE id > ? AND counted < ? ORDER BY id LIMIT ?",
            (after_id, DONE, limit),
        ) as cursor:
            return [
                (row["id"], bytes(row["hash"]), row["received_at"], row["counted"] == COUNTED)
                for row in await cursor.fetchall()
            ]


async def count_stored(ids: list[int], own: set[bytes], unknown: Collection[bytes]) -> None:
    marks = ",".join("?" * len(ids))
    async with db.tx() as conn:
        async with conn.execute(
            f"{_RECEPTION} WHERE r.id IN ({marks}) AND r.counted < {DONE} ORDER BY r.id", ids
        ) as cursor:
            await count_receptions(conn, list(await cursor.fetchall()), own, unknown)


# ── what our own radio has ──────────────────────────────────────────────


async def not_own_since(since: int) -> list[tuple[bytes, int]]:
    """Counted packets our own radio did not have so far, that were reported since then:
    ``(hash, last report)``, oldest first."""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT r.hash, MAX(r.received_at) AS last FROM lan_receptions r "
            "JOIN lan_packets p ON p.hash = r.hash "
            "WHERE r.received_at >= ? AND p.own_radio = ? AND p.heard_by != '' "
            "GROUP BY r.hash ORDER BY last",
            (since, NOT_OWN),
        ) as cursor:
            return [(bytes(row["hash"]), row["last"]) for row in await cursor.fetchall()]


async def rechecked_at() -> int:
    """When it was last asked what our own radio has. Kept over a restart: asking again for
    an answer that was settled could make it ``UNKNOWN``, once packets of ours are deleted."""
    async with db.readonly() as conn:
        async with conn.execute("SELECT rechecked_at FROM lan_observer_settings") as cursor:
            row = await cursor.fetchone()
    return row["rechecked_at"] if row else 0


async def set_rechecked_at(at: int) -> None:
    async with db.tx() as conn:
        await conn.execute("UPDATE lan_observer_settings SET rechecked_at = ?", (at,))


async def mark(own: set[bytes], unknown: set[bytes]) -> None:
    """Our own radio has these after all, or it can no longer be told for them."""
    async with db.tx() as conn:
        heard: dict[bytes, set[str]] = {packet_hash: set() for packet_hash in own | unknown}
        await _move_packets(conn, heard, {}, own, unknown)


# ── reading ─────────────────────────────────────────────────────────────


async def cells(
    observers: list[str], *, start: int, end: int, bucket_seconds: int, extra: bool
) -> list[LanTrafficCell]:
    """Packets that at least one of these observers heard, per bucket and kind.

    ``extra``: only those our own radio does not have.
    """
    heard = " OR ".join("instr(heard_by, ?) > 0" for _ in observers)
    not_own = f" AND own_radio = {NOT_OWN}" if extra else ""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT (hour - ?) / ? AS bucket, kind, route, hash_size, "
            "SUM(packets) AS packets FROM lan_hourly_packets "
            f"WHERE hour >= ? AND hour < ? AND ({heard}){not_own} "
            "GROUP BY bucket, kind, route, hash_size "
            "ORDER BY bucket, kind, route, hash_size",
            [start, bucket_seconds, start, end, *(token(key) for key in observers)],
        ) as cursor:
            rows = await cursor.fetchall()
    return [
        LanTrafficCell(
            bucket=row["bucket"],
            payload_type=KINDS.get(row["kind"], "Unknown"),
            route_type=ROUTES[row["route"]],
            hash_size=row["hash_size"],
            packets=row["packets"],
        )
        for row in rows
    ]


async def unknown(observers: list[str], *, start: int, end: int) -> tuple[int, int | None]:
    """How many packets ``extra`` leaves out as ``UNKNOWN``, and the end of their last hour."""
    heard = " OR ".join("instr(heard_by, ?) > 0" for _ in observers)
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT COALESCE(SUM(packets), 0) AS packets, MAX(hour) AS last "
            f"FROM lan_hourly_packets WHERE hour >= ? AND hour < ? AND ({heard}) "
            "AND own_radio = ?",
            [start, end, *(token(key) for key in observers), UNKNOWN],
        ) as cursor:
            row = await cursor.fetchone()
    if row is None or row["last"] is None:
        return 0, None
    return row["packets"], row["last"] + HOUR


async def counted_from(observers: list[str]) -> int | None:
    """The first hour that is counted for any of these observers."""
    marks = ",".join("?" * len(observers))
    async with db.readonly() as conn:
        async with conn.execute(
            f"SELECT MIN(hour) AS hour FROM lan_hourly_receptions WHERE public_key IN ({marks})",
            observers,
        ) as cursor:
            row = await cursor.fetchone()
    return row["hour"] if row else None


async def receptions(observers: list[str], *, start: int, end: int) -> dict[str, int]:
    """Reports of heard packets per observer."""
    marks = ",".join("?" * len(observers))
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT public_key, SUM(receptions) AS receptions FROM lan_hourly_receptions "
            f"WHERE public_key IN ({marks}) AND hour >= ? AND hour < ? GROUP BY public_key",
            [*observers, start, end],
        ) as cursor:
            found = {row["public_key"]: row["receptions"] for row in await cursor.fetchall()}
    return {key: found.get(key, 0) for key in observers}


# ── removal ─────────────────────────────────────────────────────────────


async def prune(before: int) -> None:
    """Remove hours before the hour of this time, and the oldest ones above ``MAX_ROWS``."""
    before = before // HOUR * HOUR
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT hour, COUNT(*) AS rows FROM lan_hourly_packets GROUP BY hour ORDER BY hour"
        ) as cursor:
            hours = [(row["hour"], row["rows"]) for row in await cursor.fetchall()]
    excess = sum(rows for _, rows in hours) - MAX_ROWS
    for hour, rows in hours:
        if excess <= 0:
            break
        excess -= rows
        before = max(before, hour + 1)
    async with db.tx() as conn:
        await conn.execute("DELETE FROM lan_hourly_packets WHERE hour < ?", (before,))
        await conn.execute("DELETE FROM lan_hourly_receptions WHERE hour < ?", (before,))


async def forget_observer(public_key: str) -> None:
    """Take an observer out of every count; packets others heard stay counted for them."""
    gone = token(public_key)
    after = 0
    while True:
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT rowid AS number FROM lan_packets "
                "WHERE rowid > ? AND instr(heard_by, ?) > 0 ORDER BY rowid LIMIT ?",
                (after, gone, CHUNK),
            ) as cursor:
                numbers = [row["number"] for row in await cursor.fetchall()]
            await conn.executemany(
                "UPDATE lan_packets SET heard_by = replace(heard_by, ?, '') WHERE rowid = ?",
                [(gone, number) for number in numbers],
            )
        if len(numbers) < CHUNK:
            break
        after = numbers[-1]
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO lan_hourly_packets "
            "(hour, heard_by, own_radio, kind, route, hash_size, packets) "
            "SELECT hour, replace(heard_by, ?, ''), own_radio, kind, route, hash_size, "
            "packets FROM lan_hourly_packets WHERE instr(heard_by, ?) > 0 AND heard_by != ? "
            "ON CONFLICT DO UPDATE SET packets = packets + excluded.packets",
            (gone, gone, gone),
        )
        await conn.execute(
            "DELETE FROM lan_hourly_packets WHERE instr(heard_by, ?) > 0",
            (gone,),
        )
        await conn.execute(
            "DELETE FROM lan_hourly_receptions WHERE public_key = ?",
            (public_key,),
        )
