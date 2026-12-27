"""LAN observers: nodes on the user's own network whose MQTT reports are shown here.

Local only: RTFM-EV subscribes to the user's own broker and never writes to it, and
what an observer reported never leaves the app again (``app/lan_observer/``).
Observers answer to their full public key, 64 lowercase hex characters.
"""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import JSONResponse

from app.lan_observer.models import (
    LanAdverts,
    LanFilterRate,
    LanLinkHistory,
    LanLinks,
    LanMessages,
    LanNodes,
    LanObserver,
    LanObserverCreate,
    LanObserverOverview,
    LanObserverSettingsUpdate,
    LanObserverUpdate,
    LanPacket,
    LanPacketLookup,
    LanPacketPage,
    LanRelays,
    LanStatusSample,
    LanTraffic,
    PublicKey,
)
from app.lan_observer.service import ObserverRefused, lan_observer_service

router = APIRouter(prefix="/lan-observers", tags=["lan-observers"])

NOT_LISTED = "This observer is not on the list"

# As long as our own radio's ``GET /packets/type-traffic`` allows.
MAX_TRAFFIC_SECONDS = 31 * 86400
HOUR = 3600

Observers = Annotated[list[PublicKey], Query(min_length=1, max_length=50)]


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


@router.get("/observers/{public_key}/filter-history", response_model=list[LanFilterRate])
async def get_lan_filter_history(
    public_key: str,
    hours: int = Query(default=24, ge=1, le=24 * 90),
    after: int | None = Query(
        default=None, ge=0, le=2**40, description="Only from this `bucket` on, to add new points"
    ),
) -> list[LanFilterRate]:
    """What the observer's packet filter dropped per hour, oldest first, in at most a few
    hundred points. Empty while the switch for filter statistics is off."""
    try:
        return await lan_observer_service.filter_rates(public_key, hours, after)
    except KeyError:
        raise HTTPException(status_code=404, detail=NOT_LISTED) from None


@router.get("/packets", response_model=LanPacketPage)
async def get_lan_packets(
    limit: int = Query(default=200, ge=1, le=500),
    before_id: int | None = Query(default=None, description="Cursor: rows older than this one"),
    after_ts: int | None = None,
    before_ts: int | None = None,
    observer: Annotated[Observers | None, Query(description="Only these; repeat it")] = None,
) -> LanPacketPage:
    """Packets reported by the observers, newest first, by the time the report came in."""
    return await lan_observer_service.packets(
        limit=limit,
        before_id=before_id,
        after_ts=after_ts,
        before_ts=before_ts,
        observers=observer,
    )


def _check_window(start_ts: int, end_ts: int) -> None:
    if not 0 < end_ts - start_ts <= MAX_TRAFFIC_SECONDS:
        raise HTTPException(
            status_code=422, detail="end_ts must be after start_ts, by 31 days at most"
        )


@router.get("/traffic", response_model=LanTraffic)
async def get_lan_traffic(
    observer: Observers,
    start_ts: Annotated[int, Query(ge=0)],
    end_ts: int,
    bucket_seconds: Annotated[int, Query(ge=HOUR, le=MAX_TRAFFIC_SECONDS, multiple_of=HOUR)] = HOUR,
    extra: Annotated[
        bool, Query(description="Only packets our own radio does not have, for a merged view")
    ] = False,
) -> LanTraffic:
    """Packets these observers heard, by kind, route and path hash size, per hour.

    The kinds are those of ``GET /packets/type-traffic``; the two are only ever put
    together in the browser. Counted while viewpoints are on.
    """
    _check_window(start_ts, end_ts)
    return await lan_observer_service.traffic(
        observer, start_ts=start_ts, end_ts=end_ts, bucket_seconds=bucket_seconds, extra=extra
    )


Since = Annotated[int, Query(ge=0, description="Only what was heard at or after this time")]


