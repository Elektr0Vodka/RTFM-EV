"""A radio with channel slots, for tests of what RTFM-EV does to them.

Slots behave as the ``meshcore`` library plus the companion firmware do: the library
derives the key of a ``#`` name whatever key it is given, a raw command 32 stores what
it is given. ``log`` holds every command in order.
"""

import asyncio
import hashlib
from types import SimpleNamespace

from meshcore import EventType
from meshcore.commands import CommandHandler
from meshcore.events import Event, EventDispatcher

EMPTY = ("", bytes(16))


def key_of(name: str) -> str:
    """A key for a test channel, the same as the library derives for a ``#`` name."""
    return hashlib.sha256(name.encode()).hexdigest()[:32].upper()


def _event(kind, payload=None):
    return SimpleNamespace(type=kind, payload=payload if payload is not None else {})


class FakeChannelRadio:
    def __init__(self, slots: dict[int, tuple[str, str]] | None = None, size: int = 8, pub="aa"):
        self.slots = [EMPTY] * size
        for idx, (name, key) in (slots or {}).items():
            self.slots[idx] = (name, bytes.fromhex(key))
        self.log: list[tuple] = []
        self.sent_on: list[str] = []
        self.self_info = {"name": "Me", "public_key": pub * 32}
        self.commands = self
        self.is_connected = True
        self.closed = False
        self.silent = False
        self.refuse_writes_to: set[int] = set()
        self.unreadable: set[int] = set()
        # Called with ("get" | "set", slot) before a command is handled: another client acting.
        self.before = None

    # -- the library's side --
    def subscribe(self, event_type, callback, attribute_filters=None):
        """Only answers that come at another moment need this; see ``LateRadio``."""
        return SimpleNamespace(unsubscribe=lambda: None)

    async def get_channel(self, idx):
        await self._arrive("get", idx)
        if idx >= len(self.slots) or idx in self.unreadable:
            return _event(EventType.ERROR, {"error_code": 2})
        name, secret = self.slots[idx]
        return _event(
            EventType.CHANNEL_INFO,
            {"channel_idx": idx, "channel_name": name, "channel_secret": secret},
        )

    async def set_channel(self, channel_idx, channel_name, channel_secret=None):
        if channel_name.startswith("#") or channel_secret is None:
            channel_secret = hashlib.sha256(channel_name.encode()).digest()[:16]
        return await self._write(channel_idx, channel_name, channel_secret)

    async def send(self, data, expected_events=None, timeout=None):
        assert data[0] == 32 and len(data) == 50, "only the set channel command is expected raw"
        name = data[2:34].split(b"\0")[0].decode()
        return await self._write(data[1], name, bytes(data[34:50]))

    async def send_chan_msg(self, chan, msg, timestamp):
        self.log.append(("send", chan))
        self.sent_on.append(self.slots[chan][1].hex().upper())
        return _event(EventType.OK)

    async def get_time(self):
        if self.silent:
            await asyncio.sleep(3600)
        return _event(EventType.CURRENT_TIME, {"time": 1_700_000_000})

    async def get_msg(self, timeout=None):
        await self._arrive("msg", None)
        return _event(EventType.NO_MORE_MSGS)

    async def stop_auto_message_fetching(self):
        self.log.append(("stop_fetch",))

    async def disconnect(self):
        self.log.append(("disconnect",))
        self.is_connected = False
        self.closed = True

    # -- the radio's side --
    async def _arrive(self, what, idx):
        self.log.append((what,) if idx is None else (what, idx))
        if self.silent:
            await asyncio.sleep(3600)
        if self.before is not None:
            self.before(what, idx)

    async def _write(self, idx, name, secret):
        await self._arrive("set", idx)
        if idx in self.refuse_writes_to:
            return _event(EventType.ERROR, {"error_code": 2})
        self.slots[idx] = (name, secret) if name else EMPTY
        return _event(EventType.OK)

    def put(self, idx, name, key=None):
        """Another client writes a slot."""
        self.slots[idx] = (name, bytes.fromhex(key or key_of(name))) if name else EMPTY

    @property
    def held(self) -> dict[int, tuple[str, str]]:
        return {i: (n, k.hex().upper()) for i, (n, k) in enumerate(self.slots) if n}

    @property
    def names(self) -> dict[int, str]:
        return {i: n for i, (n, _) in enumerate(self.slots) if n}


