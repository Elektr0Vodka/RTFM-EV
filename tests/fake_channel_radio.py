"""A radio with channel slots, for tests of what RTFM-EV does to them.

Slots behave as the ``meshcore`` library plus the companion firmware do: the library
derives the key of a ``#`` name whatever key it is given, a raw command 32 stores what
it is given. ``log`` holds every command in order.
"""

import asyncio
import hashlib
from types import SimpleNamespace

from meshcore import EventType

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
