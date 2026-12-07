"""Route watch (plan 46): a background check of user-defined routes, with alerts.

Every ``TICK_SECONDS`` each enabled route is matched against the stored
receptions (``app/route_watch.py``) and judged healthy, unhealthy or no
coverage. A route that was healthy and turns bad raises an alert
(``route_watch_events``); it clears when the route is healthy again. Alerts go
to the browser (WS ``route_watch``, which Buddy says) and to Web Push through
``PushManager.dispatch_alert`` (kind ``route_watch``), the same seam Node
watch uses. Each tick also records the day's count and worst state for the
day strip.

Passive only: nothing here sends on the radio (no traces, pings or path
discovery). The radio connection state is only read: a bad state is only
judged once the radio has listened for the route's whole window, so a restart
or an outage does not raise every route.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from app.models import (
    RouteWatch,
    RouteWatchDay,
    RouteWatchEvent,
    RouteWatchInput,
    RouteWatchMatch,
    RouteWatchNode,
    RouteWatchPreview,
    RouteWatchSettingsModel,
    RouteWatchStatus,
)
from app.perf.recorders import loops as perf_loops
from app.repository.route_watch import RouteRow, RouteWatchRepository
from app.route_watch import (
    BAD_STATES,
    DAY,
    DAY_ROWS_KEEP_DAYS,
    HOUR,
    RE_ALERT_COOLDOWN,
    RECENT_MATCHES,
    Reception,
    RouteResult,
    RouteSpec,
    day_start,
    evaluate,
    matched_per_day,
    utc_day,
)

logger = logging.getLogger(__name__)

TICK_SECONDS = 300  # same cadence as Node watch
FIRST_TICK_SECONDS = 90
STRIP_DAYS = 30


def spec_of(route: RouteWatchInput) -> RouteSpec:
    return RouteSpec(
        nodes=tuple(n.lower() for n in route.nodes),
        match_width=route.match_width,
        window_hours=route.window_hours,
        threshold=route.threshold,
        clear_threshold=route.clear_threshold,
        max_hop_span=route.max_hop_span,
        max_path_length=route.max_path_length,
        reversible=route.reversible,
    )


def resolve_nodes(
    nodes: tuple[str, ...] | list[str],
    relays: list[tuple[str, str | None]],
    names: dict[str, str | None],
) -> list[RouteWatchNode]:
    """Each node with the one repeater or room server it stands for, when unique."""
    out: list[RouteWatchNode] = []
    for node in nodes:
        hits = [(key, name) for key, name in relays if key.startswith(node)]
        if len(node) == 64:
            out.append(
                RouteWatchNode(
                    hex=node,
                    name=names.get(node),
                    public_key=node if node in names else None,
                    candidates=len(hits),
                )
            )
        elif len(hits) == 1:
            out.append(
                RouteWatchNode(hex=node, name=hits[0][1], public_key=hits[0][0], candidates=1)
            )
        else:
            out.append(RouteWatchNode(hex=node, candidates=len(hits)))
    return out


def default_name(nodes: list[RouteWatchNode]) -> str:
    return " > ".join(n.name or n.hex[:6].upper() for n in nodes)[:80]


def _match_model(packet: Any) -> RouteWatchMatch:
    return RouteWatchMatch(
        payload_hash=packet.payload_hash,
        first_seen=packet.first_seen,
        last_seen=packet.last_seen,
        copies=packet.copies,
        raw_packet_id=packet.raw_packet_id,
        payload_type=packet.payload_type,
        hops=list(packet.hops),
        hash_size=packet.hash_size,
        start=packet.start,
        end=packet.end,
        reversed=packet.reversed,
        best_snr=packet.best_snr,
    )


def _fmt_names(nodes: list[RouteWatchNode], heard: list[bool]) -> str:
    return ", ".join(
        n.name or n.hex[:6].upper() for n, h in zip(nodes, heard, strict=False) if not h
    )


def push_text(
    event: RouteWatchEvent, name: str, phase: str, window_hours: int
) -> tuple[str, str, dict[str, Any]]:
    """English title and body, plus the locale keys the service worker uses instead."""
    hours = str(window_hours)
    if phase == "cleared":
        params = {"name": name, "count": str(event.clear_matched or 0), "hours": hours}
        return (
            f"Route {name} is healthy again",
            f"{params['count']} packets followed it in the last {hours} h.",
            {
                "title": "push_route_watch_back_title",
                "body": "push_route_watch_back_body",
                "params": params,
            },
        )
    if event.state == "no_coverage":
        missing = str(event.detail.get("missing") or "?")
        params = {"name": name, "nodes": missing, "hours": hours}
        return (
            f"Route {name}: no coverage",
            f"Not heard as a hop in the last {hours} h: {missing}.",
            {
                "title": "push_route_watch_no_coverage_title",
                "body": "push_route_watch_no_coverage_body",
                "params": params,
            },
        )
    params = {
        "name": name,
        "count": str(event.matched or 0),
        "threshold": str(event.detail.get("threshold", "?")),
        "hours": hours,
    }
    return (
        f"Route {name}: unhealthy",
        f"{params['count']} of {params['threshold']} packets followed it in the last {hours} h.",
        {
            "title": "push_route_watch_unhealthy_title",
            "body": "push_route_watch_unhealthy_body",
            "params": params,
        },
    )


class RouteWatchService:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._listening_since: int | None = None
        self._lock = asyncio.Lock()

    def reset(self) -> None:
        self._listening_since = None
        self._lock = asyncio.Lock()

    @property
    def listening_since(self) -> int | None:
        return self._listening_since

    def note_radio(self, connected: bool, now: int) -> None:
        """Track since when we have been listening (a bad state needs a full window)."""
        if not connected:
            self._listening_since = None
        elif self._listening_since is None:
            self._listening_since = now

    def window_complete(self, spec: RouteSpec, now: int) -> bool:
        return (
            self._listening_since is not None
            and self._listening_since <= now - spec.window_hours * HOUR
        )

    # --- reading ---------------------------------------------------------------

    @staticmethod
    async def _receptions(specs: list[RouteSpec], now: int) -> list[Reception]:
        if not specs:
            return []
        longest = max(s.window_hours for s in specs) * HOUR
        since = min(now - longest, day_start(now) - DAY)
        return await RouteWatchRepository.receptions(since, now)

    @staticmethod
    async def _node_lookup(
        node_lists: list[tuple[str, ...]],
    ) -> tuple[list[tuple[str, str | None]], dict[str, str | None]]:
        relays = await RouteWatchRepository.relay_contacts()
        full = sorted({n for nodes in node_lists for n in nodes if len(n) == 64})
        names = await RouteWatchRepository.contact_names(full)
        return relays, names

    def _status(
        self,
        spec: RouteSpec,
        result: RouteResult,
        nodes: list[RouteWatchNode],
        now: int,
    ) -> RouteWatchStatus:
        for node, heard in zip(nodes, result.nodes_heard, strict=False):
            node.heard = heard
        return RouteWatchStatus(
            state=result.state,
            quality=result.quality,
            matched=result.matched,
            receptions_in_window=result.receptions_in_window,
            window_complete=self.window_complete(spec, now),
            nodes=nodes,
            recent=[_match_model(p) for p in result.packets[:RECENT_MATCHES]],
        )

    async def list_routes(self, route_id: int | None = None) -> list[RouteWatch]:
        """Stored routes with what they measure now, their open alert and day strip."""
        now = int(time.time())
        routes = await RouteWatchRepository.list_routes(route_id)
        if not routes:
            return []
        enabled_specs = [r.spec for r in routes if r.enabled]
        receptions = await self._receptions(enabled_specs, now)
        relays, names = await self._node_lookup([r.nodes for r in routes])
        open_events = await RouteWatchRepository.open_events()
        days = await RouteWatchRepository.days(
            [r.id for r in routes], since_day=utc_day(now - (STRIP_DAYS - 1) * DAY)
        )
        out: list[RouteWatch] = []
        for route in routes:
            status = None
            if route.enabled:
                nodes = resolve_nodes(route.nodes, relays, names)
                result = evaluate(route.spec, receptions, now=now)
                status = self._status(route.spec, result, nodes, now)
            out.append(
                RouteWatch(
                    **route.as_input().model_dump(),
                    id=route.id,
                    created_at=route.created_at,
                    judged_state=route.state,
                    judged_at=route.judged_at,
                    status=status,
                    open_event=open_events.get(route.id),
                    days=days.get(route.id, []),
                )
            )
        return out

    async def preview(self, route: RouteWatchInput) -> RouteWatchPreview:
        """Dry run on stored data: the judgement now and the counts per stored day."""
        now = int(time.time())
        spec = spec_of(route)
        retention = await RouteWatchRepository.reception_retention_days()
        # Look back as far as receptions are kept (0 = forever: cap at a week).
        back_days = retention if retention and retention > 0 else 7
        since = min(day_start(now) - back_days * DAY, now - spec.window_hours * HOUR)
        receptions = await RouteWatchRepository.receptions(since, now)
        relays, names = await self._node_lookup([spec.nodes])
        result = evaluate(spec, receptions, now=now)
        status = self._status(spec, result, resolve_nodes(spec.nodes, relays, names), now)
        per_day = matched_per_day(spec, receptions, since=since, now=now)
        return RouteWatchPreview(
            status=status,
            days=[RouteWatchDay(day=d, matched=c) for d, c in sorted(per_day.items())],
        )

    # --- evaluating ------------------------------------------------------------

    async def evaluate(self, now: int | None = None) -> list[tuple[str, RouteWatchEvent]]:
        """One pass over every enabled route. Returns ``(phase, event)`` per transition."""
        async with self._lock:
            now = int(time.time()) if now is None else now
            routes = await RouteWatchRepository.list_routes(enabled_only=True)
            await RouteWatchRepository.prune_days(utc_day(now - DAY_ROWS_KEEP_DAYS * DAY))
            if not routes:
                return []
            receptions = await self._receptions([r.spec for r in routes], now)
            open_events = await RouteWatchRepository.open_events()
            settings = await RouteWatchRepository.get_settings()
            relays, names = await self._node_lookup([r.nodes for r in routes])
            today = utc_day(now)
            yesterday_start = day_start(now) - DAY

            transitions: list[tuple[str, RouteWatchEvent]] = []
            for route in routes:
                spec = route.spec
                result = evaluate(spec, receptions, now=now)
                per_day = matched_per_day(spec, receptions, since=yesterday_start, now=now)
                if route.created_at < day_start(now):
                    # Finish yesterday's count (late copies, the last ticks before midnight).
                    yesterday = utc_day(yesterday_start)
                    await RouteWatchRepository.record_day(
                        route.id, yesterday, matched=per_day.get(yesterday, 0)
                    )
                judged = result.state not in BAD_STATES or self.window_complete(spec, now)
                await RouteWatchRepository.record_day(
                    route.id,
                    today,
                    matched=per_day.get(today, 0),
                    state=result.state if judged else None,
                    quality=result.quality if judged else None,
                )
                if not judged:
                    continue
                await RouteWatchRepository.set_judged(
                    route.id,
                    state=result.state,
                    quality=result.quality,
                    matched=result.matched,
                    judged_at=now,
                )
                open_event = open_events.get(route.id)
                if result.state in BAD_STATES and route.state == "healthy" and open_event is None:
                    nodes = resolve_nodes(route.nodes, relays, names)
                    last = await RouteWatchRepository.last_fired(route.id)
                    notified = last is None or now - last >= RE_ALERT_COOLDOWN
                    event = await RouteWatchRepository.fire(
                        route_id=route.id,
                        state=result.state,
                        matched=result.matched,
                        detail={
                            "threshold": spec.threshold,
                            "window_hours": spec.window_hours,
                            "heard": result.nodes_heard,
                            "missing": _fmt_names(nodes, result.nodes_heard),
                        },
                        notified=notified,
                        fired_at=now,
                    )
                    if event is None:
                        continue
                    transitions.append(("fired", event))
                    await self._announce(event, "fired", route, settings, notify=notified)
                elif result.state == "healthy" and open_event is not None:
                    await RouteWatchRepository.clear(
                        open_event.id, cleared_at=now, clear_matched=result.matched
                    )
                    event = open_event.model_copy(
                        update={"cleared_at": now, "clear_matched": result.matched}
                    )
                    transitions.append(("cleared", event))
                    await self._announce(event, "cleared", route, settings, notify=event.notified)
            return transitions

    async def _announce(
        self,
        event: RouteWatchEvent,
        phase: str,
        route: RouteRow,
        settings: RouteWatchSettingsModel,
        *,
        notify: bool,
    ) -> None:
        name = route.name or f"#{route.id}"
        logger.info(
            "Route watch %s %s for %s (%s packets)%s",
            event.state,
            phase,
            name,
            event.matched if phase == "fired" else event.clear_matched,
            "" if notify else " [quiet]",
        )
        from app.websocket import ws_manager

        await ws_manager.broadcast(
            "route_watch",
            {"phase": phase, "notify": notify, "event": event.model_dump()},
        )
        if not notify or not settings.push:
            return
        title, body, i18n = push_text(event, name, phase, route.window_hours)
        from app.push.manager import push_manager

        await push_manager.dispatch_alert(
            kind="route_watch",
            title=title,
            body=body,
            url_hash="#mesh-health",
            tag=f"meshcore-route-watch-{route.id}",
            i18n=i18n,
        )

    # --- loop ------------------------------------------------------------------

    async def tick(self) -> None:
        from app.services.radio_runtime import radio_runtime

        now = int(time.time())
        try:
            connected = bool(radio_runtime.is_connected)
        except Exception:
            connected = False
        self.note_radio(connected, now)
        await self.evaluate(now)

    async def _loop(self) -> None:
        delay = FIRST_TICK_SECONDS
        while True:
            try:
                await asyncio.sleep(delay)
                delay = TICK_SECONDS
                with perf_loops.tick("route_watch", TICK_SECONDS):
                    await self.tick()
            except asyncio.CancelledError:
                logger.info("Route watch task cancelled")
                break
            except Exception:
                logger.exception("Error in the Route watch loop")

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())
            logger.info("Started Route watch loop")

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None


route_watch_service = RouteWatchService()
