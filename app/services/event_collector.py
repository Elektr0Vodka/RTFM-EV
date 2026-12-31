"""Runs the automatic event sources the user switched on.

With every source off it does nothing. A source adds stored events the user can
edit, hide or delete; switching it off stops new ones and removes none.
"""

import asyncio
import copy
import logging
import time
from typing import Any, NamedTuple

from app.event_sources import sources, spam_site
from app.event_sources.model import Candidate, RunContext, Source
from app.perf.recorders import loops as perf_loops
from app.repository.event_sources import EventSourceRepository, StoredSource
from app.services.spam_site_fetch import TooSoon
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


def _same_wave(
    spans: list[dict[str, Any]], event: Candidate, now: int, joined: dict[str, str]
) -> dict[str, Any]:
    """The span this event continues, or a new one, with the event added to it.

    The span outlives an edit or a delete of the event, so a wave the user moved
    or removed is not added again. It keeps the highest peak and the first level,
    so old data leaving the database changes neither. An event that reaches
    several spans makes them one, the earliest; ``joined`` gets the ref of each
    other one with the ref that took it in.
    """
    gap = event.merge_gap
    assert gap is not None
    start, end = event.starts_at, now if event.open else event.ends_at or event.starts_at
    found: list[dict[str, Any]] = []
    rest = list(spans)
    while True:
        near = [s for s in rest if start - s["end"] < gap and s["start"] - end < gap]
        if not near:
            break
        found += near
        rest = [s for s in rest if s not in near]
        start = min(start, *(s["start"] for s in near))
        end = max(end, *(s["end"] for s in near))
    if found:
        span = min(found, key=lambda s: s["start"])
        for other in found:
            if other is span:
                continue
            joined[other["ref"]] = span["ref"]
            if other.get("open"):
                span["open"] = True
            if "peak" in other:
                span["peak"] = max(span.get("peak", 0), other["peak"])
                span.setdefault("level", other["level"])
            spans.remove(other)
        span["start"], span["end"] = start, end
    else:
        span = {"ref": event.ref, "start": start, "end": end}
        spans.append(span)
    if event.open:
        span["open"] = True
    if event.peak is not None:
        span["peak"] = max(span.get("peak", 0), event.peak)
        span.setdefault("level", event.level)
    return span


class _Seen(NamedTuple):
    """What one run of a source saw."""

    events: list[Candidate]
    # ``(ref, end)`` of the periods that were open and are not any more.
    closed: list[tuple[str, int]]
    # ``(kept, gone)`` refs of waves that turned out to be one.
    joined: list[tuple[str, str]]


async def _found(
    source: Source,
    stored: StoredSource,
    cache: dict[int, bool],
    now: int,
    *,
    look_back: bool,
    data: Any = None,
) -> _Seen:
    """What the source sees now, one event per wave. Changes ``stored.state``."""
    since = now - LOOK_BACK_DAYS * DAY if look_back else stored.since or now
    context = RunContext(
        now=now,
        since=since,
        scan_from=now - (LOOK_BACK_DAYS if look_back else BASELINE_DAYS) * DAY,
        lang=stored.lang or "en",
        settings={**sources.defaults(source), **stored.settings},
        state=stored.state,
        cache=cache,
        data=data,
    )
    spans = stored.state.setdefault("spans", [])
    was_open = [span for span in spans if span.pop("open", False)]
    events: list[Candidate] = []
    waves: dict[str, tuple[Candidate, dict[str, Any]]] = {}
    joined: dict[str, str] = {}
    for event in await source.collect(context):
        joined.update(dict.fromkeys(event.absorbs, event.ref))
        # A period with no length has no end.
        if event.ends_at is not None and event.ends_at <= event.starts_at:
            event.ends_at = None
        if not source.imports and not event.open and (event.ends_at or event.starts_at) < since:
            continue
        if event.merge_gap is None:
            events.append(event)
        else:
            span = _same_wave(spans, event, now, joined)
            waves[span["ref"]] = (event, span)
            for gone in joined:
                waves.pop(gone, None)
    for ref, (event, span) in waves.items():
        event.ref, event.starts_at = ref, span["start"]
        ended = not span.get("open") and span["end"] > span["start"]
        event.ends_at = span["end"] if ended else None
        if event.note_for is not None:
            event.note = event.note_for(span["peak"], span["level"])
        events.append(event)
    closed = [(span["ref"], span["end"]) for span in was_open if not span.get("open")]
    taken: list[tuple[str, str]] = []
    for gone, kept in joined.items():
        while kept in joined:
            kept = joined[kept]
        taken.append((kept, gone))
    stored.state["spans"] = [s for s in spans if s.get("open") or s["end"] >= now - _SPAN_KEEP]
    return _Seen(events, closed, taken)


