"""The LAN observer reader: one connection, one handler per message.

``handle()`` is the only way in for LAN data. It runs inside
``handling_lan_data()`` and is where a ``LanDataRefused`` ends. The task that
keeps the connection is started outside that block and is never marked itself.

Packets are checked one by one but stored in batches by a second task, also not
marked: it enters the block for each batch. So does the task that counts the packets
that were stored before viewpoints were turned on (``counts.py``).
"""

import asyncio
import logging
import re
import time
from collections import Counter, OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any

from app.background_tasks import run_in_background
from app.lan_observer import chat, counts, filters, mesh, messages, reports
from app.lan_observer.broker import CountingQueue, SubscribeOnlyClient
from app.lan_observer.messages import Rejected
from app.lan_observer.models import (
    LanAdvertHeard,
    LanAdverts,
    LanFilterRate,
    LanLinkHistory,
    LanLinks,
    LanMessages,
    LanNodes,
    LanObserver,
    LanObserverLink,
    LanObserverOverview,
    LanObserverSettingsUpdate,
    LanPacket,
    LanPacketPage,
    LanRelays,
    LanStatusSample,
    LanTraffic,
    LanUnlistedNode,
)
from app.lan_observer.repository import LanObserverRepository, PendingPacket, StoredSettings
from app.outbound_guard import LanDataRefused, handling_lan_data, refusals
from app.path_utils import packet_identity_digest
from app.websocket import ws_manager

logger = logging.getLogger(__name__)

EVENT = "lan_observer"
PACKETS_EVENT = "lan_packets"

MAX_OBSERVERS = 50
MAX_UNLISTED = 20

# Messages per observer: a burst, then a steady rate. Status and settings together
# are about two a minute at the shortest useful intervals.
RATE_BURST = 20
RATE_PER_SECOND = 0.2
# Packets apart from that: what a busy narrow channel carries, and a burst for an
# observer that catches up after its broker was away.
PACKET_RATE_BURST = 200
PACKET_RATE_PER_SECOND = 10

# Packets are written together: this long after the first, or at this many. One
# transaction never takes more, so our own packets never wait long for the lock.
WRITE_SECONDS = 2.0
WRITE_ROWS = 200
# Packets that may wait for the writer; more are dropped and counted.
MAX_PENDING = 2000
# Rows in one event to the browser; it loads the list again when there were more.
MAX_EVENT_ROWS = 100
# Most reports of one packet that are returned.
MAX_REPORTS = 200

# Most nodes in one answer, the last heard first, and links, the most reported first.
MAX_NODES = 5_000
MAX_LINKS = 5_000
# Packets of one link in one answer, the newest first.
MAX_LINK_PACKETS = 2_000

# Old rows go this often while packets come in, and when nothing does.
PRUNE_SECONDS = 60.0
IDLE_PRUNE_SECONDS = 3600.0

# How long the key of our own radio is remembered; a packet needs it every time.
OWN_KEYS_SECONDS = 10

_CHANNEL_KEY = re.compile(r"[0-9A-F]{32}")

BACKOFF_MIN = 5
BACKOFF_MAX = 300

# Counting what was stored before, and asking again after a start, can be thousands of
# batches: after each one it rests this many times as long as the batch took.
REST_FACTOR = 4
REST_MIN_SECONDS = 0.02

ACCEPTED = "accepted"

OwnKeys = Callable[[], Awaitable[set[str]]]
# Which of these packet hashes our own radio has.
OwnPackets = Callable[[list[bytes]], Awaitable[set[bytes]]]
# In which of these hours our own radio received more packets than are still stored.
OwnGaps = Callable[[list[int]], Awaitable[set[int]]]
# The keys of the user's channels, as uppercase hex.
OwnChannels = Callable[[], Awaitable[set[str]]]


