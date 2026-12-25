"""Event log export and import, as JSON or CSV.

A category travels by its name, so a file from another install fits this one.
An imported event is an event of the user (``manual``), also when the app had
found it where it came from. An event that is already here (same time, title,
category and subject) is left out, so importing a file again adds nothing.
"""

import csv
import io
import json
import re
from datetime import UTC, datetime, tzinfo
from typing import Any, Literal

from pydantic import ValidationError

from app.models import (
    EVENT_CATEGORY_MAX,
    EventCategory,
    EventCategoryInput,
    EventMark,
    EventMarkInput,
)
from app.wardrive.export import safe_cell

FORMAT = "rtfm-ev-events"
VERSION = 1
MAX_EVENTS = 5000
# Every event of the largest file, with its note at the limit, fits.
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
]
FileFormat = Literal["json", "csv"]
ExportFormat = Literal["json", "csv", "md"]
# What Markdown or the HTML in it would read as markup.
_MD_SPECIAL = re.compile(r"([\\`*_\[\]<>#|])")


class ImportRefused(ValueError):
    """The file as a whole cannot be read."""


def _iso(ts: int, zone: tzinfo) -> str:
    return datetime.fromtimestamp(ts, zone).isoformat(timespec="seconds")


def _about(event: EventMark) -> str:
    """What an event is about, in words."""
    if event.subject_type == "install":
        return "Whole install"
    return event.subject_name or (event.subject_key or "")[:12]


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
                    "subject_type": e.subject_type,
                    "subject_key": e.subject_key,
                    "hidden": e.hidden,
                }
                for e in events
            ],
        },
        ensure_ascii=False,
        indent=2,
    )


def export_csv(
    categories: list[EventCategory], events: list[EventMark], zone_name: str, zone: tzinfo
) -> str:
    """For a spreadsheet: a BOM so Excel reads UTF-8, times in ``zone`` with
    their offset, and every free text through ``safe_cell``."""
    names = {c.id: c.name for c in categories}
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(CSV_COLUMNS)
    for e in events:
        writer.writerow(
            [
                safe_cell(names.get(e.category_id, "Note")),
                safe_cell(e.title),
                _iso(e.starts_at, zone),
                _iso(e.ends_at, zone) if e.ends_at is not None else "",
                zone_name,
                safe_cell(_about(e)),
                safe_cell(e.note or ""),
                "no" if e.hidden else "yes",
                e.subject_type,
                e.subject_key or "",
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
    return "\n".join(lines) + "\n"


def _unguard(value: str) -> str:
    """Take off the quote ``safe_cell`` put in front of a formula."""
    if len(value) > 1 and value[0] == "'" and value[1] in "=+-@\t\r":
        return value[1:]
    return value


def _time(value: Any) -> int | None:
    """Unix seconds from a number or an ISO 8601 text (UTC when it names no zone)."""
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
        return int((when if when.tzinfo else when.replace(tzinfo=UTC)).timestamp())
    raise ValueError("not a time")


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
                event = {k: _unguard(v or "") for k, v in row.items() if k in CSV_COLUMNS}
                if "shown_on_graphs" in event:
                    event["hidden"] = str(event["shown_on_graphs"].strip().lower() == "no").lower()
                events.append(event)
                if len(events) > MAX_EVENTS:
                    break
        except csv.Error:
            raise ImportRefused("The file is not CSV") from None
    if len(events) > MAX_EVENTS:
        raise ImportRefused(f"At most {MAX_EVENTS} events in one file")
    return (
        [c for c in categories[:EVENT_CATEGORY_MAX] if isinstance(c, dict)],
        [e if isinstance(e, dict) else {} for e in events],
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


def event_of(row: dict, category_id: int) -> EventMarkInput:
    """One row as an event. ValueError with a short reason when it is not one."""
    subject_type = row.get("subject_type") or "install"
    if subject_type == "region":
        raise ValueError("an event cannot be about a region yet")
    hidden = row.get("hidden")
    try:
        return EventMarkInput.model_validate(
            {
                "category_id": category_id,
                "title": row.get("title"),
                "note": row.get("note"),
                "starts_at": _time(row.get("starts_at")),
                "ends_at": _time(row.get("ends_at")),
                "subject_type": subject_type,
                "subject_key": row.get("subject_key") or None,
                "hidden": hidden.strip().lower() == "true"
                if isinstance(hidden, str)
                else bool(hidden),
            }
        )
    except ValidationError as exc:
        error = exc.errors()[0]
        where = ".".join(str(part) for part in error["loc"])
        message = error["msg"].removeprefix("Value error, ")
        raise ValueError(f"{where}: {message}".lstrip(": ")) from None
