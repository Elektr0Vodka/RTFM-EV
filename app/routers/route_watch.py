"""Route watch: define routes, preview them on stored data, alerts, the push switch.

Passive: defining, previewing and checking a route never transmit. Everything
here reads and writes local data only.
"""

import logging

from fastapi import APIRouter, HTTPException, Query

from app.models import (
    RouteWatch,
    RouteWatchEvent,
    RouteWatchInput,
    RouteWatchPreview,
    RouteWatchSettingsModel,
)
from app.repository.route_watch import RouteWatchRepository
from app.route_watch import normalize_node
from app.services.route_watch import default_name, resolve_nodes, route_watch_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/route-watch", tags=["route-watch"])


def _validated(route: RouteWatchInput) -> RouteWatchInput:
    """Normalised nodes and consistent knobs, or 422."""
    nodes: list[str] = []
    for raw in route.nodes:
        node = normalize_node(raw)
        if node is None:
            raise HTTPException(
                status_code=422, detail=f"Node {raw!r} is not hex of whole bytes (1 to 32 bytes)"
            )
        if len(node) < route.match_width * 2:
            raise HTTPException(
                status_code=422,
                detail=f"Node {node} is shorter than the match width ({route.match_width} bytes)",
            )
        nodes.append(node)
    for a, b in zip(nodes, nodes[1:], strict=False):
        if a.startswith(b) or b.startswith(a):
            raise HTTPException(status_code=422, detail="The same node twice in a row")
    if route.max_hop_span < len(nodes) - 1:
        raise HTTPException(
            status_code=422,
            detail=f"Max hop span must be at least {len(nodes) - 1} for {len(nodes)} nodes",
        )
    if route.max_path_length is not None and route.max_path_length < len(nodes):
        raise HTTPException(
            status_code=422, detail=f"Max path length must be at least {len(nodes)}"
        )
    if route.clear_threshold < route.threshold:
        raise HTTPException(
            status_code=422, detail="The clear threshold must be at least the threshold"
        )
    return route.model_copy(update={"nodes": nodes, "name": route.name.strip()})


async def _with_name(route: RouteWatchInput) -> RouteWatchInput:
    if route.name:
        return route
    relays = await RouteWatchRepository.relay_contacts()
    full = [n for n in route.nodes if len(n) == 64]
    names = await RouteWatchRepository.contact_names(full)
    return route.model_copy(
        update={"name": default_name(resolve_nodes(route.nodes, relays, names))}
    )


async def _one(route_id: int) -> RouteWatch:
    routes = await route_watch_service.list_routes(route_id)
    if not routes:
        raise HTTPException(status_code=404, detail="Route not found")
    return routes[0]


@router.get("", response_model=list[RouteWatch])
async def list_routes() -> list[RouteWatch]:
    """Watched routes with what they measure now, their open alert and day strip."""
    return await route_watch_service.list_routes()


@router.post("", response_model=RouteWatch)
async def create_route(route: RouteWatchInput) -> RouteWatch:
    """Watch a route. An empty name is built from the node names."""
    route = await _with_name(_validated(route))
    route_id = await RouteWatchRepository.create(route)
    logger.info("Route watch: added route %d %s", route_id, route.name)
    return await _one(route_id)


@router.post("/preview", response_model=RouteWatchPreview)
async def preview_route(route: RouteWatchInput) -> RouteWatchPreview:
    """Dry run on the stored receptions; nothing is saved and nothing is sent."""
    return await route_watch_service.preview(_validated(route))


@router.get("/events", response_model=list[RouteWatchEvent])
async def list_events(
    route_id: int | None = Query(default=None, description="Only this route"),
    limit: int = Query(default=50, ge=1, le=500),
) -> list[RouteWatchEvent]:
    """Alerts, newest first (open and cleared)."""
    return await RouteWatchRepository.list_events(route_id=route_id, limit=limit)


@router.get("/settings", response_model=RouteWatchSettingsModel)
async def get_settings() -> RouteWatchSettingsModel:
    return await RouteWatchRepository.get_settings()


@router.put("/settings", response_model=RouteWatchSettingsModel)
async def put_settings(settings: RouteWatchSettingsModel) -> RouteWatchSettingsModel:
    stored = await RouteWatchRepository.put_settings(settings)
    logger.info("Route watch settings updated: %s", stored.model_dump())
    return stored


@router.get("/{route_id}", response_model=RouteWatch)
async def get_route(route_id: int) -> RouteWatch:
    return await _one(route_id)


@router.put("/{route_id}", response_model=RouteWatch)
async def update_route(route_id: int, route: RouteWatchInput) -> RouteWatch:
    """Replace a route. Changing its nodes or knobs starts its judgement and day strip over."""
    existing = await RouteWatchRepository.get(route_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Route not found")
    route = await _with_name(_validated(route))
    before = existing.as_input().model_dump(exclude={"name", "enabled"})
    after = route.model_dump(exclude={"name", "enabled"})
    await RouteWatchRepository.update(route_id, route, reset_judgement=before != after)
    return await _one(route_id)


@router.delete("/{route_id}", response_model=dict)
async def delete_route(route_id: int) -> dict:
    """Stop watching a route; its day strip and alerts go with it."""
    if not await RouteWatchRepository.delete(route_id):
        raise HTTPException(status_code=404, detail="Route not found")
    return {"deleted": True}
