"""Node watch (plan 35): pure rules for silent, low battery and SNR drop.

Passive: every input is data already heard and stored (contact last seen and
last advert, the relay last-hop reception history, stored telemetry). Nothing
here, nor in ``app/services/node_watch.py``, transmits.

Each rule returns a :class:`Decision`: raise (``fire``), clear an open event,
or nothing. The caller holds the state machine per (node, kind): an open event
blocks a second alert for the same condition (re-alert guard); a clear needs a
margin past the threshold (hysteresis) so a value near the line does not flap.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Any, Literal

HOUR = 3600
DAY = 86400

CONTACT_TYPE_REPEATER = 2
CONTACT_TYPE_ROOM = 3
RELAY_TYPES = frozenset({CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM})

# Silent: repeaters and room servers are fixed infrastructure that adverts and
# relays; companions, sensors and unknown types come and go, so they wait longer.
SILENT_HOURS_INFRA = 24
SILENT_HOURS_OTHER = 72

DEFAULT_BATTERY_PCT = 20
DEFAULT_BATTERY_VOLTS = 3.5
# A battery event clears once every set threshold is passed by this much.
BATTERY_CLEAR_MARGIN_PCT = 5
BATTERY_CLEAR_MARGIN_VOLTS = 0.1
# Readings older than this are not judged (no raise, no clear).
BATTERY_MAX_AGE = 7 * DAY

DEFAULT_SNR_DROP_DB = 6.0
DEFAULT_SNR_MIN_SAMPLES = 20
SNR_RECENT_WINDOW = DAY
SNR_BASELINE_WINDOW = 7 * DAY
# An SNR event clears once the drop is this much smaller than the threshold.
SNR_CLEAR_MARGIN_DB = 2.0

# A condition raised again within this time of the previous raise of the same
# (node, kind) is stored without push or Buddy.
RE_ALERT_COOLDOWN = 6 * HOUR

WatchKind = Literal["silent", "battery", "snr"]
WATCH_KINDS: tuple[WatchKind, ...] = ("silent", "battery", "snr")


def default_silent_hours(contact_type: int | None) -> int:
    return SILENT_HOURS_INFRA if contact_type in RELAY_TYPES else SILENT_HOURS_OTHER


# Battery voltage to percent: the same curves as the frontend's
# ``frontend/src/utils/batteryDisplay.ts`` (LiPo OCV table, linear ranges for
# the other chemistries). Keep both in step.
_LIPO_OCV: tuple[tuple[int, int], ...] = (
    (4190, 100),
    (4050, 90),
    (3990, 80),
    (3890, 70),
    (3800, 60),
    (3720, 50),
    (3630, 40),
    (3530, 30),
    (3420, 20),
    (3300, 10),
    (3100, 0),
)
_LINEAR_RANGES: dict[str, tuple[int, int]] = {
    "lifepo4": (2600, 3650),
    "lipo_hv": (3000, 4350),
    "nmc": (3000, 4200),
}


def battery_percent(volts: float, chemistry: str | None) -> int:
    """Battery percent for a reading in volts (``chemistry`` None = LiPo)."""
    mv = volts * 1000
    if chemistry in _LINEAR_RANGES:
        low, high = _LINEAR_RANGES[chemistry]
        if mv <= low:
            return 0
        if mv >= high:
            return 100
        return round((mv - low) / (high - low) * 100)
    if mv >= _LIPO_OCV[0][0]:
        return 100
    if mv <= _LIPO_OCV[-1][0]:
        return 0
    for (high_mv, high_pct), (low_mv, low_pct) in zip(_LIPO_OCV, _LIPO_OCV[1:], strict=False):
        if mv >= low_mv:
            return round(low_pct + (mv - low_mv) / (high_mv - low_mv) * (high_pct - low_pct))
    return 0


@dataclass(frozen=True)
class Decision:
    """``fire``: raise with ``value`` and ``detail``; ``clear``: close the open event."""

    action: Literal["fire", "clear"]
    value: float | None = None
    detail: dict[str, Any] = field(default_factory=dict)


# --- silent -----------------------------------------------------------------


def check_silent(
    *,
    last_heard: int | None,
    listening_since: int | None,
    now: int,
    hours: int,
    open_detail: dict[str, Any] | None,
) -> Decision | None:
    """Silent for ``hours``; cleared ("back") when heard after the raise.

    Silence only counts while we were listening: ``listening_since`` is when
    the radio was last (re)connected (None = not connected now, so no raise).
    That keeps a backend restart or a radio outage from raising every watch.
    """
    if open_detail is not None:
        before = open_detail.get("last_heard")
        if last_heard is not None and (before is None or last_heard > int(before)):
            return Decision("clear", value=float(last_heard), detail={"last_heard": last_heard})
        return None
    if listening_since is None:
        return None
    reference = max(last_heard or 0, listening_since)
    quiet = now - reference
    if quiet < hours * HOUR:
        return None
    # The value is the time since last heard (longer than ``quiet`` after an outage).
    since = now - last_heard if last_heard is not None else quiet
    return Decision(
        "fire",
        value=round(since / HOUR, 1),
        detail={"last_heard": last_heard, "hours": hours},
    )


# --- battery ----------------------------------------------------------------


def check_battery(
    *,
    volts: float | None,
    reading_at: int | None,
    chemistry: str | None,
    now: int,
    pct_threshold: int | None,
    volts_threshold: float | None,
    is_open: bool,
) -> Decision | None:
    """At or under either threshold raises; every set threshold plus a margin clears."""
    if volts is None or reading_at is None or now - reading_at > BATTERY_MAX_AGE:
        return None
    if pct_threshold is None and volts_threshold is None:
        return None
    pct = battery_percent(volts, chemistry)
    detail = {"volts": round(volts, 3), "pct": pct, "reading_at": reading_at}
    if is_open:
        pct_ok = pct_threshold is None or pct >= pct_threshold + BATTERY_CLEAR_MARGIN_PCT
        volts_ok = volts_threshold is None or volts >= volts_threshold + BATTERY_CLEAR_MARGIN_VOLTS
        if pct_ok and volts_ok:
            return Decision("clear", value=round(volts, 3), detail=detail)
        return None
    low_pct = pct_threshold is not None and pct <= pct_threshold
    low_volts = volts_threshold is not None and volts <= volts_threshold
    if low_pct or low_volts:
        return Decision("fire", value=round(volts, 3), detail=detail)
    return None


# --- SNR --------------------------------------------------------------------


@dataclass(frozen=True)
class SnrBucket:
    """One hour of last-hop receptions relayed by the node (sums over hash widths)."""

    bucket_ts: int
    snr_sum: float
    snr_count: int


@dataclass(frozen=True)
class SnrMeasure:
    recent_median: float | None
    recent_samples: int
    baseline_median: float | None
    baseline_samples: int

    @property
    def drop(self) -> float | None:
        if self.recent_median is None or self.baseline_median is None:
            return None
        return round(self.baseline_median - self.recent_median, 1)


def weighted_median(pairs: Iterable[tuple[float, int]]) -> float | None:
    """Median of values, each counted ``weight`` times (here: hourly mean SNR x samples)."""
    items = sorted((value, weight) for value, weight in pairs if weight > 0)
    total = sum(weight for _, weight in items)
    if total == 0:
        return None
    half = total / 2
    running = 0
    for value, weight in items:
        running += weight
        if running >= half:
            return round(value, 1)
    return round(items[-1][0], 1)


def snr_measure(buckets: Iterable[SnrBucket], now: int) -> SnrMeasure:
    """Recent (last 24 h) against baseline (the 7 days before that), as weighted medians.

    The stored history is hourly (``relay_reception_hourly`` plus the newest
    raw receptions), so each hour counts with its mean SNR, weighted by the
    number of receptions in it.
    """
    recent_from = now - SNR_RECENT_WINDOW
    baseline_from = recent_from - SNR_BASELINE_WINDOW
    recent: list[tuple[float, int]] = []
    baseline: list[tuple[float, int]] = []
    for bucket in buckets:
        if bucket.snr_count <= 0:
            continue
        pair = (bucket.snr_sum / bucket.snr_count, bucket.snr_count)
        if bucket.bucket_ts >= recent_from:
            recent.append(pair)
        elif bucket.bucket_ts >= baseline_from:
            baseline.append(pair)
    return SnrMeasure(
        recent_median=weighted_median(recent),
        recent_samples=sum(w for _, w in recent),
        baseline_median=weighted_median(baseline),
        baseline_samples=sum(w for _, w in baseline),
    )


def check_snr(
    measure: SnrMeasure, *, drop_db: float, min_samples: int, is_open: bool
) -> Decision | None:
    """Recent median at least ``drop_db`` under the baseline; both need ``min_samples``."""
    if measure.recent_samples < min_samples or measure.baseline_samples < min_samples:
        return None
    drop = measure.drop
    if drop is None:
        return None
    detail = {
        "recent": measure.recent_median,
        "baseline": measure.baseline_median,
        "recent_samples": measure.recent_samples,
        "baseline_samples": measure.baseline_samples,
        "drop": drop,
    }
    if is_open:
        if drop < drop_db - SNR_CLEAR_MARGIN_DB:
            return Decision("clear", value=drop, detail=detail)
        return None
    if drop >= drop_db:
        return Decision("fire", value=drop, detail=detail)
    return None


# --- relay prefixes ----------------------------------------------------------


def relay_prefixes(public_key: str, contact_type: int | None, others: Iterable[str]) -> list[str]:
    """Last-hop hashes (1 to 3 bytes) that stand for this node in the relay history.

    Only repeaters and room servers relay. A width is used only when no other
    known repeater or room server shares that prefix (``others``: their keys).
    A repeater we have never heard an advert from can still share a 1-byte
    prefix; that is a known limit.
    """
    if contact_type not in RELAY_TYPES:
        return []
    key = public_key.lower()
    other_keys = [k.lower() for k in others if k.lower() != key]
    out: list[str] = []
    for width in (1, 2, 3):
        prefix = key[: width * 2]
        if not any(k.startswith(prefix) for k in other_keys):
            out.append(prefix)
    return out
