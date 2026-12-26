"""Runs the automatic event sources the user switched on.

With every source off it does nothing. A source adds stored events the user can
edit, hide or delete; switching it off stops new ones and removes none.
"""

import asyncio
import copy
import logging
import time
from collections import Counter
from typing import Any

from app.event_sources import sources
from app.event_sources.model import Candidate, RunContext, Source
from app.perf.recorders import loops as perf_loops
from app.repository.event_sources import EventSourceRepository, StoredSource
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

TICK_SECONDS = 60
FIRST_RUN_SECONDS = 90
# Events one source may add for one day (UTC).
DAY_CAP = 10
DAY = 86_400
# The stored data a running source reads, and what "look back" reaches.
BASELINE_DAYS = 14
LOOK_BACK_DAYS = 90
# A wave that ended longer ago than this is forgotten; its event stays.
_SPAN_KEEP = (LOOK_BACK_DAYS + 10) * DAY


def _same_wave(spans: list[dict[str, Any]], event: Candidate) -> None:
    """Give the event the ref of the earlier one it continues, and remember its span.

    The span outlives an edit or a delete of the event, so a wave the user moved
    or removed is not added again.
    """
    assert event.merge_gap is not None
    start, end = event.starts_at, event.ends_at or event.starts_at
    for span in spans:
        if span["start"] - event.merge_gap <= end and span["end"] + event.merge_gap >= start:
            event.ref = span["ref"]
            span["start"], span["end"] = min(span["start"], start), max(span["end"], end)
            event.starts_at, event.ends_at = span["start"], span["end"]
            return
    spans.append({"ref": event.ref, "start": start, "end": end})


async def _found(
    source: Source, stored: StoredSource, now: int, scan_from: int, since: int
) -> list[Candidate]:
    """What the source sees now; changes ``stored.state``."""
    context = RunContext(
        now=now,
        since=since,
        scan_from=scan_from,
        lang=stored.lang or "en",
        settings={**sources.defaults(source), **stored.settings},
        state=stored.state,
    )
    events = [e for e in await source.collect(context) if (e.ends_at or e.starts_at) >= since]
    spans = stored.state.setdefault("spans", [])
    for event in events:
        if event.merge_gap is not None:
            _same_wave(spans, event)
    stored.state["spans"] = [s for s in spans if s["end"] >= now - _SPAN_KEEP]
    return events


class EventCollector:
    DAY_CAP = DAY_CAP

    def __init__(self) -> None:
        self._task: asyncio.Task[None] | None = None
        # A run and a switch change the same stored row.
        self._lock = asyncio.Lock()

    async def _run_source(self, source: Source, stored: StoredSource, now: int) -> bool:
        """One run of one source; True when an event was added or changed."""
        looking_back = stored.state.pop("look_back", False)
        since = now - LOOK_BACK_DAYS * DAY if looking_back else stored.since or now
        scan_from = min(since, now - BASELINE_DAYS * DAY)
        before = copy.deepcopy(stored.state)
        changed = False
        try:
            for event in await _found(source, stored, now, scan_from, since):
                if await EventSourceRepository.store(source.id, event, DAY_CAP):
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
        stored.state = {"spans": []}
        since = now - LOOK_BACK_DAYS * DAY if look_back and source.history else now
        events = await _found(source, stored, now, min(since, now - BASELINE_DAYS * DAY), since)
        new = await EventSourceRepository.new_refs(source_id, [e.ref for e in events])
        per_day: Counter[int] = Counter()
        added = []
        for event in events:
            day = event.starts_at // DAY
            if event.ref in new and per_day[day] < DAY_CAP:
                per_day[day] += 1
                added.append(event)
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
