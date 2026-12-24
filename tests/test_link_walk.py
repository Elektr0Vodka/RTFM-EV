"""Tests for GET /api/links/{node} (Link walk) and its evidence merge."""

import time

import pytest

from app.models import ContactUpsert
from app.repository import ContactRepository
from app.repository.completed_traces import CompletedTraceRepository
from app.repository.link_walk import RELAY_SQL, StoredRoute
from app.services import link_edges, link_walk
from app.services.link_walk import (
    Evidence,
    best_snr,
    merge_evidence,
    route_evidence,
    trace_evidence,
)
from app.services.traffic_links import KnownNode, build_known_index
from app.trace_scores import CompletedTrace, TraceHop

SELF = "aa" * 32
RPT = "bb" * 32
NODE = "cc" * 32
OTHER = "dd" * 32
NOW = int(time.time())
T0 = NOW - 86400


@pytest.fixture(autouse=True)
def _own_node(monkeypatch):
    link_edges.reset_context()
    me = KnownNode(SELF, 52.0, 5.0)
    monkeypatch.setattr(link_walk, "current_self_node", lambda: me)
    yield
    link_edges.reset_context()


async def _contact(key, name, **kw):
    await ContactRepository.upsert(ContactUpsert(public_key=key, name=name, type=2, **kw))


async def _edge(dbi, pid, a, b, snr=None, rssi=None, ts=T0):
    lo, hi = sorted((a, b))
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO link_edge_events (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, "
            "payload_type, route_type, confidence, snr, rssi) "
            "VALUES (?, ?, ?, ?, 2, 'ADVERT', 'Flood', 'unique', ?, ?)",
            (pid, ts, lo, hi, snr, rssi),
        )


async def _report(dbi, observer, prefix, snr, secs_ago=0, ts=T0):
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, rssi, "
            "secs_ago, observed_at) VALUES (?, ?, 'repeater_query', ?, NULL, ?, ?)",
            (observer, prefix, snr, secs_ago, ts),
        )


def _hop(key=None, hash=None, snr=None):
    return TraceHop(public_key=key, hash=hash, name=None, snr=snr)


def _trace(hops, home_snr=None, ts=T0, radio=SELF):
    return CompletedTrace(1, ts, "path", radio, "Me", 52.0, 5.0, 1, hops, home_snr)


async def _store(hops, home_snr=None, ts=T0):
    await CompletedTraceRepository.add(
        completed_at=ts,
        source="path",
        radio_public_key=SELF,
        radio_name="Me",
        radio_lat=52.0,
        radio_lon=5.0,
        hop_hash_bytes=1,
        hops=hops,
        home_snr=home_snr,
    )


def _kinds(link):
    return {e["kind"]: e for e in link["evidence"]}


def test_merge_joins_kinds_and_drops_the_node_itself():
    rows = [
        Evidence(RPT, "relay", 5, 10),
        Evidence(RPT, "neighbours", 1, 20, -4.0),
        Evidence(NODE, "relay", 1, 10),
    ]
    merged = merge_evidence(NODE, rows)
    assert list(merged) == [RPT]
    assert [e.kind for e in merged[RPT]] == ["relay", "neighbours"]


def test_own_measurement_wins_over_a_reported_level():
    rows = [
        Evidence(RPT, "neighbours", 9, 20, 9.0),
        Evidence(RPT, "signal", 1, 10, 2.0),
        Evidence(RPT, "relay", 1, 10),
    ]
    assert best_snr(rows) == 2.0
    assert best_snr(rows[:1]) == 9.0
    assert best_snr(rows[2:]) is None
    # A trace sits between the two.
    trace = Evidence(RPT, "trace", 1, 10, -6.0)
    assert best_snr([rows[0], trace]) == -6.0
    assert best_snr([*rows, trace]) == 2.0


def test_trace_legs_become_links_with_the_mean_of_both_directions():
    # us -> RPT -> NODE -> RPT -> us
    trace = _trace([_hop(RPT, snr=8.0), _hop(NODE, snr=-2.0), _hop(RPT, snr=-4.0)], home_snr=6.0)
    [own] = trace_evidence(SELF, [trace], {}, {})
    assert (own.peer, own.kind, own.count, own.snr) == (RPT, "trace", 1, 7.0)
    [far] = trace_evidence(NODE, [trace], {}, {})
    assert (far.peer, far.count, far.snr, far.last_seen) == (RPT, 1, -3.0, T0)
    assert {e.peer for e in trace_evidence(RPT, [trace], {}, {})} == {SELF, NODE}
    assert trace_evidence(OTHER, [trace], {}, {}) == []