class EventCollector:
    DAY_CAP = DAY_CAP

    def __init__(self) -> None:
        self._task: asyncio.Task[None] | None = None
        # A run and a switch change the same stored row.
        self._lock = asyncio.Lock()
        # Hour to "many destinations", see the direct flood source.
        self._hours: dict[int, bool] = {}

    async def _fit(
        self, source_id: str, stored: StoredSource, added: list[Candidate]
    ) -> tuple[list[Candidate], list[Candidate]]:
        """Of the events to add, those the source may still hold, the latest
        first, and the rest."""
        held = (await EventSourceRepository.event_counts()).get(source_id, 0)
        room = max(spam_site.MAX_EVENTS - held, 0)
        latest = sorted(added, key=lambda event: event.starts_at, reverse=True)
        stored.state["full"] = len(latest) > room
        return latest[:room], latest[room:]

    async def _run_source(
        self, source: Source, stored: StoredSource, now: int, data: Any = None
    ) -> bool:
        """One run of one source; True when an event was added or changed."""
        looking_back = stored.state.pop("look_back", False)
        before = copy.deepcopy(stored.state)
        stored.last_run_at = now
        try:
            if isinstance(data, Exception):
                raise data
            seen = await _found(source, stored, self._hours, now, look_back=looking_back, data=data)
            added, updated, refused = await EventSourceRepository.pending(
                source.id, seen.events, DAY_CAP, TOTAL_DAY_CAP, sources.UNCAPPED
            )
            # A wave stays refused on later runs; the notice is for the day it
            # was first left out, whatever day it started on.
            refs = [event.ref for event in refused]
            if set(refs) - set(stored.state.get("refused", [])):
                stored.state["capped_at"] = now
            stored.state["refused"] = refs
            if source.imports:
                added, _ = await self._fit(source.id, stored, added)
            stored.last_error = stored.last_error_at = None
            return await EventSourceRepository.save(
                stored, added + updated, seen.joined, seen.closed
            )
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Event source %s failed", source.id, exc_info=True)
            stored.state = before
            if looking_back:
                stored.state["look_back"] = True
            # The importer's reasons are codes the app can say in any language.
            stored.last_error = getattr(exc, "stored", None) or f"{type(exc).__name__}: {exc}"[:200]
            stored.last_error_at = now
            await EventSourceRepository.save(stored)
            return False

    @staticmethod
    def _close_open(stored: StoredSource) -> list[tuple[str, int]]:
        """The periods still open, to end at the last time they were seen."""
        return [
            (span["ref"], span["end"])
            for span in stored.state.get("spans", [])
            if span.pop("open", False)
        ]

    async def run_once(self, *, now: int | None = None) -> None:
        """Run every switched-on source that is due."""
        now = int(time.time()) if now is None else now
        slow: list[str] = []
        async with self._lock:
            changed = False
            for stored in (await EventSourceRepository.all()).values():
                source = sources.SOURCES.get(stored.id)
                if source is None or not stored.enabled:
                    continue
                if stored.last_run_at is not None and 0 <= now - stored.last_run_at < source.every:
                    continue
                if source.load:
                    slow.append(source.id)
                elif await self._run_source(source, stored, now):
                    changed = True
        for source_id in slow:
            changed |= await self._run_loaded(source_id, now)
        if changed:
            broadcast_event("event_marks", {})

    async def _run_loaded(self, source_id: str, now: int, *, fresh: bool = False) -> bool:
        """A run of a source with a slow part, which is done without the lock.

        TooSoon is passed on when ``fresh`` asked for a new answer. Otherwise the
        source is left as it is, and so still due.
        """
        source = sources.SOURCES[source_id]
        assert source.load is not None
        asked = (await EventSourceRepository.get(source_id)).settings
        data: Any
        try:
            data = await source.load(asked, fresh)
        except TooSoon:
            if fresh:
                raise
            return False
        except Exception as exc:
            data = exc
        async with self._lock:
            stored = await EventSourceRepository.get(source_id)
            # Switched off or changed meanwhile: this answer is not for it.
            # The category does not change what was asked for.
            wanted, now_set = (
                {k: v for k, v in settings.items() if k != "category_id"}
                for settings in (asked, stored.settings)
            )
            if not stored.enabled or wanted != now_set:
                return False
            return await self._run_source(source, stored, now, data)

    async def fetch_now(self, source_id: str, *, now: int | None = None) -> bool:
        """Run a switched-on source with a slow part now; False when it is off."""
        now = int(time.time()) if now is None else now
        if not (await EventSourceRepository.get(source_id)).enabled:
            return False
        if await self._run_loaded(source_id, now, fresh=True):
            broadcast_event("event_marks", {})
        return True

    async def set_category(self, source_id: str, category_id: int | None, *, move: bool) -> None:
        """Choose where a source writes. ValueError for a category that is not there."""
        async with self._lock:
            moved = await EventSourceRepository.set_category(source_id, category_id, move=move)
        if moved:
            broadcast_event("event_marks", {})

    async def remove_events(self, source_id: str) -> int:
        """Remove every event a source added, and switch it off, so the next run
        does not add them again. The ones deleted one by one stay deleted."""
        async with self._lock:
            stored = await EventSourceRepository.get(source_id)
            stored.enabled = False
            self._close_open(stored)
            removed = await EventSourceRepository.remove_events(stored)
        if removed:
            broadcast_event("event_marks", {})
        return removed

    async def configure(
        self,
        source_id: str,
        *,
        enabled: bool | None = None,
        look_back: bool = False,
        lang: str | None = None,
        multiple: float | None = None,
        minimum: int | None = None,
        url: str | None = None,
        kinds: list[str] | None = None,
        from_day: str | None = None,
        now: int | None = None,
    ) -> None:
        """Change a source. One that is switched on runs at once.

        ``url``, ``kinds`` and ``from_day`` are the spam site importer's; an empty
        text clears the address or the first day. ValueError when the importer
        would be switched on without an address.
        """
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
            if source.imports:
                chosen = {"url": url, "kinds": kinds, "from_day": from_day}
                stored.settings.update({k: v for k, v in chosen.items() if v is not None})
                if (enabled or (enabled is None and stored.enabled)) and not stored.settings.get(
                    "url"
                ):
                    raise spam_site.SpamSiteError("no_address")
            turned_on = enabled is True and not stored.enabled
            turned_off = enabled is False and stored.enabled
            if enabled is not None:
                stored.enabled = enabled
            if turned_on:
                stored.since = now
                # What it saw before being off is not a change it may report now.
                # The periods of imported history stay: a deleted one stays deleted.
                stored.state = {
                    key: stored.state.get(key, empty)
                    for key, empty in (("spans", []), ("periods", {}))
                }
                if look_back and source.history:
                    stored.state["look_back"] = True
            stored.last_error = stored.last_error_at = None
            if stored.enabled and source.load:
                # Due at once; it runs below, without the lock.
                stored.last_run_at = None
                changed = await EventSourceRepository.save(stored)
            elif stored.enabled:
                changed = await self._run_source(source, stored, now)
            else:
                closed = self._close_open(stored) if turned_off else []
                changed = await EventSourceRepository.save(stored, closed=closed)
        if stored.enabled and source.load:
            changed |= await self._run_loaded(source_id, now)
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
        # Nothing is fetched before an importer is switched on.
        if source.imports:
            return []
        now = int(time.time())
        stored = await EventSourceRepository.get(source_id)
        given = {"multiple": multiple, "minimum": minimum}
        stored.settings.update({k: v for k, v in given.items() if v is not None})
        # The remembered waves stay across off and on, so the preview needs them.
        stored.state = {"spans": copy.deepcopy(stored.state.get("spans", []))}
        stored.since = now
        seen = await _found(
            source, stored, self._hours, now, look_back=look_back and source.history
        )
        added, _, _ = await EventSourceRepository.pending(
            source_id, seen.events, DAY_CAP, TOTAL_DAY_CAP, sources.UNCAPPED
        )
        return added

    async def import_data(
        self,
        content: str | bytes,
        *,
        kinds: list[str] | None = None,
        from_day: str | None = None,
        lang: str | None = None,
    ) -> dict[str, int]:
        """Add the events of a data file the user chose. Nothing is fetched.

        The counts of what was added, brought up to date, already there and left
        out by a limit. SpamSiteError when the file is not the data.
        """
        days = await asyncio.to_thread(spam_site.read, content)
        source_id = "spam_site"
        changed = False
        async with self._lock:
            stored = await EventSourceRepository.get(source_id)
            before = copy.deepcopy(stored.state)
            choice = sources.spam_site_choice(stored.settings)
            events = await asyncio.to_thread(
                spam_site.events,
                days,
                kinds=choice["kinds"] if kinds is None else kinds,
                lang=lang or stored.lang or "en",
                from_day=choice["from_day"] if from_day is None else from_day or None,
                periods=stored.state.setdefault("periods", {}),
            )
            joined = [(event.ref, gone) for event in events for gone in event.absorbs]
            added, updated, refused = await EventSourceRepository.pending(
                source_id, events, DAY_CAP, TOTAL_DAY_CAP, sources.UNCAPPED
            )
            added, over = await self._fit(source_id, stored, added)
            if added or updated or joined or stored.state != before:
                changed = await EventSourceRepository.save(stored, added + updated, joined)
        if changed:
            broadcast_event("event_marks", {})
        left_out = len(refused) + len(over)
        return {
            "added": len(added),
            "updated": len(updated),
            "unchanged": len(events) - len(added) - len(updated) - left_out,
            "refused": left_out,
        }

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
