"""Event log: what the user recorded, drawn as marks on the time graphs.

Nothing is sent over RF. An event is added by the user, or by an automatic source
the user switched on; only the optional spam site importer contacts a server, with
a plain GET of the address the user typed.
"""

import asyncio
import time
from datetime import date
from typing import Annotated, Any, Literal, TypeVar, get_args
from urllib.parse import unquote

import aiosqlite
from fastapi import APIRouter, HTTPException, Path, Query, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, ValidationError

from app import event_transfer as transfer
from app.event_sources import sources, spam_site
from app.models import (
    EVENT_CATEGORY_MAX,
    EventAttachment,
    EventAttachmentSettings,
    EventAttachmentStatus,
    EventCategory,
    EventCategoryInput,
    EventCategoryUpdate,
    EventDay,
    EventDaysResponse,
    EventImpact,
    EventImport,
    EventImportRemoved,
    EventImportRequest,
    EventImportResult,
    EventLocationInput,
    EventMark,
    EventMarkInput,
    EventMarkPage,
    EventMarkUpdate,
    EventSource,
    EventSourceCategoryChoice,
    EventSourceFound,
    EventSourceId,
    EventSourceLevel,
    EventSourcePreview,
    EventSourcePreviewRequest,
    EventSourceRemoved,
    EventSourceUpdate,
    EventSubjectType,
    EventTimeline,
    SpamSiteChoice,
    SpamSiteImportResult,
    SpamSiteKind,
    SqliteInt,
)
from app.repository.event_attachments import EventAttachmentRepository, TooMany
from app.repository.event_marks import EventCategoryRepository, EventMarkRepository
from app.repository.event_sources import EventSourceRepository, StoredSource
from app.services import backup_space, event_files, event_impact
from app.services.event_collector import event_collector
from app.services.new_nodes import resolve_zone
from app.services.spam_site_fetch import TooSoon, check_url
from app.websocket import broadcast_event

router = APIRouter(prefix="/event-marks", tags=["event-marks"])

_T = TypeVar("_T", bound=BaseModel)

RowId = Annotated[SqliteInt, Path()]
EventOrigin = Annotated[
    str | None,
    Query(
        max_length=40,
        pattern=r"^(manual|import|auto|import:[0-9]+|auto:[a-z_]+)$",
        description="'manual', 'import' or 'import:<id>', 'auto' or 'auto:<source>'",
    ),
]


def _changed() -> None:
    """Tell open browsers to read the events again."""
    broadcast_event("event_marks", {})


def _merge(model: type[_T], current: BaseModel, patch: BaseModel) -> _T:
    """``current`` with the fields of ``patch`` that were given, checked by ``model``."""
    fields: dict[str, Any] = {name: getattr(current, name) for name in model.model_fields}
    fields.update(patch.model_dump(exclude_unset=True))
    try:
        return model.model_validate(fields)
    except ValidationError as exc:
        detail = "; ".join(str(error["msg"]) for error in exc.errors())
        raise HTTPException(status_code=422, detail=detail) from exc


def _refuse_region(subject_type: str | None) -> None:
    if subject_type == "region":
        raise HTTPException(status_code=422, detail="An event cannot be about a region yet")


def _no_category() -> HTTPException:
    return HTTPException(status_code=404, detail="Event category not found")


async def _listed_category(category_id: int) -> EventCategory:
    """The category with its event count, as the list has it."""
    for category in await EventCategoryRepository.list():
        if category.id == category_id:
            return category
    raise _no_category()


def _short_note(event: EventMark, length: int) -> EventMark:
    """For a graph, which shows only the start of a note."""
    if event.note is None or len(event.note) <= length:
        return event
    return event.model_copy(update={"note": event.note[:length] + "\u2026", "note_truncated": True})


def _stored_key(subject_type: str | None, subject_key: str | None) -> str | None:
    """A subject key as it is stored: a channel's in capitals."""
    if subject_key is None:
        return None
    return subject_key.upper() if subject_type == "channel" else subject_key.lower()