def test_traces_add_up_and_a_missing_level_is_not_a_zero():
    traces = [
        _trace([_hop(RPT, snr=4.0)], home_snr=None),
        _trace([_hop(RPT, snr=None)], home_snr=None, ts=T0 + 60),
    ]
    [link] = trace_evidence(SELF, traces, {}, {})
    assert (link.count, link.snr, link.last_seen) == (2, 4.0, T0 + 60)
    [silent] = trace_evidence(SELF, traces[1:], {}, {})
    assert silent.snr is None


def test_hash_only_hop_is_resolved_or_left_out():
    twin = "dd" + "ee" * 31
    near = KnownNode(OTHER, 52.0, 5.01)
    far = KnownNode(twin, 53.5, 6.5)
    rpt = KnownNode(RPT, 52.0, 5.02)
    hops = [_hop(RPT, snr=8.0), _hop(hash="DD", snr=1.0)]

    def peers(nodes, confirmed=None, hops=hops, radio=SELF):
        index = build_known_index(nodes)
        rows = trace_evidence(RPT, [_trace(hops, 3.0, radio=radio)], index, confirmed or {})
        return {e.peer for e in rows}

    assert peers([rpt, near]) == {SELF, OTHER}  # one node fits
    assert peers([rpt, near, far]) == {SELF, OTHER}  # one is clearly nearest
    assert peers([rpt, near, far], {"dd": twin}) == {SELF, twin}  # the user settled it
    # Two that fit equally well, or none: no link crosses that hop.
    unplaced = [KnownNode(OTHER, None, None), KnownNode(twin, None, None)]
    assert peers([rpt, *unplaced]) == {SELF}
    assert peers([rpt]) == {SELF}
    # A 4-byte hash is longer than the index prefixes and tells the two apart.
    assert peers([rpt, *unplaced], hops=[hops[0], _hop(hash="dddddddd")]) == {SELF, OTHER}
    # Without a stored radio key the ends of the trace are unknown.
    assert peers([rpt, near], radio=None) == {OTHER}


def test_route_is_read_from_us_outwards():
    me = KnownNode(SELF, None, None)
    index = build_known_index([KnownNode(k, None, None) for k in (RPT, NODE, OTHER)])
    # us -> RPT -> NODE -> OTHER
    route = StoredRoute(OTHER, "bbbbcccc", 2, 2, T0)
    assert {e.peer for e in route_evidence(NODE, [route], me, index, {})} == {RPT, OTHER}
    assert {e.peer for e in route_evidence(SELF, [route], me, index, {})} == {RPT}
    # A 0-hop route is a direct link; the length has to fit the path.
    [direct] = route_evidence(SELF, [StoredRoute(OTHER, "", 0, 1, None)], me, index, {})
    assert (direct.peer, direct.count, direct.last_seen) == (OTHER, 1, None)
    assert route_evidence(NODE, [StoredRoute(OTHER, "bbbb", 2, 2, T0)], me, index, {}) == []


@pytest.mark.asyncio
async def test_all_kinds_on_one_link(test_db, client):
    await _contact(RPT, "Rpt", lat=52.0, lon=5.1)
    await _contact(NODE, "Node", lat=52.1, lon=5.1)
    await _contact(
        OTHER,
        "Other",
        direct_path="bbbbcccc",
        direct_path_len=2,
        direct_path_hash_mode=1,
        direct_path_updated_at=T0 + 50,
    )
    await _edge(test_db, 1, RPT, NODE)
    await _edge(test_db, 2, RPT, NODE, ts=T0 + 100)
    await _report(test_db, RPT, NODE[:12], 6.0, secs_ago=3600, ts=T0)

    body = (await client.get(f"/api/links/{NODE.upper()}")).json()
    assert body["node"]["name"] == "Node" and body["days"] == 30
    links = {x["peer"]["pubkey"]: x for x in body["links"]}
    assert set(links) == {RPT, OTHER}
    kinds = _kinds(links[RPT])
    assert set(kinds) == {"neighbours", "relay", "route"}
    assert (kinds["relay"]["count"], kinds["relay"]["last_seen"]) == (2, T0 + 100)
    # When the repeater heard it, not when its table was fetched.
    assert kinds["neighbours"]["last_seen"] == T0 - 3600
    assert kinds["route"]["last_seen"] == T0 + 50
    assert links[RPT]["snr"] == 6.0
    assert links[RPT]["last_seen"] == T0 + 100
    assert 11 < links[RPT]["distance_km"] < 11.3
    assert (links[RPT]["peer"]["name"], links[RPT]["peer"]["type"]) == ("Rpt", 2)
    # OTHER is only the end of the stored route: no SNR and no position.
    assert set(_kinds(links[OTHER])) == {"route"}
    assert links[OTHER]["snr"] is None and links[OTHER]["distance_km"] is None


