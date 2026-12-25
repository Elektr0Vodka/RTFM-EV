"""Viewpoints: the nodes and links LAN observers hear.

Adverts are really signed, with keys made here. No broker, no radio.
"""

import json
import logging

import pytest
from nacl.signing import SigningKey

from app.lan_observer import counts, mesh, messages
from app.lan_observer import service as service_module
from app.lan_observer.messages import Rejected
from tests.test_lan_observer_counts import (
    api,  # noqa: F401  (fixture)
    filled,
    heard,
    service,  # noqa: F401  (fixture)
)
from tests.test_lan_observer_packets import (
    FIXTURES,
    KEY,
    NOW,
    OTHER,
    OWN,
    configure,
    count,
    encoded,
    events,  # noqa: F401  (fixture)
    raw_packet,
    send,
)

DAY = 86400
NODE = SigningKey(b"\x01" * 32)
SECOND = SigningKey(b"\x02" * 32)
FLOOD, DIRECT = 1, 2


def key_of(signer: SigningKey) -> str:
    return bytes(signer.verify_key).hex()


def advert(
    signer: SigningKey = NODE,
    *,
    at: int = NOW,
    name: str = "Hill",
    position: tuple[float, float] | None = (52.1, 5.2),
    role: int = 2,
    path: tuple[str, ...] = (),
    route: int = FLOOD,
    version: int = 0,
) -> bytes:
    data = bytes([role | (0x10 if position else 0) | 0x80])
    for value in position or ():
        data += int(value * 1e6).to_bytes(4, "little", signed=True)
    data += name.encode()
    key, stamp = bytes(signer.verify_key), at.to_bytes(4, "little")
    payload = key + stamp + signer.sign(key + stamp + data).signature + data
    size = len(path[0]) // 2 if path else 1
    head = bytes([version << 6 | 4 << 2 | route, (size - 1) << 6 | len(path)])
    return head + bytes.fromhex("".join(path)) + payload


async def nodes(service, *keys, since: int = 0):  # noqa: F811
    return (await service.nodes(list(keys or (KEY, OTHER)), since=since)).nodes


async def links(service, *keys, since: int = 0) -> set[tuple[str, str, str]]:  # noqa: F811
    found = (await service.links(list(keys or (KEY, OTHER)), since=since)).links
    return {(link.kind, link.from_id, link.to_id) for link in found}


# ── off ─────────────────────────────────────────────────────────────────


async def test_nothing_is_kept_while_viewpoints_are_off(service, test_db):  # noqa: F811
    await configure(service)
    await heard(service, advert(path=("b1", "b2")))
    topic = f"meshcore/XYZ/{KEY}/neighbors"
    payload = (FIXTURES / "neighbors.json").read_bytes()
    assert await service.handle(topic, payload) == "other_topic"
    assert await count(test_db, "lan_nodes") == await count(test_db, "lan_links") == 0


def test_the_neighbour_topic_is_asked_for_only_with_viewpoints():
    assert "p/+/neighbors" not in messages.subscriptions("p", packets=True)
    assert "p/+/neighbors" in messages.subscriptions("p", packets=True, neighbours=True)


# ── nodes ───────────────────────────────────────────────────────────────


async def test_an_advert_becomes_a_node_of_the_observer(service):  # noqa: F811
    await heard(service, advert(at=NOW - 90, path=("b1",)))
    [node] = await nodes(service)
    assert node.model_dump() == {
        "data_source": "lan_observer",
        "observer": KEY,
        "node_key": key_of(NODE),
        "name": "Hill",
        "role": 2,
        "lat": pytest.approx(52.1),
        "lon": pytest.approx(5.2),
        "advert_at": NOW - 90,
        "clock_offset": -90,
        "hops": 1,
        "snr": 7.5,
        "rssi": -88,
        "first_seen": NOW,
        "last_seen": NOW,
        "reports": 1,
    }


