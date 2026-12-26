"""Periods from hourly counts: when did a count stand out against its own normal?"""

import math
from statistics import median
from typing import NamedTuple

HOUR = 3600
# A wave ends when the count stays under the level for this many whole hours.
QUIET_HOURS = 2


class Wave(NamedTuple):
    start: int
    end: int
    peak: int


def level(values: list[int], *, multiple: float, minimum: int) -> int:
    """The count an hour must reach: ``multiple`` times the median, at least ``minimum``."""
    normal = median(values) if values else 0
    return max(minimum, math.ceil(multiple * normal))


def fill(series: dict[int, int], start: int, now: int) -> list[int]:
    """The count of every whole hour from ``start`` up to the running one."""
    return [series.get(hour, 0) for hour in range(start - start % HOUR, now - now % HOUR, HOUR)]


def periods(series: dict[int, int], *, level: int, now: int) -> list[Wave]:
    """Runs of hours at ``level`` or above; a shorter quiet gap stays inside one."""
    found: list[Wave] = []
    for hour in sorted(h for h, count in series.items() if count >= level):
        end = min(hour + HOUR, now)
        if found and hour - found[-1].end < QUIET_HOURS * HOUR:
            last = found[-1]
            found[-1] = Wave(last.start, end, max(last.peak, series[hour]))
        else:
            found.append(Wave(hour, end, series[hour]))
    return found
