"""Viewpoints: adverts, relays and one link, worked out from the stored packets.

Adverts are really signed, with keys made here. No broker, no radio.
"""

import pytest

from app.lan_observer import reports
from app.repository import RawPacketRepository
from tests.test_lan_observer_counts import (
    api,  # noqa: F401  (fixture)
    heard,
    service,  # noqa: F401  (fixture)
)
from tests.test_lan_observer_mesh import DIRECT, NODE, SECOND, advert, key_of
from tests.test_lan_observer_packets import (
    KEY,
    NOW,
    OTHER,
    events,  # noqa: F401  (fixture)
    raw_packet,
    send,
)

HOUR = 3600
WINDOW = {"start_ts": NOW - HOUR, "end_ts": NOW + HOUR}
HILL, LAKE = key_of(NODE), key_of(SECOND)


async def adverts(service, *keys, extra: bool = False):  # noqa: F811
    return await service.adverts(list(keys or (KEY, OTHER)), extra=extra, **WINDOW)


async def relays(service, *keys):  # noqa: F811
    return await service.relays(list(keys or (KEY, OTHER)), **WINDOW)


async def history(service, a: str, b: str, *keys, since: int = 0):  # noqa: F811
    return await service.link_history(list(keys or (KEY, OTHER)), a, b, since=since)


def text(data: int, *path: str) -> bytes:
    """A channel packet that came over these relays."""
    size = len(path[0]) // 2 if path else 1
    head = bytes([5 << 2 | 1, (size - 1) << 6 | len(path)])
    return head + bytes.fromhex("".join(path)) + bytes([0x42, 1, 2, 3, data])


# ── adverts ─────────────────────────────────────────────────────────────


async def test_an_advert_counts_once_however_often_it_is_heard(service):  # noqa: F811
    await heard(service, advert(path=("b1", "b2")), advert(path=("b1",)))
    await heard(service, advert(path=("b3",)), key=OTHER)
    service.test_clock.now += 60
    await heard(service, advert(at=NOW + 60))
    [node] = (await adverts(service)).nodes
    assert (node.node_key, node.adverts, node.direct, node.hops) == (HILL, 2, 1, 0)
    assert (node.first_seen, node.last_seen, node.hash_size) == (NOW, NOW + 60, 1)
    assert node.observers == sorted([KEY, OTHER])
    [node] = (await adverts(service, OTHER)).nodes
    assert (node.adverts, node.direct, node.observers) == (1, 0, [OTHER])


async def test_what_is_no_right_advert_of_another_node_does_not_count(service):  # noqa: F811
    forged = bytearray(advert(path=("b1",)))
    forged[-1] ^= 1
    await heard(service, bytes(forged), advert(path=("b1",), version=1), raw_packet(1))
    await heard(service, advert(), direction="tx")
    assert (await adverts(service)).nodes == []


async def test_a_zero_hop_advert_was_heard_directly(service):  # noqa: F811
    await heard(service, advert(route=DIRECT))
    [node] = (await adverts(service)).nodes
    assert (node.direct, node.hash_size) == (1, None)


async def test_the_extra_leaves_out_what_our_radio_has(service):  # noqa: F811
    await RawPacketRepository.create(advert(path=("ff",)), NOW)
    await heard(service, advert(path=("b1",)), advert(SECOND, path=("b1",)))
    extra = await adverts(service, extra=True)
    assert ([node.node_key for node in extra.nodes], extra.unknown) == ([LAKE], 0)
    assert len((await adverts(service)).nodes) == 2


async def test_the_extra_says_who_heard_what_our_radio_has_too(service):  # noqa: F811
    await RawPacketRepository.create(advert(path=("ff",)), NOW)
    await heard(service, advert(path=("b1",)), advert(SECOND, path=("b1",)))
    extra = await adverts(service, extra=True)
    assert [(node.node_key, node.observers) for node in extra.also_heard] == [(HILL, [KEY])]
    assert (await adverts(service)).also_heard == []  # there all of them are counted


async def test_the_extra_says_what_cannot_be_told(service, test_db):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    async with test_db.tx() as conn:
        await conn.execute("UPDATE lan_packets SET own_radio = 2")
    extra = await adverts(service, extra=True)
    assert (extra.nodes, extra.unknown) == ([], 1)


