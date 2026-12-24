"""LAN observers: nodes on the user's own network whose MQTT reports are shown here.

Local only: RTFM-EV subscribes to the user's own broker and never writes to it, and
what an observer reported never leaves the app again (``app/lan_observer/``).
Observers answer to their full public key, 64 lowercase hex characters.
"""

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse

from app.lan_observer.models import (
    LanObserver,
    LanObserverCreate,
    LanObserverOverview,
    LanObserverSettingsUpdate,
    LanObserverUpdate,
    LanStatusSample,
)
from app.lan_observer.service import ObserverRefused, lan_observer_service

router = APIRouter(prefix="/lan-observers", tags=["lan-observers"])

NOT_LISTED = "This observer is not on the list"


@router.get("", response_model=LanObserverOverview)
async def get_lan_observers() -> LanObserverOverview:
    """Broker settings (without the password), link state, observers and counters."""
    return await lan_observer_service.overview()


@router.put("/settings", response_model=LanObserverOverview)
async def put_lan_observer_settings(update: LanObserverSettingsUpdate) -> LanObserverOverview:
    """Store the broker settings and connect again with them."""
    return await lan_observer_service.save_settings(update)


@router.post("/observers", response_model=LanObserver)
async def add_lan_observer(new: LanObserverCreate) -> LanObserver | JSONResponse:
    """Add a node to the list. The radio RTFM-EV itself uses is refused."""
    try:
        return await lan_observer_service.add_observer(
            new.public_key, name=new.name, color=new.color, enabled=new.enabled
        )
    except ObserverRefused as refused:
        return JSONResponse(
            status_code=409 if refused.code == "already_listed" else 400,
            content={"detail": str(refused), "code": refused.code, "params": {}},
        )


@router.patch("/observers/{public_key}", response_model=LanObserver)
async def update_lan_observer(public_key: str, update: LanObserverUpdate) -> LanObserver:
    """Change the name, colour or on/off switch of an observer."""
    try:
        return await lan_observer_service.update_observer(
            public_key, **update.model_dump(exclude_unset=True)
        )
    except KeyError:
        raise HTTPException(status_code=404, detail=NOT_LISTED) from None


@router.delete("/observers/{public_key}")
async def delete_lan_observer(public_key: str) -> dict[str, str]:
    """Take an observer off the list and delete everything stored from it."""
    try:
        await lan_observer_service.delete_observer(public_key)
    except KeyError:
        raise HTTPException(status_code=404, detail=NOT_LISTED) from None
    return {"status": "ok"}


@router.get("/observers/{public_key}/history", response_model=list[LanStatusSample])
async def get_lan_observer_history(
    public_key: str, hours: int = Query(default=24, ge=1, le=24 * 90)
) -> list[LanStatusSample]:
    """Battery, noise floor and airtime from the status messages, oldest first."""
    try:
        return await lan_observer_service.history(public_key, hours)
    except KeyError:
        raise HTTPException(status_code=404, detail=NOT_LISTED) from None
