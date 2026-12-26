"""The clock report: every node's offset, for the Mesh Health Clocks tab."""

import pytest

from app.repository import AdvertEventRepository, AppSettingsRepository, ContactRepository
from app.routers.packets import get_clock_report

TRACKED = "aa" * 32
QUIET = "bb" * 32
OTHER = "cc" * 32
UNKNOWN = "dd" * 32
NOW = 1_800_000_000


async def _add_contact(key: str, name: str, contact_type: int = 2) -> None:
    await ContactRepository.upsert(
        {
            "public_key": key,
            "name": name,
            "type": contact_type,
            "flags": 0,
            "direct_path": None,
            "direct_path_len": -1,
            "direct_path_hash_mode": -1,
            "last_advert": None,
            "lat": None,
            "lon": None,
            "last_seen": None,
            "on_radio": False,
            "last_contacted": None,
            "first_seen": None,
        }
    )


async def _advert(tx: int, key: str, seen: int, offset: int) -> None:
    await AdvertEventRepository.record(tx, key, seen, 0, "", sender_timestamp=seen + offset)


async def _known_node(tx: int, key: str, offset: int, *, known_for: int = 30 * 86400) -> None:
    """A node first heard ``known_for`` seconds ago, with one advert a moment ago."""
    await ContactRepository.upsert(
        {"public_key": key, "name": f"Node {tx}", "type": 2, "first_seen": NOW - known_for}
    )
    await _advert(tx, key, NOW - 100, offset)


def _by_key(report):
    return {node.public_key: node for node in report.nodes}


@pytest.mark.asyncio
async def test_one_row_per_node_from_its_newest_advert(test_db):
    await _add_contact(OTHER, "Other", contact_type=1)
    await _advert(1, OTHER, NOW - 500, -4000)
    await _advert(2, OTHER, NOW - 100, -300)

    report = await get_clock_report(start_ts=NOW - 1000)

    (node,) = report.nodes
    assert (node.public_key, node.name, node.type) == (OTHER, "Other", 1)
    assert (node.offset_seconds, node.last_advert, node.state) == (-300, NOW - 100, "behind")
    assert (node.tracked, node.auto_sync, node.clock_never_set) == (False, False, False)


@pytest.mark.asyncio
async def test_tracked_repeaters_are_listed_with_and_without_a_reading(test_db):
    await _add_contact(TRACKED, "Tracked")
    await _add_contact(QUIET, "Quiet")
    await AppSettingsRepository.update(
        tracked_telemetry_repeaters=[TRACKED, QUIET], clock_sync_repeaters=[TRACKED]
    )
    await _advert(1, TRACKED, NOW - 100, -3)
    await _advert(2, QUIET, NOW - 5000, 900)  # before the window

    nodes = _by_key(await get_clock_report(start_ts=NOW - 1000))

    assert (nodes[TRACKED].state, nodes[TRACKED].tracked, nodes[TRACKED].auto_sync) == (
        "in_sync",
        True,
        True,
    )
    assert nodes[QUIET].tracked is True
    assert nodes[QUIET].auto_sync is False
    assert (nodes[QUIET].offset_seconds, nodes[QUIET].last_advert, nodes[QUIET].state) == (
        None,
        None,
        None,
    )


@pytest.mark.asyncio
async def test_a_node_without_a_contact_row_is_still_reported(test_db):
    await _advert(1, UNKNOWN, NOW - 100, 600)

    (node,) = (await get_clock_report(start_ts=NOW - 1000)).nodes

    assert (node.name, node.type, node.state) == (None, 0, "ahead")


@pytest.mark.asyncio
async def test_a_clock_still_at_the_firmware_default_is_marked(test_db):
    await AdvertEventRepository.record(1, OTHER, NOW, 0, "", sender_timestamp=1715770351 + 3600)

    (node,) = (await get_clock_report(start_ts=NOW - 1000)).nodes

    assert node.clock_never_set is True


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("count", "offset", "host_clock"),
    [(2, -3, "unverified"), (5, -3, "ok"), (5, -86400, "disagrees")],
)
async def test_says_whether_the_mesh_agrees_with_the_server_clock(
    test_db, monkeypatch, count, offset, host_clock
):
    monkeypatch.setattr("app.services.clock_report.time.time", lambda: NOW)
    for i in range(1, count + 1):
        await _known_node(i, f"{i:064x}", offset)

    report = await get_clock_report(start_ts=NOW - 1000)

    assert report.host_clock == host_clock
    assert report.in_sync_seconds == 120


@pytest.mark.asyncio
async def test_nodes_first_heard_today_have_no_say_about_the_server_clock(test_db, monkeypatch):
    monkeypatch.setattr("app.services.clock_report.time.time", lambda: NOW)
    for i in range(1, 6):
        await _known_node(i, f"{i:064x}", -3)
    # Ten times as many nodes that turned up in the last hour, all an hour ahead.
    for i in range(100, 150):
        await _known_node(i, f"{i:064x}", 3600, known_for=1800)
    # And some without a contact row at all.
    for i in range(200, 210):
        await _advert(i, f"{i:064x}", NOW - 100, 3600)

    report = await get_clock_report(start_ts=NOW - 1000)

    assert report.host_clock == "ok"
    # The report itself still lists every one of them.
    assert len(report.nodes) == 65


@pytest.mark.asyncio
async def test_new_nodes_alone_do_not_settle_the_server_clock(test_db, monkeypatch):
    monkeypatch.setattr("app.services.clock_report.time.time", lambda: NOW)
    for i in range(1, 30):
        await _known_node(i, f"{i:064x}", -3, known_for=1800)

    report = await get_clock_report(start_ts=NOW - 1000)

    assert report.host_clock == "unverified"
