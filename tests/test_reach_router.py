"""Tests for GET /api/reach/measured-links (Reach forecast calibration)."""

import pytest

from app.models import ContactUpsert
from app.repository import ContactRepository

SELF = "aa" * 32
RPT = "bb" * 32
NODE = "cc" * 32
OTHER = "cd" * 32


async def _edge(dbi, pid, a, b, snr=None, rssi=None, ts=1000):
    lo, hi = sorted((a, b))
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, "
            "payload_type, route_type, confidence, snr, rssi) "
            "VALUES (?, ?, ?, ?, 1, 'ADVERT', 'Flood', 'unique', ?, ?)",
            (pid, ts, lo, hi, snr, rssi),
        )


async def _signal(dbi, observer, subject, source, snr, rssi=None, ts=1000):
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, rssi, "
            "secs_ago, observed_at) VALUES (?, ?, ?, ?, ?, NULL, ?)",
            (observer, subject, source, snr, rssi, ts),
        )


@pytest.mark.asyncio
async def test_edges_win_over_traffic_and_are_never_added(test_db, client):
    # RPT <-> SELF in both stores: the edge log is used, the traffic rows are not added.
    await _edge(test_db, 1, SELF, RPT, snr=4.0, rssi=-100, ts=1000)
    await _edge(test_db, 2, SELF, RPT, snr=6.0, rssi=-90, ts=2000)
    await _edge(test_db, 3, SELF, RPT, ts=3000)  # no signal: not counted
    await _signal(test_db, SELF, RPT, "traffic", 1.0, -120, ts=4000)

    body = (await client.get(f"/api/reach/measured-links?node={RPT}")).json()
    assert body["node"] == RPT
    [link] = body["links"]
    assert link["peer"] == SELF
    assert link["source"] == "edges"
    assert (link["rssi_samples"], link["rssi_mean"]) == (2, -95.0)
    assert (link["snr_samples"], link["snr_mean"]) == (2, 5.0)
    assert link["last_seen"] == 4000


@pytest.mark.asyncio
async def test_traffic_used_when_no_edge_signal(test_db, client):
    await _signal(test_db, SELF, NODE, "traffic", 3.0, -104)
    await _signal(test_db, SELF, NODE, "traffic", 5.0, -98)
    body = (await client.get(f"/api/reach/measured-links?node={SELF}")).json()
    [link] = body["links"]
    assert (link["peer"], link["source"]) == (NODE, "traffic")
    assert (link["rssi_samples"], link["rssi_mean"], link["snr_mean"]) == (2, -101.0, 4.0)


@pytest.mark.asyncio
async def test_neighbour_reports_both_directions(test_db, client):
    await ContactRepository.upsert(ContactUpsert(public_key=NODE, name="Node"))
    await ContactRepository.upsert(ContactUpsert(public_key=OTHER, name="Other"))
    # RPT reports a neighbour by a prefix that matches exactly one contact.
    await _signal(test_db, RPT, NODE[:8], "repeater_query", 6.0)
    await _signal(test_db, RPT, NODE[:8], "repeater_query", 8.0)
    # An ambiguous prefix ("c" matches NODE and OTHER) stays a prefix.
    await _signal(test_db, RPT, "c", "repeater_query", -2.0)
    # Another repeater reports RPT itself as its neighbour.
    await _signal(test_db, OTHER, RPT[:8], "repeater_query", -1.0)

    links = {
        x["peer"]: x
        for x in (await client.get(f"/api/reach/measured-links?node={RPT}")).json()["links"]
    }
    assert set(links) == {NODE, "c", OTHER}
    assert links[NODE]["peer_is_prefix"] is False
    assert (links[NODE]["neighbour_snr_samples"], links[NODE]["neighbour_snr_mean"]) == (2, 7.0)
    assert links[NODE]["rssi_samples"] == 0 and links[NODE]["source"] is None
    assert links["c"]["peer_is_prefix"] is True
    assert links[OTHER]["neighbour_snr_mean"] == -1.0


@pytest.mark.asyncio
async def test_unrelated_links_left_out(test_db, client):
    await _edge(test_db, 1, SELF, NODE, snr=1.0, rssi=-110)
    await _signal(test_db, NODE, OTHER[:8], "repeater_query", 2.0)
    body = (await client.get(f"/api/reach/measured-links?node={RPT}")).json()
    assert body["links"] == []


@pytest.mark.asyncio
async def test_key_is_case_insensitive_and_validated(test_db, client):
    await _edge(test_db, 1, SELF, RPT, snr=1.0, rssi=-110)
    body = (await client.get(f"/api/reach/measured-links?node={RPT.upper()}")).json()
    assert body["node"] == RPT and len(body["links"]) == 1
    for bad in ("bb", "zz" * 32, ""):
        r = await client.get(f"/api/reach/measured-links?node={bad}")
        assert r.status_code == 422
