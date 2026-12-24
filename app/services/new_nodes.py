"""Nodes heard for the first time, counted per local hour, day, week or month.

Reads ``contacts.first_seen`` only. Buckets follow the caller's time zone (an
IANA name, normally the browser's), so a "day" starts at local midnight and a
daylight saving day is 23 or 25 hours long. A node whose contact was deleted no
longer counts.
"""

import time
from bisect import bisect_right
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.models import NewNodeBucket, NewNodePeak, NewNodesResponse, NewNodesWindow
from app.repository.contacts import ContactRepository

HOURS_24H = 24
DAYS = {"7d": 7, "30d": 30}
#: "All" shows days up to this span, then weeks, then months.
MAX_DAY_SPAN = 90
MAX_WEEK_SPAN = 730
PEAK_NAMES = 5

BucketUnit = Literal["hour", "day", "week", "month"]


def resolve_zone(name: str | None) -> tuple[str, tzinfo]:
    """The zone to bucket in; UTC when the name is missing or unknown."""
    if name:
        try:
            return name, ZoneInfo(name)
        except (ZoneInfoNotFoundError, ValueError, OSError):
            pass
    return "UTC", UTC


def _midnight(day: date, zone: tzinfo) -> int:
    return int(datetime(day.year, day.month, day.day, tzinfo=zone).timestamp())


def _next_month(day: date) -> date:
    return date(day.year + day.month // 12, day.month % 12 + 1, 1)


def _edges(window: str, now: int, first: int | None, zone: tzinfo) -> tuple[BucketUnit, list[int]]:
    """Bucket unit and edges: n buckets have n + 1 edges, the last one past now."""
    local = datetime.fromtimestamp(now, zone)
    if window == "24h":
        hour = int(local.replace(minute=0, second=0, microsecond=0).timestamp())
        return "hour", [hour + i * 3600 for i in range(1 - HOURS_24H, 2)]

    today = local.date()
    unit: BucketUnit
    if window in DAYS:
        unit, day = "day", today - timedelta(days=DAYS[window] - 1)
    else:
        if first is None:
            return "day", []
        day = datetime.fromtimestamp(first, zone).date()
        span = (today - day).days + 1
        if span <= MAX_DAY_SPAN:
            unit = "day"
        elif span <= MAX_WEEK_SPAN:
            unit, day = "week", day - timedelta(days=day.weekday())
        else:
            unit, day = "month", day.replace(day=1)

    days = [day]
    while days[-1] <= today:
        previous = days[-1]
        if unit == "month":
            days.append(_next_month(previous))
        else:
            days.append(previous + timedelta(days=7 if unit == "week" else 1))
    return unit, [_midnight(d, zone) for d in days]


async def get_new_nodes(
    window: NewNodesWindow,
    tz: str | None,
    node_type: int | None = None,
    now: int | None = None,
) -> NewNodesResponse:
    now = int(time.time()) if now is None else now
    zone_name, zone = resolve_zone(tz)

    since: int | None = None
    if window != "all":
        since = _edges(window, now, None, zone)[1][0]
    rows = await ContactRepository.get_first_heard(since=since, until=now, node_type=node_type)

    unit, edges = _edges(window, now, rows[0]["first_seen"] if rows else None, zone)
    members: list[list[str]] = [[] for _ in edges[1:]]
    for row in rows:
        members[bisect_right(edges, row["first_seen"]) - 1].append(
            row["name"] or row["public_key"][:12]
        )

    buckets = [
        NewNodeBucket(start=edges[i], end=edges[i + 1], count=len(names))
        for i, names in enumerate(members)
    ]
    peak = None
    if rows:
        # On a tie the most recent bucket wins.
        index = max(range(len(members)), key=lambda i: (len(members[i]), i))
        peak = NewNodePeak(
            start=edges[index],
            count=len(members[index]),
            names=members[index][:PEAK_NAMES],
        )
    return NewNodesResponse(
        window=window,
        bucket=unit,
        timezone=zone_name,
        total=len(rows),
        buckets=buckets,
        peak=peak,
    )
