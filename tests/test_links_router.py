"""Tests for the /api/links/{a}/{b} endpoints."""

import pytest

from app.models import ContactUpsert
from app.repository import ContactRepository
from app.services.traffic_links import KnownNode

A = "aa" + "0" * 62
B = "bb" + "0" * 62


async def _edge(
    dbi, pid, ts, ptype="GROUP_TEXT", width=1, conf="unique", snr=None, rssi=None, a=A, b=B
):
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, "
            "payload_type, route_type, confidence, snr, rssi) "
            "VALUES (?, ?, ?, ?, ?, ?, 'Flood', ?, ?, ?)",
            (pid, ts, a, b, width, ptype, conf, snr, rssi),
        )


@pytest.fixture
async def seeded(test_db):
    await ContactRepository.upsert(ContactUpsert(public_key=A, name="Alpha", lat=52.0, lon=5.0))
    await ContactRepository.upsert(ContactUpsert(public_key=B, name="Bravo", lat=52.1, lon=5.0))
    await _edge(test_db, 1, 3600, conf="nearest", snr=5.0, rssi=-90)
    await _edge(test_db, 2, 3700, ptype="ADVERT", width=2, snr=7.0, rssi=-80)
    await _edge(test_db, 3, 90000)
    return test_db


@pytest.mark.asyncio
async def test_summary_either_order(seeded, client):
    for path in (f"/api/links/{A}/{B}/summary", f"/api/links/{B.upper()}/{A}/summary"):
        s = (await client.get(path)).json()
        assert s["a"]["pubkey"] == A and s["a"]["name"] == "Alpha"
        assert s["b"]["name"] == "Bravo"
        assert s["total_packets"] == 3
        assert (s["first_seen"], s["last_seen"]) == (3600, 90000)
        assert s["by_hop_width"] == {"1": 2, "2": 1}
        assert s["by_confidence"] == {"nearest": 1, "unique": 2}
        assert s["by_payload_type"] == {"ADVERT": 1, "GROUP_TEXT": 2}
        assert s["involves_self"] is False
        assert 11.0 < s["distance_km"] < 11.3


@pytest.mark.asyncio
async def test_summary_window(seeded, client):
    s = (await client.get(f"/api/links/{A}/{B}/summary?since=3650")).json()
    assert s["total_packets"] == 2


@pytest.mark.asyncio
async def test_timeseries_hour_buckets(seeded, client):
    ts = (await client.get(f"/api/links/{A}/{B}/timeseries?bucket=hour")).json()
    assert ts["bucket_seconds"] == 3600
    assert {(p["bucket"], p["payload_type"], p["count"]) for p in ts["traffic"]} == {
        (3600, "GROUP_TEXT", 1),
        (3600, "ADVERT", 1),
        (90000, "GROUP_TEXT", 1),
    }
    [sig] = ts["signal"]
    assert (sig["bucket"], sig["samples"], sig["snr_avg"], sig["rssi_min"]) == (3600, 2, 6.0, -90)


@pytest.mark.asyncio
async def test_packets_newest_first_with_cursor(seeded, client):
    rows = (await client.get(f"/api/links/{A}/{B}/packets?limit=2")).json()
    assert [r["raw_packet_id"] for r in rows] == [3, 2]
    older = (await client.get(f"/api/links/{A}/{B}/packets?limit=2&before=3700")).json()
    assert [r["raw_packet_id"] for r in older] == [1]


@pytest.mark.asyncio
async def test_rejects_bad_keys(test_db, client):
    r = await client.get("/api/links/zz/aa/summary")
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_every_link_once_also_without_a_position(test_db, client):
    await _edge(test_db, 1, 3600)
    await _edge(test_db, 2, 7200, width=2)
    answer = (await client.get("/api/links")).json()
    assert answer == [
        {
            "a": A,
            "b": B,
            "first_seen": 3600,
            "last_seen": 7200,
            "count": 2,
            "confident": True,
        }
    ]
    assert (await client.get("/api/links?since=7201")).json() == []


@pytest.mark.asyncio
async def test_a_packet_under_two_hop_widths_counts_once(test_db, client):
    # Its own advert heard directly is logged with width 3, next to the width of its codes.
    await _edge(test_db, 1, 3600, width=1, conf="nearest")
    await _edge(test_db, 1, 3600, width=3)
    await _edge(test_db, 2, 7200, width=1)
    [link] = (await client.get("/api/links")).json()
    assert (link["count"], link["first_seen"], link["last_seen"]) == (2, 3600, 7200)
    [link] = (await client.get("/api/links?since=3601")).json()
    assert (link["count"], link["first_seen"]) == (1, 7200)


async def _contact(key: str, kind: int) -> None:
    await ContactRepository.upsert(ContactUpsert(public_key=key, name=key[:4], type=kind))


async def _confident(client) -> bool:
    [link] = (await client.get("/api/links")).json()
    return link["confident"]


COMPANION, REPEATER = 1, 2
A_TWIN = "aa11" + "0" * 60  # shares the first byte with A, not the second


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "conf, width, expected",
    [
        ("nearest", 1, False),
        ("unique", 1, True),
        ("confirmed", 1, True),
    ],
)
async def test_a_choice_between_nodes_is_a_guess(test_db, client, conf, width, expected):
    await _contact(A, REPEATER)
    await _contact(B, REPEATER)
    await _edge(test_db, 1, 3600, conf=conf, width=width)
    assert await _confident(client) is expected


@pytest.mark.asyncio
async def test_one_sure_packet_is_enough(test_db, client):
    await _edge(test_db, 1, 3600, conf="nearest")
    await _edge(test_db, 2, 3601, conf="unique")
    assert await _confident(client) is True


@pytest.mark.asyncio
async def test_a_companion_does_not_relay(test_db, client):
    await _contact(A, COMPANION)
    await _contact(B, REPEATER)
    await _edge(test_db, 1, 3600, ptype="ADVERT")
    assert await _confident(client) is True  # it is the sender, which an advert names
    await _edge(test_db, 2, 3601)
    assert await _confident(client) is False


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "conf, width, expected",
    [
        ("unique", 1, False),
        ("unique", 2, True),
        ("confirmed", 1, True),
    ],
)
async def test_a_code_two_repeaters_have_today(test_db, client, conf, width, expected):
    for key in (A, A_TWIN, B):
        await _contact(key, REPEATER)
    await _edge(test_db, 1, 3600, conf=conf, width=width)
    assert await _confident(client) is expected


@pytest.mark.asyncio
@pytest.mark.parametrize("width, expected", [(1, False), (3, True)])
async def test_a_companion_next_to_us_needs_its_own_direct_advert(
    test_db, client, monkeypatch, width, expected
):
    me = KnownNode(pubkey=B, lat=None, lon=None)
    monkeypatch.setattr("app.services.link_certainty.current_self_node", lambda: me)
    await _contact(A, COMPANION)
    await _edge(test_db, 1, 3600, ptype="ADVERT", width=width)
    assert await _confident(client) is expected