@router.get("", response_model=EventMarkPage)
async def list_events(
    start_ts: Annotated[
        SqliteInt | None, Query(description="Events that touch this time or later")
    ] = None,
    end_ts: Annotated[
        SqliteInt | None, Query(description="Events that start at this time or before")
    ] = None,
    category_id: Annotated[list[SqliteInt] | None, Query(max_length=EVENT_CATEGORY_MAX)] = None,
    subject_type: EventSubjectType | None = None,
    subject_key: str | None = Query(default=None, max_length=64),
    source: EventOrigin = None,
    include_hidden: bool = True,
    order: Annotated[
        Literal["asc", "desc"], Query(description="desc: newest first; asc: oldest first")
    ] = "desc",
    limit: int = Query(default=100, ge=1, le=1000),
    offset: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0,
    note_max: Annotated[
        int | None, Query(ge=0, le=10_000, description="Cut longer notes to this length")
    ] = None,
) -> EventMarkPage:
    """Events by their start, the latest first. A period counts when any part of it is in the range."""
    subject_key = _stored_key(subject_type, subject_key)
    page = await EventMarkRepository.list(
        start_ts=start_ts,
        end_ts=end_ts,
        category_ids=category_id or (),
        subject_type=subject_type,
        subject_key=subject_key,
        source=source,
        include_hidden=include_hidden,
        oldest_first=order == "asc",
        limit=limit,
        offset=offset,
    )
    if note_max is not None:
        page.items = [_short_note(event, note_max) for event in page.items]
    return page


@router.post("", response_model=EventMark)
async def create_event(body: EventMarkInput) -> EventMark:
    """Record an event."""
    _refuse_region(body.subject_type)
    try:
        event = await EventMarkRepository.create(body)
    except aiosqlite.IntegrityError as exc:
        raise _no_category() from exc
    _changed()
    return event


# Days, timeline, export, import and categories come before ``/{event_id}``.
@router.get("/days", response_model=EventDaysResponse)
async def list_event_days(
    start_ts: SqliteInt | None = None,
    end_ts: SqliteInt | None = None,
    category_id: Annotated[list[SqliteInt] | None, Query(max_length=EVENT_CATEGORY_MAX)] = None,
    subject_type: EventSubjectType | None = None,
    subject_key: str | None = Query(default=None, max_length=64),
    source: EventOrigin = None,
    include_hidden: bool = True,
    tz: str | None = Query(
        default=None, max_length=64, description="IANA time zone of the days; UTC by default"
    ),
) -> EventDaysResponse:
    """Events per local day of their start, for the list's jump rail. Takes its filters."""
    days = await EventMarkRepository.count_by_day(
        resolve_zone(tz)[1],
        start_ts=start_ts,
        end_ts=end_ts,
        category_ids=category_id or (),
        subject_type=subject_type,
        subject_key=_stored_key(subject_type, subject_key),
        source=source,
        include_hidden=include_hidden,
    )
    return EventDaysResponse(days=[EventDay(first_at=at, count=n) for at, n in days])


@router.get("/timeline", response_model=EventTimeline)
async def list_event_timeline(
    start_ts: SqliteInt | None = None, end_ts: SqliteInt | None = None
) -> EventTimeline:
    """Every event that touches the range, for the overview chart: no page limit, no
    notes. Hidden events and the events of hidden categories are in it."""
    events = await EventMarkRepository.timeline(start_ts=start_ts, end_ts=end_ts)
    return EventTimeline(events=list(events))


@router.get("/export")
async def export_events(
    format: Annotated[transfer.ExportFormat, Query()] = "json",
    start_ts: SqliteInt | None = None,
    end_ts: SqliteInt | None = None,
    category_id: Annotated[list[SqliteInt] | None, Query(max_length=EVENT_CATEGORY_MAX)] = None,
    subject_type: EventSubjectType | None = None,
    subject_key: str | None = Query(default=None, max_length=64),
    source: EventOrigin = None,
    order: Literal["asc", "desc"] = "asc",
    tz: Annotated[
        str | None, Query(max_length=64, description="IANA zone of the times; else UTC")
    ] = None,
    sep: Annotated[transfer.Separator, Query(description="CSV field separator")] = "comma",
) -> Response:
    """Download events as JSON (with the categories), CSV or Markdown. The
    filters are those of the list; without any, every event."""
    if subject_key is not None:
        subject_key = subject_key.upper() if subject_type == "channel" else subject_key.lower()
    categories = await EventCategoryRepository.list()
    page = await EventMarkRepository.list(
        start_ts=start_ts,
        end_ts=end_ts,
        category_ids=category_id or (),
        subject_type=subject_type,
        subject_key=subject_key,
        source=source,
        oldest_first=order == "asc",
        limit=-1,  # SQLite: no limit
    )
    zone_name, zone = resolve_zone(tz)
    if format == "csv":
        body = await asyncio.to_thread(
            transfer.export_csv, categories, page.items, zone_name, zone, sep
        )
        media_type = "text/csv; charset=utf-8"
    elif format == "md":
        body = await asyncio.to_thread(
            transfer.export_markdown, categories, page.items, zone_name, zone
        )
        media_type = "text/markdown; charset=utf-8"
    else:
        body = await asyncio.to_thread(transfer.export_json, categories, page.items)
        media_type = "application/json"
    return Response(
        content=body,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="rtfm-ev-events.{format}"'},
    )