class ObserverRefused(ValueError):
    """This change to the list is not possible; ``code`` says why."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class _RateLimit:
    def __init__(self, burst: float, per_second: float) -> None:
        self._burst, self._per_second = burst, per_second
        self._tokens = burst
        self._filled_at: float | None = None

    def take(self, now: float) -> bool:
        if self._filled_at is not None:
            waited = max(0.0, now - self._filled_at)
            self._tokens = min(self._burst, self._tokens + waited * self._per_second)
        self._filled_at = now
        if self._tokens < 1:
            return False
        self._tokens -= 1
        return True


@dataclass
class _Tally:
    """What happened to one observer's messages since the start, and its rate limits."""

    accepted: int = 0
    packets: int = 0
    rejected: Counter[str] = field(default_factory=Counter)
    reports_rate: _RateLimit = field(
        default_factory=lambda: _RateLimit(RATE_BURST, RATE_PER_SECOND)
    )
    # Apart, so that too many of these do not cost a status.
    filter_rate: _RateLimit = field(default_factory=lambda: _RateLimit(RATE_BURST, RATE_PER_SECOND))
    packets_rate: _RateLimit = field(
        default_factory=lambda: _RateLimit(PACKET_RATE_BURST, PACKET_RATE_PER_SECOND)
    )


def _loop_has_no_mqtt() -> bool:
    """Windows' default event loop lacks what the MQTT library needs."""
    return type(asyncio.get_running_loop()).__name__ == "ProactorEventLoop"


async def _no_own_keys() -> set[str]:
    return set()


async def _no_own_packets(hashes: list[bytes]) -> set[bytes]:
    return set()


async def _no_own_gaps(hours: list[int]) -> set[int]:
    return set()


async def _no_own_channels() -> set[str]:
    return set()


async def _no_own_texts(texts: list[chat.ChatText]) -> set[chat.ChatText]:
    return set()


