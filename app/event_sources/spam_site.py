"""The spam wave history a spam site publishes, as events.

The file is the site's ``data/data.json``. Only ``core.timeline`` is read, one
row a day, and of a row only the day and the counts named here. The file also
holds names and message texts elsewhere; none of that is looked at or kept.

The other end is not trusted: size, row count, days, types and ranges are
checked, and a file that does not fit is refused whole. So is one that gives
more events than this source may hold. Nothing here opens a connection
(``app/services/spam_site_fetch.py`` does).
"""

import json
from collections.abc import Collection
from datetime import UTC, date, datetime, timedelta
from typing import NamedTuple

from app.event_sources.model import Candidate
from app.event_sources.texts import text

# Parsing holds the interpreter lock, so the size is what bounds how long a bad
# file can stall the app. The site's real data is about 600 KB.
MAX_BYTES = 1024 * 1024
MAX_ROWS = 5000
_MAX_COUNT = 10**9
# No day before this, and none after tomorrow.
EARLIEST_DAY = date(2024, 1, 1)
# A day of fewer messages or adverts than this is not marked.
MIN_PER_DAY = 10
# The events of this source: the most one file may give, and the most the log
# holds. The site's real data gives a few dozen.
MAX_EVENTS = 500
# The periods remembered from earlier imports.
MAX_PERIODS = 2000
# The site's region: its mesh is the Dutch one.
REGION = "nl"
CATEGORY = "spam_site"
# How an export of the event log names itself (app/event_transfer.py).
EVENT_LOG_FORMAT = "rtfm-ev-events"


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

# Why something was refused. The app says it in the user's language by the code;
# the text here is what the log and an API client get.
_MESSAGES = {
    "address_long": "The address is too long",
    "bad_address": "The address must be an http or https address without a user name",
    "certificate": "The site's certificate could not be verified",
    "compressed": "The site sent the data compressed, which is not taken",
    "count": "A count of a day is not a plausible number",
    "day": "A row of the timeline has no readable day",
    "day_range": "A day in the data is before 2024 or in the future",
    "duplicate_day": "A day is in the data twice",
    "event_log_file": "This is an event log file, not the spam site's data.json; "
    "import it as events (Import on the Events tab)",
    "host_not_found": "The host name was not found",
    "no_address": "Enter the address of the spam site's data first",
    "not_allowed": "The address points somewhere a download may not go: a public name "
    "into your own network, or a link-local address",
    "not_data": "This is not the spam site's data.json",
    "redirect_elsewhere": "The site sends the download somewhere else",
    "redirects": "The site redirects too often",
    "status": "The site answered with status {value}",
    "timeout": "The site did not answer in time",
    "too_large": "The data is larger than {value} MB",
    "too_many_days": "The data has more than {value} days",
    "too_many_events": "The data gives more than {value} waves; choose fewer kinds "
    "or a later first day",
    "unreachable": "The site could not be reached",
}


class SpamSiteError(ValueError):
    """Why the site's data was not taken; shown to the user."""

    def __init__(self, code: str, value: int | None = None) -> None:
        super().__init__(_MESSAGES[code].format(value=value))
        self.code = code
        self.value = value

    @property
    def stored(self) -> str:
        """As kept on the source: ``spam_site:<code>`` and the number, if any."""
        value = "" if self.value is None else f":{self.value}"
        return f"spam_site:{self.code}{value}"


class Day(NamedTuple):
    day: date
    counts: dict[str, int]