@router.post("/import", response_model=EventImportResult)
async def import_events(body: EventImportRequest) -> EventImportResult:
    """Add the events of an export. Ones already there are left out; a row that
    cannot be read is reported and the rest goes in."""
    # Checked here, not on the model: its error would send the file back.
    if len(body.content) > transfer.MAX_CHARS:
        limit = transfer.MAX_CHARS // 1_000_000
        raise HTTPException(
            status_code=422, detail=f"The file is too large (at most {limit} million characters)"
        )
    try:
        zone = transfer.import_zone(body.tz)
        definitions, rows, errors, errors_total = await asyncio.to_thread(
            transfer.read_events, body.format, body.content, zone
        )
    except transfer.ImportRefused as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    # The importer's events are the ones about a region. Only they bring its
    # built-in category with them; a user's own category of that name stays theirs.
    await EventSourceRepository.add_builtins_named(
        {name.casefold() for name, event in rows if event.subject_type == "region"}
    )
    categories = await EventCategoryRepository.list()
    # A name the user's own category shares with a built-in one is the user's.
    ids = {c.name.casefold(): c.id for c in sorted(categories, key=lambda c: c.builtin is None)}
    importers = {
        label.casefold(): c.id
        for c in categories
        if c.builtin == spam_site.CATEGORY
        for label in (c.builtin, c.name)
    }
    for category in categories:
        if category.builtin is not None:
            ids.setdefault(category.builtin.casefold(), category.id)
    note = next(c.id for c in categories if c.builtin == "note")
    events: list[EventMarkInput] = []
    refused: dict[str, str] = {}
    categories_added = 0
    moved = 0
    for name, event in rows:
        key = name.casefold()
        category_id = importers.get(key) if event.subject_type == "region" else None
        if category_id is None:
            category_id = ids.get(key) if name else note
        if category_id is None and key not in refused:
            wanted = None
            if len(categories) + categories_added < EVENT_CATEGORY_MAX:
                try:
                    wanted = transfer.new_category(name, definitions)
                except ValueError:
                    pass
            if wanted is None:
                refused[key] = name
            else:
                category_id = ids[key] = await EventCategoryRepository.create(wanted)
                categories_added += 1
        if category_id is None:
            category_id = note
            moved += 1
        event.category_id = category_id
        events.append(event)
    added = await EventMarkRepository.create_new(events)
    if added or categories_added:
        _changed()
    return EventImportResult(
        added=added,
        skipped=len(events) - added,
        categories_added=categories_added,
        moved_to_note=moved,
        moved_categories=[name[:60] for name in list(refused.values())[: transfer.MAX_ERRORS]],
        errors=errors,
        errors_total=errors_total,
        zone_unused=sum(event.zone_unused for _, event in rows),
    )


@router.get("/imports", response_model=list[EventImport])
async def list_imports() -> list[EventImport]:
    """The imports of a file that still have events in the log, the latest first."""
    return list(await EventMarkRepository.imports())


@router.delete("/imports/{import_id}", response_model=EventImportRemoved)
async def remove_import(import_id: RowId) -> EventImportRemoved:
    """Delete every event one import added, also the ones changed since."""
    removed = await EventMarkRepository.remove_import(import_id)
    if removed == 0:
        raise HTTPException(status_code=404, detail="Import not found")
    _changed()
    return EventImportRemoved(removed=removed)


# The category routes come before ``/{event_id}`` so "categories" is not read as an id.
@router.get("/categories", response_model=list[EventCategory])
async def list_categories() -> list[EventCategory]:
    """Every category in display order, with the number of events in it."""
    return await EventCategoryRepository.list()


@router.post("/categories", response_model=EventCategory)
async def create_category(body: EventCategoryInput) -> EventCategory:
    """Add a category. 409 at the limit."""
    if len(await EventCategoryRepository.list()) >= EVENT_CATEGORY_MAX:
        raise HTTPException(status_code=409, detail=f"At most {EVENT_CATEGORY_MAX} categories")
    category_id = await EventCategoryRepository.create(body)
    _changed()
    return await _listed_category(category_id)


