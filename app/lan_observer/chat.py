"""Channel messages in what LAN observers heard, opened with the user's own channel keys.

Read from the stored packets, in the order they came in. Per channel it is remembered how
far that got (``lan_channels``), so a channel that is added later, packets from while
viewpoints were off, and new packets are all the same work, and a restart goes on where it
stopped. Per observer a row, like the nodes and links of ``mesh.py``.

Only packets for a channel the user has are opened. Direct messages are not, whoever they
are for: nothing here has a key for them.

What is stored is only ever read by the API of LAN observers. It makes no notification,
no unread count and no contact, and Spam Guard, the bot lists and the channel finder do not
see it: none of them can read these tables.
"""

import asyncio
import hashlib
import logging
from collections.abc import Awaitable, Callable, Iterable
from dataclasses import dataclass

from app.database import db
from app.decoder import decrypt_group_text
from app.lan_observer.models import LanMessage, LanMessageReport
from app.smaz import decode_message_body

logger = logging.getLogger(__name__)

GROUP_TEXT = 5
FLOOD_ROUTES = (0, 1)
# ``lan_packets.own_radio`` of a packet our own radio has (``counts.OWN``).
OWN = 1

# Rows that stay, the ones that came in last.
MAX_MESSAGES = 50_000
PRUNE_CHUNK = 1000
# Reports looked at in one go, and how far through the stored ones at most.
CHUNK = 500
SPAN = 10_000

# How our own chat has a message: ``(channel key, "Name: text", time of the sender)``.
ChatText = tuple[str, str, int]
# Which of these our own chat has.
OwnTexts = Callable[[list[ChatText]], Awaitable[set[ChatText]]]


@dataclass(frozen=True)
class _Found:
    packet_hash: bytes
    public_key: str
    channel_key: str
    sender: str | None
    text: str
    sent_at: int
    received_at: int
    hops: int | None
    snr: float | None
    rssi: int | None
    own_radio: bool

    @property
    def in_chat(self) -> ChatText:
        return _in_chat(self.channel_key, self.sender, self.text, self.sent_at)


def _in_chat(channel_key: str, sender: str | None, text: str, sent_at: int) -> ChatText:
    return channel_key, f"{sender}: {text}" if sender else text, sent_at


def _hops(head: bytes) -> int | None:
    """Relays a flood packet came over; what a direct one says is the way still to go."""
    route = head[0] & 0x03
    return head[5 if route == 0 else 1] & 0x3F if route in FLOOD_ROUTES else None


def _open(rows: list, channels: Iterable[str]) -> list[_Found]:
    """The messages in these reports that are for one of these channels."""
    # A packet starts with the first byte of the hash of its channel's key.
    keys: dict[int, list[tuple[str, bytes]]] = {}
    for channel in channels:
        key = bytes.fromhex(channel)
        keys.setdefault(hashlib.sha256(key).digest()[0], []).append((channel, key))
    found = []
    for row in rows:
        payload, head = bytes(row["payload"]), bytes(row["head"])
        if head[0] >> 6:  # a version the firmware drops
            continue
        for channel, key in keys.get(payload[0], ()) if payload else ():
            try:
                message = decrypt_group_text(payload, key)
                text = decode_message_body(message.message)[0] if message else ""
            except Exception as e:
                # One packet must not stop the rest. Only the type: the text could hold
                # a piece of the message.
                logger.warning("LAN observers: could not open a message (%s)", type(e).__name__)
                continue
            if message is None:
                continue
            found.append(
                _Found(
                    packet_hash=bytes(row["hash"]),
                    public_key=row["public_key"],
                    channel_key=channel,
                    sender=message.sender,
                    text=text,
                    sent_at=message.timestamp,
                    received_at=row["received_at"],
                    hops=_hops(head),
                    snr=row["snr"],
                    rssi=row["rssi"],
                    own_radio=row["own_radio"] == OWN,
                )
            )
            break
    return found


async def _progress(channels: set[str]) -> tuple[dict[str, int], int]:
    """How far each channel was read, and the last stored report."""
    await forget_other_channels(channels)
    async with db.readonly() as conn:
        async with conn.execute("SELECT channel_key, read_to FROM lan_channels") as cursor:
            read = {row["channel_key"]: row["read_to"] for row in await cursor.fetchall()}
        async with conn.execute("SELECT MAX(id) FROM lan_receptions") as cursor:
            row = await cursor.fetchone()
    return {channel: read.get(channel, 0) for channel in channels}, (row[0] if row else 0) or 0