class LateRadio(FakeChannelRadio):
    """The same slots behind the library's real command layer, which can answer late.

    The radio handles commands in order. ``stalls`` holds ``(command, slot, seconds)``:
    the first time that command comes, everything waits that long before it is handled.
    """

    def __init__(self, slots=None, size=8, pub="aa"):
        super().__init__(slots, size, pub)
        self.stalls: list[tuple[str, int, float]] = []
        self.dispatcher = EventDispatcher()
        self.commands = CommandHandler()
        self.commands.dispatcher = self.dispatcher
        self._inbox: asyncio.Queue = asyncio.Queue()
        self.commands._sender_func = self._inbox.put

    async def __aenter__(self):
        await self.dispatcher.start()
        self._task = asyncio.create_task(self._run())
        return self

    async def __aexit__(self, *_):
        self._task.cancel()
        await self.dispatcher.stop()

    def subscribe(self, event_type, callback, attribute_filters=None):
        return self.dispatcher.subscribe(event_type, callback, attribute_filters)

    async def _run(self):
        while True:
            data = await self._inbox.get()
            what = {31: "get", 32: "set", 3: "text"}.get(data[0])
            slot = data[2] if what == "text" else data[1] if what else None
            for stall in self.stalls:
                if stall[:2] == (what, slot):
                    self.stalls.remove(stall)
                    await asyncio.sleep(stall[2])
                    break
            if what == "get":
                answer = await super().get_channel(slot)
            elif what == "set":
                answer = await super().send(data)
            elif what == "text":
                answer = await self.send_chan_msg(slot, data[7:], data[3:7])
            elif data[0] == 5:
                answer = await super().get_time()
            else:
                answer = _event(EventType.NO_MORE_MSGS)
            await self.dispatcher.dispatch(Event(answer.type, answer.payload, answer.payload))


class HeldLink(LateRadio):
    """The radio handles and answers every command at once and in order; the link back can
    hold an answer, and so all after it, or lose one."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._number = 0
        self._holds: dict[int, float] = {}
        self._to_lose = 0
        self._read_holds: dict[int, float] = {}

    def hold_next_read(self, slot: int, seconds: float) -> None:
        self._read_holds[slot] = seconds

    def hold_answers(self, holds: dict[int, float]) -> None:
        """Seconds to hold by number, counted from now: 1 is the next answer."""
        self._number, self._holds = 0, dict(holds)

    def lose_answers(self, count: int) -> None:
        self._to_lose = count

    async def pass_on_read(self, slot: int) -> None:
        """A proxy gives us the answer to another client's read of this slot."""
        answer = await FakeChannelRadio.get_channel(self, slot)
        await self.dispatcher.dispatch(Event(answer.type, answer.payload, answer.payload))

    async def _run(self):
        out: asyncio.Queue = asyncio.Queue()

        async def deliver():
            while True:
                event, seconds = await out.get()
                await asyncio.sleep(seconds or 0.02)
                await self.dispatcher.dispatch(event)

        async with asyncio.TaskGroup() as tasks:
            tasks.create_task(deliver())
            while True:
                data = await self._inbox.get()
                if data[0] == 31:
                    answer = await FakeChannelRadio.get_channel(self, data[1])
                elif data[0] == 32:
                    answer = await FakeChannelRadio.send(self, data)
                elif data[0] == 3:
                    answer = await self.send_chan_msg(data[2], data[7:], data[3:7])
                elif data[0] == 5:
                    answer = await FakeChannelRadio.get_time(self)
                else:
                    answer = _event(EventType.NO_MORE_MSGS)
                self._number += 1
                if self._to_lose:
                    self._to_lose -= 1
                    continue
                event = Event(answer.type, answer.payload, answer.payload)
                seconds = self._holds.pop(self._number, 0)
                if data[0] == 31:
                    seconds = self._read_holds.pop(data[1], seconds)
                out.put_nowait((event, seconds))