@router.patch("/categories/{category_id}", response_model=EventCategory)
async def update_category(category_id: RowId, body: EventCategoryUpdate) -> EventCategory:
    """Change a category. A built-in one keeps its name (409)."""

    def change(current: EventCategory) -> EventCategoryInput:
        merged = _merge(EventCategoryInput, current, body)
        if current.builtin is not None and merged.name != current.name:
            raise HTTPException(status_code=409, detail="A built-in category cannot be renamed")
        return merged

    if not await EventCategoryRepository.update(category_id, change):
        raise _no_category()
    _changed()
    return await _listed_category(category_id)


@router.delete("/categories/{category_id}")
async def delete_category(category_id: RowId) -> dict[str, bool]:
    """Delete a category of the user; its events move to Note. 409 for a built-in one."""
    current = await EventCategoryRepository.get(category_id)
    if current is None:
        raise _no_category()
    if current.builtin is not None:
        raise HTTPException(status_code=409, detail="A built-in category cannot be deleted")
    deleted = await EventCategoryRepository.delete(category_id)
    _changed()
    return {"deleted": deleted}


def _source(
    source: sources.Source,
    stored: StoredSource,
    events: int,
    categories: list[EventCategory],
    in_category: dict[tuple[str, int], int],
) -> EventSource:
    level = {**sources.defaults(source), **stored.settings}
    standard = sources.STANDARD_CATEGORY[source.id]
    chosen = stored.settings.get("category_id")
    own = next((c.id for c in categories if c.id == chosen and c.builtin is None), None)
    current = own or next((c.id for c in categories if c.builtin == standard), None)
    return EventSource(
        id=source.id,
        enabled=stored.enabled,
        history=source.history,
        level=EventSourceLevel(**level) if source.level else None,
        events=events,
        standard_category=standard,
        category_id=own,
        events_in_category=0 if current is None else in_category.get((source.id, current), 0),
        last_run_at=stored.last_run_at,
        last_error=stored.last_error,
        last_error_at=stored.last_error_at,
        capped=stored.enabled
        and stored.state.get("capped_at", -86_400) // 86_400 == int(time.time()) // 86_400,
        # Gone as soon as the user has deleted events, without waiting for a run.
        full=bool(stored.state.get("full")) and events >= spam_site.MAX_EVENTS,
        site=SpamSiteChoice(**sources.spam_site_choice(stored.settings))
        if source.imports
        else None,
    )


def _check_day(day: str | None) -> None:
    if day:
        try:
            date.fromisoformat(day)
        except ValueError:
            raise HTTPException(status_code=422, detail="That day does not exist") from None


def _refused(exc: spam_site.SpamSiteError, status: int = 422) -> JSONResponse:
    """With ``code`` and ``params``, so the app can say why in the user's language."""
    params = {} if exc.value is None else {"value": exc.value}
    return JSONResponse(
        status_code=status, content={"detail": str(exc), "code": exc.code, "params": params}
    )


async def _listed_source(source_id: str) -> EventSource:
    return next(source for source in await _sources() if source.id == source_id)


async def _sources() -> list[EventSource]:
    stored = await EventSourceRepository.all()
    counts = await EventSourceRepository.event_counts()
    categories = await EventCategoryRepository.list()
    in_category = await EventSourceRepository.events_in_category()
    return [
        _source(
            source,
            stored.get(key, StoredSource(key)),
            counts.get(key, 0),
            categories,
            in_category,
        )
        for key, source in sources.SOURCES.items()
    ]


# These too come before ``/{event_id}``.
@router.get("/sources", response_model=list[EventSource])
async def list_sources() -> list[EventSource]:
    """Every automatic source; all are off until switched on."""
    return await _sources()


@router.put("/sources/{source_id}", response_model=EventSource)
async def update_source(
    source_id: EventSourceId, body: EventSourceUpdate
) -> EventSource | JSONResponse:
    """Switch a source on or off, or change its levels. One that is on runs at once."""
    changes = body.model_dump()
    _check_day(body.from_day)
    try:
        if body.url:
            changes["url"] = check_url(body.url)
        await event_collector.configure(source_id, **changes)
    except spam_site.SpamSiteError as exc:
        return _refused(exc)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await _listed_source(source_id)


@router.put("/sources/{source_id}/category", response_model=EventSource)
async def choose_source_category(
    source_id: EventSourceId, body: EventSourceCategoryChoice
) -> EventSource:
    """Choose the category a source writes into, on or off. 422 for one that is
    not a category of the user."""
    try:
        await event_collector.set_category(source_id, body.category_id, move=body.move)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await _listed_source(source_id)