async def forget_other_channels(channels: set[str]) -> None:
    """Forget the channels the user no longer has, with their messages."""
    async with db.readonly() as conn:
        async with conn.execute("SELECT channel_key FROM lan_channels") as cursor:
            known = {row["channel_key"] for row in await cursor.fetchall()}
    for gone in known - channels:
        await _forget_channel(gone)


async def _forget_channel(channel: str) -> None:
    """A piece at a time, so others can write in between. The channel itself goes last, and
    counts as not read from the first piece on: if this stops halfway, the rest goes the next
    time, or is read again when the user has the channel back."""
    while True:
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE lan_channels SET read_to = 0 WHERE channel_key = ?", (channel,)
            ):
                pass
            async with conn.execute(
                "DELETE FROM lan_messages WHERE (hash, public_key) IN "
                "(SELECT hash, public_key FROM lan_messages WHERE channel_key = ? LIMIT ?)",
                (channel, PRUNE_CHUNK),
            ) as cursor:
                last = cursor.rowcount < PRUNE_CHUNK
            if last:
                async with conn.execute(
                    "DELETE FROM lan_channels WHERE channel_key = ?", (channel,)
                ):
                    pass
        if last:
            return


async def read_some(channels: set[str], own_texts: OwnTexts) -> bool:
    """Read one piece of the stored reports for the channels that are the furthest behind.

    Returns whether there is more to read. A packet our own radio has is marked as such;
    so is a message our own chat has although the packet is not there: one the user sent.
    """
    progress, last = await _progress(channels)
    behind = min(progress.values(), default=last)
    if behind >= last:
        return False
    now = {channel for channel, read_to in progress.items() if read_to == behind}
    others = [read_to for read_to in progress.values() if read_to > behind]
    until = min([last, behind + SPAN, *others])
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT r.id, r.hash, r.public_key, r.head, r.snr, r.rssi, r.received_at, "
            "p.payload, p.own_radio "
            "FROM lan_receptions r JOIN lan_packets p ON p.hash = r.hash "
            "WHERE r.id > ? AND r.id <= ? AND r.direction = 'rx' AND p.payload_type = ? "
            "ORDER BY r.id LIMIT ?",
            (behind, until, GROUP_TEXT, CHUNK),
        ) as cursor:
            rows = list(await cursor.fetchall())
    if len(rows) == CHUNK:
        until = rows[-1]["id"]
    found = await asyncio.to_thread(_open, rows, now)
    in_chat = await own_texts(list({one.in_chat for one in found if not one.own_radio}))
    own = {one.packet_hash for one in found if one.own_radio or one.in_chat in in_chat}
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT OR IGNORE INTO lan_messages (hash, public_key, channel_key, sender, text, "
            "sent_at, received_at, hops, snr, rssi) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (
                    one.packet_hash,
                    one.public_key,
                    one.channel_key,
                    one.sender,
                    one.text,
                    one.sent_at,
                    one.received_at,
                    one.hops,
                    one.snr,
                    one.rssi,
                )
                for one in found
            ],
        )
        await _mark_own(conn, own)
        await conn.executemany(
            "INSERT OR REPLACE INTO lan_channels (channel_key, read_to) VALUES (?, ?)",
            [(channel, until) for channel in now],
        )
        # Reports may have been removed since they were read above.
        await reports_removed(conn)
    return until < last or any(read_to < last for read_to in others)


# ── what our own radio has ──────────────────────────────────────────────


async def _mark_own(conn, hashes: Iterable[bytes]) -> None:
    await conn.executemany(
        "UPDATE lan_messages SET own_radio = 1 WHERE hash = ?",
        [(packet_hash,) for packet_hash in hashes],
    )


async def mark_own(hashes: set[bytes]) -> None:
    """Our own radio has these packets after all."""
    if hashes:
        async with db.tx() as conn:
            await _mark_own(conn, hashes)


async def recheck(since: int, own_texts: OwnTexts) -> None:
    """Ask again whether our own chat has the messages that came in since then."""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT DISTINCT hash, channel_key, sender, text, sent_at FROM lan_messages "
            "WHERE received_at >= ? AND own_radio = 0",
            (since,),
        ) as cursor:
            waiting = {
                bytes(row["hash"]): _in_chat(
                    row["channel_key"], row["sender"], row["text"], row["sent_at"]
                )
                for row in await cursor.fetchall()
            }
    own = await own_texts(list(set(waiting.values()))) if waiting else set()
    await mark_own({packet_hash for packet_hash, text in waiting.items() if text in own})


