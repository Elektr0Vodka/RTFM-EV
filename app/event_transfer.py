"""Event log export and import, as JSON or CSV.

A category travels by its name, so a file from another install fits this one.
An imported event is an event of the user, also when the app had found it where
it came from; its source is ``import:<id>``, so one import can be found and
removed again. An event that is already here (same time, title,
category, subject and note) is left out, so importing a file again adds
nothing. A note changed since the export makes it another event, except for a
period that was still going on: that one is matched by its start.
"""

import csv
import io
import json
import re
from datetime import UTC, datetime, timedelta, timezone, tzinfo
from typing import Annotated, Any, Literal

from pydantic import Field, ValidationError

from app.event_sources import spam_site
from app.models import (
    EVENT_ATTACHMENTS_MAX,
    EVENT_CATEGORY_MAX,
    EventCategory,
    EventCategoryInput,
    EventLocation,
    EventMark,
    EventMarkInput,
)
from app.services.new_nodes import resolve_zone

FORMAT = spam_site.EVENT_LOG_FORMAT
VERSION = 1
MAX_EVENTS = 20_000
# The one size limit of an import. 5,000 events with a note at its limit fit.
# The browser checks the same number (EventTransfer.tsx).
MAX_CHARS = 64_000_000
MAX_ERRORS = 20
CSV_COLUMNS = [
    "category",
    "title",
    "starts_at",
    "ends_at",
    "time_zone",
    "about",
    "note",
    "shown_on_graphs",
    "subject_type",
    "subject_key",
    "ongoing",
    "locations",
]
FileFormat = Literal["json", "csv"]
ExportFormat = Literal["json", "csv", "md"]
# A fixed offset, -14:00 to +14:00.
_OFFSET = re.compile(r"([+-])(0\d|1[0-3]):([0-5]\d)|([+-])14:00")
# What Markdown or the HTML in it would read as markup.
_MD_SPECIAL = re.compile(r"([\\`*_\[\]<>#|])")


# A sheet that splits on the other separator than the file uses starts a cell
# after either one, or on a new line of a note. So each of those places is
# guarded, not only the start of the text. A quote already there counts as part
# of the text, so what was typed comes back. A sheet drops a double quote that
# opens a cell, so the formula may sit behind one.
_BREAK = r'((?:^|[;,\t\r\n])"?)'
_GUARD = re.compile(_BREAK + r"(?='*[=+\-@\t])")
_UNGUARD = re.compile(_BREAK + r"'(?='*[=+\-@\t])")
Separator = Literal["comma", "semicolon"]
_DELIMITERS: dict[str, str] = {"comma": ",", "semicolon": ";"}


def _guard(value: str) -> str:
    return _GUARD.sub(r"\1'", value)


class ImportedEvent(EventMarkInput):
    """An event of a file; ``was_ongoing`` when it had not ended yet."""

    was_ongoing: bool = False
    # A time of the row named its own offset or was Unix seconds, so the zone the
    # user chose was not used for it.
    zone_unused: bool = False
    locations: Annotated[list[EventLocation], Field(max_length=EVENT_ATTACHMENTS_MAX)] = []


class ImportRefused(ValueError):
    """The file as a whole cannot be read."""


def _iso(ts: int, zone: tzinfo) -> str:
    return datetime.fromtimestamp(ts, zone).isoformat(timespec="seconds")


def _about(event: EventMark) -> str:
    """What an event is about, in words."""
    if event.subject_type == "install":
        return "Whole install"
    return event.subject_name or (event.subject_key or "")[:12]


def _locations(event: EventMark) -> list[str]:
    """Uploaded files stay on this server; only what the user typed travels."""
    return [a.name for a in event.attachments if a.kind == "location"]


def export_json(categories: list[EventCategory], events: list[EventMark]) -> str:
    names = {c.id: c.name for c in categories}
    used = {e.category_id for e in events}
    return json.dumps(
        {
            "format": FORMAT,
            "version": VERSION,
            "categories": [
                {
                    "name": c.name,
                    "colour": c.colour,
                    "shape": c.shape,
                    "shown_by_default": c.shown_by_default,
                    "hidden": c.hidden,
                }
                for c in categories
                if c.id in used or c.builtin is None
            ],
            "events": [
                {
                    "category": names.get(e.category_id, "Note"),
                    "title": e.title,
                    "note": e.note,
                    "starts_at": e.starts_at,
                    "ends_at": e.ends_at,
                    "ongoing": e.ongoing,
                    "subject_type": e.subject_type,
                    "subject_key": e.subject_key,
                    "hidden": e.hidden,
                    "locations": _locations(e),
                }
                for e in events
            ],
        },
        ensure_ascii=False,
        indent=2,
    )