@router.delete("/sources/{source_id}/events", response_model=EventSourceRemoved)
async def remove_source_events(source_id: EventSourceId) -> EventSourceRemoved:
    """Remove every event a source added, and switch the source off."""
    return EventSourceRemoved(removed=await event_collector.remove_events(source_id))


@router.post("/sources/spam_site/fetch", response_model=EventSource)
async def fetch_spam_site_now() -> EventSource | JSONResponse:
    """Download from the stored address now. 409 while off, 429 within a minute."""
    try:
        if not await event_collector.fetch_now("spam_site"):
            raise HTTPException(status_code=409, detail="This source is off")
    except TooSoon:
        return JSONResponse(
            status_code=429,
            content={"detail": "At most one request a minute", "code": "too_soon", "params": {}},
        )
    return await _listed_source("spam_site")


async def _data_file(request: Request) -> bytes | None:
    """The body, read only as far as the size limit; None when it is larger."""
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > spam_site.MAX_BYTES:
            return None
    return bytes(body)


@router.post("/sources/spam_site/import", response_model=SpamSiteImportResult)
async def import_spam_site(
    request: Request,
    kinds: Annotated[str | None, Query(max_length=200, description="Comma separated")] = None,
    from_day: Annotated[
        str | None, Query(pattern=r"^$|^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")
    ] = None,
    lang: Literal["en", "nl", "de"] | None = None,
) -> SpamSiteImportResult | JSONResponse:
    """Add the waves of a spam site data file the user chose. The body is the
    file. Nothing is fetched."""
    # Only JSON: a page elsewhere cannot send that without the browser asking first.
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type != "application/json":
        raise HTTPException(status_code=415, detail="Send the file as application/json")
    _check_day(from_day)
    wanted = None if kinds is None else [kind for kind in kinds.split(",") if kind]
    if wanted is not None and not set(wanted) <= set(get_args(SpamSiteKind)):
        raise HTTPException(status_code=422, detail="Unknown kind of wave")
    content = await _data_file(request)
    if content is None:
        return _refused(spam_site.too_large(), 413)
    try:
        counts = await event_collector.import_data(
            content, kinds=wanted, from_day=from_day, lang=lang
        )
    except spam_site.SpamSiteError as exc:
        return _refused(exc)
    return SpamSiteImportResult(**counts)


@router.post("/sources/{source_id}/preview", response_model=EventSourcePreview)
async def preview_source(
    source_id: EventSourceId, body: EventSourcePreviewRequest
) -> EventSourcePreview:
    """What switching it on would add. Stores nothing."""
    found = await event_collector.preview(source_id, **body.model_dump())
    latest = sorted(found, key=lambda e: e.starts_at, reverse=True)[:5]
    return EventSourcePreview(
        count=len(found),
        items=[
            EventSourceFound(title=e.title, starts_at=e.starts_at, ends_at=e.ends_at)
            for e in latest
        ],
    )


def _refused_attachment(code: str, status: int, detail: str, value: int = 0) -> JSONResponse:
    """With ``code`` and ``params``, so the app can say why in the user's language."""
    return JSONResponse(
        status_code=status,
        content={"detail": detail, "code": code, "params": {"value": value} if value else {}},
    )


async def _too_many() -> JSONResponse:
    limit = (await EventAttachmentRepository.settings()).max_per_event
    return _refused_attachment("too_many", 409, f"At most {limit} attachments", limit)


@router.get("/attachment-settings", response_model=EventAttachmentStatus)
async def get_attachment_settings() -> EventAttachmentStatus:
    """The limits, whether files go with their event, and what is stored now."""
    return await EventAttachmentRepository.status()


@router.put("/attachment-settings", response_model=EventAttachmentStatus)
async def set_attachment_settings(body: EventAttachmentSettings) -> EventAttachmentStatus:
    """For the whole install. A lower limit leaves what is there."""
    await EventAttachmentRepository.save_settings(body)
    return await EventAttachmentRepository.status()