async def test_a_signature_is_checked_once(service, monkeypatch):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    reports._checked.clear()
    asked = []
    right = reports.verify_advert_signature
    monkeypatch.setattr(
        reports, "verify_advert_signature", lambda data: asked.append(1) or right(data)
    )
    for _ in range(3):
        assert len((await adverts(service)).nodes) == 1
    assert len(asked) == 1
    monkeypatch.setattr(reports, "MAX_CHECKED", 0)
    await heard(service, advert(SECOND))
    assert len((await adverts(service)).nodes) == 2  # nothing is remembered, all is right
    assert len(reports._checked) == 0


# ── relays ──────────────────────────────────────────────────────────────


async def test_who_delivered_what(service):  # noqa: F811
    await heard(service, text(1, "a7", "b1"), text(1, "a7", "b2"), text(2, "a7", "b1"), text(3))
    found = await relays(service)
    rows = {
        r.relay_id: (r.receptions, r.packets, r.first_arrivals, r.only_way) for r in found.relays
    }
    assert rows == {"b1": (2, 2, 2, 1), "b2": (1, 1, 0, 0), None: (1, 1, 1, 1)}
    [relay] = [relay for relay in found.relays if relay.relay_id == "b1"]
    assert (relay.best_snr, relay.avg_snr, relay.measured, relay.best_rssi) == (7.5, 7.5, 2, -88)
    [packet] = found.packets
    assert (packet.payload_type, packet.reports) == ("GROUP_TEXT", 2)
    assert [copy.relay_id for copy in packet.copies] == ["b1", "b2"]


async def test_the_frequency_of_each_relay(service):  # noqa: F811
    async def hears(raw, *errors, key=KEY):
        for n, error in enumerate(errors):
            await send(service, raw[:-1] + bytes([n]), key, freq_error=error)
        await service.flush()

    await hears(text(0, "a7", "b1"), "-230", None, "-245", "-222", "-228")
    await hears(text(0, "b1"), "300", key=OTHER)
    await hears(text(0, "b2"), None)
    await hears(text(0), "50")  # the sender itself: no relay, and many of them together
    found = {
        (r.observer, r.relay_id): r.frequency
        and (r.frequency.measured, r.frequency.median, r.frequency.low, r.frequency.high)
        for r in (await relays(service)).relays
    }
    assert found == {
        (KEY, "b1"): (4, -229, -245, -222),
        (OTHER, "b1"): (1, 300, 300, 300),
        (KEY, "b2"): None,
        (KEY, None): None,
    }


async def test_first_and_only_are_per_observer(service):  # noqa: F811
    await heard(service, text(1, "b1"))
    await heard(service, text(1, "b2"), key=OTHER)
    found = await relays(service)
    assert {(r.observer, r.relay_id, r.first_arrivals, r.only_way) for r in found.relays} == {
        (KEY, "b1", 1, 1),
        (OTHER, "b2", 1, 1),
    }
    assert [copy.observer for copy in found.packets[0].copies] == [KEY, OTHER]
    assert (await relays(service, KEY)).packets == []


async def test_a_path_that_does_not_say_who_was_heard(service):  # noqa: F811
    await heard(service, advert(route=DIRECT, path=("b1",)), advert(version=1, path=("b1",)))
    await heard(service, text(1, "b1"), direction="tx")
    found = await relays(service)
    assert (found.relays, found.packets) == ([], [])


# ── one link ────────────────────────────────────────────────────────────


async def test_the_packets_of_one_link_both_ways(service):  # noqa: F811
    a, b = "a7" * 32, "b1" * 32
    await heard(service, text(1, "a7", "b1"), text(2, "b1", "a7"), text(3, "a7", "c4", "b1"))
    await heard(service, text(4, "a7a7", "b1b1"), text(5, "a7a7", "b1b2"), key=OTHER)
    found = await history(service, a, b)
    assert {(p.observer, p.kind, p.from_id, p.to_id) for p in found.packets} == {
        (KEY, "path", "a7", "b1"),
        (KEY, "path", "b1", "a7"),
        (OTHER, "path", "a7a7", "b1b1"),
    }
    assert {(link.from_id, link.to_id, link.reports) for link in found.links} == {
        ("a7", "b1", 1),
        ("b1", "a7", 1),
        ("a7a7", "b1b1", 1),
    }
    assert found.packets == sorted(found.packets, key=lambda p: -p.received_at)
    assert await history(service, b, a) == found