def export_csv(
    categories: list[EventCategory],
    events: list[EventMark],
    zone_name: str,
    zone: tzinfo,
    separator: Separator = "comma",
) -> str:
    """For a spreadsheet: a BOM so Excel reads UTF-8, every field quoted, times
    in ``zone`` with their offset, and no text that reads as a formula."""
    names = {c.id: c.name for c in categories}
    out = io.StringIO()
    writer = csv.writer(out, delimiter=_DELIMITERS[separator], quoting=csv.QUOTE_ALL)
    writer.writerow(CSV_COLUMNS)
    for e in events:
        writer.writerow(
            [
                _guard(names.get(e.category_id, "Note")),
                _guard(e.title),
                _iso(e.starts_at, zone),
                _iso(e.ends_at, zone) if e.ends_at is not None else "",
                zone_name,
                _guard(_about(e)),
                _guard(e.note or ""),
                "no" if e.hidden else "yes",
                e.subject_type,
                _guard(e.subject_key or ""),
                "yes" if e.ongoing else "no",
                _guard("\n".join(_locations(e))),
            ]
        )
    return "\ufeff" + out.getvalue()


def _md(value: str) -> str:
    return _MD_SPECIAL.sub(r"\\\1", " ".join(value.split()))


def export_markdown(
    categories: list[EventCategory], events: list[EventMark], zone_name: str, zone: tzinfo
) -> str:
    """To read. A note sits in a code block, so it stays as typed."""
    names = {c.id: c.name for c in categories}

    def when(ts: int) -> str:
        return datetime.fromtimestamp(ts, zone).strftime("%Y-%m-%d %H:%M")

    lines = ["# RTFM-EV event log", "", f"{len(events)} event(s). Times in {zone_name}."]
    for e in events:
        period = when(e.starts_at) + (f" to {when(e.ends_at)}" if e.ends_at is not None else "")
        if e.ongoing:
            period += ", still going on"
        lines += [
            "",
            f"## {_md(e.title)}",
            "",
            f"{_md(names.get(e.category_id, 'Note'))}, {period}  ",
            f"About: {_md(_about(e))}" + ("  \nHidden on graphs" if e.hidden else ""),
        ]
        if e.note:
            longest = max((len(run) for run in re.findall("`+", e.note)), default=0)
            fence = "`" * max(3, longest + 1)
            lines += ["", fence, e.note, fence]
        if e.attachments:
            lines += ["", "Attachments:", ""]
            lines += [
                f"- {_md(a.name)}" + (" (file)" if a.kind == "file" else "") for a in e.attachments
            ]
    return "\n".join(lines) + "\n"


def import_zone(name: str) -> tzinfo:
    """The zone of times without an offset: an IANA name or ``+hh:mm``.

    ImportRefused for another text: reading it as UTC would shift every event.
    """
    if match := _OFFSET.fullmatch(name):
        hours, minutes = int(name[1:3]), int(name[4:])
        offset = timedelta(hours=hours, minutes=minutes)
        return timezone(-offset if match[0][0] == "-" else offset)
    found, zone = resolve_zone(name)
    if found != name:
        raise ImportRefused(f"Unknown time zone: {name[:40]}")
    return zone


def _time(value: Any, zone: tzinfo) -> int | None:
    """Unix seconds from a number or an ISO 8601 text (in ``zone`` when it names none)."""
    if value is None or value == "":
        return None
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit():
            return int(text)
        try:
            when = datetime.fromisoformat(text)
        except ValueError:
            raise ValueError(f"not a time: {text[:40]}") from None
        return int((when if when.tzinfo else when.replace(tzinfo=zone)).timestamp())
    raise ValueError("not a time")


def _names_zone(value: Any, format: FileFormat) -> bool:
    """Whether a time of a file says itself which moment it is. Numbers in JSON do
    not count: this app's JSON export writes Unix seconds, and no zone is expected
    to apply to them."""
    if not isinstance(value, str) or not value.strip():
        return False
    text = value.strip()
    if text.isdigit():
        return format == "csv"
    try:
        return datetime.fromisoformat(text).tzinfo is not None
    except ValueError:
        return False


def _clean(row: dict) -> dict:
    """A JSON file can hold half a surrogate pair, which cannot be stored or sent."""
    return {
        k: v.encode("utf-8", "replace").decode() if isinstance(v, str) else v
        for k, v in row.items()
    }