async def test_a_wrong_signature_leaves_nothing(service, test_db):  # noqa: F811
    forged = bytearray(advert(path=("b1", "b2")))
    forged[-1] ^= 1
    await heard(service, bytes(forged), advert(path=("b1",), version=1))
    assert await count(test_db, "lan_nodes") == await count(test_db, "lan_links") == 0


async def test_an_impossible_position_is_dropped_and_not_logged(service, caplog):  # noqa: F811
    with caplog.at_level(logging.DEBUG, logger="app.decoder"):
        await heard(service, advert(position=(200.0, 5.0)))
    [node] = await nodes(service)
    assert (node.lat, node.lon) == (None, None)
    assert caplog.records == []


async def test_a_new_advert_replaces_what_the_last_one_said(service):  # noqa: F811
    await heard(service, advert(at=NOW, path=("b1",)))
    service.test_clock.now += 600
    await heard(service, advert(at=NOW + 600, name="Tower", position=None, path=("b1", "b2")))
    [node] = await nodes(service)
    assert (node.name, node.lat, node.hops, node.reports) == ("Tower", None, 2, 2)
    assert (node.first_seen, node.last_seen) == (NOW, NOW + 600)


async def test_the_shortest_way_of_one_advert_counts(service):  # noqa: F811
    await heard(service, advert(path=("b1", "b2")))
    service.test_clock.now += 5
    await heard(service, advert(path=("b3",)), advert(path=("b1", "b2", "b3")))
    [node] = await nodes(service)
    # The first copy says how far off the clock is; the later ones were on their way longer.
    assert (node.hops, node.clock_offset, node.reports) == (1, 0, 3)


async def test_stored_history_read_later_does_not_replace_news(service):  # noqa: F811
    old = mesh.Heard("Old", 2, None, None, NOW - DAY, 3, 1.0, -99, NOW - DAY)
    await heard(service, advert())
    [now] = await nodes(service)
    node = mesh.merged(now, KEY, key_of(NODE), old)
    assert (node.name, node.hops, node.last_seen) == ("Hill", 0, NOW)
    assert (node.first_seen, node.reports) == (NOW - DAY, 2)


async def test_an_older_advert_only_counts(service):  # noqa: F811
    old = advert(at=NOW - 600, name="Old", position=(51, 4))
    await heard(service, advert(at=NOW, path=("b1",)))
    [before] = await nodes(service)
    service.test_clock.now += 3600
    await heard(service, old)
    [after] = await nodes(service)
    assert after == before.model_copy(update={"reports": 2})


async def test_a_clock_that_was_ahead_and_is_right_again(service):  # noqa: F811
    await heard(service, advert(at=NOW + 90 * DAY, name="Ahead"))
    service.test_clock.now += 600
    await heard(service, advert(at=NOW - 30 * DAY, name="Replay"))
    assert [node.name for node in await nodes(service)] == ["Ahead"]
    await heard(service, advert(at=NOW + 600, name="Right"))
    [node] = await nodes(service)
    assert (node.name, node.advert_at, node.clock_offset) == ("Right", NOW + 600, 0)


async def test_each_observer_has_its_own_row(service):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    await heard(service, advert(), key=OTHER)
    assert {(n.observer, n.hops) for n in await nodes(service)} == {(KEY, 1), (OTHER, 0)}
    assert [n.observer for n in await nodes(service, OTHER)] == [OTHER]


async def test_a_sent_advert_counts_only_when_it_is_its_own(service, test_db):  # noqa: F811
    own = key_of(NODE)
    await service.add_observer(own, name="Mast", color=None, enabled=True)
    await heard(service, advert(), advert(SECOND, path=("b1",)), key=own, direction="tx")
    [node] = await nodes(service, own)
    assert (node.node_key, node.hops, node.snr) == (own, None, None)
    assert await count(test_db, "lan_links") == 0


# ── links ───────────────────────────────────────────────────────────────


