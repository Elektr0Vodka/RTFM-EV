"""State and small checks of the DMC packet filter that need no engine.

Ports from ``dmc-dev`` (acfe4539) ``examples/simple_repeater``: ``PathLoop.h``,
``PathBlock.h`` (matching), ``ForgedHops.h`` (matching), ``AirMeter.h``,
``ChannelBudget.h`` and ``AdvertTime.h``. Clock-free like
the firmware headers: the caller passes a monotonic ``now`` in seconds and the wall
clock. Everything is in memory and starts empty, also like the firmware.
"""

from __future__ import annotations

from collections import OrderedDict
from collections.abc import Collection
from typing import Literal

# MessageAge.h: 1 Jan 2026 UTC; a clock below this has not been set.
DMC_CLOCK_SET_AFTER = 1767225600
# How many advertising nodes are remembered at most (the host's own bound; the firmware
# has room for 256 timestamps).
DMC_ADVERT_CACHE_SIZE = 65536

HOUR = 3600.0
DAY = 86400

AdvertTimeVerdict = Literal["replay", "future"]


def dmc_clock_set(now: float) -> bool:
    """``MessageAge::clockSet``: a clock below 1 Jan 2026 has not been set."""
    return int(now) >= DMC_CLOCK_SET_AFTER


def _path_entries(path: bytes, hash_size: int) -> list[bytes]:
    return [path[i : i + hash_size] for i in range(0, len(path) - hash_size + 1, hash_size)]


def dmc_path_repeats(path: bytes, hash_size: int) -> bool:
    """``FilterLoop::hasRepeat``: the same 2- or 3-byte repeater hash twice in the path."""
    if hash_size not in (2, 3):
        return False
    entries = _path_entries(path, hash_size)
    return len(set(entries)) < len(entries)


def dmc_path_match(path: bytes, hash_size: int, prefixes: list[bytes], first: int = 0) -> int:
    """``FilterPath::findMatchFirst``: index of the first prefix starting a path entry, or -1.

    Only the first ``first`` entries count (0 = all of them). A prefix wider than the
    packet's path hash matches a 2- or 3-byte entry on the bytes the path holds, but is
    never cut down to a 1-byte entry.
    """
    if hash_size <= 0:
        return -1
    entries = _path_entries(path, hash_size)
    if first > 0:
        entries = entries[:first]
    for slot, prefix in enumerate(prefixes):
        if not prefix or (len(prefix) > hash_size and hash_size < 2):
            continue
        if any(entry.startswith(prefix[:hash_size]) for entry in entries):
            return slot
    return -1


def dmc_forged_start(path: bytes, hash_size: int, forged: Collection[bytes], run: int) -> bool:
    """``FilterForged::matches``: the first ``run`` hops are all on the list.

    A listed hash is only compared with hops of its own width.
    """
    if hash_size not in (2, 3):
        return False
    entries = _path_entries(path, hash_size)
    return len(entries) >= run and all(hop in forged for hop in entries[:run])


def dmc_last_hop(path: bytes, hash_size: int) -> bytes | None:
    """``AirMeter::lastHop``: the neighbour a flood was heard from, by the first 2 bytes of
    its hash. None without hops, or with 1-byte hops, which too many nodes share."""
    if hash_size < 2 or len(path) < hash_size:
        return None
    return path[-hash_size:][:2]


