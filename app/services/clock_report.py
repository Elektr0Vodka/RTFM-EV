"""The Mesh Health Clocks tab: how far every node's clock is from the server.

Read from stored adverts only (see ``clock_drift``). Nothing is sent.
"""

from __future__ import annotations

import time
from typing import Literal

from pydantic import BaseModel

from app.malformed import has_default_clock
from app.repository import AdvertEventRepository, AppSettingsRepository, ContactRepository
from app.services.clock_drift import (
    CONSENSUS_KNOWN_SECONDS,
    CONSENSUS_MAX_MEDIAN_SECONDS,
    CONSENSUS_WINDOW_SECONDS,
    IN_SYNC_SECONDS,
    ClockState,
    clock_reading,
    mesh_median_offset,
)

HostClock = Literal["ok", "disagrees", "unverified"]


class ClockReportNode(BaseModel):
    public_key: str
    name: str | None
    type: int
    # None for a tracked repeater with no advert in the window.
    offset_seconds: int | None = None
    last_advert: int | None = None
    state: ClockState | None = None
    clock_never_set: bool = False
    tracked: bool = False
    auto_sync: bool = False


class ClockReportResponse(BaseModel):
    start_ts: int
    in_sync_seconds: int
    # Whether most nodes heard in the last day, and known for longer than that,
    # agree with the server's clock.
    host_clock: HostClock
    nodes: list[ClockReportNode]


async def _host_clock() -> HostClock:
    now = int(time.time())
    readings = await AdvertEventRepository.latest_clock_readings_since(
        now - CONSENSUS_WINDOW_SECONDS, known_before=now - CONSENSUS_KNOWN_SECONDS
    )
    median_offset = mesh_median_offset(readings, exclude="")
    if median_offset is None:
        return "unverified"
    return "disagrees" if abs(median_offset) > CONSENSUS_MAX_MEDIAN_SECONDS else "ok"


async def build_clock_report(start_ts: int) -> ClockReportResponse:
    """One row per node with a reading since ``start_ts``, plus every tracked repeater."""
    readings = {
        key: (sender, seen)
        for key, sender, seen in await AdvertEventRepository.latest_clock_readings_since(start_ts)
    }
    settings = await AppSettingsRepository.get()
    tracked = set(settings.tracked_telemetry_repeaters)
    auto_sync = set(settings.clock_sync_repeaters)
    keys = list(readings) + [k for k in settings.tracked_telemetry_repeaters if k not in readings]
    labels = await ContactRepository.get_names_and_types(keys)

    nodes = []
    for key in keys:
        name, contact_type = labels.get(key, (None, 0))
        node = ClockReportNode(
            public_key=key,
            name=name,
            type=contact_type,
            tracked=key in tracked,
            auto_sync=key in auto_sync,
        )
        if key in readings:
            sender, seen = readings[key]
            reading = clock_reading(sender, seen)
            node.offset_seconds = reading.offset_seconds
            node.last_advert = seen
            node.state = reading.state
            node.clock_never_set = has_default_clock(sender, seen)
        nodes.append(node)

    return ClockReportResponse(
        start_ts=start_ts,
        in_sync_seconds=IN_SYNC_SECONDS,
        host_clock=await _host_clock(),
        nodes=nodes,
    )
