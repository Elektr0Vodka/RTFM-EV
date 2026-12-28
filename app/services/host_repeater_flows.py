"""Rules of the DMC repeater packet filter that look at one node or one conversation.

Ports of ``KeyRules.h``, ``FlowGuard.h`` and ``FlowLimiter.h`` (``dmc-dev`` acfe4539),
with the firmware's table sizes, so a full table gives the same verdicts. They work on
whole milliseconds like the firmware. Where it hashes a key into 32 bits the host keeps the
key itself, so two conversations never share an entry. No I/O; the engine does the counting.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import dataclass, field, replace

from app.services.host_repeater_settings import FlowLimits

PUB_KEY_SIZE = 32
MINUTE_MS = 60_000

PT_REQ = 0x00
PT_RESPONSE = 0x01
PT_TXT_MSG = 0x02
PT_ADVERT = 0x04
PT_GRP_TXT = 0x05
PT_ANON_REQ = 0x07
PT_PATH = 0x08

# ``FlowLimiter::classOf``
FLOW_CLASS_BY_TYPE = {
    PT_REQ: "req",
    PT_RESPONSE: "req",
    PT_TXT_MSG: "conv",
    PT_PATH: "conv",
    PT_GRP_TXT: "group",
    PT_ANON_REQ: "anon",
}
ANON_KEY_PREFIX = 8  # sender key bytes a login conversation is told apart by


def to_ms(now: float) -> int:
    return round(now * 1000)


def packet_key(ptype: int, payload: bytes) -> bytes | None:
    """``FilterKeys::packetKey``: the full public key an advert or a login carries."""
    if ptype == PT_ADVERT and len(payload) >= PUB_KEY_SIZE:
        return bytes(payload[:PUB_KEY_SIZE])
    if ptype == PT_ANON_REQ and len(payload) >= 1 + PUB_KEY_SIZE:
        return bytes(payload[1 : 1 + PUB_KEY_SIZE])
    return None


def request_of(ptype: int, payload: bytes) -> tuple[int, int] | None:
    """``FlowGuard::requestOf``: (destination, source) hash bytes of a request."""
    if (ptype == PT_REQ and len(payload) >= 2) or (
        ptype == PT_ANON_REQ and len(payload) >= 1 + PUB_KEY_SIZE
    ):
        return payload[0], payload[1]
    return None


def reply_of(ptype: int, payload: bytes) -> tuple[int, int] | None:
    """``FlowGuard::replyOf``: (destination, source) hash bytes of a reply."""
    if ptype in (PT_RESPONSE, PT_PATH, PT_TXT_MSG) and len(payload) >= 2:
        return payload[0], payload[1]
    return None


def flow_of(ptype: int, payload: bytes, first_hop: bytes) -> tuple[str, bytes] | None:
    """``FlowLimiter::classify``: the class of a packet and what tells its conversation apart.

    ``first_hop`` is the first repeater of a flood, empty for a packet heard from its
    sender or one with a direct route: the sender of a channel message is encrypted.
    """
    cls = FLOW_CLASS_BY_TYPE.get(ptype)
    if cls is None:
        return None
    need = {"group": 1, "anon": 1 + ANON_KEY_PREFIX}.get(cls, 2)
    if len(payload) < need:
        return None
    key = bytes(payload[:need])
    return cls, key + first_hop if cls == "group" else key


@dataclass(frozen=True)
class Claim:
    """What one relayed packet used up, to give back when it is not sent after all.

    By then other packets have been judged, so each part names its entry instead of
    holding a copy of it, and an entry that is gone or started over is left alone.
    """

    key: tuple[tuple[str, int], int, int | None] | None = None  # rule, time, time before
    sweep: tuple[bytes, int, int] | None = None  # key, start of its window, destination
    dead: tuple[int, int, int] | None = None  # destination, source, first request
    dead_pass: tuple[int, int] | None = None  # while held: time of this pass, of the one before
    advert: tuple[bytes, float] | None = None  # key, start of its window
    stamp: tuple[bytes, int, int | None] | None = None  # key, time in the advert, the one before


class KeyThrottle:
    """``KeyRuleState``: when each "one per N seconds" rule last let a packet through."""

    def __init__(self) -> None:
        self._last: dict[tuple[str, int], int] = {}
        self._undo: tuple[tuple[str, int], int | None] | None = None

    def clear(self) -> None:
        self._last.clear()
        self._undo = None

    def keep_only(self, rules: Collection[tuple[str, int]]) -> None:
        """A rule that changed or went away starts fresh."""
        self._last = {rule: at for rule, at in self._last.items() if rule in rules}
        self._undo = None

    def forget_undo(self) -> None:
        self._undo = None

    def undo(self) -> None:
        """The packet is not relayed after all: give the rule its period back."""
        if self._undo is not None:
            rule, before = self._undo
            if before is None:
                self._last.pop(rule, None)
            else:
                self._last[rule] = before
        self._undo = None

    def claimed(self) -> tuple[tuple[str, int], int, int | None] | None:
        if self._undo is None:
            return None
        rule, before = self._undo
        return rule, self._last[rule], before

    def give_back(self, rule: tuple[str, int], at: int, before: int | None) -> None:
        if self._last.get(rule) == at:
            self._undo = (rule, before)
            self.undo()

    def allow(self, rule: tuple[str, int], now_ms: int) -> bool:
        secs = rule[1]
        last = self._last.get(rule)
        if secs != 0 and (last is None or now_ms - last >= secs * 1000):
            self._undo = (rule, last)
            self._last[rule] = now_ms
            return True
        return False


@dataclass
class _Sweep:
    key: bytes
    start: int
    dests: dict[int, int]  # logins per destination


@dataclass
class _Dead:
    dst: int
    src: int
    start: int
    last_req: int
    last_pass: int = 0
    unanswered: int = 0
    held: bool = False


class FlowGuard:
    """``FlowGuard.h``: logins to many nodes with one key, and requests nobody answers.

    A check that lets a packet through remembers the entry it changed; ``undo`` puts it
    back when the packet is not relayed after all.
    """

    SWEEP_SLOTS = 16
    DEAD_SLOTS = 32
    DEAD_QUIET_MS = 24 * 60 * MINUTE_MS

    def __init__(self) -> None:
        self.clear()

    def clear(self) -> None:
        self.clear_sweep()
        self.clear_dead()

    def clear_sweep(self) -> None:
        self._sweep: list[_Sweep | None] = [None] * self.SWEEP_SLOTS
        self._undo_sweep: tuple[int, _Sweep | None, int] | None = None

    def clear_dead(self) -> None:
        self._dead: list[_Dead | None] = [None] * self.DEAD_SLOTS
        self._undo_dead: tuple[int, _Dead | None] | None = None

    def forget_undo(self) -> None:
        self._undo_sweep = self._undo_dead = None

    def undo(self) -> None:
        if self._undo_sweep is not None:
            slot, sweep, _ = self._undo_sweep
            self._sweep[slot] = sweep
        if self._undo_dead is not None:
            slot, dead = self._undo_dead
            self._dead[slot] = dead
        self.forget_undo()

    def claimed(self) -> Claim:
        """What the packet just judged changed."""
        sweep = dead = dead_pass = None
        if self._undo_sweep is not None:
            slot, _, dest = self._undo_sweep
            entry = self._sweep[slot]
            assert entry is not None
            sweep = (entry.key, entry.start, dest)
        if self._undo_dead is not None:
            slot, before = self._undo_dead
            now = self._dead[slot]
            assert now is not None
            dead = (now.dst, now.src, now.start)
            if before is not None and before.held and before.start == now.start:
                dead_pass = (now.last_pass, before.last_pass)
        return Claim(sweep=sweep, dead=dead, dead_pass=dead_pass)

    def give_back(self, claim: Claim) -> None:
        if claim.sweep is not None:
            key, start, dest = claim.sweep
            for i, e in enumerate(self._sweep):
                if e is not None and (e.key, e.start) == (key, start) and dest in e.dests:
                    e.dests[dest] -= 1
                    if not e.dests[dest]:
                        del e.dests[dest]
                    if not e.dests:
                        self._sweep[i] = None
        if claim.dead is not None:
            for d in self._dead:
                if d is None or not d.unanswered or (d.dst, d.src, d.start) != claim.dead:
                    continue
                if claim.dead_pass is None:
                    d.unanswered -= 1
                    d.held = False
                elif d.last_pass == claim.dead_pass[0]:
                    d.last_pass = claim.dead_pass[1]

    # ── login sweep ──────────────────────────────────────────────────────

    def sweep_allow(self, key: bytes, dest: int, targets: int, mins: int, now_ms: int) -> bool:
        """A login from ``key`` to ``dest``: one node too many within its window?"""
        window = mins * MINUTE_MS
        slot = next((i for i, e in enumerate(self._sweep) if e is not None and e.key == key), None)
        entry = self._sweep[slot] if slot is not None else None
        if slot is None:
            slot = self._sweep_slot(now_ms, window)
        if entry is None or now_ms - entry.start >= window:  # unknown, or its window is over
            self._undo_sweep = (slot, self._sweep[slot], dest)
            self._sweep[slot] = _Sweep(key, now_ms, {dest: 1})
            return True
        # A node it already logged in to is always fine.
        if dest in entry.dests or len(entry.dests) < targets:
            self._undo_sweep = (slot, replace(entry, dests=dict(entry.dests)), dest)
            entry.dests[dest] = entry.dests.get(dest, 0) + 1
            return True
        return False

    def _sweep_slot(self, now_ms: int, window: int) -> int:
        """A free or finished slot, else the one whose window started longest ago."""
        best, oldest = 0, -1
        for i, entry in enumerate(self._sweep):
            if entry is None or now_ms - entry.start >= window:
                return i
            if now_ms - entry.start >= oldest:
                best, oldest = i, now_ms - entry.start
        return best

    def sweep_tracked(self, mins: int, now_ms: int) -> int:
        return sum(e is not None and now_ms - e.start < mins * MINUTE_MS for e in self._sweep)

    # ── dead target ──────────────────────────────────────────────────────

    def dead_allow(self, dst: int, src: int, requests: int, mins: int, now_ms: int) -> bool:
        """A request ``src`` -> ``dst``: held, with this period's one request already gone?"""
        slot = next(
            (
                i
                for i, e in enumerate(self._dead)
                if e is not None and e.unanswered and e.dst == dst and e.src == src
            ),
            None,
        )
        entry = self._dead[slot] if slot is not None else None
        if slot is None:
            slot = self._dead_slot(now_ms)
        self._undo_dead = (slot, replace(before) if (before := self._dead[slot]) else None)
        if entry is None or now_ms - entry.last_req >= self.DEAD_QUIET_MS:
            entry = self._dead[slot] = _Dead(dst, src, now_ms, now_ms)
        entry.last_req = now_ms
        if entry.held:
            if now_ms - entry.last_pass >= mins * MINUTE_MS:
                entry.last_pass = now_ms
                return True
            self._undo_dead = None  # a held request was still seen: the flow is not quiet
            return False
        entry.unanswered = min(0xFF, entry.unanswered + 1)
        if entry.unanswered >= requests:
            # The last one let through freely; the next waits a full period.
            entry.held, entry.last_pass = True, now_ms
        return True

    def dead_reply(self, dst: int, src: int) -> bool:
        """A reply ``src`` -> ``dst`` clears the requests ``dst`` -> ``src``. True when that
        brings back a conversation on hold."""
        held = False
        for i, e in enumerate(self._dead):
            if e is not None and e.unanswered and e.dst == src and e.src == dst:
                held = held or e.held
                self._dead[i] = None
        return held

    def _dead_slot(self, now_ms: int) -> int:
        """A free or quiet slot, else the least recently used that is not held, else any."""
        lru_open, age_open, lru_any, age_any = None, 0, 0, 0
        for i, e in enumerate(self._dead):
            if e is None or not e.unanswered or now_ms - e.last_req >= self.DEAD_QUIET_MS:
                return i
            age = now_ms - e.last_req
            if not e.held and (lru_open is None or age >= age_open):
                lru_open, age_open = i, age
            if age >= age_any:
                lru_any, age_any = i, age
        return lru_any if lru_open is None else lru_open

    def _dead_live(self, now_ms: int) -> list[_Dead]:
        return [
            e
            for e in self._dead
            if e is not None and e.unanswered and now_ms - e.last_req < self.DEAD_QUIET_MS
        ]

    def dead_tracked(self, now_ms: int) -> int:
        return len(self._dead_live(now_ms))

    def dead_held(self, now_ms: int) -> int:
        return sum(e.held for e in self._dead_live(now_ms))


