"""The LAN observer reader: one connection, one handler per message.

``handle()`` is the only way in for LAN data. It runs inside
``handling_lan_data()`` and is where a ``LanDataRefused`` ends. The task that
keeps the connection is started outside that block and is never marked itself.
"""

import asyncio
import logging
import time
from collections import Counter, OrderedDict
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any

from app.background_tasks import run_in_background
from app.lan_observer import messages
from app.lan_observer.broker import CountingQueue, SubscribeOnlyClient
from app.lan_observer.messages import Rejected
from app.lan_observer.models import (
    LanObserver,
    LanObserverLink,
    LanObserverOverview,
    LanObserverSettingsUpdate,
    LanStatusSample,
    LanUnlistedNode,
)
from app.lan_observer.repository import LanObserverRepository, StoredSettings
from app.outbound_guard import LanDataRefused, handling_lan_data, refusals
from app.websocket import ws_manager

logger = logging.getLogger(__name__)

EVENT = "lan_observer"

MAX_OBSERVERS = 50
MAX_UNLISTED = 20

# Messages per observer: a burst, then a steady rate. Status and settings together
# are about two a minute at the shortest useful intervals.
RATE_BURST = 20
RATE_PER_SECOND = 0.2

BACKOFF_MIN = 5
BACKOFF_MAX = 300

ACCEPTED = "accepted"

OwnKeys = Callable[[], Awaitable[set[str]]]


class ObserverRefused(ValueError):
    """This change to the list is not possible; ``code`` says why."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass
class _Tally:
    """What happened to one observer's messages since the start, and its rate limit."""

    accepted: int = 0
    rejected: Counter[str] = field(default_factory=Counter)
    tokens: float = RATE_BURST
    filled_at: float | None = None

    def take(self, now: float) -> bool:
        if self.filled_at is not None:
            waited = max(0.0, now - self.filled_at)
            self.tokens = min(float(RATE_BURST), self.tokens + waited * RATE_PER_SECOND)
        self.filled_at = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


def _loop_has_no_mqtt() -> bool:
    """Windows' default event loop lacks what the MQTT library needs."""
    return type(asyncio.get_running_loop()).__name__ == "ProactorEventLoop"


async def _no_own_keys() -> set[str]:
    return set()


class LanObserverService:
    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._own_keys: OwnKeys = _no_own_keys
        self._settings = StoredSettings()
        self._listed: dict[str, bool] = {}  # public key -> enabled
        self._tallies: dict[str, _Tally] = {}
        self._ignored: Counter[str] = Counter()
        self._unlisted: OrderedDict[str, int] = OrderedDict()
        self._link = LanObserverLink()
        self._task: asyncio.Task[None] | None = None
        self._queue: CountingQueue | None = None
        self._changing = asyncio.Lock()
        self.last_message_at: int | None = None

    # ── lifecycle ───────────────────────────────────────────────────────

    async def start(self, own_keys: OwnKeys) -> None:
        """Load the settings and connect when turned on.

        ``own_keys`` gives the keys of our own radio, which is never an observer.
        """
        self._own_keys = own_keys
        async with self._changing:
            self._settings = await LanObserverRepository.get_settings()
            await self._load_list()
            await LanObserverRepository.prune_history(
                self._now() - self._settings.history_days * 86400
            )
            await self._restart_reader()

    async def stop(self) -> None:
        async with self._changing:
            await self._stop_reader()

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
                    await client.subscribe(messages.subscriptions(settings.topic_prefix))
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
                        "start uvicorn with '--loop none'"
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

    def _show(self, data: dict[str, Any]) -> None:
        """To this app's own browser pages, and only those."""
        run_in_background(ws_manager.broadcast(EVENT, data))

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
        if key in await self._own_keys():
            raise Rejected("own_radio")
        if key not in self._listed:
            self._note_unlisted(key, now)
            raise Rejected("not_listed")
        if not self._listed[key]:
            raise Rejected("disabled")
        if retained:
            raise Rejected("retained")
        if not self._tally(key).take(self._clock()):
            raise Rejected("rate_limited")
        if not isinstance(payload, bytes | bytearray):
            raise Rejected("not_json")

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
        else:
            config = messages.read_config(bytes(payload), key)
            await LanObserverRepository.save_config(
                key, config.data, name=config.name, reported_at=config.reported_at, now=now
            )

        self._tally(key).accepted += 1
        observer = await self._observer(key)
        if observer is not None:
            self._show({"observer": observer.model_dump(mode="json")})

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
                "accepted": tally.accepted,
                "rejected": dict(tally.rejected),
            }
        )

    async def history(self, public_key: str, hours: int) -> list[LanStatusSample]:
        self._require(public_key)
        return await LanObserverRepository.status_history(public_key, self._now() - hours * 3600)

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
            if replace(before, history_days=after.history_days) != after:
                await self._restart_reader()
        return await self.overview()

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


def _same_broker(before: StoredSettings, after: StoredSettings) -> bool:
    """Whether ``after`` may use the password stored for ``before``."""
    return (
        (before.broker_host, before.broker_port) == (after.broker_host, after.broker_port)
        and (after.use_tls or not before.use_tls)
        and (before.tls_insecure or not after.tls_insecure)
    )


lan_observer_service = LanObserverService()