async def test_the_link_to_the_observer_and_from_a_sender(service):  # noqa: F811
    await heard(service, text(1, "a7"), advert(path=("a7",)), advert(SECOND))
    [to_observer] = [p for p in (await history(service, "a7" * 32, KEY)).packets if p.hash][:1]
    assert (to_observer.kind, to_observer.to_id, to_observer.snr) == ("heard", KEY, 7.5)
    assert len((await history(service, "a7" * 32, KEY)).packets) == 2
    [first] = (await history(service, HILL, "a7" * 32)).packets
    assert (first.kind, first.from_id, first.payload_type) == ("path", HILL, "ADVERT")
    [straight] = (await history(service, LAKE, KEY)).packets
    assert (straight.kind, straight.from_id) == ("heard", LAKE)


async def test_a_forged_advert_is_on_no_link(service):  # noqa: F811
    forged = bytearray(advert(path=("a7",)))
    forged[-1] ^= 1
    await heard(service, bytes(forged))
    assert (await history(service, "a7" * 32, KEY)).packets == []


async def test_only_the_newest_packets_and_it_says_from_when(service, monkeypatch):  # noqa: F811
    from app.lan_observer import service as service_module

    monkeypatch.setattr(service_module, "MAX_LINK_PACKETS", 2)
    for number in range(4):
        await heard(service, text(number, "a7", "b1"))
        service.test_clock.now += 60
    found = await history(service, "a7" * 32, "b1" * 32)
    assert [p.received_at for p in found.packets] == [NOW + 180, NOW + 120]
    assert found.since == NOW + 120


# ── reading in pieces ───────────────────────────────────────────────────


async def test_pieces_give_the_same_answer_as_one(service, monkeypatch):  # noqa: F811
    for number in range(9):
        await heard(service, text(number, "b1"), text(number, "b2"))
    whole = await relays(service)
    monkeypatch.setattr(reports, "CHUNK", 4)
    assert await relays(service) == whole
    assert whole.relays[0].receptions == 9


async def test_a_big_store_is_read_from_the_newest(service, monkeypatch):  # noqa: F811
    monkeypatch.setattr(reports, "CHUNK", 2)
    monkeypatch.setattr(reports, "MAX_REPORTS", 4)
    for number in range(8):
        await heard(service, text(number, "b1"))
        service.test_clock.now += 60
    found = await relays(service)
    assert (found.relays[0].receptions, found.since) == (4, NOW + 4 * 60)


async def test_a_filter_that_few_pass_does_not_read_the_whole_store(service, monkeypatch):  # noqa: F811
    await heard(service, advert(path=("b1",)))
    for number in range(8):
        service.test_clock.now += 60
        await heard(service, text(number, "b1"))
    found = await adverts(service)
    assert (len(found.nodes), found.since) == (1, NOW)
    monkeypatch.setattr(reports, "CHUNK", 2)
    assert await adverts(service) == found  # pieces without an advert are gone through
    monkeypatch.setattr(reports, "MAX_LOOKED_AT", 4)
    found = await adverts(service)
    assert (found.nodes, found.since) == ([], NOW + 5 * 60)


async def test_it_says_when_the_packets_start(service):  # noqa: F811
    assert (await relays(service)).since == NOW - HOUR  # nothing stored, nothing missing
    await heard(service, text(1, "b1"))
    assert (await relays(service)).since == NOW


# ── the API ─────────────────────────────────────────────────────────────

BASE = "/api/lan-observers"


async def test_the_answers(api, service):  # noqa: F811
    await heard(service, advert(path=("b1",)), advert(path=("b2",)))
    ask = {"observer": [KEY, OTHER]}
    found = (await api.get(f"{BASE}/adverts", params=ask | WINDOW)).json()
    assert (found["data_source"], found["nodes"][0]["adverts"]) == ("lan_observer", 1)
    found = (await api.get(f"{BASE}/relays", params=ask | WINDOW)).json()
    assert [relay["relay_id"] for relay in found["relays"]] == ["b1", "b2"]
    found = (await api.get(f"{BASE}/link", params=ask | {"a": "b1" * 32, "b": KEY})).json()
    assert [packet["from_id"] for packet in found["packets"]] == ["b1"]


@pytest.mark.parametrize(
    ("what", "changes"),
    [
        ("adverts", {"observer": []}),
        ("adverts", {"end_ts": NOW - 2 * HOUR}),
        ("relays", {"start_ts": NOW - 32 * 86400}),
        ("link", {"a": "b1"}),
        ("link", {"a": KEY, "b": KEY}),
        ("link", {}),
    ],
)
async def test_a_wrong_question_is_refused(api, what, changes):  # noqa: F811
    window = {} if what == "link" else WINDOW
    params = {"observer": [KEY]} | window | changes
    assert (await api.get(f"{BASE}/{what}", params=params)).status_code == 422
