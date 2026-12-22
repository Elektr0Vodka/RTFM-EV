"""get_mesh_health and list_alerts."""

from unittest.mock import AsyncMock, patch

from app.mcp_server import tools
from app.models import NodeWatchEvent, RouteWatchEvent
from app.services import mesh_health

NOW = 1_800_000_000


def _row(i: int) -> dict:
    return {
        "public_key": f"{i:064x}",
        "direct_count": 100 if i == 0 else 0,
        "flood_count": i,
        "first_seen": NOW - 100,
        "last_event": NOW - 1,
        "hop_width": 1,
        "min_path_len": 0,
    }


async def test_twenty_noisiest_by_flood_adverts(test_db):
    rows = [_row(i) for i in range(30)]
    with patch.object(
        mesh_health.AdvertEventRepository, "mesh_health_rows", AsyncMock(return_value=rows)
    ):
        view = await tools.get_mesh_health(24)
    assert view.total_contacts == 30
    assert [n.flood_adverts for n in view.most_flood_adverts] == list(range(29, 9, -1))
    assert view.most_flood_adverts[0].level == "HIGH"
    assert view.high_alert_count == 21 and view.medium_alert_count == 6


async def test_alerts_from_both_watches_newest_first():
    nodes = [
        NodeWatchEvent(
            id=1, public_key="aa" * 32, name="West", kind="silent", notified=True, fired_at=NOW - 10
        )
    ]
    routes = [
        RouteWatchEvent(
            id=i,
            route_id=1,
            name="R",
            state="unhealthy",
            notified=True,
            fired_at=at,
            cleared_at=NOW,
        )
        for i, at in ((1, NOW - 5), (2, NOW - 20))
    ]
    with (
        patch.object(tools.NodeWatchRepository, "list_events", AsyncMock(return_value=nodes)),
        patch.object(tools.RouteWatchRepository, "list_events", AsyncMock(return_value=routes)),
    ):
        alerts = (await tools.list_alerts(50)).alerts
        assert len((await tools.list_alerts(2)).alerts) == 2
    assert [a.kind for a in alerts] == ["route_unhealthy", "node_silent", "route_unhealthy"]
    assert alerts[1].cleared_at is None and alerts[0].cleared_at is not None


async def test_empty_database(test_db):
    assert (await tools.list_alerts(5)).alerts == []
    assert (await tools.get_mesh_health(1)).total_contacts == 0
