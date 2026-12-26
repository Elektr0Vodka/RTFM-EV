"""Runs the automatic event sources the user switched on.

With every source off it does nothing. A source adds stored events the user can
edit, hide or delete; switching it off stops new ones and removes none.
"""

import asyncio
import copy
import logging
import time
from typing import Any

from app.event_sources import sources
from app.event_sources.model import Candidate, RunContext, Source
from app.perf.recorders import loops as perf_loops
from app.repository.event_sources import EventSourceRepository, StoredSource
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

TICK_SECONDS = 60
FIRST_RUN_SECONDS = 90
# Events one source, and all sources together, may add for one day (UTC).
DAY_CAP = 10
TOTAL_DAY_CAP = 30
DAY = 86_400
# The stored data a running source reads, and what "look back" reads once.
BASELINE_DAYS = 14
LOOK_BACK_DAYS = 90
# A wave that ended longer ago than this is forgotten; its event stays.
_SPAN_KEEP = (LOOK_BACK_DAYS + 10) * DAY


def _same_wave(spans: list[dict[str, Any]], event: Candidate, now: int) -> dict[str, Any]:
    """The span this event continues, or a new one, with the event added to it.

    The span outlives an edit or a delete of the event, so a wave the user moved
    or removed is not added again. It keeps the highest peak and the first level,
    so old data leaving the database changes neither.
    """
    gap = event.merge_gap
    assert gap is not None
    start, end = event.starts_at, now if event.open else event.ends_at or event.starts_at
    span = next(
        (s for s in spans if start - s["end"] < gap and s["start"] - end < gap),
        None,
    )
    if span is None:
        span = {"ref": event.ref, "start": start, "end": end}
        spans.append(span)
    else:
        span["start"], span["end"] = min(span["start"], start), max(span["end"], end)
    if event.open:
        span["open"] = True
    if event.peak is not None:
        span["peak"] = max(span.get("peak", 0), event.peak)
        span.setdefault("level", event.level)
    return span


async def _found(
    source: Source,
    stored: StoredSource,
    cache: dict[int, bool],
    now: int,
    *,
    look_back: bool,
) -> tuple[list[Candidate], list[tuple[str, int]]]:
    """What the source sees now, one event per wave, and the ``(ref, end)`` of the
    open periods it no longer sees. Changes ``stored.state``."""
    since = now - LOOK_BACK_DAYS * DAY if look_back else stored.since or now
    context = RunContext(
        now=now,
        since=since,
        scan_from=now - (LOOK_BACK_DAYS if look_back else BASELINE_DAYS) * DAY,
        lang=stored.lang or "en",
        settings={**sources.defaults(source), **stored.settings},
        state=stored.state,
        cache=cache,
    )
    spans = stored.state.setdefault("spans", [])
    was_open = [span for span in spans if span.pop("open", False)]
    events: list[Candidate] = []
    waves: dict[str, tuple[Candidate, dict[str, Any]]] = {}
    for event in await source.collect(context):
        # A period with no length has no end.
        if event.ends_at is not None and event.ends_at <= event.starts_at:
            event.ends_at = None
        if not event.open and (event.ends_at or event.starts_at) < since:
            continue
        if event.merge_gap is None:
            events.append(event)
        else:
            span = _same_wave(spans, event, now)
            waves[span["ref"]] = (event, span)
    for ref, (event, span) in waves.items():
        event.ref, event.starts_at = ref, span["start"]
        ended = not span.get("open") and span["end"] > span["start"]
        event.ends_at = span["end"] if ended else None
        if event.note_for is not None:
            event.note = event.note_for(span["peak"], span["level"])
        events.append(event)
    closed = [
        (span["ref"], span["end"])
        for span in was_open
        if not span.get("open") and span["ref"] not in waves
    ]
    stored.state["spans"] = [s for s in spans if s.get("open") or s["end"] >= now - _SPAN_KEEP]
    return events, closed