@router.get("/nodes", response_model=LanNodes)
async def get_lan_nodes(observer: Observers, since: Since = 0) -> LanNodes:
    """Nodes these observers heard an advert of, one row per observer, last heard first.

    Read while viewpoints are on. Which of them our own radio knows is not said here;
    the browser puts the two next to each other.
    """
    return await lan_observer_service.nodes(observer, since=since)


@router.get("/links", response_model=LanLinks)
async def get_lan_links(
    observer: Observers,
    since: Since = 0,
    node: Annotated[
        str | None, Query(pattern=r"^[0-9a-f]{64}$", description="Only links that can end in it")
    ] = None,
) -> LanLinks:
    """Links in the paths these observers reported, and their neighbour reports.

    An end is a whole key or the first bytes of one, which more than one node can have.
    """
    return await lan_observer_service.links(observer, since=since, node=node)


@router.get("/messages", response_model=LanMessages)
async def get_lan_messages(
    observer: Observers,
    channel: Annotated[str | None, Query(pattern=r"^[0-9a-fA-F]{32}$")] = None,
    q: Annotated[str | None, Query(min_length=2, max_length=100)] = None,
    extra: Annotated[
        bool, Query(description="Only messages our own radio does not have, for a merged view")
    ] = False,
    before_ts: Annotated[int | None, Query(ge=0, description="Cursor: received_at")] = None,
    before_hash: Annotated[
        str | None, Query(pattern=r"^[0-9a-f]{64}$", description="Cursor: hash")
    ] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 100,
) -> LanMessages:
    """Messages in the user's own channels that these observers heard, newest first.

    ``q`` looks for these words in the text and the name. Read while viewpoints are on.
    """
    if (before_ts is None) != (before_hash is None):
        raise HTTPException(status_code=422, detail="Give before_ts and before_hash together")
    before = None
    if before_ts is not None and before_hash is not None:
        before = (before_ts, bytes.fromhex(before_hash))
    return await lan_observer_service.messages(
        observer, extra=extra, channel=channel, query=q, before=before, limit=limit
    )


WholeKey = Annotated[str, Query(pattern=r"^[0-9a-f]{64}$")]


@router.get("/link", response_model=LanLinkHistory)
async def get_lan_link(
    observer: Observers, a: WholeKey, b: WholeKey, since: Since = 0
) -> LanLinkHistory:
    """One link in what these observers reported: totals, and the packets that used it.

    The ends of a report are as the path had them; the first bytes of a key can be of
    another node too.
    """
    if a == b:
        raise HTTPException(status_code=422, detail="a and b must be two nodes")
    return await lan_observer_service.link_history(observer, a, b, since=since)


@router.get("/adverts", response_model=LanAdverts)
async def get_lan_adverts(
    observer: Observers,
    start_ts: Annotated[int, Query(ge=0)],
    end_ts: int,
    extra: Annotated[
        bool, Query(description="Only adverts our own radio does not have, for a merged view")
    ] = False,
) -> LanAdverts:
    """How many adverts of each node these observers heard, from the stored packets."""
    _check_window(start_ts, end_ts)
    return await lan_observer_service.adverts(
        observer, start_ts=start_ts, end_ts=end_ts, extra=extra
    )


@router.get("/relays", response_model=LanRelays)
async def get_lan_relays(
    observer: Observers, start_ts: Annotated[int, Query(ge=0)], end_ts: int
) -> LanRelays:
    """Which relay delivered the flood packets to each observer, from the stored packets."""
    _check_window(start_ts, end_ts)
    return await lan_observer_service.relays(observer, start_ts=start_ts, end_ts=end_ts)


@router.post("/lookup", response_model=list[LanPacket])
async def lookup_lan_packet(request: LanPacketLookup) -> list[LanPacket]:
    """Which observers reported the packet in this frame, whatever path it took."""
    return await lan_observer_service.reports_of(bytes.fromhex(request.data))
