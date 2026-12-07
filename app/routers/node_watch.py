"""Node watch: watch a node, set its rules, list alerts, the push switch.

Passive: watching a node and checking it never transmits. Everything here
reads and writes local data only.
"""

import logging
import re

from fastapi import APIRouter, HTTPException, Query

from app.models import NodeWatch, NodeWatchEvent, NodeWatchRules, NodeWatchSettingsModel
from app.node_watch import default_silent_hours
from app.repository.contacts import ContactRepository
from app.repository.node_watch import NodeWatchRepository
from app.services.node_watch import node_watch_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/node-watch", tags=["node-watch"])

_HEX_KEY = re.compile(r"[0-9a-f]{64}")


def _key(public_key: str) -> str:
    key = public_key.strip().lower()
    if not _HEX_KEY.fullmatch(key):
        raise HTTPException(status_code=422, detail="public_key must be 64-char hex")
    return key


@router.get("", response_model=list[NodeWatch])
async def list_watches() -> list[NodeWatch]:
    """Watched nodes with what they measure now and their open alerts."""
    return await node_watch_service.list_watches()


@router.get("/events", response_model=list[NodeWatchEvent])
async def list_events(
    public_key: str | None = Query(default=None, description="Only this node"),
    limit: int = Query(default=200, ge=1, le=1000),
) -> list[NodeWatchEvent]:
    """Raised conditions, newest first (open and cleared)."""
    key = _key(public_key) if public_key else None
    return await NodeWatchRepository.list_events(public_key=key, limit=limit)


@router.get("/settings", response_model=NodeWatchSettingsModel)
async def get_settings() -> NodeWatchSettingsModel:
    return await NodeWatchRepository.get_settings()


@router.put("/settings", response_model=NodeWatchSettingsModel)
async def put_settings(settings: NodeWatchSettingsModel) -> NodeWatchSettingsModel:
    stored = await NodeWatchRepository.put_settings(settings)
    logger.info("Node watch settings updated: %s", stored.model_dump())
    return stored


@router.get("/{public_key}", response_model=NodeWatch | None)
async def get_watch(public_key: str) -> NodeWatch | None:
    """One node's watch, or null when it is not watched."""
    watches = await node_watch_service.list_watches(_key(public_key))
    return watches[0] if watches else None


@router.put("/{public_key}", response_model=NodeWatch)
async def put_watch(public_key: str, rules: NodeWatchRules | None = None) -> NodeWatch:
    """Watch a node, or replace its rules. No body: the defaults for its type."""
    key = _key(public_key)
    contact = await ContactRepository.get_by_key(key)
    if contact is None:
        raise HTTPException(status_code=404, detail="Contact not found")
    rules = rules or NodeWatchRules()
    if rules.silent_hours is None:
        rules = rules.model_copy(update={"silent_hours": default_silent_hours(contact.type)})
    await NodeWatchRepository.upsert(key, rules)
    watches = await node_watch_service.list_watches(key)
    return watches[0]


@router.delete("/{public_key}", response_model=dict)
async def delete_watch(public_key: str) -> dict:
    """Stop watching a node. Its alerts stay in the history."""
    removed = await NodeWatchRepository.delete(_key(public_key))
    if not removed:
        raise HTTPException(status_code=404, detail="Node is not watched")
    return {"deleted": True}