async def test_a_flood_path_is_read_from_its_start_to_the_observer(service):  # noqa: F811
    await heard(service, raw_packet(1, ["b1", "b2", "b3"]))
    assert await links(service) == {
        ("path", "b1", "b2"),
        ("path", "b2", "b3"),
        ("heard", "b3", KEY),
    }
    found = (await service.links([KEY], since=0)).links
    assert {link.kind: (link.snr, link.rssi) for link in found} == {
        "path": (None, None),
        "heard": (7.5, -88),
    }


async def test_an_advert_adds_the_node_that_sent_it(service):  # noqa: F811
    await heard(service, advert(path=("b1b2", "c1c2")), advert(SECOND))
    assert await links(service) == {
        ("path", key_of(NODE), "b1b2"),
        ("path", "b1b2", "c1c2"),
        ("heard", "c1c2", KEY),
        ("heard", key_of(SECOND), KEY),
    }


async def test_what_does_not_say_who_was_heard_gives_no_link(service, test_db):  # noqa: F811
    direct = bytearray(raw_packet(1))
    direct[0] = 5 << 2 | DIRECT
    transport = bytes([5 << 2 | 3]) + b"\x01\x02\x03\x04" + raw_packet(2)[1:]
    other_version = bytearray(raw_packet(3))
    other_version[0] |= 1 << 6
    trace = raw_packet(4, payload_type=9)
    await heard(service, bytes(direct), transport, bytes(other_version), trace)
    await heard(service, raw_packet(5), direction="tx")
    assert await count(test_db, "lan_receptions") == 5
    assert await count(test_db, "lan_links") == 0


async def test_transport_codes_are_no_hops(service):  # noqa: F811
    raw = bytes([5 << 2 | 0]) + b"\x01\x02\x03\x04" + raw_packet(1, ["b1"])[1:]
    await heard(service, raw)
    assert await links(service) == {("heard", "b1", KEY)}


async def test_a_link_adds_up_and_keeps_the_newest_signal(service):  # noqa: F811
    await heard(service, raw_packet(1, ["b1"]), raw_packet(2, ["b1"]))
    service.test_clock.now += 60
    assert await send(service, raw_packet(3, ["b1"]), SNR="-3.0", RSSI="-110") == "accepted"
    await heard(service, raw_packet(4, ["b2"]))
    [b1] = [link for link in (await service.links([KEY], since=0)).links if link.from_id == "b1"]
    assert (b1.reports, b1.snr, b1.rssi) == (3, -3.0, -110)
    assert (b1.first_seen, b1.last_seen) == (NOW, NOW + 60)


async def test_the_links_of_one_node(service):  # noqa: F811
    key = "b1c2d3" + "00" * 29
    two = bytes([0x15, 1 << 6 | 2])  # a flood packet with two hops of two bytes
    await heard(service, raw_packet(1, ["b1", "e1"]))
    await heard(service, two + bytes.fromhex("e1b1b1c2c30102"), two + bytes.fromhex("b1c3e2e2c304"))
    found = (await service.links([KEY], since=0, node=key)).links
    assert {(link.from_id, link.to_id) for link in found} == {
        ("b1", "e1"),
        ("e1b1", "b1c2"),
        ("b1c2", KEY),
    }


# ── the neighbour report ────────────────────────────────────────────────

NEIGHBOURS = f"meshcore/XYZ/{KEY.upper()}/neighbors"


def neighbour_report(**changes) -> bytes:
    return encoded(json.loads((FIXTURES / "neighbors.json").read_text()) | changes)


async def test_the_neighbour_report(service):  # noqa: F811
    assert await service.handle(NEIGHBOURS, neighbour_report()) == "accepted"
    found = {link.from_id: link for link in (await service.links([KEY], since=0)).links}
    assert {(link.kind, link.to_id) for link in found.values()} == {("neighbour", KEY)}
    assert (found["c3" * 32].snr, found["c3" * 32].last_seen) == (6.25, NOW - 40)
    # Its age is not known: it counts from the report.
    assert (found["b2" * 32].snr, found["b2" * 32].last_seen) == (-4.5, NOW)
    [observer] = [o for o in (await service.overview()).observers if o.public_key == KEY]
    assert observer.last_seen == NOW


