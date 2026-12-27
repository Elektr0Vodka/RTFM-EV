"""Before and after an event: the same stored values on both sides of it (plan 49).

Read only: stored rows, no radio command, no polling, no write. It reports a
difference of medians, never a cause.

Windows are lengths in seconds, so 3 days is 72 hours across a clock change too.
"Before" ends at the event's start and "after" begins at its end (at the start
for a moment); a period's own time is in neither. Both sides get the same length:
the shorter of what there is, cut by the running time or by the retention
settings, and rounded down to whole days so both cover the same hours of the day
(to whole hours under a day).

One point is, by ``kind``:

- ``hour``: one hour, numbered from the start of its window. A count (packets,
  messages) only for an hour in which the radio statistics were recorded in at
  least 45 minutes: without them a quiet hour and a missed one look the same. An
  airtime or error value only when counter pairs cover 45 minutes of the hour.
  Noise floor and battery: the mean of the hour.
- ``reading``: one stored value of a node.
- ``rate``: a node's cumulative counter between two stored readings.
"""

from __future__ import annotations

import statistics
import time
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal

from app.models import (
    AppSettings,
    EventImpact,
    EventMark,
    ImpactMetric,
    ImpactResult,
    ImpactSide,
)
from app.repository import AppSettingsRepository
from app.repository.airtime_history import AirtimeHistoryRepository
from app.repository.event_impact import EventImpactRepository, TelemetrySource
from app.repository.event_marks import EventMarkRepository
from app.repository.radio_identities import StatScope
from app.services.airtime_util import GAP_SANITY_MULTIPLE, counter_pairs
from app.services.radio_stats import STATS_SAMPLE_INTERVAL_SECONDS
from app.services.retention_pruner import PACKET_TYPE_MINUTES_RETENTION_DAYS
from app.snmp.mib import ENTRIES as SNMP_ENTRIES

WINDOW_DAYS = (1, 3, 7)
HOUR = 3600
DAY = 86400
# Points each side needs before a difference is shown.
MIN_POINTS = {"hour": 12, "reading": 5, "rate": 5}
HOUR_COVERED_SECONDS = 45 * 60
# The longest scheduled telemetry interval is 24 hours.
COUNTER_MAX_GAP = 26 * HOUR
# Readings closer than this make a rate that is mostly rounding.
COUNTER_MIN_GAP = 60
# A period longer than this is shown by its last days only.
DURING_MAX_DAYS = 31
# The hours of the longest period (31 days) all fit.
GRAPH_POINTS = 750
OTHER_EVENTS_MAX = 50

OWN_METRICS = ("packets", "noise_floor", "tx_airtime", "rx_airtime", "rx_errors", "battery")

# Node telemetry. Counters only go up until the node restarts; anything not
# named here (uptime, on/off switches, limits, text) is not offered.
_REPEATER_GAUGES = (
    "battery_volts",
    "noise_floor_dbm",
    "last_rssi_dbm",
    "last_snr_db",
    "tx_queue_len",
    "neighbor_count",
)
_REPEATER_COUNTERS = (
    "packets_received",
    "packets_sent",
    "airtime_seconds",
    "rx_airtime_seconds",
    "sent_flood",
    "sent_direct",
    "recv_flood",
    "recv_direct",
    "flood_dups",
    "direct_dups",
    "full_events",
    "recv_errors",
    "room_posted",
    "room_post_pushes",
)
_SNMP_GAUGES = (
    "battery_mv",
    "mcu_temp_c",
    "noise_floor",
    "last_rssi",
    "last_snr",
    "tx_queue_len",
    "tx_duty_percent",
    "neighbour_count",
    "free_heap",
    "min_free_heap",
    "max_alloc",
    "internal_free",
    "psram_free",
    "wifi_rssi",
    "mqtt_queue_depth",
)
# The first firmware release's counters are not marked as such in the MIB table.
_SNMP_COUNTERS = (
    "packets_recv",
    "packets_sent",
    "recv_errors",
    "sent_flood",
    "sent_direct",
    "recv_flood",
    "recv_direct",
    "total_air_time_secs",
    "mqtt_skipped_publishes",
    *(e.key for e in SNMP_ENTRIES if e.kind == "counter"),
)
_GAUGES = {"repeater_telemetry": _REPEATER_GAUGES, "snmp": _SNMP_GAUGES, "contact_telemetry": ()}
_COUNTERS = {
    "repeater_telemetry": _REPEATER_COUNTERS,
    "snmp": tuple(dict.fromkeys(_SNMP_COUNTERS)),
    "contact_telemetry": (),
}
# Counters of seconds of airtime: their rate reads as a share of the time.
AIRTIME_COUNTERS = frozenset(
    {"airtime_seconds", "rx_airtime_seconds", "total_air_time_secs", "rx_air_time_secs"}
)
_UPTIME = {"repeater_telemetry": "uptime_seconds", "snmp": "uptime_secs"}
# Values a node sends (or the app stores) when it has no reading.
_NO_READING = {
    "battery_volts": 0,
    "noise_floor_dbm": 0,
    "last_rssi_dbm": 0,
    "battery_mv": 0,
    "noise_floor": 0,
    "last_rssi": 0,
    "mcu_temp_c": -127,
}