@dataclass
class _Flow:
    cls: str
    key: bytes
    last: int
    tokens: int
    gap: int = 0  # gap before the last packet, in tenths of a second (0 = none yet)
    regular: int = 0  # evenly spaced gaps in a row


@dataclass
class FlowLimiter:
    """``FlowLimiter.h``: a token bucket per conversation.

    A conversation whose packets keep coming at an even pace is taken for a machine and
    earns its packets back at half the speed.
    """

    SLOTS = 32
    UNIT = 1_000_000  # micro-tokens per packet
    MACHINE_MIN_GAP = 50  # tenths of a second
    JITTER_MIN = 5
    MACHINE_COUNT = 4
    REGULAR_CAP = 8

    limits: Mapping[str, FlowLimits] = field(default_factory=dict)
    evicted: int = 0  # live conversations pushed out by a full table

    def __post_init__(self) -> None:
        self.clear()

    def clear(self) -> None:
        self._flows: list[_Flow | None] = [None] * self.SLOTS

    def _is_machine(self, flow: _Flow) -> bool:
        return flow.regular >= self.MACHINE_COUNT

    def _full_ms(self, flow: _Flow) -> int:
        """How long an empty bucket takes to fill."""
        return self.limits[flow.cls].secs * 1000 * (2 if self._is_machine(flow) else 1)

    def _idle(self, flow: _Flow, now_ms: int) -> bool:
        return now_ms - flow.last >= self._full_ms(flow)

    def _slot(self, now_ms: int) -> int:
        """A free slot, else one whose bucket is full again, else the least recently used."""
        for i, flow in enumerate(self._flows):
            if flow is None:
                return i
        best, oldest = 0, 0
        for i, flow in enumerate(self._flows):
            assert flow is not None
            if self._idle(flow, now_ms):
                return i
            if now_ms - flow.last >= oldest:
                best, oldest = i, now_ms - flow.last
        self.evicted += 1
        return best

    def _regular_gap(self, before: int, now: int) -> bool:
        return (
            before >= self.MACHINE_MIN_GAP
            and now >= self.MACHINE_MIN_GAP
            and abs(before - now) <= max(self.JITTER_MIN, before // 16)
        )

    def allow(self, cls: str, key: bytes, mult: int, now_ms: int) -> bool:
        """Take one packet from the conversation's bucket; ``mult`` widens it."""
        limit = self.limits[cls]
        if limit.burst == 0:
            return True  # this class is not limited
        cap = limit.burst * mult * self.UNIT
        flow = next((f for f in self._flows if f and f.cls == cls and f.key == key), None)
        if flow is None:
            flow = _Flow(cls, key, now_ms, cap)
            self._flows[self._slot(now_ms)] = flow
        else:
            elapsed = now_ms - flow.last
            gap = min(0xFFFF, elapsed // 100)
            if gap >= self.MACHINE_MIN_GAP:
                if flow.gap:
                    if self._regular_gap(flow.gap, gap):
                        flow.regular = min(self.REGULAR_CAP, flow.regular + 1)
                    else:
                        flow.regular = max(0, flow.regular - 2)
                flow.gap = gap
            full_ms = self._full_ms(flow)
            earned = cap if elapsed >= full_ms else elapsed * cap // full_ms
            flow.tokens = min(cap, min(cap, flow.tokens) + earned)
            flow.last = now_ms
        if flow.tokens < self.UNIT:
            return False
        flow.tokens -= self.UNIT
        return True

    def _live(self, now_ms: int) -> list[_Flow]:
        return [f for f in self._flows if f is not None and not self._idle(f, now_ms)]

    def tracked(self, now_ms: int) -> int:
        """Conversations whose bucket is not full again yet."""
        return len(self._live(now_ms))

    def machines(self, now_ms: int) -> int:
        return sum(self._is_machine(f) for f in self._live(now_ms))
