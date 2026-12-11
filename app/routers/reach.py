"""Reach forecast calibration data (the map tool's "How good is this forecast
here" panel). Read-only: the measured direct links of one node, from data the
app already stores. Nothing here transmits or writes."""

import re
import time

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from app.repository.reach_calibration import ReachCalibrationRepository

router = APIRouter(prefix="/reach", tags=["reach"])

_KEY = re.compile(r"^[0-9a-f]{64}$")
DEFAULT_DAYS = 30
MAX_DAYS = 365


class MeasuredLink(BaseModel):
    peer: str = Field(description="The other end: a full key, or a key prefix when unresolved")
    peer_is_prefix: bool = False
    source: str | None = Field(
        default=None,
        description="Where rssi/snr come from: 'edges' (link_edge_events) or 'traffic' "
        "(link_signal 0-hop adverts); null when only a neighbour report exists",
    )
    rssi_samples: int = 0
    rssi_mean: float | None = Field(default=None, description="Mean RSSI in dBm")
    snr_samples: int = 0
    snr_mean: float | None = Field(default=None, description="Mean SNR in dB")
    neighbour_snr_samples: int = Field(
        default=0, description="SNR reports from a repeater's neighbour list (either end)"
    )
    neighbour_snr_mean: float | None = None
    last_seen: int = Field(default=0, description="Newest sample (unix seconds)")


class MeasuredLinks(BaseModel):
    node: str
    days: int = Field(description="The window: measurements of the last this many days")
    since: int = Field(description="Start of the window (unix seconds)")
    links: list[MeasuredLink]


@router.get("/measured-links", response_model=MeasuredLinks)
async def get_measured_links(
    node: str = Query(..., description="Full public key (64 hex) of the forecast site's node"),
    days: int = Query(
        DEFAULT_DAYS,
        ge=1,
        le=MAX_DAYS,
        description="Only measurements of the last this many days (bounds the read)",
    ),
) -> MeasuredLinks:
    key = node.strip().lower()
    if not _KEY.match(key):
        raise HTTPException(status_code=422, detail="node must be a 64 hex public key")
    since = int(time.time()) - days * 86400
    rows = await ReachCalibrationRepository.measured_links(key, since)
    return MeasuredLinks(node=key, days=days, since=since, links=[MeasuredLink(**r) for r in rows])