async def test_a_new_neighbour_report_takes_the_place_of_the_last(service):  # noqa: F811
    await heard(service, raw_packet(1, ["b1"]))
    await service.handle(NEIGHBOURS, neighbour_report())
    one = [{"pubkey": "d9" * 32, "snr": 1, "heard_secs_ago": 5}]
    assert await service.handle(NEIGHBOURS, neighbour_report(neighbors=one)) == "accepted"
    assert await links(service) == {("neighbour", "d9" * 32, KEY), ("heard", "b1", KEY)}


@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"origin_id": OTHER}, "wrong_origin"),
        ({"subject_id": OTHER}, "other_subject"),
        ({"neighbors": None}, "wrong_field"),
        ({"neighbors": [{"snr": 1}]}, "wrong_field"),
        ({"neighbors": [{"pubkey": "c3", "snr": 1}]}, "wrong_field"),
        ({"neighbors": [{"pubkey": "c3" * 32, "snr": "1; DROP"}]}, "wrong_field"),
        ({"neighbors": [{"pubkey": "c3" * 32, "heard_secs_ago": -1}]}, "wrong_field"),
        ({"neighbors": [{"pubkey": "c3" * 32}] * 256}, "too_large"),
        ({"filler": "x" * 17000}, "too_large"),
    ],
)
def test_a_wrong_neighbour_report_is_refused(changes, reason):
    with pytest.raises(Rejected) as refused:
        messages.read_neighbours(neighbour_report(**changes), KEY)
    assert refused.value.reason == reason


async def test_a_neighbour_report_of_our_own_radio_or_a_kept_one_is_not_used(
    service,  # noqa: F811
    test_db,
):
    assert await service.handle(NEIGHBOURS, neighbour_report(), retained=True) == "retained"
    own = neighbour_report(origin_id=OWN)
    assert await service.handle(f"meshcore/XYZ/{OWN}/neighbors", own) != "accepted"
    assert await count(test_db, "lan_links") == 0


# ── what was stored before ──────────────────────────────────────────────


async def test_stored_packets_are_read_when_it_is_turned_on(service, test_db):  # noqa: F811
    await configure(service)
    await heard(service, advert(path=("b1",)))
    await configure(service, viewpoints=True)
    await filled(service)
    assert len(await nodes(service)) == 1
    assert len(await links(service)) == 2


async def test_counted_before_this_version_is_read_once_and_not_counted_again(
    service,  # noqa: F811
    test_db,
):
    await heard(service, advert(path=("b1",)), raw_packet(1))
    async with test_db.tx() as conn:  # as the version before left it
        await conn.execute("UPDATE lan_receptions SET counted = 1")
        await conn.execute("DELETE FROM lan_nodes")
        await conn.execute("DELETE FROM lan_links")
    service.test_asked.clear()
    for _ in range(2):
        await configure(service)
        await configure(service, viewpoints=True)
        await filled(service)
    [node] = await nodes(service)
    assert node.reports == 1
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT sum(receptions) FROM lan_hourly_receptions") as cursor:
            assert (await cursor.fetchone())[0] == 2
        async with conn.execute("SELECT DISTINCT counted FROM lan_receptions") as cursor:
            assert [row[0] for row in await cursor.fetchall()] == [counts.DONE]


async def test_together_with_the_packet_or_not_at_all(service, test_db, monkeypatch):  # noqa: F811
    async def broken(conn, links):
        raise RuntimeError("disk full")

    monkeypatch.setattr(mesh, "_save_links", broken)
    assert await send(service, advert(path=("b1",))) == "accepted"
    try:
        await service.flush()
    except RuntimeError:
        pass
    for table in ("lan_receptions", "lan_nodes", "lan_links", "lan_hourly_receptions"):
        assert await count(test_db, table) == 0


