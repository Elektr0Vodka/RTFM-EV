"""find_nodes, get_node, get_node_telemetry and list_quiet_repeaters."""

from unittest.mock import patch

import pytest
from mcp.server.mcpserver.exceptions import ToolError

from app.mcp_server import tools
from app.repository import (
    ContactAdvertPathRepository,
    ContactRepository,
    RepeaterTelemetryRepository,
)
from app.repository.contact_telemetry import ContactTelemetryRepository

NOW = 1_800_000_000
A, B, C = "aa" * 32, "bb" * 32, "cc" * 32


@pytest.fixture(autouse=True)
def _now():
    with patch("app.mcp_server.tools.time.time", return_value=NOW):
        yield


async def _node(key, name="Node", kind=2, heard=NOW - 60, **extra):
    await ContactRepository.upsert(
        {"public_key": key, "name": name, "type": kind, "last_seen": heard, **extra}
    )


async def test_find_by_name_prefix_and_kind(test_db):
    await _node(A, "Tower West", heard=NOW - 100)
    await _node(B, "Tower 100%", kind=1)
    await ContactRepository.set_annotations(B, {"nickname": "My boss"})
    names = [n.name for n in (await tools.find_nodes("tower", None, 25)).nodes]
    assert names == ["Tower 100%", "Tower West"]
    assert (await tools.find_nodes("my boss", None, 25)).total == 0  # a private note
    assert [n.public_key for n in (await tools.find_nodes("AAAA", None, 25)).nodes] == [A]
    assert [n.kind for n in (await tools.find_nodes(None, "client", 25)).nodes] == ["client"]
    assert (await tools.find_nodes("0%", None, 25)).total == 1
    limited = await tools.find_nodes(None, None, 1)
    assert len(limited.nodes) == 1 and limited.total == 2


async def test_names_ignore_case_beyond_ascii(test_db):
    await _node(A, "M\u00dcNCHEN")
    assert (await tools.find_nodes("m\u00fcnchen", None, 25)).total == 1
    assert (await tools.get_node("m\u00fcnchen")).public_key == A


async def test_ambiguous_name_lists_candidates(test_db):
    await _node(A, "Same")
    await _node(B, "same")
    with pytest.raises(ToolError) as excinfo:
        await tools.get_node("SAME")
    assert A[:12] in str(excinfo.value) and B[:12] in str(excinfo.value)
    assert (await tools.get_node(A[:12])).public_key == A


async def test_emoji_name_and_unknown_node(test_db):
    await _node(A, "\U0001f468\u200d\U0001f469 Hut")
    assert (await tools.get_node("\U0001f468\u200d\U0001f469 Hut")).public_key == A
    for ref in ("nobody", "ffffffffff", "", "%"):
        with pytest.raises(ToolError, match="Unknown node"):
            await tools.get_node(ref)


async def test_detail_has_no_private_fields(test_db):
    await _node(A, "West", lat=52.1, lon=5.1, direct_path="1122", direct_path_len=2)
    await ContactRepository.set_annotations(A, {"notes": "key under the mat", "owner_key": C})
    await ContactAdvertPathRepository.record_observation(A, "aabb", NOW - 5, hop_count=2)
    await RepeaterTelemetryRepository.record(
        public_key=A, timestamp=NOW - 9, data={"battery_volts": 4.1}
    )
    node = await tools.get_node("West")
    dumped = node.model_dump_json()
    assert "mat" not in dumped and C not in dumped
    assert "notes" not in dumped and "dm_" not in dumped and "message" not in dumped
    assert node.battery is not None and node.battery.volts == 4.1
    assert node.recent_paths == ["aa > bb"]
    assert (node.latitude, node.longitude) == (52.1, 5.1)


async def test_zero_position_is_no_position(test_db):
    await _node(A, lat=0.0, lon=0.0)
    assert (await tools.get_node(A)).latitude is None


async def test_telemetry_is_thinned_but_keeps_the_extremes(test_db):
    await _node(A)
    start = NOW - 48 * 3600 + 60
    for i in range(1000):
        volts = {301: 3.0, 702: 4.4}.get(i, 3.7)
        await RepeaterTelemetryRepository.record(
            public_key=A, timestamp=start + i * 60, data={"battery_volts": volts, "tx_queue": 0}
        )
    view = await tools.get_node_telemetry(A, 48)
    volts = [p.values["battery_volts"] for p in view.points]
    assert view.stored_points == 1000 and len(view.points) <= 200
    assert min(volts) == 3.0 and max(volts) == 4.4
    assert view.points[0].at == tools.iso(start)
    assert view.points[-1].at == tools.iso(start + 999 * 60)


async def test_position_readings_stay_out(test_db):
    await _node(A, kind=4)
    sensors = [
        {"channel": 1, "type_name": "voltage", "value": 3.9},
        {"channel": 2, "type_name": "gps", "value": {"latitude": 52.0, "longitude": 5.0}},
    ]
    await ContactTelemetryRepository.record(
        public_key=A, timestamp=NOW - 5, data={"lpp_sensors": sensors}
    )
    view = await tools.get_node_telemetry(A, 1)
    assert [p.values for p in view.points] == [{"voltage_1": 3.9, "battery_volts": 3.9}]


async def test_quiet_repeaters(test_db):
    hour = 3600
    await _node(A, "quiet", heard=NOW - 25 * hour)
    with pytest.raises(ToolError, match="seen_within_days"):
        await tools.list_quiet_repeaters(800, 30)
    await _node(B, "awake", heard=NOW - 23 * hour)
    await _node(C, "gone", heard=NOW - 31 * 24 * hour)
    await _node("dd" * 32, "client", kind=1, heard=NOW - 25 * hour)
    await _node("ee" * 32, "room", kind=3, heard=NOW - 25 * hour)
    quiet = await tools.list_quiet_repeaters(24, 30)
    assert [n.name for n in quiet.nodes] == ["quiet"] and quiet.total == 1