# ── reading ─────────────────────────────────────────────────────────────


async def messages(
    observers: list[str],
    *,
    channels: set[str],
    extra: bool,
    channel: str | None,
    query: str | None,
    before: tuple[int, bytes] | None,
    limit: int,
) -> list[LanMessage]:
    """Messages at least one of these observers heard, the newest first.

    ``channels``: those the user has now; the messages of one they removed can still be
    there. ``extra``: only those our own radio does not have. ``before``: older than this one,
    by its time and hash.
    """
    asked = channels if channel is None else channels & {channel}
    if not asked:
        return []
    where = [
        f"public_key IN ({','.join('?' * len(observers))})",
        f"channel_key IN ({','.join('?' * len(asked))})",
    ]
    params: list = [*observers, *sorted(asked)]
    if extra:
        where.append("own_radio = 0")
    if query:
        # Case is ignored for A to Z only, as in the search through our own messages.
        where.append("(instr(lower(text), lower(?)) > 0 OR instr(lower(sender), lower(?)) > 0)")
        params += [query, query]
    older = ""
    if before is not None:
        older = "HAVING (MIN(received_at), hash) < (?, ?) "
        params += before
    # Words are looked for in every message: on the reader for long reads.
    async with db.heavy_readonly() if query else db.readonly() as conn:
        async with conn.execute(
            "SELECT hash, MIN(received_at) AS at FROM lan_messages "
            f"WHERE {' AND '.join(where)} GROUP BY hash {older}"
            "ORDER BY at DESC, hash DESC LIMIT ?",
            [*params, limit],
        ) as cursor:
            order = [bytes(row["hash"]) for row in await cursor.fetchall()]
        if not order:
            return []
        async with conn.execute(
            "SELECT * FROM lan_messages "
            f"WHERE hash IN ({','.join('?' * len(order))}) "
            f"AND public_key IN ({','.join('?' * len(observers))}) "
            "ORDER BY received_at, public_key",
            [*order, *observers],
        ) as cursor:
            rows = await cursor.fetchall()
    reports: dict[bytes, list] = {packet_hash: [] for packet_hash in order}
    for row in rows:
        reports[bytes(row["hash"])].append(row)
    return [_to_message(packet_hash, heard) for packet_hash, heard in reports.items() if heard]


def _to_message(packet_hash: bytes, heard: list) -> LanMessage:
    first = heard[0]
    return LanMessage(
        hash=packet_hash.hex(),
        channel_key=first["channel_key"],
        sender=first["sender"],
        text=first["text"],
        sent_at=first["sent_at"],
        received_at=first["received_at"],
        own_radio=bool(first["own_radio"]),
        reports=[
            LanMessageReport(
                observer=row["public_key"],
                received_at=row["received_at"],
                hops=row["hops"],
                snr=row["snr"],
                rssi=row["rssi"],
            )
            for row in heard
        ],
    )


# ── removal ─────────────────────────────────────────────────────────────


async def prune(before: int) -> None:
    """Remove what came in before then, and the oldest above ``MAX_MESSAGES``, a piece at a
    time so others can write in between."""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT (SELECT COUNT(*) FROM lan_messages), "
            "(SELECT COUNT(*) FROM lan_messages WHERE received_at < ?)",
            (before,),
        ) as cursor:
            row = await cursor.fetchone()
    rows, old = tuple(row) if row else (0, 0)
    left = max(old, rows - MAX_MESSAGES)
    while left > 0:
        async with db.tx() as conn:
            await conn.execute(
                "DELETE FROM lan_messages WHERE (hash, public_key) IN "
                "(SELECT hash, public_key FROM lan_messages ORDER BY received_at LIMIT ?)",
                (min(left, PRUNE_CHUNK),),
            )
        left -= PRUNE_CHUNK


async def forget_observer(public_key: str) -> None:
    while True:
        async with db.tx() as conn:
            cursor = await conn.execute(
                "DELETE FROM lan_messages WHERE (hash, public_key) IN "
                "(SELECT hash, public_key FROM lan_messages WHERE public_key = ? LIMIT ?)",
                (public_key, PRUNE_CHUNK),
            )
            if cursor.rowcount < PRUNE_CHUNK:
                return


async def reports_removed(conn) -> None:
    """Stored reports are gone, and their numbers can be given out again: what comes in
    under them was not read. Inside the caller's transaction."""
    await conn.execute(
        "UPDATE lan_channels SET read_to = "
        "MIN(read_to, COALESCE((SELECT MAX(id) FROM lan_receptions), 0))"
    )
