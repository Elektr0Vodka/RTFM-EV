"""The spam wave history a spam site publishes, as events.

The file is the site's ``data/data.json``. Only ``core.timeline`` is read, one
row a day, and of a row only the day and the counts named here. The file also
holds names and message texts elsewhere; none of that is looked at or kept.

The other end is not trusted: size, row count, types and ranges are checked, and
a file that does not fit is refused whole. Nothing here opens a connection
(``app/services/spam_site_fetch.py`` does).
"""

import json
from collections.abc import Collection
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from typing import NamedTuple

from app.event_sources.model import Candidate
from app.event_sources.texts import text

MAX_BYTES = 4 * 1024 * 1024
MAX_ROWS = 5000
_MAX_COUNT = 10**9
_YEARS = range(2020, 2100)
# A day of fewer messages or adverts than this is not marked.
MIN_PER_DAY = 10
# The site's region: its mesh is the Dutch one.
REGION = "nl"


class _Kind(NamedTuple):
    # The counts of a day that make it one of this kind, and the least of them.
    fields: tuple[str, ...]
    minimum: int


_KINDS = {
    # ``f1s`` is the site's own count of spike hours on that day.
    "packet_flood": _Kind(("f1s",), 1),
    "direct_flood": _Kind(("dm2",), 1),
    "copies": _Kind(("echo",), MIN_PER_DAY),
    "chatter": _Kind(("chatter", "personas", "random"), MIN_PER_DAY),
    "new_nodes": _Kind(("adv",), MIN_PER_DAY),
}
KINDS = tuple(_KINDS)
_FIELDS = ("f1", *(name for kind in _KINDS.values() for name in kind.fields))


class SpamSiteError(ValueError):
    """Why the site's data was not taken; the text is shown to the user."""


class Day(NamedTuple):
    day: date
    counts: dict[str, int]


def _day(row: object) -> Day:
    if not isinstance(row, dict):
        raise SpamSiteError("A row of the timeline is not an object")
    try:
        day = date.fromisoformat(row["d"])
    except (KeyError, TypeError, ValueError):
        raise SpamSiteError("A row of the timeline has no readable day") from None
    if day.year not in _YEARS:
        raise SpamSiteError("A day of the timeline is out of range")
    counts = {}
    for name in _FIELDS:
        value = row.get(name)
        if value is None:
            value = 0
        if type(value) is not int or not 0 <= value <= _MAX_COUNT:
            raise SpamSiteError(f"The count {name!r} of a day is not a plausible number")
        counts[name] = value
    return Day(day, counts)


def read(content: str | bytes) -> list[Day]:
    """The days of the file, by date. SpamSiteError when it is not that file."""
    raw = content.encode("utf-8", "replace") if isinstance(content, str) else content
    if len(raw) > MAX_BYTES:
        raise SpamSiteError(f"The data is larger than {MAX_BYTES // (1024 * 1024)} MB")
    try:
        parsed = json.loads(raw.decode("utf-8-sig"))
        rows = parsed["core"]["timeline"]
    except (ValueError, KeyError, TypeError, IndexError, RecursionError):
        raise SpamSiteError("This is not the spam site's data.json") from None
    if not isinstance(rows, list):
        raise SpamSiteError("This is not the spam site's data.json")
    if len(rows) > MAX_ROWS:
        raise SpamSiteError(f"The timeline has more than {MAX_ROWS} days")
    return sorted((_day(row) for row in rows), key=lambda d: d.day)


def _midnight(day: date) -> int:
    return int(datetime(day.year, day.month, day.day, tzinfo=UTC).timestamp())


def _runs(days: list[Day], kind: _Kind) -> list[list[Day]]:
    """Days in a row that reach the kind's minimum."""
    runs: list[list[Day]] = []
    for day in days:
        if sum(day.counts[name] for name in kind.fields) < kind.minimum:
            continue
        if runs and day.day - runs[-1][-1].day <= timedelta(days=1):
            runs[-1].append(day)
        else:
            runs.append([day])
    return runs


def events(
    days: list[Day], *, kinds: Collection[str], lang: str, from_day: str | None = None
) -> list[Candidate]:
    """One period per run of days and kind, the earliest first. A run that ends
    before ``from_day`` is left out; one that reaches it is taken whole."""
    first_wanted = date.fromisoformat(from_day) if from_day else None
    found: list[Candidate] = []
    for name, kind in _KINDS.items():
        if name not in kinds:
            continue
        for run in _runs(days, kind):
            if first_wanted and run[-1].day < first_wanted:
                continue
            total = sum(day.counts[field] for day in run for field in kind.fields)
            note = text(
                f"spam_site_{name}_note",
                lang,
                count=total,
                packets=sum(day.counts["f1"] for day in run),
            )
            found.append(
                Candidate(
                    ref=f"{name}:{run[0].day.isoformat()}",
                    category="spam",
                    kind=name,
                    title=text(f"spam_site_{name}", lang),
                    note=f"{note} {text('spam_site_days', lang)}",
                    starts_at=_midnight(run[0].day),
                    ends_at=_midnight(run[-1].day + timedelta(days=1)),
                    subject_type="region",
                    subject_key=REGION,
                )
            )
    return sorted(found, key=lambda event: (event.starts_at, event.ref))


def adopt(found: list[Candidate], periods: dict[str, list[int]]) -> list[Candidate]:
    """``found``, with the ref an earlier import gave the same wave.

    A period is keyed by the day it started, and data read later may move that
    day. One with an unknown ref that overlaps a remembered period of its kind
    takes that ref, so its event is brought up to date, or stays deleted,
    instead of being added again. ``periods`` (``ref: [start, end]``, the widest
    seen) is brought up to date.
    """
    taken = {event.ref for event in found}
    adopted = []
    for event in found:
        start, end = event.starts_at, event.ends_at or event.starts_at + 1
        if event.ref not in periods:
            for ref, (first, last) in periods.items():
                if (
                    ref not in taken
                    and ref.partition(":")[0] == event.kind
                    and first < end
                    and start < last
                ):
                    taken.add(ref)
                    event = replace(event, ref=ref)
                    break
        first, last = periods.get(event.ref, (start, end))
        periods[event.ref] = [min(first, start), max(last, end)]
        adopted.append(event)
    return adopted