def read_file(format: FileFormat, content: str) -> tuple[list[dict], list[dict]]:
    """The category definitions and the event rows of a file, both unchecked."""
    content = content.removeprefix("\ufeff")
    if format == "json":
        try:
            data = json.loads(content)
        except (ValueError, RecursionError):
            raise ImportRefused("The file is not JSON") from None
        if not isinstance(data, dict) or data.get("format") != FORMAT:
            raise ImportRefused("The file is not an event log export")
        if data.get("version") != VERSION:
            raise ImportRefused("The file was made by another version of the event log")
        categories = data.get("categories", [])
        events = data.get("events")
        if not isinstance(categories, list) or not isinstance(events, list):
            raise ImportRefused("The file is not an event log export")
    else:
        header = content.split("\n", 1)[0]
        # A spreadsheet in Dutch or German saves with semicolons.
        delimiter = ";" if header.count(";") > header.count(",") else ","
        reader = csv.DictReader(io.StringIO(content), delimiter=delimiter)
        try:
            columns = set(reader.fieldnames or [])
            if not {"category", "title", "starts_at"} <= columns:
                raise ImportRefused("The file needs the columns category, title and starts_at")
            categories = []
            events = []
            for row in reader:
                event: dict[str, Any] = {
                    k: _UNGUARD.sub(r"\1", v or "") for k, v in row.items() if k in CSV_COLUMNS
                }
                if "shown_on_graphs" in event:
                    event["hidden"] = str(event["shown_on_graphs"].strip().lower() == "no").lower()
                event["locations"] = [
                    line for line in event.get("locations", "").splitlines() if line.strip()
                ]
                events.append(event)
                if len(events) > MAX_EVENTS:
                    break
        except csv.Error:
            raise ImportRefused("The file is not CSV") from None
    if len(events) > MAX_EVENTS:
        raise ImportRefused(f"At most {MAX_EVENTS} events in one file")
    return (
        [_clean(c) for c in categories[:EVENT_CATEGORY_MAX] if isinstance(c, dict)],
        [_clean(e) if isinstance(e, dict) else {} for e in events],
    )


def category_name(row: dict) -> str:
    value = row.get("category")
    return " ".join(value.split()) if isinstance(value, str) else ""


def new_category(name: str, definitions: list[dict]) -> EventCategoryInput:
    """The category called ``name`` as the file describes it, or a plain one."""
    for definition in definitions:
        if str(definition.get("name", "")).casefold() != name.casefold():
            continue
        try:
            return EventCategoryInput.model_validate({**definition, "name": name})
        except ValidationError:
            break
    return EventCategoryInput(name=name, colour="slate", shape="flag")


def event_of(row: dict, category_id: int, zone: tzinfo = UTC) -> ImportedEvent:
    """One row as an event. ValueError with a short reason when it is not one."""
    subject_type = row.get("subject_type") or "install"
    # Only the spam site importer writes a region; its events survive a round trip.
    if subject_type == "region" and row.get("subject_key") != spam_site.REGION:
        raise ValueError("an event cannot be about a region yet")
    hidden = row.get("hidden")
    ongoing = row.get("ongoing")
    try:
        return ImportedEvent.model_validate(
            {
                "category_id": category_id,
                "title": row.get("title"),
                "note": row.get("note"),
                "starts_at": _time(row.get("starts_at"), zone),
                "ends_at": _time(row.get("ends_at"), zone),
                "subject_type": subject_type,
                "subject_key": row.get("subject_key") or None,
                "hidden": hidden.strip().lower() == "true"
                if isinstance(hidden, str)
                else bool(hidden),
                "locations": row.get("locations") or [],
                "was_ongoing": str(ongoing).strip().lower() in ("true", "yes"),
            }
        )
    except ValidationError as exc:
        error = exc.errors()[0]
        where = ".".join(str(part) for part in error["loc"])
        message = error["msg"].removeprefix("Value error, ")
        raise ValueError(f"{where}: {message}".lstrip(": ")) from None


def read_events(
    format: FileFormat, content: str, zone: tzinfo = UTC
) -> tuple[list[dict], list[tuple[str, ImportedEvent]], list[str], int]:
    """A file, parsed and checked: the category definitions, each good row with
    the name of its category, and what was wrong with the others (the first
    ``MAX_ERRORS`` and how many in all). ``zone`` is that of times without an
    offset. Slow for a large file: run off the loop.

    The events carry a placeholder category; the caller sets the real one.
    """
    definitions, rows = read_file(format, content)
    events: list[tuple[str, ImportedEvent]] = []
    errors: list[str] = []
    failed = 0
    for number, row in enumerate(rows, start=1):
        try:
            event = event_of(row, 1, zone)
            event.zone_unused = any(
                _names_zone(row.get(key), format) for key in ("starts_at", "ends_at")
            )
            events.append((category_name(row), event))
        except ValueError as exc:
            failed += 1
            if len(errors) < MAX_ERRORS:
                errors.append(f"row {number}: {exc}")
    return definitions, events, errors, failed