@router.get("/{event_id}", response_model=EventMark)
async def get_event(event_id: RowId) -> EventMark:
    """One event."""
    event = await EventMarkRepository.get(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event


@router.get("/{event_id}/impact", response_model=EventImpact)
async def event_before_and_after(
    event_id: RowId,
    days: Annotated[int, Query(description="Window on each side: 1, 3 or 7 days")] = 3,
    metric: Annotated[
        list[str] | None,
        Query(max_length=60, description="Metric ids to compare, from `metrics`"),
    ] = None,
) -> EventImpact:
    """The same stored values before and after an event. Read only: nothing is
    sent over the radio and nothing is polled. It reports a difference, not a
    cause."""
    if days not in event_impact.WINDOW_DAYS:
        raise HTTPException(status_code=422, detail="The window is 1, 3 or 7 days")
    event = await EventMarkRepository.get(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return await event_impact.compare(event, days, metric or [])


@router.patch("/{event_id}", response_model=EventMark)
async def update_event(event_id: RowId, body: EventMarkUpdate) -> EventMark:
    """Change an event; only the fields given. ``{"hidden": true}`` hides it on graphs."""
    _refuse_region(body.subject_type)
    try:
        event = await EventMarkRepository.update(
            event_id, lambda current: _merge(EventMarkInput, current, body)
        )
    except aiosqlite.IntegrityError as exc:
        raise _no_category() from exc
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    _changed()
    return event


@router.delete("/{event_id}")
async def delete_event(event_id: RowId) -> dict[str, bool]:
    """Delete an event."""
    if not await EventMarkRepository.delete(event_id):
        raise HTTPException(status_code=404, detail="Event not found")
    _changed()
    return {"deleted": True}


@router.post("/{event_id}/attachments/location", response_model=EventAttachment)
async def add_location(event_id: RowId, body: EventLocationInput) -> EventAttachment | JSONResponse:
    """Attach a web address or a path. It is stored as text and never opened."""
    try:
        attachment = await EventAttachmentRepository.add(event_id, body.location)
    except TooMany:
        return await _too_many()
    if attachment is None:
        raise HTTPException(status_code=404, detail="Event not found")
    _changed()
    return attachment


@router.post("/{event_id}/attachments/file", response_model=EventAttachment)
async def add_file(event_id: RowId, request: Request) -> EventAttachment | JSONResponse:
    """Attach a file. The body is the file, read only as far as the size limit;
    ``X-File-Name`` is its name, percent-encoded."""
    encoded = request.headers.get("x-file-name")
    if encoded is None:
        raise HTTPException(status_code=422, detail="The header X-File-Name is missing")
    name = event_files.shown_name(unquote(encoded))
    room = await EventAttachmentRepository.room(event_id)
    if room is None:
        raise HTTPException(status_code=404, detail="Event not found")
    if not room:
        return await _too_many()
    limit = (await EventAttachmentRepository.settings()).max_file_mb
    try:
        saved = await event_files.save(request.stream(), name, limit * 1024 * 1024)
    except event_files.TooLarge:
        return _refused_attachment("too_large", 413, f"A file is at most {limit} MB", limit)
    except event_files.EmptyFile:
        return _refused_attachment("empty", 422, "The file is empty")
    except OSError as exc:
        if not backup_space.is_disk_full(exc):
            raise
        return _refused_attachment("disk_full", 507, "The server's disk is full")
    attachment = None
    try:
        attachment = await EventAttachmentRepository.add(event_id, name, saved)
    except TooMany:
        return await _too_many()
    finally:
        if attachment is None:
            await event_files.remove([saved.stored])
    if attachment is None:
        raise HTTPException(status_code=404, detail="Event not found")
    _changed()
    return attachment


@router.get("/{event_id}/attachments/{attachment_id}")
async def get_file(event_id: RowId, attachment_id: RowId) -> FileResponse:
    """An uploaded file. Pictures, PDF and plain text open; the rest downloads."""
    file = await EventAttachmentRepository.file(event_id, attachment_id)
    if file is None or await event_files.missing([file.stored]):
        raise HTTPException(status_code=404, detail="File not found")
    download = file.media_type == event_files.DOWNLOAD
    return FileResponse(
        event_files.folder() / file.stored,
        media_type=file.media_type,
        filename=file.name,
        content_disposition_type="attachment" if download else "inline",
        headers={"Cache-Control": "private, no-cache"},
    )


@router.delete("/{event_id}/attachments/{attachment_id}")
async def remove_attachment(event_id: RowId, attachment_id: RowId) -> dict[str, bool]:
    """Remove an attachment, and its file unless the user keeps files."""
    if not await EventAttachmentRepository.remove(event_id, attachment_id):
        raise HTTPException(status_code=404, detail="Attachment not found")
    _changed()
    return {"deleted": True}