def too_large() -> SpamSiteError:
    return SpamSiteError("too_large", MAX_BYTES // (1024 * 1024))


def _day(row: object, last: date) -> Day:
    if not isinstance(row, dict):
        raise SpamSiteError("not_data")
    try:
        day = date.fromisoformat(row["d"])
    except (KeyError, TypeError, ValueError):
        raise SpamSiteError("day") from None
    if not EARLIEST_DAY <= day <= last:
        raise SpamSiteError("day_range")
    counts = {}
    for name in _FIELDS:
        value = row.get(name)
        if value is None:
            value = 0
        if type(value) is not int or not 0 <= value <= _MAX_COUNT:
            raise SpamSiteError("count")
        counts[name] = value
    return Day(day, counts)


def read(content: str | bytes) -> list[Day]:
    """The days of the file, by date. SpamSiteError when it is not that file."""
    raw = content.encode("utf-8", "replace") if isinstance(content, str) else content
    if len(raw) > MAX_BYTES:
        raise too_large()
    try:
        parsed = json.loads(raw.decode("utf-8-sig"))
    except (ValueError, RecursionError):
        raise SpamSiteError("not_data") from None
    # The site offers its runs as such a file too, for the import of the event log.
    if isinstance(parsed, dict) and parsed.get("format") == EVENT_LOG_FORMAT:
        raise SpamSiteError("event_log_file")
    try:
        rows = parsed["core"]["timeline"]
    except (KeyError, TypeError, IndexError):
        raise SpamSiteError("not_data") from None
    if not isinstance(rows, list):
        raise SpamSiteError("not_data")
    if len(rows) > MAX_ROWS:
        raise SpamSiteError("too_many_days", MAX_ROWS)
    last = datetime.now(UTC).date() + timedelta(days=1)
    days = sorted((_day(row, last) for row in rows), key=lambda d: d.day)
    if len({d.day for d in days}) != len(days):
        raise SpamSiteError("duplicate_day")
    return days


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


class _Wave(NamedTuple):
    """One event to be: what overlaps in the new data and in the memory."""

    ref: str
    start: int
    end: int
    days: list[Day]
    # Refs of remembered waves that are part of this one now.
    absorbs: tuple[str, ...]


def _waves(name: str, runs: list[list[Day]], periods: dict[str, list[int]]) -> list[_Wave]:
    """``runs`` of one kind, joined with the periods remembered for it.

    The same rule as for the app's own waves: whatever overlaps is one wave, it
    keeps the ref of the earliest remembered period and it never gets shorter. So
    data that was corrected (a start that moved, a day in the middle taken out,
    a gap filled) does not add an event again that is there already, or that the
    user deleted. One pass over both, sorted by start.
    """
    parts: list[tuple[int, int, str | None, list[Day]]] = [
        (start, end, ref, [])
        for ref, (start, end) in periods.items()
        if ref.partition(":")[0] == name
    ]
    parts += [
        (_midnight(run[0].day), _midnight(run[-1].day + timedelta(days=1)), None, run)
        for run in runs
    ]
    parts.sort(key=lambda part: (part[0], part[1]))
    # Per group of overlapping parts: its span, remembered refs and new days.
    groups: list[tuple[list[int], list[str], list[Day]]] = []
    for start, end, ref, run in parts:
        if not groups or start >= groups[-1][0][1]:
            groups.append(([start, end], [], []))
        span, refs, days = groups[-1]
        span[1] = max(span[1], end)
        if ref is not None:
            refs.append(ref)
        days.extend(run)
    waves = []
    for (start, end), refs, days in groups:
        if not days:
            continue
        ref = refs[0] if refs else f"{name}:{days[0].day.isoformat()}"
        for gone in refs[1:]:
            del periods[gone]
        periods[ref] = [start, end]
        waves.append(_Wave(ref, start, end, days, tuple(refs[1:])))
    return waves


def events(
    days: list[Day],
    *,
    kinds: Collection[str],
    lang: str,
    periods: dict[str, list[int]],
    from_day: str | None = None,
) -> list[Candidate]:
    """One period per run of days and kind, the earliest first.

    A run that ends before ``from_day`` is left out; one that reaches it is taken
    whole. ``periods`` (``ref: [start, end]``) is what earlier imports saw and is
    brought up to date. SpamSiteError when there are more than ``MAX_EVENTS``.
    """
    first_wanted = date.fromisoformat(from_day) if from_day else None
    wanted = {
        name: [run for run in _runs(days, kind) if not first_wanted or run[-1].day >= first_wanted]
        for name, kind in _KINDS.items()
        if name in kinds
    }
    if sum(len(runs) for runs in wanted.values()) > MAX_EVENTS:
        raise SpamSiteError("too_many_events", MAX_EVENTS)
    found: list[Candidate] = []
    for name, runs in wanted.items():
        fields = _KINDS[name].fields
        for wave in _waves(name, runs, periods):
            note = text(
                f"spam_site_{name}_note",
                lang,
                count=sum(day.counts[field] for day in wave.days for field in fields),
                packets=sum(day.counts["f1"] for day in wave.days),
            )
            found.append(
                Candidate(
                    ref=wave.ref,
                    category=CATEGORY,
                    kind=name,
                    title=text(f"spam_site_{name}", lang),
                    note=f"{note} {text('spam_site_days', lang)}",
                    starts_at=wave.start,
                    ends_at=wave.end,
                    subject_type="region",
                    subject_key=REGION,
                    absorbs=wave.absorbs,
                )
            )
    if len(periods) > MAX_PERIODS:
        # The ones that ended longest ago are forgotten first.
        for ref in sorted(periods, key=lambda r: periods[r][1])[: len(periods) - MAX_PERIODS]:
            del periods[ref]
    return sorted(found, key=lambda event: (event.starts_at, event.ref))