class EventCollector:
    DAY_CAP = DAY_CAP

    def __init__(self) -> None:
        self._task: asyncio.Task[None] | None = None
        # A run and a switch change the same stored row.
        self._lock = asyncio.Lock()
        # Hour to "many destinations", see the direct flood source.
        self._hours: dict[int, bool] = {}

    async def _run_source(self, source: Source, stored: StoredSource, now: int) -> bool:
        """One run of one source; True when an event was added or changed."""
        looking_back = stored.state.pop("look_back", False)
        before = copy.deepcopy(stored.state)
        changed = False
        try:
            events, closed = await _found(source, stored, self._hours, now, look_back=looking_back)
            added, updated = await EventSourceRepository.pending(
                source.id, events, DAY_CAP, TOTAL_DAY_CAP
            )
            for event in added + updated:
                if await EventSourceRepository.store(source.id, event):
                    changed = True
            for ref, end in closed:
                if await EventSourceRepository.close(source.id, ref, end):
                    changed = True
            stored.last_error = stored.last_error_at = None
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Event source %s failed", source.id, exc_info=True)
            stored.state = before
            if looking_back:
                stored.state["look_back"] = True
            stored.last_error = f"{type(exc).__name__}: {exc}"[:200]
            stored.last_error_at = now
        stored.last_run_at = now
        await EventSourceRepository.save(stored)
        return changed

    @staticmethod
    async def _close_open(stored: StoredSource) -> bool:
        """End the periods still open at the last time they were seen."""
        changed = False
        for span in stored.state.get("spans", []):
            if span.pop("open", False) and await EventSourceRepository.close(
                stored.id, span["ref"], span["end"]
            ):
                changed = True
        return changed

    async def run_once(self, *, now: int | None = None) -> None:
        """Run every switched-on source that is due."""
        now = int(time.time()) if now is None else now
        async with self._lock:
            changed = False
            for stored in (await EventSourceRepository.all()).values():
                source = sources.SOURCES.get(stored.id)
                if source is None or not stored.enabled:
                    continue
                if stored.last_run_at is not None and 0 <= now - stored.last_run_at < source.every:
                    continue
                if await self._run_source(source, stored, now):
                    changed = True
        if changed:
            broadcast_event("event_marks", {})

    async def configure(
        self,
        source_id: str,
        *,
        enabled: bool | None = None,
        look_back: bool = False,
        lang: str | None = None,
        multiple: float | None = None,
        minimum: int | None = None,
        now: int | None = None,
    ) -> None:
        """Change a source. One that is switched on runs at once."""
        source = sources.SOURCES[source_id]
        now = int(time.time()) if now is None else now
        changed = False
        async with self._lock:
            stored = await EventSourceRepository.get(source_id)
            if lang is not None:
                stored.lang = lang
            if source.level is not None:
                given = {"multiple": multiple, "minimum": minimum}
                stored.settings.update({k: v for k, v in given.items() if v is not None})
            turned_on = enabled is True and not stored.enabled
            turned_off = enabled is False and stored.enabled
            if enabled is not None:
                stored.enabled = enabled
            if turned_on:
                stored.since = now
                # What it saw before being off is not a change it may report now.
                stored.state = {"spans": stored.state.get("spans", [])}
                if look_back and source.history:
                    stored.state["look_back"] = True
            stored.last_error = stored.last_error_at = None
            if stored.enabled:
                changed = await self._run_source(source, stored, now)
            else:
                if turned_off:
                    changed = await self._close_open(stored)
                await EventSourceRepository.save(stored)
        if changed:
            broadcast_event("event_marks", {})

    async def preview(
        self,
        source_id: str,
        *,
        look_back: bool,
        multiple: float | None = None,
        minimum: int | None = None,
    ) -> list[Candidate]:
        """The events switching on with these values would add now. Stores nothing."""
        source = sources.SOURCES[source_id]
        now = int(time.time())
        stored = await EventSourceRepository.get(source_id)
        given = {"multiple": multiple, "minimum": minimum}
        stored.settings.update({k: v for k, v in given.items() if v is not None})
        # The remembered waves stay across off and on, so the preview needs them.
        stored.state = {"spans": copy.deepcopy(stored.state.get("spans", []))}
        stored.since = now
        events, _ = await _found(
            source, stored, self._hours, now, look_back=look_back and source.history
        )
        added, _ = await EventSourceRepository.pending(source_id, events, DAY_CAP, TOTAL_DAY_CAP)
        return added

    async def _loop(self) -> None:
        await asyncio.sleep(FIRST_RUN_SECONDS)
        while True:
            try:
                with perf_loops.tick("event_sources", TICK_SECONDS):
                    await self.run_once()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Error in the event source loop")
            await asyncio.sleep(TICK_SECONDS)

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None


event_collector = EventCollector()