# ── how long it stays ───────────────────────────────────────────────────


async def test_it_goes_with_the_history_not_with_the_packets(service, test_db):  # noqa: F811
    await configure(service, viewpoints=True, packet_days=1, history_days=5)
    await heard(service, advert(path=("b1",)))
    service.test_clock.now += 2 * DAY
    await service.prune()
    assert await count(test_db, "lan_receptions") == 0
    assert await count(test_db, "lan_nodes") == 1
    service.test_clock.now += 4 * DAY
    await service.prune()
    assert await count(test_db, "lan_nodes") == await count(test_db, "lan_links") == 0


async def test_the_oldest_go_above_the_limit(service, monkeypatch):  # noqa: F811
    monkeypatch.setattr(mesh, "MAX_NODES", 2)
    monkeypatch.setattr(mesh, "MAX_LINKS", 2)
    for n in range(4):
        await heard(service, advert(SigningKey(bytes([n + 9] * 32)), name=str(n)))
        service.test_clock.now += 60
    await service.prune()
    assert [node.name for node in await nodes(service)] == ["3", "2"]
    assert len(await links(service)) == 2


async def test_the_old_and_the_too_many_go_in_pieces(service, test_db, monkeypatch):  # noqa: F811
    monkeypatch.setattr(mesh, "MAX_LINKS", 6)
    monkeypatch.setattr(mesh, "PRUNE_CHUNK", 2)
    async with test_db.tx() as conn:
        await conn.executemany(
            "INSERT INTO lan_links (public_key, kind, from_id, to_id, first_seen, last_seen, "
            "reports) VALUES (?, 'path', ?, 'ff', 0, ?, 1)",
            [(KEY, f"{n:02x}", n) for n in range(12)],
        )
    await mesh.prune(3)  # three too old, three more too many
    assert {link[1] for link in await links(service)} == {f"{n:02x}" for n in range(6, 12)}
    await mesh.prune(11)
    assert {link[1] for link in await links(service)} == {"0b"}


async def test_a_deleted_observer_takes_its_nodes_and_links(service):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    await heard(service, advert(path=("b2",)), key=OTHER)
    await service.delete_observer(KEY)
    assert {node.observer for node in await nodes(service)} == {OTHER}
    assert await links(service) == {("path", key_of(NODE), "b2"), ("heard", "b2", OTHER)}


# ── the API ─────────────────────────────────────────────────────────────


async def test_the_answers(api, service, monkeypatch):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    service.test_clock.now += 60
    await heard(service, advert(SECOND, name="Lake"))
    params: dict = {"observer": KEY}
    answer = (await api.get("/api/lan-observers/nodes", params=params)).json()
    assert [node["name"] for node in answer["nodes"]] == ["Lake", "Hill"]
    assert (answer["data_source"], answer["more"], answer["filling"]) == (
        "lan_observer",
        False,
        False,
    )
    later = params | {"since": NOW + 30}
    answer = (await api.get("/api/lan-observers/nodes", params=later)).json()
    assert [node["name"] for node in answer["nodes"]] == ["Lake"]
    answer = (await api.get("/api/lan-observers/links", params=later)).json()
    assert [(link["kind"], link["to_id"]) for link in answer["links"]] == [("heard", KEY)]
    monkeypatch.setattr(service_module, "MAX_NODES", 1)
    answer = (await api.get("/api/lan-observers/nodes", params=params)).json()
    assert ([node["name"] for node in answer["nodes"]], answer["more"]) == (["Lake"], True)


@pytest.mark.parametrize("what", ["nodes", "links"])
@pytest.mark.parametrize("params", [{}, {"observer": "zz"}, {"observer": KEY, "since": -1}])
async def test_a_wrong_question_is_refused(api, what, params):  # noqa: F811
    assert (await api.get(f"/api/lan-observers/{what}", params=params)).status_code == 422
