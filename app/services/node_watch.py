"""Node watch (plan 35): a background check of watched nodes, with alerts.

Every ``TICK_SECONDS`` the watched nodes are measured from stored data and
each rule (``app/node_watch.py``) decides whether to raise or clear. Raised
conditions go to ``node_watch_events`` and, unless raised again too soon, to
the browser (WS ``node_watch``, which Buddy says) and to Web Push through
``PushManager.dispatch_alert`` (kind ``node_watch``). A silent node that is
heard again sends a "back" note.

Passive only: nothing here sends on the radio (no pings, traces, status or
telemetry requests). The radio connection state is only read.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from app.models import NodeWatch, NodeWatchEvent, NodeWatchSettingsModel, NodeWatchStatus
from app.node_watch import (
    HOUR,
    RE_ALERT_COOLDOWN,
    SNR_BASELINE_WINDOW,
    SNR_RECENT_WINDOW,
    Decision,
    SnrBucket,
    SnrMeasure,
    battery_percent,
    check_battery,
    check_silent,
    check_snr,
    default_silent_hours,
    relay_prefixes,
    snr_measure,
)
from app.perf.recorders import loops as perf_loops
from app.repository.node_watch import NodeWatchRepository, WatchRow

logger = logging.getLogger(__name__)

TICK_SECONDS = 300  # same cadence as the periodic radio maintenance check
FIRST_TICK_SECONDS = 60


@dataclass
class Measurement:
    """What the stored data says about one watched node now."""

    last_heard: int | None = None
    battery_volts: float | None = None
    battery_at: int | None = None
    snr: SnrMeasure = field(default_factory=lambda: SnrMeasure(None, 0, None, 0))
    prefixes: list[str] = field(default_factory=list)


def effective_silent_hours(watch: WatchRow) -> int:
    return watch.rules.silent_hours or default_silent_hours(watch.type)


def _fmt(value: float | None, digits: int = 1) -> str:
    """A number without trailing zeros: 30, 30.2, 3.41."""
    if value is None:
        return "?"
    return f"{value:.{digits}f}".rstrip("0").rstrip(".")


def push_text(
    event: NodeWatchEvent, name: str, phase: str
) -> tuple[str, str, dict[str, Any]] | None:
    """English title and body, plus the locale keys the service worker uses instead."""
    d = event.detail
    if phase == "cleared":
        if event.kind != "silent":
            return None
        before = d.get("last_heard")
        after = event.clear_value
        hours = _fmt(round((after - before) / HOUR, 1)) if after is not None and before else None
        params = {"name": name, "hours": hours or "?"}
        body = f"Heard again after {hours} h." if hours else "Heard again."
        return (
            f"{name} is back",
            body,
            {
                "title": "push_node_watch_back_title",
                "body": "push_node_watch_back_body" if hours else "push_node_watch_back_body_any",
                "params": params,
            },
        )
    if event.kind == "silent":
        params = {"name": name, "hours": _fmt(event.value)}
        return (
            f"{name} went silent",
            f"Not heard for {params['hours']} h.",
            {
                "title": "push_node_watch_silent_title",
                "body": "push_node_watch_silent_body",
                "params": params,
            },
        )
    if event.kind == "battery":
        params = {"name": name, "volts": _fmt(d.get("volts"), 2), "pct": str(d.get("pct", "?"))}
        return (
            f"{name}: low battery",
            f"{params['volts']} V ({params['pct']}%).",
            {
                "title": "push_node_watch_battery_title",
                "body": "push_node_watch_battery_body",
                "params": params,
            },
        )
    params = {
        "name": name,
        "recent": _fmt(d.get("recent")),
        "baseline": _fmt(d.get("baseline")),
        "drop": _fmt(d.get("drop")),
    }
    return (
        f"{name}: weaker signal",
        f"SNR {params['recent']} dB, {params['drop']} dB under its 7-day median "
        f"of {params['baseline']} dB.",
        {
            "title": "push_node_watch_snr_title",
            "body": "push_node_watch_snr_body",
            "params": params,
        },
    )


class NodeWatchService:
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
        """Track since when we have been listening (silence only counts from then)."""
        if not connected:
            self._listening_since = None
        elif self._listening_since is None:
            self._listening_since = now

    # --- measuring ----------------------------------------------------------

    async def measure(self, watches: list[WatchRow], now: int) -> dict[str, Measurement]:
        """Stored data per watched node: last heard, latest battery, relay SNR windows."""
        # ``last_seen`` is this server's receive time (adverts included).
        # ``last_advert`` is not used: it can hold the node's own clock, which
        # may run ahead and would hide a silent node.
        out = {w.public_key: Measurement(last_heard=w.last_seen) for w in watches}
        if not watches:
            return out

        if any(w.rules.battery for w in watches):
            # Local import: the contacts router is large and pulls in the radio runtime.
            from app.routers.contacts import get_latest_telemetry

            try:
                telemetry = await get_latest_telemetry()
            except Exception:
                logger.debug("Node watch: telemetry not readable", exc_info=True)
                telemetry = {}
            for w in watches:
                entry = telemetry.get(w.public_key)
                if entry is not None and entry.battery_volts is not None:
                    out[w.public_key].battery_volts = entry.battery_volts
                    out[w.public_key].battery_at = entry.timestamp

        relay_keys = await NodeWatchRepository.relay_contact_keys()
        hex_owner: dict[str, str] = {}
        for w in watches:
            prefixes = relay_prefixes(w.public_key, w.type, relay_keys)
            out[w.public_key].prefixes = prefixes
            for prefix in prefixes:
                hex_owner[prefix] = w.public_key
        if not hex_owner:
            return out

        from app.services.relay_reception import window_relay_stats

        start = now - SNR_RECENT_WINDOW - SNR_BASELINE_WINDOW
        try:
            rows, _sources, _origin = await window_relay_stats(
                start, now, relay_hexes=sorted(hex_owner), bucket_seconds=HOUR
            )
        except Exception:
            logger.debug("Node watch: relay history not readable", exc_info=True)
            return out
        buckets: dict[str, dict[int, list[float]]] = {}
        for row in rows:
            key = hex_owner.get(row.relay_hex)
            if key is None:
                continue
            m = out[key]
            if row.last_seen and (m.last_heard is None or row.last_seen > m.last_heard):
                m.last_heard = int(row.last_seen)
            cell = buckets.setdefault(key, {}).setdefault(int(row.bucket_ts or start), [0.0, 0])
            cell[0] += row.snr_sum
            cell[1] += row.snr_count
        for key, per_hour in buckets.items():
            out[key].snr = snr_measure(
                (SnrBucket(ts, s, int(c)) for ts, (s, c) in per_hour.items()), now
            )
        return out

    def status_of(self, watch: WatchRow, m: Measurement) -> NodeWatchStatus:
        return NodeWatchStatus(
            last_heard=m.last_heard,
            battery_volts=m.battery_volts,
            battery_pct=(
                battery_percent(m.battery_volts, watch.battery_chemistry)
                if m.battery_volts is not None
                else None
            ),
            battery_at=m.battery_at,
            snr_recent=m.snr.recent_median,
            snr_baseline=m.snr.baseline_median,
            snr_recent_samples=m.snr.recent_samples,
            snr_baseline_samples=m.snr.baseline_samples,
            snr_available=bool(m.prefixes),
        )

    async def list_watches(self, public_key: str | None = None) -> list[NodeWatch]:
        """Watched nodes with what they measure now and their open events (read only)."""
        now = int(time.time())
        watches = await NodeWatchRepository.list_watches(public_key)
        measurements = await self.measure(watches, now)
        open_events = await NodeWatchRepository.open_events(public_key)
        by_key: dict[str, list[NodeWatchEvent]] = {}
        for event in open_events:
            by_key.setdefault(event.public_key, []).append(event)
        return [
            NodeWatch(
                public_key=w.public_key,
                name=w.name,
                type=w.type,
                rules=w.rules,
                silent_hours=effective_silent_hours(w),
                created_at=w.created_at,
                status=self.status_of(w, measurements[w.public_key]),
                open_events=by_key.get(w.public_key, []),
            )
            for w in watches
        ]

    # --- evaluating ---------------------------------------------------------

    def decide(
        self,
        watch: WatchRow,
        m: Measurement,
        open_by_kind: dict[str, NodeWatchEvent],
        now: int,
    ) -> list[tuple[str, Decision]]:
        """Rule decisions for one node. A switched-off rule clears its open event quietly."""
        decisions: list[tuple[str, Decision]] = []
        rules = watch.rules
        silent_open = open_by_kind.get("silent")
        if rules.silent:
            d = check_silent(
                last_heard=m.last_heard,
                listening_since=self._listening_since,
                now=now,
                hours=effective_silent_hours(watch),
                open_detail=silent_open.detail if silent_open else None,
            )
            if d:
                decisions.append(("silent", d))
        if rules.battery:
            d = check_battery(
                volts=m.battery_volts,
                reading_at=m.battery_at,
                chemistry=watch.battery_chemistry,
                now=now,
                pct_threshold=rules.battery_pct,
                volts_threshold=rules.battery_volts,
                is_open="battery" in open_by_kind,
            )
            if d:
                decisions.append(("battery", d))
        if rules.snr and m.prefixes:
            d = check_snr(
                m.snr,
                drop_db=rules.snr_drop_db,
                min_samples=rules.snr_min_samples,
                is_open="snr" in open_by_kind,
            )
            if d:
                decisions.append(("snr", d))
        for kind, enabled in (
            ("silent", rules.silent),
            ("battery", rules.battery),
            ("snr", rules.snr and bool(m.prefixes)),
        ):
            if not enabled and kind in open_by_kind:
                decisions.append((kind, Decision("clear", detail={"switched_off": True})))
        return decisions

    async def evaluate(self, now: int | None = None) -> list[tuple[str, NodeWatchEvent]]:
        """One pass over every watched node. Returns ``(phase, event)`` per transition."""
        async with self._lock:
            now = int(time.time()) if now is None else now
            watches = await NodeWatchRepository.list_watches()
            if not watches:
                return []
            measurements = await self.measure(watches, now)
            open_by_node: dict[str, dict[str, NodeWatchEvent]] = {}
            for event in await NodeWatchRepository.open_events():
                open_by_node.setdefault(event.public_key, {})[event.kind] = event
            settings = await NodeWatchRepository.get_settings()

            transitions: list[tuple[str, NodeWatchEvent]] = []
            for watch in watches:
                open_by_kind = open_by_node.get(watch.public_key, {})
                m = measurements[watch.public_key]
                for kind, decision in self.decide(watch, m, open_by_kind, now):
                    if decision.action == "fire":
                        last = await NodeWatchRepository.last_fired(watch.public_key, kind)
                        notified = last is None or now - last >= RE_ALERT_COOLDOWN
                        event = await NodeWatchRepository.fire(
                            public_key=watch.public_key,
                            kind=kind,
                            value=decision.value,
                            detail=decision.detail,
                            notified=notified,
                            fired_at=now,
                        )
                        if event is None:
                            continue
                        transitions.append(("fired", event))
                        await self._announce(event, "fired", watch, settings, notify=notified)
                    else:
                        event = open_by_kind[kind]
                        await NodeWatchRepository.clear(
                            event.id, cleared_at=now, clear_value=decision.value
                        )
                        event = event.model_copy(
                            update={"cleared_at": now, "clear_value": decision.value}
                        )
                        transitions.append(("cleared", event))
                        # Only a "back" is said, and only after a silent alert that was.
                        notify = (
                            kind == "silent"
                            and event.notified
                            and not decision.detail.get("switched_off")
                        )
                        await self._announce(event, "cleared", watch, settings, notify=notify)
            return transitions

    async def _announce(
        self,
        event: NodeWatchEvent,
        phase: str,
        watch: WatchRow,
        settings: NodeWatchSettingsModel,
        *,
        notify: bool,
    ) -> None:
        name = watch.name or watch.public_key[:12]
        logger.info(
            "Node watch %s %s for %s (value %s)%s",
            event.kind,
            phase,
            name,
            event.value if phase == "fired" else event.clear_value,
            "" if notify else " [quiet]",
        )
        from app.websocket import ws_manager

        await ws_manager.broadcast(
            "node_watch",
            {"phase": phase, "notify": notify, "event": event.model_dump()},
        )
        if not notify or not settings.push:
            return
        text = push_text(event, name, phase)
        if text is None:
            return
        title, body, i18n = text
        from app.push.manager import push_manager

        await push_manager.dispatch_alert(
            kind="node_watch",
            title=title,
            body=body,
            url_hash=f"#contact/{watch.public_key}",
            tag=f"meshcore-node-watch-{watch.public_key[:12]}-{event.kind}",
            i18n=i18n,
        )

    # --- loop ---------------------------------------------------------------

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
                with perf_loops.tick("node_watch", TICK_SECONDS):
                    await self.tick()
            except asyncio.CancelledError:
                logger.info("Node watch task cancelled")
                break
            except Exception:
                logger.exception("Error in the Node watch loop")

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())
            logger.info("Started Node watch loop")

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None


node_watch_service = NodeWatchService()