@pytest.mark.asyncio
async def test_stored_trace_gives_an_overheard_link_its_snr(test_db, client):
    await _contact(RPT, "Rpt", lat=52.0, lon=5.1)
    await _contact(NODE, "Node", lat=52.1, lon=5.1)
    await _edge(test_db, 1, RPT, NODE)
    await _store([_hop(RPT, "bb", 8.0), _hop(None, "cc", -2.0)], home_snr=1.0, ts=T0 + 10)
    await _store([_hop(OTHER, "dd", 8.0)], home_snr=1.0, ts=NOW - 40 * 86400)

    links = {
        x["peer"]["pubkey"]: x for x in (await client.get(f"/api/links/{NODE}")).json()["links"]
    }
    assert set(links) == {RPT, SELF}
    kinds = _kinds(links[RPT])
    assert set(kinds) == {"trace", "relay"}
    assert kinds["trace"] == {"kind": "trace", "count": 1, "snr": -2.0, "last_seen": T0 + 10}
    assert links[RPT]["snr"] == -2.0
    # The old trace counts only in a longer window.
    for days, seen in ((30, False), (60, True)):
        body = (await client.get(f"/api/links/{SELF}?days={days}")).json()
        assert (OTHER in {x["peer"]["pubkey"] for x in body["links"]}) is seen


@pytest.mark.asyncio
async def test_own_links_split_measured_from_relayed(test_db, client):
    await _contact(RPT, "Rpt", lat=52.0, lon=5.1)
    await _edge(test_db, 1, SELF, RPT, snr=4.0, rssi=-100, ts=T0 + 10)
    await _edge(test_db, 2, SELF, RPT, snr=6.0, rssi=-90, ts=T0)
    body = (await client.get(f"/api/links/{SELF}")).json()
    assert (body["node"]["kind"], body["node"]["lat"]) == ("self", 52.0)
    [link] = body["links"]
    assert list(_kinds(link)) == ["signal"]
    assert (link["snr"], link["last_seen"]) == (5.0, T0 + 10)


@pytest.mark.asyncio
async def test_strongest_first_and_no_snr_last(test_db, client):
    for pid, (peer, snr) in enumerate(((RPT, -3.0), (NODE, 8.0), (OTHER, None))):
        await _edge(test_db, pid, SELF, peer, snr=snr)
    body = (await client.get(f"/api/links/{SELF}")).json()
    assert [x["peer"]["pubkey"] for x in body["links"]] == [NODE, RPT, OTHER]


@pytest.mark.asyncio
async def test_unresolved_neighbour_stays_a_prefix(test_db, client):
    await _report(test_db, RPT, "dddddddd", 1.5)
    [link] = (await client.get(f"/api/links/{RPT}")).json()["links"]
    assert link["peer"]["is_prefix"] is True
    assert (link["peer"]["pubkey"], link["peer"]["kind"]) == ("dddddddd", "unknown")


@pytest.mark.asyncio
async def test_window_and_validation(test_db, client):
    await _edge(test_db, 1, RPT, NODE, ts=NOW - 10 * 86400)
    assert (await client.get(f"/api/links/{NODE}?days=7")).json()["links"] == []
    assert len((await client.get(f"/api/links/{NODE}?days=14")).json()["links"]) == 1
    for bad in ("bb", "zz" * 32):
        assert (await client.get(f"/api/links/{bad}")).status_code == 422
    for days in (0, 91):
        assert (await client.get(f"/api/links/{NODE}?days={days}")).status_code == 422


@pytest.mark.asyncio
async def test_old_route_counts_only_while_on_the_radio(test_db, client):
    old = NOW - 200 * 86400
    route = {"direct_path": "", "direct_path_len": 0, "direct_path_updated_at": old}
    await _contact(RPT, "Off", on_radio=False, **route)
    await _contact(NODE, "On", on_radio=True, **route)
    [link] = (await client.get(f"/api/links/{SELF}")).json()["links"]
    assert link["peer"]["pubkey"] == NODE


@pytest.mark.asyncio
async def test_no_own_node_skips_routes_only(test_db, client, monkeypatch):
    monkeypatch.setattr(link_walk, "current_self_node", lambda: None)
    await _contact(RPT, "Rpt", direct_path="cccc", direct_path_len=1, direct_path_hash_mode=1)
    await _edge(test_db, 1, RPT, NODE)
    [link] = (await client.get(f"/api/links/{NODE}")).json()["links"]
    assert list(_kinds(link)) == ["relay"]


@pytest.mark.asyncio
async def test_relay_query_never_scans_the_edge_log(test_db):
    async with test_db.readonly() as conn:
        async with conn.execute(
            "EXPLAIN QUERY PLAN " + RELAY_SQL, {"node": NODE, "since": T0}
        ) as cur:
            plan = [r["detail"] for r in await cur.fetchall()]
    seeks = [d for d in plan if " e " in f" {d} "]
    assert len(seeks) == 2, plan
    assert all("COVERING INDEX" in d and "ts>?" in d for d in seeks), plan
    assert not [d for d in plan if d.startswith("SCAN link_edge_events")], plan
