import time
from typing import Annotated

from fastapi import APIRouter, Query

from app.models import TrackerSource, TrackersResponse
from app.repository import AppSettingsRepository
from app.repository.trackers import TrackerRepository
from app.services.trackers import tracker_counts

router = APIRouter(prefix="/trackers", tags=["trackers"])

# Most positions returned per request (newest first).
POSITION_LIMIT = 5000
# Of those, the most that may be fixes without a channel key.
KEYLESS_POSITION_LIMIT = 1000


@router.get("", response_model=TrackersResponse)
async def list_trackers(
    since: int | None = Query(default=None, description="Only fixes received after this Unix time"),
    until: int | None = Query(
        default=None, description="Only fixes received at or before this Unix time"
    ),
    latest_per_identity: bool = Query(
        default=True, description="Keep only the newest fix per tracker; off for trails"
    ),
    source: Annotated[
        TrackerSource | None, Query(description="atak, sar_fast_gps or meshcoreng")
    ] = None,
    identity: str | None = Query(
        default=None,
        description="Only this tracker (callsign, SAR key prefix or MeshCoreNG node id, any case)",
    ),
) -> TrackersResponse:
    """ATAK users (TAK-MESHCORE), SAR fast-GPS and MeshCoreNG fixes, plus ATAK map objects.

    For the local map only; never forwarded to fanout, MQTT or exports.
    Objects past their CoT stale time are left out.
    """
    # Keyless reports show only while their switch is on, also the ones stored earlier.
    show_keyless = (await AppSettingsRepository.get()).keyless_tracker_reports
    # Fixes without a key have a share of their own, so however many there are
    # they do not shorten the trails of the trackers on a channel.
    keyless_room = min(KEYLESS_POSITION_LIMIT, POSITION_LIMIT) if show_keyless else 0
    keyed_room = POSITION_LIMIT - keyless_room
    keyed = await TrackerRepository.positions(
        since, until, latest_per_identity, source, keyed_room + 1, identity=identity, keyless=False
    )
    keyless: list = []
    if keyless_room:
        keyless = await TrackerRepository.positions(
            since,
            until,
            latest_per_identity,
            source,
            keyless_room + 1,
            identity=identity,
            keyless=True,
        )
    positions = sorted(
        [*keyed[:keyed_room], *keyless[:keyless_room]],
        key=lambda p: (p.received_at, p.id or 0),
        reverse=True,
    )
    objects = await TrackerRepository.objects(since, until, False, int(time.time()))
    return TrackersResponse(
        positions=positions,
        objects=objects,
        truncated=len(keyed) > keyed_room or len(keyless) > keyless_room,
        counts=tracker_counts(),
    )