class LanObserverService:
    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._own_keys: OwnKeys = _no_own_keys
        self._own_packets: OwnPackets = _no_own_packets
        self._own_gaps: OwnGaps = _no_own_gaps
        self._own_channels: OwnChannels = _no_own_channels
        self._own_texts: chat.OwnTexts = _no_own_texts
        self._known_own: tuple[float, set[str]] | None = None
        self._settings = StoredSettings()
        self._listed: dict[str, bool] = {}  # public key -> enabled
        self._tallies: dict[str, _Tally] = {}
        self._ignored: Counter[str] = Counter()
        self._unlisted: OrderedDict[str, int] = OrderedDict()
        self._link = LanObserverLink()
        self._task: asyncio.Task[None] | None = None
        self._queue: CountingQueue | None = None
        self._pending: list[PendingPacket] = []
        self._writer: asyncio.Task[None] | None = None
        self._arrived = asyncio.Event()  # a packet waits
        self._enough = asyncio.Event()  # WRITE_ROWS of them do
        self._storing = asyncio.Lock()  # one batch, or one removal, at a time
        self._changing = asyncio.Lock()
        self._filling: asyncio.Task[None] | None = None
        self._rechecking = asyncio.Lock()
        self._rechecked_at = 0
        self.last_message_at: int | None = None

    # ── lifecycle ───────────────────────────────────────────────────────

    async def start(
        self,
        own_keys: OwnKeys,
        own_packets: OwnPackets = _no_own_packets,
        own_gaps: OwnGaps = _no_own_gaps,
        own_channels: OwnChannels = _no_own_channels,
        own_texts: chat.OwnTexts = _no_own_texts,
    ) -> None:
        """Load the settings and connect when turned on.

        ``own_keys`` gives the keys of our own radio, which is never an observer.
        ``own_packets`` says yes or no per packet hash: does our own radio have it.
        ``own_gaps`` says yes or no per hour: are some of its packets deleted, so that a
        "no" of ``own_packets`` proves nothing.
        ``own_channels`` gives the keys of the user's channels, to open their messages.
        ``own_texts`` says yes or no per channel message: does our own chat have it.
        They only read, and they are all this package learns about our own data.
        """
        self._own_keys, self._own_packets, self._own_gaps = own_keys, own_packets, own_gaps
        self._own_channels, self._own_texts = own_channels, own_texts
        async with self._changing:
            # Not after now, for a clock that was ahead.
            self._rechecked_at = min(await counts.rechecked_at(), self._now())
            self._settings = await LanObserverRepository.get_settings()
            await self._load_list()
            self._start_filling()
            await self.prune()
            self._writer = asyncio.create_task(self._write())
            await self._restart_reader()

    async def stop(self) -> None:
        async with self._changing:
            await self._stop_reader()
            writer, self._writer = self._writer, None
            if writer is not None:
                writer.cancel()
                await asyncio.gather(writer, return_exceptions=True)
            await self._stop_filling()
            await self.flush()

    async def _load_list(self) -> None:
        observers = await LanObserverRepository.list_observers()
        self._listed = {observer.public_key: observer.enabled for observer in observers}

    async def _stop_reader(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        self._note_dropped()

    async def _restart_reader(self) -> None:
        await self._stop_reader()
        if self._settings.enabled:
            self._set_link("connecting")
            self._task = asyncio.create_task(self._read(self._settings))
        else:
            self._set_link("off")

    def _now(self) -> int:
        return int(self._clock())

    # ── the connection ──────────────────────────────────────────────────

    async def _read(self, settings: StoredSettings) -> None:
        backoff = BACKOFF_MIN
        while True:
            try:
                async with SubscribeOnlyClient(settings, self._new_queue) as client:
                    await client.subscribe(
                        messages.subscriptions(
                            settings.topic_prefix,
                            packets=settings.read_packets,
                            neighbours=settings.read_packets and settings.viewpoints,
                            filters=settings.read_filter,
                        )
                    )
                    self._set_link("connected")
                    logger.info("LAN observers: connected to the broker")
                    backoff = BACKOFF_MIN
                    async for message in client.messages():
                        await self.handle(
                            str(message.topic), message.payload, retained=bool(message.retain)
                        )
            except Exception as e:
                error = str(e).strip() or type(e).__name__
                if _loop_has_no_mqtt():
                    logger.error(
                        "LAN observers cannot run on the Windows ProactorEventLoop; "
                        "start uvicorn with '--loop asyncio:SelectorEventLoop'"
                    )
                    self._set_link("error", error, "event_loop")
                    return
                logger.warning("LAN observers: %s (trying again in %ss)", error, backoff)
                self._set_link("error", error)
            self._note_dropped()
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, BACKOFF_MAX)

    def _new_queue(self, maxsize: int = 0) -> CountingQueue:
        self._note_dropped()
        self._queue = CountingQueue(maxsize)
        return self._queue

    def _note_dropped(self) -> None:
        if self._queue is not None and self._queue.dropped:
            self._ignored["queue_full"] += self._queue.dropped
            self._queue.dropped = 0

    def _set_link(self, state: str, error: str | None = None, error_code: str | None = None):
        before = self._link
        self._link = LanObserverLink.model_validate(
            {"state": state, "error": error, "error_code": error_code, "since": self._now()}
        )
        if before.state == state and before.error == error:
            self._link.since = before.since
            return
        self._show({"link": self.link().model_dump(mode="json")})

    def _show(self, data: dict[str, Any], event: str = EVENT) -> None:
        """To this app's own browser pages, and only those."""
        run_in_background(ws_manager.broadcast(event, data))

    # ── one message ─────────────────────────────────────────────────────

    async def handle(self, topic: str, payload: Any, *, retained: bool = False) -> str:
        """Take in one message. Returns what became of it; never raises."""
        key: str | None = None
        try:
            with handling_lan_data():
                self.last_message_at = self._now()
                parsed = messages.parse_topic(topic, self._settings.topic_prefix)
                if parsed is None:
                    raise Rejected("other_topic")
                key, kind = parsed
                if kind == messages.PACKETS and not self._settings.read_packets:
                    raise Rejected("other_topic")
                if kind == messages.NEIGHBOURS and not self.viewpoints_on:
                    raise Rejected("other_topic")
                if kind == messages.FILTER and not self._settings.read_filter:
                    raise Rejected("other_topic")
                await self._ingest(key, kind, payload, retained)
                outcome = ACCEPTED
        except Rejected as rejected:
            outcome = rejected.reason
        except LanDataRefused:
            outcome = "refused"  # counted and logged by the guard
        except Exception as e:
            # Only the type: the text could hold a piece of the message.
            logger.error("LAN observers: could not store a message (%s)", type(e).__name__)
            outcome = "error"
        self._count(key, outcome)
        return outcome

    async def _ingest(self, key: str, kind: str, payload: Any, retained: bool) -> None:
        now = self._now()
        if key in await self._remembered_own_keys():
            raise Rejected("own_radio")
        if key not in self._listed:
            self._note_unlisted(key, now)
            raise Rejected("not_listed")
        if not self._listed[key]:
            raise Rejected("disabled")
        if retained:
            raise Rejected("retained")
        tally = self._tally(key)
        limit = {messages.PACKETS: tally.packets_rate, messages.FILTER: tally.filter_rate}.get(
            kind, tally.reports_rate
        )
        if not limit.take(self._clock()):
            raise Rejected("rate_limited")
        if not isinstance(payload, bytes | bytearray):
            raise Rejected("not_json")

        if kind == messages.PACKETS:
            self._keep(PendingPacket(key, now, messages.read_packet(bytes(payload), key)))
            tally.accepted += 1
            tally.packets += 1
            return
        if kind == messages.STATUS:
            status = messages.read_status(bytes(payload), key)
            await LanObserverRepository.save_status(
                key,
                status.data,
                name=status.name,
                reported_at=status.reported_at,
                now=now,
                history_days=self._settings.history_days,
            )
        elif kind == messages.NEIGHBOURS:
            report = messages.read_neighbours(bytes(payload), key)
            await mesh.save_neighbours(key, report.data.neighbors, now=now)
        elif kind == messages.FILTER:
            stats = messages.read_filter(bytes(payload), key)
            await filters.save(
                key, stats.data, name=stats.name, reported_at=stats.reported_at, now=now
            )
        else:
            config = messages.read_config(bytes(payload), key)
            await LanObserverRepository.save_config(
                key, config.data, name=config.name, reported_at=config.reported_at, now=now
            )

        tally.accepted += 1
        observer = await self._observer(key)
        if observer is not None:
            self._show({"observer": observer.model_dump(mode="json")})

    async def _remembered_own_keys(self) -> set[str]:
        now = self._clock()
        if self._known_own is None or not 0 <= now - self._known_own[0] < OWN_KEYS_SECONDS:
            self._known_own = (now, await self._own_keys())
        return self._known_own[1]

    # ── packets, in batches ─────────────────────────────────────────────

    def _keep(self, packet: PendingPacket) -> None:
        if len(self._pending) >= MAX_PENDING:
            raise Rejected("buffer_full")
        self._pending.append(packet)
        self._arrived.set()
        if len(self._pending) >= WRITE_ROWS:
            self._enough.set()

    async def _write(self) -> None:
        """Store waiting packets now and then, and remove old rows."""
        pruned_at = time.monotonic()
        while True:
            if await _set_within(self._arrived, IDLE_PRUNE_SECONDS):
                await _set_within(self._enough, WRITE_SECONDS)
                await self.flush()
                if time.monotonic() - pruned_at < PRUNE_SECONDS:
                    continue
            try:
                await self.prune()
            except Exception as e:
                logger.error("LAN observers: could not remove old rows (%s)", type(e).__name__)
            pruned_at = time.monotonic()

    async def flush(self) -> None:
        """Store what waits as one batch and show it. Never raises."""
        async with self._storing:
            batch, self._pending = self._pending, []
            self._arrived.clear()
            self._enough.clear()
            new: list[LanPacket] = []
            with handling_lan_data():
                for start in range(0, len(batch), WRITE_ROWS):
                    part = batch[start : start + WRITE_ROWS]
                    try:
                        own = await self._own_of(part) if self.viewpoints_on else None
                        new += await LanObserverRepository.save_packets(part, own)
                    except Exception as e:
                        # Only the type: the text could hold a piece of a packet.
                        logger.error(
                            "LAN observers: could not store packets (%s)", type(e).__name__
                        )
                        for packet in part:
                            self._count(packet.public_key, "error")
                if self.viewpoints_on and not self.filling:
                    try:
                        behind = await self._read_chat()
                    except Exception as e:
                        logger.error("LAN observers: could not read chat (%s)", type(e).__name__)
                        behind = False
                    if behind:  # a channel that is new to the user, for one
                        self._start_filling()
                if new:
                    shown = [p.model_dump(mode="json") for p in new[-MAX_EVENT_ROWS:]]
                    more = len(new) - len(shown)
                    self._show({"receptions": shown, "more": more}, PACKETS_EVENT)

    async def prune(self) -> None:
        """Remove what is older, or more, than the settings allow; a piece at a time."""
        now, settings = self._now(), self._settings
        await LanObserverRepository.prune_history(now - settings.history_days * 86400)
        await filters.prune(now - settings.history_days * 86400)
        before = now - settings.packet_days * 86400
        while await LanObserverRepository.prune_packets(before, settings.packet_max_rows):
            pass
        await counts.prune(now - settings.history_days * 86400)
        await mesh.prune(now - settings.history_days * 86400)
        await chat.prune(now - settings.history_days * 86400)
        await chat.forget_other_channels(await self._channels())
        if self.viewpoints_on and not self.filling:
            await self.recheck()

    # ── counting, for viewpoints ────────────────────────────────────────

    @property
    def viewpoints_on(self) -> bool:
        return self._settings.viewpoints and self._settings.read_packets

    async def _own_of(self, packets: list[PendingPacket]) -> set[bytes]:
        return await self._own_packets(list({p.report.packet_hash for p in packets}))

    @property
    def filling(self) -> bool:
        """The counts are behind: packets from before are still being counted or asked for."""
        return self._filling is not None and not self._filling.done()

    async def _own_or_unknown(
        self, reports: list[tuple[bytes, int]]
    ) -> tuple[set[bytes], set[bytes]]:
        """Which of these packets, ``(hash, time)``, our own radio has, and for which of the
        others that cannot be told."""
        own = await self._own_packets(list({packet_hash for packet_hash, _ in reports}))
        # After the question above: what was deleted before it shows in the gaps.
        around = {
            (packet_hash, near // counts.HOUR * counts.HOUR)
            for packet_hash, at in reports
            if packet_hash not in own
            for near in (at - counts.LATE_SECONDS, at + counts.LATE_SECONDS)
        }
        gaps = await self._own_gaps(sorted({hour for _, hour in around})) if around else set()
        return own, {packet_hash for packet_hash, hour in around if hour in gaps}

    async def recheck(self, *, rest: bool = False) -> None:
        """Ask again for recent packets our own radio did not have: it may be later."""
        async with self._rechecking:
            now = self._now()
            waiting = await counts.not_own_since(self._rechecked_at - counts.LATE_SECONDS)
            for start in range(0, len(waiting), WRITE_ROWS):
                began = time.monotonic()
                async with self._storing:
                    with handling_lan_data():
                        own, unknown = await self._own_or_unknown(
                            waiting[start : start + WRITE_ROWS]
                        )
                        if own or unknown:
                            await counts.mark(own, unknown)
                            await chat.mark_own(own)
                if rest:
                    await _rest_after(began)
            async with self._storing:
                with handling_lan_data():
                    await chat.recheck(self._rechecked_at - counts.LATE_SECONDS, self._own_texts)
            await counts.set_rechecked_at(now)
            self._rechecked_at = now

    async def _read_chat(self) -> bool:
        """Read a piece of the stored packets for messages in the user's channels; the
        caller holds ``_storing``. Returns whether there is more."""
        return await chat.read_some(await self._channels(), self._own_texts)

    async def _channels(self) -> set[str]:
        return {key for key in await self._own_channels() if _CHANNEL_KEY.fullmatch(key)}

    def _start_filling(self) -> None:
        if self.viewpoints_on and not self.filling:
            self._filling = asyncio.create_task(self._fill())

    async def _stop_filling(self) -> None:
        task, self._filling = self._filling, None
        if task is not None:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def _fill(self) -> None:
        """Catch up with the counts, a piece at a time: packets stored while nothing was
        counted, and what our own radio stored since. Goes on until it is done."""
        after = 0
        backoff = BACKOFF_MIN
        while True:
            try:
                await self.recheck(rest=True)
                while (done := await self._fill_some(after)) is not None:
                    after, backoff = done, BACKOFF_MIN
                # After the counts: those asked what our own radio has.
                while await self._fill_chat():
                    backoff = BACKOFF_MIN
                return
            except Exception as e:
                logger.error(
                    "LAN observers: could not count packets (%s), trying again in %ss",
                    type(e).__name__,
                    backoff,
                )
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, BACKOFF_MAX)

    async def _fill_some(self, after: int) -> int | None:
        """Count one batch of the reports above this id. Returns the last one, or None
        when nothing was left."""
        began = time.monotonic()
        async with self._storing:
            with handling_lan_data():
                waiting = await counts.unfinished(after, WRITE_ROWS)
                if not waiting:
                    return None
                # Those that are counted already had their answer.
                new = [(h, at) for _, h, at, counted in waiting if not counted]
                own, unknown = await self._own_or_unknown(new) if new else (set(), set())
                await counts.count_stored([number for number, *_ in waiting], own, unknown)
        await _rest_after(began)
        return waiting[-1][0]

    async def _fill_chat(self) -> bool:
        began = time.monotonic()
        async with self._storing:
            with handling_lan_data():
                more = await self._read_chat()
        # No rest at the end: a packet stored during it would wait for the next one.
        if more:
            await _rest_after(began)
        return more

    async def traffic(
        self,
        observers: list[str],
        *,
        start_ts: int,
        end_ts: int,
        bucket_seconds: int,
        extra: bool,
    ) -> LanTraffic:
        """Packets these observers heard; ``extra``: those our own radio does not have."""
        if extra and self.viewpoints_on and not self.filling:
            await self.recheck()
        start = start_ts // counts.HOUR * counts.HOUR
        found = await counts.cells(
            observers, start=start, end=end_ts, bucket_seconds=bucket_seconds, extra=extra
        )
        unknown, known_from = (
            await counts.unknown(observers, start=start, end=end_ts) if extra else (0, None)
        )
        return LanTraffic(
            start_ts=start,
            end_ts=end_ts,
            bucket_seconds=bucket_seconds,
            bucket_count=-(-(end_ts - start) // bucket_seconds),
            total_packets=sum(cell.packets for cell in found),
            receptions={} if extra else await counts.receptions(observers, start=start, end=end_ts),
            filling=self.filling,
            counted_from=await counts.counted_from(observers),
            unknown=unknown,
            known_from=known_from,
            cells=found,
        )

    async def nodes(self, observers: list[str], *, since: int) -> LanNodes:
        """The nodes these observers heard, a row per observer."""
        found = await mesh.nodes(observers, since=since, limit=MAX_NODES + 1)
        return LanNodes(nodes=found[:MAX_NODES], more=len(found) > MAX_NODES, filling=self.filling)

    async def links(self, observers: list[str], *, since: int, node: str | None = None) -> LanLinks:
        """The links in what these observers reported, or those of one node."""
        found = await mesh.links(observers, since=since, limit=MAX_LINKS + 1, node=node)
        return LanLinks(links=found[:MAX_LINKS], more=len(found) > MAX_LINKS, filling=self.filling)

    async def messages(
        self,
        observers: list[str],
        *,
        extra: bool,
        channel: str | None = None,
        query: str | None = None,
        before: tuple[int, bytes] | None = None,
        limit: int = 100,
    ) -> LanMessages:
        """Channel messages these observers heard; ``extra``: those our own radio lacks."""
        found = await chat.messages(
            observers,
            channels=await self._channels(),
            extra=extra,
            channel=channel.upper() if channel else None,
            query=query,
            before=before,
            limit=limit + 1,
        )
        return LanMessages(messages=found[:limit], more=len(found) > limit, filling=self.filling)

    async def adverts(
        self, observers: list[str], *, start_ts: int, end_ts: int, extra: bool
    ) -> LanAdverts:
        """How often the nodes these observers heard sent an advert; ``extra``: counting
        only those our own radio does not have."""
        if extra and self.viewpoints_on and not self.filling:
            await self.recheck()
        found, since, unknown, heard_by = await reports.adverts(
            observers, start=start_ts, end=end_ts, extra=extra
        )
        counted = {node.node_key for node in found}
        return LanAdverts(
            since=since,
            nodes=found[:MAX_NODES],
            more=len(found) > MAX_NODES,
            unknown=unknown,
            also_heard=[
                LanAdvertHeard(node_key=node, observers=sorted(by))
                for node, by in sorted(heard_by.items())
                if node not in counted
            ][:MAX_NODES],
            filling=self.filling,
        )

    async def relays(self, observers: list[str], *, start_ts: int, end_ts: int) -> LanRelays:
        """Which relay delivered what to these observers."""
        found, packets, since = await reports.relays(observers, start=start_ts, end=end_ts)
        return LanRelays(since=since, relays=found, packets=packets)

    async def link_history(
        self, observers: list[str], a: str, b: str, *, since: int
    ) -> LanLinkHistory:
        """What these observers reported about one link."""
        links, packets, covered = await reports.link(
            observers, a, b, since=since, end=self._now() + 1, limit=MAX_LINK_PACKETS
        )
        return LanLinkHistory(since=covered, links=links, packets=packets, filling=self.filling)

    def _tally(self, key: str) -> _Tally:
        return self._tallies.setdefault(key, _Tally())

    def _count(self, key: str | None, outcome: str) -> None:
        if outcome == ACCEPTED:
            return
        if key in self._listed:
            self._tally(key).rejected[outcome] += 1
        else:
            self._ignored[outcome] += 1

    def _note_unlisted(self, key: str, now: int) -> None:
        self._unlisted[key] = now
        self._unlisted.move_to_end(key)
        while len(self._unlisted) > MAX_UNLISTED:
            self._unlisted.popitem(last=False)

    # ── what the page shows ─────────────────────────────────────────────

    def link(self) -> LanObserverLink:
        return self._link.model_copy(update={"last_message_at": self.last_message_at})

    async def overview(self) -> LanObserverOverview:
        self._note_dropped()
        own = await self._own_keys()
        return LanObserverOverview(
            settings=self._settings.public(),
            link=self.link(),
            observers=[
                self._with_counts(observer, own)
                for observer in await LanObserverRepository.list_observers()
            ],
            unlisted=[
                LanUnlistedNode(public_key=key, last_seen=seen)
                for key, seen in reversed(self._unlisted.items())
                if key not in own
            ],
            own_keys=sorted(own),
            ignored=dict(self._ignored),
            refusals=refusals(),
        )

    async def _observer(self, key: str) -> LanObserver | None:
        observer = await LanObserverRepository.get_observer(key)
        return self._with_counts(observer, await self._own_keys()) if observer else None

    def _with_counts(self, observer: LanObserver, own: set[str]) -> LanObserver:
        tally = self._tallies.get(observer.public_key) or _Tally()
        return observer.model_copy(
            update={
                "own_radio": observer.public_key in own,
                # What is stored from before the switch went off is not shown.
                "filter": observer.filter if self._settings.read_filter else None,
                "accepted": tally.accepted,
                "packets": tally.packets,
                "rejected": dict(tally.rejected),
            }
        )

    async def history(self, public_key: str, hours: int) -> list[LanStatusSample]:
        self._require(public_key)
        return await LanObserverRepository.status_history(public_key, self._now() - hours * 3600)

    async def filter_rates(
        self, public_key: str, hours: int, after: int | None = None
    ) -> list[LanFilterRate]:
        self._require(public_key)
        if not self._settings.read_filter:
            return []
        return await filters.rates(public_key, now=self._now(), hours=hours, after=after)

    async def packets(
        self,
        *,
        limit: int = 200,
        before_id: int | None = None,
        after_ts: int | None = None,
        before_ts: int | None = None,
        observers: list[str] | None = None,
    ) -> LanPacketPage:
        rows = await LanObserverRepository.list_packets(
            limit=limit,
            before_id=before_id,
            after_ts=after_ts,
            before_ts=before_ts,
            observers=observers,
        )
        return LanPacketPage(packets=rows, next_cursor=rows[-1].id if len(rows) == limit else None)

    async def reports_of(self, frame: bytes) -> list[LanPacket]:
        """Which observers reported the packet in this frame, whatever path it took."""
        packet_hash = packet_identity_digest(frame)
        if packet_hash is None:
            return []
        return await LanObserverRepository.packet_reports(packet_hash, MAX_REPORTS)

    # ── changes ─────────────────────────────────────────────────────────

    async def save_settings(self, update: LanObserverSettingsUpdate) -> LanObserverOverview:
        async with self._changing:
            before = self._settings
            fields = update.model_dump(exclude={"password"})
            after = StoredSettings(**fields, password=update.password or "")
            if update.password is None and _same_broker(before, after):
                after = replace(after, password=before.password)
            await LanObserverRepository.save_settings(after)
            self._settings = after
            same_reader = replace(
                before,
                history_days=after.history_days,
                packet_days=after.packet_days,
                packet_max_rows=after.packet_max_rows,
                add_contacts=after.add_contacts,
                reply=after.reply,
            )
            # With viewpoints another topic is read too.
            if same_reader != after:
                await self._restart_reader()
            if self.viewpoints_on:
                self._start_filling()
            else:
                await self._stop_filling()
            await self.prune()
        return await self.overview()

    async def check_add_contact(self, public_key: str) -> None:
        """Raises ``ObserverRefused`` unless the user allows making a contact of a node that
        an observer heard, and it is not the radio RTFM-EV itself uses."""
        settings = self._settings
        if not (settings.enabled and self.viewpoints_on and settings.add_contacts):
            raise ObserverRefused("switched_off", "Adding a node as contact is turned off")
        if public_key in await self._own_keys():
            raise ObserverRefused("own_radio", "This is the radio RTFM-EV itself uses")

    async def add_observer(
        self, public_key: str, *, name: str, color: str | None, enabled: bool
    ) -> LanObserver:
        key = public_key.lower()
        async with self._changing:
            if key in await self._own_keys():
                raise ObserverRefused("own_radio", "This is the radio RTFM-EV itself uses")
            if key in self._listed:
                raise ObserverRefused("already_listed", "This observer is already on the list")
            if len(self._listed) >= MAX_OBSERVERS:
                raise ObserverRefused("too_many", f"At most {MAX_OBSERVERS} observers")
            await LanObserverRepository.add_observer(
                key, name=name, color=color, enabled=enabled, now=self._now()
            )
            self._listed[key] = enabled
            self._unlisted.pop(key, None)
        return await self._required(key)

    async def update_observer(self, public_key: str, **changes: Any) -> LanObserver:
        """Change ``name``, ``color`` or ``enabled``; what is left out stays."""
        async with self._changing:
            observer = (await self._required(public_key)).model_copy(update=changes)
            await LanObserverRepository.set_observer(
                public_key, name=observer.name, color=observer.color, enabled=observer.enabled
            )
            self._listed[public_key] = observer.enabled
        return await self._required(public_key)

    async def delete_observer(self, public_key: str) -> None:
        """Take it off the list, with everything stored from it."""
        async with self._changing:
            self._require(public_key)
            del self._listed[public_key]
            self._tallies.pop(public_key, None)
            async with self._storing:
                self._pending = [p for p in self._pending if p.public_key != public_key]
                await LanObserverRepository.delete_observer(public_key)

    def _require(self, public_key: str) -> None:
        if public_key not in self._listed:
            raise KeyError(public_key)

    async def _required(self, public_key: str) -> LanObserver:
        self._require(public_key)
        observer = await self._observer(public_key)
        if observer is None:
            raise KeyError(public_key)
        return observer


async def _rest_after(began: float) -> None:
    await asyncio.sleep(max(REST_MIN_SECONDS, (time.monotonic() - began) * REST_FACTOR))


async def _set_within(event: asyncio.Event, seconds: float) -> bool:
    try:
        await asyncio.wait_for(event.wait(), seconds)
    except TimeoutError:
        return False
    return True


def _same_broker(before: StoredSettings, after: StoredSettings) -> bool:
    """Whether ``after`` may use the password stored for ``before``."""
    return (
        (before.broker_host, before.broker_port) == (after.broker_host, after.broker_port)
        and (after.use_tls or not before.use_tls)
        and (before.tls_insecure or not after.tls_insecure)
    )


lan_observer_service = LanObserverService()