Points = list[tuple[int, float]]
Cut = Literal["future", "retention"]
Kind = Literal["hour", "reading", "rate"]


def _floor_minute(ts: int) -> int:
    return ts - ts % 60


def _ceil_minute(ts: int) -> int:
    return -(-ts // 60) * 60


def _whole(seconds: int) -> int:
    """Whole days; under a day, whole hours."""
    step = DAY if seconds >= DAY else HOUR
    return max(0, seconds - seconds % step)


@dataclass(frozen=True)
class Anchors:
    """Where the windows hang."""

    before_end: int
    after_start: int | None
    # Why there is no "after": the event still runs, or is not over yet.
    after_reason: Literal["running", "not_over"] | None = None
    during: tuple[int, int] | None = None


def anchors(event: EventMark, now: int) -> Anchors:
    now = _floor_minute(now)
    start = min(_floor_minute(event.starts_at), now)
    if event.ongoing:
        return Anchors(start, None, "running", (start, now) if now > start else None)
    end = _ceil_minute(event.ends_at if event.ends_at is not None else event.starts_at)
    is_period = event.ends_at is not None and event.ends_at > event.starts_at
    during = (start, min(end, now)) if is_period and min(end, now) > start else None
    if end >= now:
        return Anchors(start, None, "not_over", during)
    return Anchors(start, end, None, during)


@dataclass(frozen=True)
class Windows:
    before: tuple[int, int] | None
    after: tuple[int, int] | None
    comparable: bool
    cut: list[Cut]


def windows(anchor: Anchors, days: int, cutoff: int, now: int) -> Windows:
    """The two windows of a metric whose data goes back to ``cutoff`` (0: all of it)."""
    length = days * DAY
    now = _floor_minute(now)
    cutoff = _ceil_minute(cutoff) if cutoff > 0 else 0
    cut: set[Cut] = set()
    before_from = max(anchor.before_end - length, cutoff)
    before_length = max(0, anchor.before_end - before_from)
    if before_from > anchor.before_end - length:
        cut.add("retention")
    after_from = None
    after_length = 0
    if anchor.after_start is not None:
        after_from = max(anchor.after_start, cutoff)
        after_length = max(0, min(anchor.after_start + length, now) - after_from)
        if anchor.after_start + length > now:
            cut.add("future")
        if after_from > anchor.after_start:
            cut.add("retention")
    both = _whole(min(before_length, after_length))
    # Not comparable: each side that has something is shown with its own length.
    before_length = both or _whole(before_length)
    after_length = both or _whole(after_length)
    return Windows(
        before=(anchor.before_end - before_length, anchor.before_end) if before_length else None,
        after=(after_from, after_from + after_length)
        if after_from is not None and after_length
        else None,
        comparable=both > 0,
        cut=sorted(cut),
    )


def quartiles(values: list[float]) -> tuple[float | None, float | None, float | None]:
    """25th percentile, median and 75th, interpolating between the two nearest."""
    if not values:
        return None, None, None
    if len(values) == 1:
        return values[0], values[0], values[0]
    q1, median, q3 = statistics.quantiles(values, n=4, method="inclusive")
    return q1, median, q3


def _side(window: tuple[int, int], points: Points) -> ImpactSide:
    q1, median, q3 = quartiles([value for _, value in points])
    step = -(-len(points) // GRAPH_POINTS) if len(points) > GRAPH_POINTS else 1
    return ImpactSide(
        start=window[0],
        end=window[1],
        count=len(points),
        median=median,
        q1=q1,
        q3=q3,
        points=points[::step],
    )


def _hours(window: tuple[int, int]) -> range:
    return range((window[1] - window[0]) // HOUR)


def _hourly(window: tuple[int, int], values: dict[int, float], hours: Iterable[int]) -> Points:
    """Points at the middle of each hour that has a value."""
    start = window[0]
    return [(start + h * HOUR + HOUR // 2, values[h]) for h in hours if h in values]


def airtime_hours(window: tuple[int, int], samples: list[dict], metric: str) -> Points:
    """TX or RX airtime %, or RX errors per hour, for the hours that counter
    pairs cover well enough."""
    start = window[0]
    seconds: dict[int, int] = {}
    totals: dict[int, int] = {}
    for a, b, dt in counter_pairs(
        samples, GAP_SANITY_MULTIPLE * STATS_SAMPLE_INTERVAL_SECONDS, ("tx_air_secs", "rx_air_secs")
    ):
        if metric == "tx_airtime":
            delta = b["tx_air_secs"] - a["tx_air_secs"]
        elif metric == "rx_airtime":
            # OpenHop reports a fixed 0 here: that is "not reported", not quiet.
            if a["rx_air_secs"] == 0 and b["rx_air_secs"] == 0:
                continue
            delta = b["rx_air_secs"] - a["rx_air_secs"]
        else:
            first, last = a.get("recv_errors"), b.get("recv_errors")
            if first is None or last is None or last < first:
                continue
            delta = last - first
        hour = (a["timestamp"] - start) // HOUR
        seconds[hour] = seconds.get(hour, 0) + dt
        totals[hour] = totals.get(hour, 0) + delta
    values = {}
    for hour, covered in seconds.items():
        if covered < HOUR_COVERED_SECONDS:
            continue
        if metric == "rx_errors":
            values[hour] = totals[hour] * HOUR / covered
        else:
            values[hour] = min(100.0, 100.0 * totals[hour] / covered)
    return _hourly(window, values, _hours(window))


def _number(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value)


def _value(data: dict, key: str, channel: int | None) -> float | None:
    if channel is None:
        value = _number(data.get(key))
        return None if value is None or value == _NO_READING.get(key) else value
    sensors = data.get("lpp_sensors")
    for sensor in sensors if isinstance(sensors, list) else []:
        if (
            isinstance(sensor, dict)
            and sensor.get("type_name") == key
            and sensor.get("channel") == channel
        ):
            return _number(sensor.get("value"))
    return None


def counter_rates(rows: list[tuple[int, dict]], key: str, uptime_key: str | None) -> Points:
    """The counter's rate between stored readings: per hour, or % of the time
    for airtime seconds. A pair across a restart is left out."""
    samples = [
        {"timestamp": ts, key: value, "uptime": _number(data.get(uptime_key or ""))}
        for ts, data in rows
        if (value := _number(data.get(key))) is not None
    ]
    points: Points = []
    for a, b, dt in counter_pairs(samples, COUNTER_MAX_GAP, (key,)):
        if dt < COUNTER_MIN_GAP:
            continue
        first, last = a["uptime"], b["uptime"]
        # A counter that started again may have passed the old value already.
        if first and last and (last < first or last < dt - 120):
            continue
        delta = b[key] - a[key]
        if key in AIRTIME_COUNTERS:
            points.append((a["timestamp"], min(100.0, 100.0 * delta / dt)))
        else:
            points.append((a["timestamp"], delta * HOUR / dt))
    return points


def telemetry_metrics(source: TelemetrySource, rows: list[tuple[int, dict]]) -> list[ImpactMetric]:
    """The values these readings hold, each once."""
    found: dict[str, ImpactMetric] = {}

    def add(key: str, channel: int | None, kind: Kind) -> None:
        metric_id = f"{source}:{key}:{'' if channel is None else channel}"
        if metric_id not in found:
            found[metric_id] = ImpactMetric(
                id=metric_id, source=source, key=key, channel=channel, kind=kind
            )

    for _, data in rows:
        for key in _GAUGES[source]:
            if _value(data, key, None) is not None:
                add(key, None, "reading")
        for key in _COUNTERS[source]:
            if _number(data.get(key)) is not None:
                add(key, None, "rate")
        sensors = data.get("lpp_sensors")
        for sensor in sensors if isinstance(sensors, list) else []:
            if not isinstance(sensor, dict) or _number(sensor.get("value")) is None:
                continue
            type_name, channel = sensor.get("type_name"), sensor.get("channel")
            if isinstance(type_name, str) and isinstance(channel, int):
                add(type_name, channel, "reading")
    return list(found.values())


def _cutoff(days: int, now: int) -> int:
    return now - days * DAY if days > 0 else 0


@dataclass
class _Context:
    """What one request reads: the subject, its settings, and rows read once."""

    event: EventMark
    anchor: Anchors
    days: int
    now: int
    settings: AppSettings
    scope: StatScope = field(default_factory=StatScope)
    # False: an own radio this install has no statistics of.
    radio_known: bool = True
    _rows: dict[tuple[str, int, int], list[tuple[int, dict]]] = field(default_factory=dict)
    # The three airtime metrics share one read per window.
    _airtime: dict[tuple[int, int], list[dict]] = field(default_factory=dict)

    @property
    def key(self) -> str:
        return self.event.subject_key or ""

    def spans(self) -> list[tuple[int, int]]:
        """The requested windows, before any cut: where to look for stored values."""
        length = self.days * DAY
        spans = [(self.anchor.before_end - length, self.anchor.before_end)]
        if self.anchor.during:
            spans.append(self.anchor.during)
        if self.anchor.after_start is not None:
            spans.append((self.anchor.after_start, min(self.anchor.after_start + length, self.now)))
        return spans

    async def telemetry(
        self, source: TelemetrySource, window: tuple[int, int]
    ) -> list[tuple[int, dict]]:
        cache = (source, *window)
        if cache not in self._rows:
            self._rows[cache] = await EventImpactRepository.telemetry(source, self.key, *window)
        return self._rows[cache]

    async def airtime(self, window: tuple[int, int]) -> list[dict]:
        if window not in self._airtime:
            start, end = window
            self._airtime[window] = await AirtimeHistoryRepository.get_range(
                start, end - 1, self.scope
            )
        return self._airtime[window]

    async def available(self) -> list[ImpactMetric]:
        subject = self.event.subject_type
        if subject == "channel":
            for window in self.spans():
                if await EventImpactRepository.has_messages(self.key, *window):
                    return [
                        ImpactMetric(
                            id="channel:messages:", source="channel", key="messages", kind="hour"
                        )
                    ]
            return []
        if subject == "contact":
            return await self._node_metrics()
        if not self.radio_known:
            return []
        found = []
        for name in OWN_METRICS:
            for window in self.spans():
                if await EventImpactRepository.has_rows(name, *window, self.scope):
                    found.append(
                        ImpactMetric(id=f"own:{name}:", source="own", key=name, kind="hour")
                    )
                    break
        return found

    async def _node_metrics(self) -> list[ImpactMetric]:
        found: dict[str, ImpactMetric] = {}
        for window in self.spans():
            if await EventImpactRepository.direct_snr(self.key, *window):
                found["link:snr:"] = ImpactMetric(
                    id="link:snr:", source="link", key="snr", kind="reading"
                )
                break
        for source in ("repeater_telemetry", "contact_telemetry", "snmp"):
            for window in self.spans():
                for metric in telemetry_metrics(source, await self.telemetry(source, window)):
                    found.setdefault(metric.id, metric)
        return list(found.values())

    async def cutoff(self, metric: ImpactMetric) -> int:
        """How far back this metric's data goes by the retention settings; 0: all."""
        s, now = self.settings, self.now
        # Counts also need the radio statistics that show the app was listening.
        sample_days = (
            s.noise_floor_retention_days,
            s.battery_retention_days,
            s.airtime_retention_days,
        )
        listening = 0 if 0 in sample_days else _cutoff(max(sample_days), now)
        if metric.source == "channel":
            return max(_cutoff(s.message_retention_days, now), listening)
        if metric.source == "link":
            return _cutoff(s.link_signal_retention_days, now)
        if metric.source == "own":
            if metric.key == "packets":
                return max(_cutoff(PACKET_TYPE_MINUTES_RETENTION_DAYS, now), listening)
            days = {
                "noise_floor": s.noise_floor_retention_days,
                "battery": s.battery_retention_days,
            }.get(metric.key, s.airtime_retention_days)
            return _cutoff(days, now)
        cutoff = _cutoff(s.telemetry_retention_days, now)
        # SNMP history has no row cap.
        if metric.source != "snmp" and s.telemetry_max_rows_per_node > 0:
            oldest = await EventImpactRepository.oldest_if_capped(
                metric.source, self.key, s.telemetry_max_rows_per_node
            )
            cutoff = max(cutoff, oldest or 0)
        return cutoff

    async def points(self, metric: ImpactMetric, window: tuple[int, int]) -> Points:
        start, end = window
        if metric.source == "channel":
            counts = await EventImpactRepository.messages_by_hour(self.key, start, end)
            return await self._counted(window, counts)
        if metric.source == "link":
            return await EventImpactRepository.direct_snr(self.key, start, end)
        if metric.source == "own":
            if metric.key == "packets":
                return await self._counted(
                    window, await EventImpactRepository.packets_by_hour(start, end)
                )
            if metric.key in ("noise_floor", "battery"):
                values = await EventImpactRepository.level_by_hour(
                    metric.key, start, end, self.scope
                )
                if metric.key == "battery":
                    values = {hour: mv / 1000 for hour, mv in values.items()}
                return _hourly(window, values, _hours(window))
            return airtime_hours(window, await self.airtime(window), metric.key)
        rows = await self.telemetry(metric.source, window)
        if metric.kind == "rate":
            return counter_rates(rows, metric.key, _UPTIME.get(metric.source))
        return [
            (ts, value)
            for ts, data in rows
            if (value := _value(data, metric.key, metric.channel)) is not None
        ]

    async def _counted(self, window: tuple[int, int], counts: dict[int, int]) -> Points:
        """Counts of the hours the app was listening; 0 when nothing came in one."""
        listened = await EventImpactRepository.listened_hours(
            *window, self.scope, HOUR_COVERED_SECONDS // 60
        )
        values = {hour: float(counts.get(hour, 0)) for hour in listened}
        return _hourly(window, values, _hours(window))

    async def result(self, metric: ImpactMetric) -> ImpactResult:
        cutoff = await self.cutoff(metric)
        both = windows(self.anchor, self.days, cutoff, self.now)
        minimum = MIN_POINTS[metric.kind]
        out = ImpactResult(metric=metric.id, min_points=minimum, cut=both.cut)
        if both.before:
            out.before = _side(both.before, await self.points(metric, both.before))
        if both.after:
            out.after = _side(both.after, await self.points(metric, both.after))
        if self.anchor.during:
            start, end = self.anchor.during
            window = (max(start, end - DURING_MAX_DAYS * DAY, _ceil_minute(max(cutoff, 0))), end)
            if window[1] > window[0]:
                out.during = _side(window, await self.points(metric, window))
        if self.anchor.after_reason:
            out.reason = self.anchor.after_reason
        elif not both.comparable or out.before is None or out.after is None:
            out.reason = "no_window"
        elif out.before.count < minimum or out.after.count < minimum:
            out.reason = "too_few"
        elif out.before.median is not None and out.after.median is not None:
            out.difference = out.after.median - out.before.median
        return out


async def compare(
    event: EventMark, days: int, wanted: list[str], now: int | None = None
) -> EventImpact:
    """The windows of ``event``: the metrics stored for its subject, results for
    the ``wanted`` ids among them, and the other events of the same time."""
    now = int(time.time()) if now is None else now
    ctx = _Context(
        event=event,
        anchor=anchors(event, now),
        days=days,
        now=_floor_minute(now),
        settings=await AppSettingsRepository.get(),
    )
    if event.subject_type == "radio":
        ids = await EventImpactRepository.radio_ids(ctx.key)
        ctx.scope = StatScope(ids=ids)
        ctx.radio_known = bool(ids)
    metrics = await ctx.available()
    results = [await ctx.result(metric) for metric in metrics if metric.id in set(wanted)]

    spans = ctx.spans()
    span = (spans[0][0], max(end for _, end in spans))
    page = await EventMarkRepository.list(
        start_ts=span[0], end_ts=span[1], oldest_first=True, limit=OTHER_EVENTS_MAX + 1
    )
    own = 1 if span[0] <= event.starts_at <= span[1] else 0
    others = [
        other.model_copy(update={"note": None}) for other in page.items if other.id != event.id
    ][:OTHER_EVENTS_MAX]

    radios_differ = False
    anchor = ctx.anchor
    if (
        any(result.metric.startswith("own:") for result in results)
        and anchor.after_start is not None
    ):
        length = days * DAY
        first = await EventImpactRepository.radios_in(
            anchor.before_end - length, anchor.before_end, ctx.scope
        )
        second = await EventImpactRepository.radios_in(
            anchor.after_start, min(anchor.after_start + length, ctx.now), ctx.scope
        )
        radios_differ = bool(first and second) and first != second

    return EventImpact(
        event=event,
        days=days,
        now=now,
        metrics=metrics,
        results=results,
        other_events=others,
        other_total=max(len(others), page.total - own),
        radios_differ=radios_differ,
    )
