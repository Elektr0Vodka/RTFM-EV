"""Event log: what the user recorded, drawn as marks on the time graphs.

Reads and writes the database only. Nothing is collected by itself and nothing
is sent, over RF or otherwise.
"""

from typing import Annotated, Any, TypeVar

import aiosqlite
from fastapi import APIRouter, HTTPException, Path, Query
from pydantic import BaseModel, ValidationError

from app.models import (
    EVENT_CATEGORY_MAX,
    EventCategory,
    EventCategoryInput,
    EventCategoryUpdate,
    EventMark,
    EventMarkInput,
    EventMarkPage,
    EventMarkUpdate,
    EventSubjectType,
    SqliteInt,
)
from app.repository.event_marks import EventCategoryRepository, EventMarkRepository
from app.websocket import broadcast_event

router = APIRouter(prefix="/event-marks", tags=["event-marks"])

_T = TypeVar("_T", bound=BaseModel)

RowId = Annotated[SqliteInt, Path()]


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
    include_hidden: bool = True,
    limit: int = Query(default=100, ge=1, le=1000),
    offset: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0,
) -> EventMarkPage:
    """Events, the latest first. A period counts when any part of it is in the range."""
    if subject_key is not None:
        subject_key = subject_key.upper() if subject_type == "channel" else subject_key.lower()
    return await EventMarkRepository.list(
        start_ts=start_ts,
        end_ts=end_ts,
        category_ids=category_id or (),
        subject_type=subject_type,
        subject_key=subject_key,
        include_hidden=include_hidden,
        limit=limit,
        offset=offset,
    )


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


@router.get("/{event_id}", response_model=EventMark)
async def get_event(event_id: RowId) -> EventMark:
    """One event."""
    event = await EventMarkRepository.get(event_id)
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return event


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
