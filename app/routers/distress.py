"""Distress alerts: list received distress calls, acknowledge them, set the detectors.

Receive only. Acknowledging is local: nothing is sent over RF.
"""

import logging

from fastapi import APIRouter, HTTPException, Query

from app.models import DistressEvent, DistressSettingsModel
from app.repository.distress import DistressRepository
from app.services.distress import distress_service
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/distress", tags=["distress"])


@router.get("", response_model=list[DistressEvent])
async def list_distress(
    open: bool = Query(default=False, description="Only alarms nobody acknowledged yet"),
    limit: int = Query(default=200, ge=1, le=1000),
) -> list[DistressEvent]:
    """Stored distress alerts, newest first."""
    return await DistressRepository.list_events(open_only=open, limit=limit)


@router.post("/ack", response_model=dict)
async def acknowledge_all() -> dict:
    """Acknowledge every open alert."""
    ids = await DistressRepository.acknowledge(None)
    if ids:
        # The user looked: alarms that were being held sound again from here.
        distress_service.throttle.acknowledged()
        broadcast_event("distress_ack", {"ids": ids}, realtime=False)
    return {"acknowledged": ids}


@router.post("/{event_id}/ack", response_model=dict)
async def acknowledge(event_id: int) -> dict:
    """Acknowledge one alert. 404 for an unknown id; an acknowledged one stays as it is."""
    if not await DistressRepository.exists(event_id):
        raise HTTPException(status_code=404, detail="Distress alert not found")
    ids = await DistressRepository.acknowledge(event_id)
    if ids:
        distress_service.throttle.acknowledged()
        broadcast_event("distress_ack", {"ids": ids}, realtime=False)
    return {"acknowledged": ids}


@router.get("/settings", response_model=DistressSettingsModel)
async def get_distress_settings() -> DistressSettingsModel:
    return await DistressRepository.get_settings()


@router.put("/settings", response_model=DistressSettingsModel)
async def put_distress_settings(settings: DistressSettingsModel) -> DistressSettingsModel:
    """Store the detector switches. An empty keyword falls back to "SOS"."""
    keyword = settings.keyword_text.strip() or "SOS"
    stored = await DistressRepository.put_settings(
        settings.model_copy(update={"keyword_text": keyword})
    )
    distress_service.set_settings(stored)
    logger.info("Distress alert settings updated: %s", stored.model_dump())
    return stored
