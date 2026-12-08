"""Dashboards: user-built pages of cards, stored per install.

Each dashboard is one JSON document (cards with their grid position and opaque
config). The server checks the envelope (format, version, grid bounds, sizes,
card count) and keeps each card's config as is, so card types this version does
not know pass through. The built-in My Node dashboard (``my-node``) cannot be
deleted or renamed; a reset clears its document back to the frontend default.
Local only: nothing is sent over RF.
"""

from fastapi import APIRouter, HTTPException

from app.models import (
    DASHBOARD_MAX,
    Dashboard,
    DashboardCreate,
    DashboardDoc,
    DashboardOrder,
    DashboardSummary,
    DashboardUpdate,
)
from app.repository.dashboards import DashboardRepository

router = APIRouter(prefix="/dashboards", tags=["dashboards"])


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Dashboard not found")


@router.get("", response_model=list[DashboardSummary])
async def list_dashboards() -> list[DashboardSummary]:
    """Every dashboard in sidebar order, without documents."""
    return await DashboardRepository.list()


@router.post("", response_model=Dashboard)
async def create_dashboard(body: DashboardCreate) -> Dashboard:
    """Create a dashboard, empty or from an imported document. 409 at the limit."""
    if await DashboardRepository.count() >= DASHBOARD_MAX:
        raise HTTPException(
            status_code=409, detail=f"At most {DASHBOARD_MAX} dashboards per install"
        )
    return await DashboardRepository.create(body.name, body.doc or DashboardDoc.empty())


# Declared before ``PUT /{dashboard_id}`` so ``order`` is not read as an id.
@router.put("/order", response_model=list[DashboardSummary])
async def order_dashboards(body: DashboardOrder) -> list[DashboardSummary]:
    """Set the sidebar order. ``ids`` must hold every dashboard id exactly once (else 422)."""
    existing = {summary.id for summary in await DashboardRepository.list()}
    if len(body.ids) != len(set(body.ids)) or set(body.ids) != existing:
        raise HTTPException(status_code=422, detail="ids must list every dashboard exactly once")
    return await DashboardRepository.set_order(body.ids)


@router.get("/{dashboard_id}", response_model=Dashboard)
async def get_dashboard(dashboard_id: str) -> Dashboard:
    """One dashboard with its document (null: the frontend default layout)."""
    dashboard = await DashboardRepository.get(dashboard_id)
    if dashboard is None:
        raise _not_found()
    return dashboard


@router.put("/{dashboard_id}", response_model=Dashboard)
async def update_dashboard(dashboard_id: str, body: DashboardUpdate) -> Dashboard:
    """Replace name and document (422 on a bad one, the stored one stays).

    The built-in dashboard keeps its name.
    """
    dashboard = await DashboardRepository.update(dashboard_id, body.name, body.doc)
    if dashboard is None:
        raise _not_found()
    return dashboard


@router.delete("/{dashboard_id}")
async def delete_dashboard(dashboard_id: str) -> dict[str, bool]:
    """Delete a user dashboard. 409 for the built-in one."""
    dashboard = await DashboardRepository.get(dashboard_id)
    if dashboard is None:
        raise _not_found()
    if dashboard.builtin is not None:
        raise HTTPException(status_code=409, detail="The built-in dashboard cannot be deleted")
    if not await DashboardRepository.delete(dashboard_id):
        raise _not_found()
    return {"deleted": True}


@router.post("/{dashboard_id}/reset", response_model=Dashboard)
async def reset_dashboard(dashboard_id: str) -> Dashboard:
    """Clear the built-in dashboard's document back to the default layout. 409 otherwise."""
    dashboard = await DashboardRepository.get(dashboard_id)
    if dashboard is None:
        raise _not_found()
    if dashboard.builtin is None:
        raise HTTPException(status_code=409, detail="Only the built-in dashboard can be reset")
    reset = await DashboardRepository.reset(dashboard_id)
    if reset is None:
        raise _not_found()
    return reset
