"""Limits on what received adverts may add, and the counters that show them.

Kept in memory: how many contacts adverts created in the last hour (seeded from
the database after a start, so a restart does not open the limit again), and
counts since start of what was left out. ``snapshot()`` is what Mesh Health
shows.
"""

from __future__ import annotations

import time
from collections import OrderedDict, deque
from statistics import median

from pydantic import BaseModel

HOUR_SECONDS = 3600

# Looking for old direct messages of a new contact is paused while more new
# contacts than this arrived in the window before it.
AUTO_SCAN_RATE_WINDOW_SECONDS = 600
AUTO_SCAN_MAX_NEW_CONTACTS = 30


# Whether this server's clock agrees with the mesh is read from the adverts
# that were taken: the difference between the time a node put in its advert and
# the time it arrived here, for the last nodes heard (one value per node).
CLOCK_SAMPLE_NODES = 64
CLOCK_MIN_SAMPLES = 5


class IngestGuardSnapshot(BaseModel):
    """Counters of the limits on received adverts (Mesh Health, Adverts tab)."""

    new_contacts_last_hour: int
    new_contacts_per_hour_limit: int
    new_contacts_skipped: int
    new_contacts_skipped_last_hour: int
    older_adverts_ignored: int
    repeated_adverts_ignored: int
    advert_clocks_corrected: int = 0
    route_updates_ignored: int
    auto_scans_run: int
    auto_scans_paused: int
    auto_scan_waiting: int
    auto_scan_paused_now: bool
    counting_since: int


class IngestGuard:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self._created: deque[int] = deque()
        self._skipped: deque[int] = deque()
        self._seeded = False
        self.new_contacts_skipped = 0
        self.older_adverts_ignored = 0
        self.repeated_adverts_ignored = 0
        self.advert_clocks_corrected = 0
        self._clock_offsets: OrderedDict[str, int] = OrderedDict()
        self.route_updates_ignored = 0
        self.auto_scans_run = 0
        self.auto_scans_paused = 0
        self.counting_since = int(time.time())

    def _trim(self, now: int) -> None:
        cutoff = now - HOUR_SECONDS
        for window in (self._created, self._skipped):
            while window and window[0] <= cutoff:
                window.popleft()

    async def _seed(self, now: int) -> None:
        """Count the contacts first heard in the last hour once after a start."""
        if self._seeded:
            return
        self._seeded = True
        from app.repository.contacts import ContactRepository

        stamps = await ContactRepository.first_seen_since(now - HOUR_SECONDS, limit=100000)
        self._created = deque(sorted([*stamps, *self._created]))

    async def allow_new_contact(self, now: int, limit_per_hour: int) -> bool:
        """True when an advert may create a contact now. A refusal is counted."""
        await self._seed(now)
        self._trim(now)
        if limit_per_hour > 0 and len(self._created) >= limit_per_hour:
            self.new_contacts_skipped += 1
            self._skipped.append(now)
            return False
        return True

    def note_new_contact(self, now: int) -> None:
        self._created.append(now)

    def note_advert_clock(
        self, public_key: str, advert_timestamp: int, received_at: int, *, known: bool = True
    ) -> None:
        """Remember how far a node's advert time was from this server's clock.

        Only for a node that has been known for a while (``known``): the nodes
        that decide whether this server's clock is right are not the ones that
        turned up today.
        """
        if not known:
            return
        self._clock_offsets[public_key] = advert_timestamp - received_at
        self._clock_offsets.move_to_end(public_key)
        while len(self._clock_offsets) > CLOCK_SAMPLE_NODES:
            self._clock_offsets.popitem(last=False)

    def clock_agrees_with_mesh(self, margin_seconds: int) -> bool:
        """True when the nodes heard lately carry about the time this server has.

        The middle value of the last nodes' differences has to be within the
        margin; only nodes known for more than a day are counted. False while
        fewer than ``CLOCK_MIN_SAMPLES`` of them were heard (right after a
        start, or on a new install), and False when this server's own clock is off:
        then most nodes look wrong by the same amount.
        """
        if len(self._clock_offsets) < CLOCK_MIN_SAMPLES:
            return False
        return abs(median(self._clock_offsets.values())) <= margin_seconds

    def new_contacts_since(self, since: int) -> int:
        return sum(1 for stamp in self._created if stamp > since)

    def auto_scan_paused(self, now: int) -> bool:
        """True while new contacts arrive faster than the automatic search allows."""
        return (
            self.new_contacts_since(now - AUTO_SCAN_RATE_WINDOW_SECONDS)
            > AUTO_SCAN_MAX_NEW_CONTACTS
        )

    async def snapshot(self, limit_per_hour: int, auto_scan_waiting: int) -> IngestGuardSnapshot:
        now = int(time.time())
        await self._seed(now)
        self._trim(now)
        return IngestGuardSnapshot(
            new_contacts_last_hour=len(self._created),
            new_contacts_per_hour_limit=limit_per_hour,
            new_contacts_skipped=self.new_contacts_skipped,
            new_contacts_skipped_last_hour=len(self._skipped),
            older_adverts_ignored=self.older_adverts_ignored,
            repeated_adverts_ignored=self.repeated_adverts_ignored,
            advert_clocks_corrected=self.advert_clocks_corrected,
            route_updates_ignored=self.route_updates_ignored,
            auto_scans_run=self.auto_scans_run,
            auto_scans_paused=self.auto_scans_paused,
            auto_scan_waiting=auto_scan_waiting,
            auto_scan_paused_now=self.auto_scan_paused(now),
            counting_since=self.counting_since,
        )


ingest_guard = IngestGuard()