class AirMeter:
    """``AirMeter.h``: airtime received per neighbour over the past hour.

    A ring of 12 bins of 5 minutes, so the window spans 55 to 60 minutes. A new neighbour
    in a full table takes the place of the quietest one.
    """

    NEIGHBOURS = 32
    BINS = 12
    BIN_MS = 300_000
    HOUR_MS = BINS * BIN_MS
    UNIT_MS = 5
    BIN_MAX = 0xFFFF

    def __init__(self) -> None:
        self.clear()

    def clear(self) -> None:
        # Neighbour and its bins; all zero = a free slot.
        self._slots = [(b"", [0] * self.BINS) for _ in range(self.NEIGHBOURS)]
        self._current = 0
        self._bin_start: int | None = None

    def record(self, neighbour: bytes, airtime_ms: int, now: float) -> None:
        units = (airtime_ms + self.UNIT_MS // 2) // self.UNIT_MS
        if units <= 0:
            return
        self._advance(now)
        bins = next((b for key, b in self._slots if key == neighbour and any(b)), None)
        if bins is None:
            bins = [0] * self.BINS
            quietest = min(range(self.NEIGHBOURS), key=lambda i: sum(self._slots[i][1]))
            self._slots[quietest] = (neighbour, bins)
        bins[self._current] = min(self.BIN_MAX, bins[self._current] + units)

    def used_ms(self, neighbour: bytes, now: float) -> int:
        self._advance(now)
        return next((sum(b) * self.UNIT_MS for key, b in self._slots if key == neighbour), 0)

    def rows(self, now: float) -> list[tuple[bytes, int]]:
        """Every neighbour heard in the past hour with its airtime, busiest first."""
        self._advance(now)
        rows = [(key, sum(b) * self.UNIT_MS) for key, b in self._slots if any(b)]
        return sorted(rows, key=lambda row: -row[1])

    def _advance(self, now: float) -> None:
        now_ms = int(now * 1000)
        if self._bin_start is None:
            self._bin_start = now_ms
            return
        steps = (now_ms - self._bin_start) // self.BIN_MS
        if steps <= 0:
            return
        self._bin_start += steps * self.BIN_MS
        for _ in range(min(steps, self.BINS)):
            self._current = (self._current + 1) % self.BINS
            for _key, bins in self._slots:
                bins[self._current] = 0


class ChannelBudget:
    """``ChannelBudget.h``: a daily budget per channel hash byte not on the whitelist.

    One packet over ``limit`` and the byte is blocked until the daily check. At the check
    a byte that went over stays blocked for one more period, the others start afresh.
    The check runs at a set UTC hour, but every gap between two checks is measured on the
    monotonic clock, so a wall clock that jumps never releases a block early.
    """

    CHECK_MIN_GAP = 20 * HOUR
    CHECK_MAX_GAP = 26 * HOUR
    UPTIME_PERIOD = 24 * HOUR

    def __init__(self) -> None:
        self.start()

    def start(self) -> None:
        """Forget every count and block; the period starts at the next ``tick``."""
        self._count: dict[int, int] = {}
        self._held: set[int] = set()
        self._last: float | None = None  # last check, or the first tick after a start
        self._last_epoch = 0  # wall clock then; 0 = no set clock seen since
        self._checked = False

    def clear_counts(self) -> None:
        """``filter whitelist limit reset``: fresh budgets, the schedule is kept."""
        self._count.clear()
        self._held.clear()

    @staticmethod
    def _check_day(epoch: int, hour: int) -> int:
        return max(0, epoch - hour * 3600) // DAY

    def _due(self, now: float, epoch: int, hour: int) -> bool:
        gap = now - (self._last or 0.0)
        if self._checked and gap < self.CHECK_MIN_GAP:
            return False
        if gap >= self.CHECK_MAX_GAP:
            return True
        if not dmc_clock_set(epoch):
            return gap >= self.UPTIME_PERIOD
        if self._last_epoch == 0:
            return False  # clock just set: ``tick`` records it first
        return self._check_day(epoch, hour) > self._check_day(self._last_epoch, hour)

    def tick(self, now: float, wall: float, hour: int, limit: int) -> bool:
        """Run the daily check when it is due; True when it ran."""
        epoch = int(wall)
        clock = epoch if dmc_clock_set(epoch) else 0
        if self._last is None:
            self._last, self._last_epoch = now, clock
            return False
        due = self._due(now, epoch, hour)
        if not due:
            if self._last_epoch == 0:
                # The first set clock only marks where the period is.
                self._last_epoch = clock
            return False
        self._held = {h for h, n in self._count.items() if n > limit}
        self._count.clear()
        self._last, self._last_epoch, self._checked = now, clock, True
        return True

    def allow(self, channel_hash: int, limit: int) -> bool:
        """Count one packet on an unlisted channel; may it be relayed?"""
        count = self._count.get(channel_hash, 0) + 1
        self._count[channel_hash] = count
        return channel_hash not in self._held and count <= limit

    def rows(self, limit: int) -> list[dict]:
        """``formatList``: every byte with a count or a block, blocked ones first."""
        rows = [
            {
                "hash": f"{h:02x}",
                "count": self._count.get(h, 0),
                "state": "held"
                if h in self._held
                else "over"
                if self._count.get(h, 0) > limit
                else "ok",
            }
            for h in sorted(self._count.keys() | self._held)
        ]
        return sorted(rows, key=lambda r: (r["state"] == "ok", -r["count"]))

    def secs_to_next_check(self, now: float, wall: float, hour: int) -> int:
        """About how long until the next check, for display."""
        epoch = int(wall)
        gap = now - (now if self._last is None else self._last)
        if not dmc_clock_set(epoch):
            return int(max(0.0, self.UPTIME_PERIOD - gap))
        held_back = max(0.0, self.CHECK_MIN_GAP - gap) if self._checked else 0.0
        if self._last_epoch and self._check_day(epoch, hour) > self._check_day(
            self._last_epoch, hour
        ):
            secs = held_back
        else:
            secs = max(DAY - (epoch - hour * 3600) % DAY, held_back)
        return int(min(secs, max(0.0, self.CHECK_MAX_GAP - gap)))


class AdvertTimes:
    """``AdvertTime.h``: the newest advert timestamp relayed per node.

    The firmware keeps a 256-slot table of salted key hashes. The host keeps the full
    public keys, so no other node can stand in for one; past the cap the node relayed
    longest ago is forgotten.
    """

    def __init__(self) -> None:
        self._last: OrderedDict[bytes, int] = OrderedDict()

    def clear(self) -> None:
        self._last.clear()

    @property
    def count(self) -> int:
        return len(self._last)

    @staticmethod
    def _ahead(stamp: int, now: int, skew_minutes: int) -> bool:
        """Too far ahead of our clock; never while that clock is unset."""
        return dmc_clock_set(now) and stamp > now + skew_minutes * 60

    def check(
        self, key: bytes, stamp: int, wall: float, skew_minutes: int
    ) -> AdvertTimeVerdict | None:
        """Judge one advert; records nothing."""
        now = int(wall)
        if self._ahead(stamp, now, skew_minutes):
            return "future"
        if not dmc_clock_set(stamp):
            return None  # as the firmware
        last = self._last.get(key)
        # A stamp recorded while our own clock was unset may lie far ahead: ignore it then.
        if last is None or self._ahead(last, now, skew_minutes) or stamp > last:
            return None
        return "replay"

    def record(
        self, key: bytes, stamp: int, wall: float, skew_minutes: int
    ) -> tuple[bytes, int, int | None] | None:
        """Remember the stamp of an advert that is relayed. Returns what ``give_back`` takes."""
        if not dmc_clock_set(stamp):
            return None
        last = self._last.get(key)
        changed = last is None or stamp > last or self._ahead(last, int(wall), skew_minutes)
        if changed:
            self._last[key] = stamp
        self._last.move_to_end(key)
        while len(self._last) > DMC_ADVERT_CACHE_SIZE:
            self._last.popitem(last=False)
        return (key, stamp, last) if changed else None

    def give_back(self, key: bytes, stamp: int, before: int | None) -> None:
        """That advert was not sent after all; a newer one since then stays."""
        if self._last.get(key) != stamp:
            return
        if before is None:
            del self._last[key]
        else:
            self._last[key] = before
