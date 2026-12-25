"""Viewpoints: the hourly counts of what LAN observers heard, and what a merged view adds.

Our own radio's packets go in through the real repository and are asked for with
the function ``app/main.py`` hands in, so both sides are the real thing.
"""

import asyncio
from types import SimpleNamespace
from typing import get_args

import httpx
import pytest
from pydantic import BaseModel

from app import decoder, outbound_guard
from app.lan_observer import counts
from app.lan_observer import service as service_module
from app.lan_observer.service import LanObserverService
from app.main import _own_radio_gaps, _own_radio_has
from app.packet_processor import process_raw_packet
from app.repository import RawPacketRepository
from app.repository.packet_type_minutes import PacketTypeMinutesRepository
from tests.test_lan_observer_packets import (
    KEY,
    NOW,
    OTHER,
    OWN,
    configure,
    count,
    events,  # noqa: F401  (fixture)
    flush,
    raw_packet,
    send,
)

HOUR = 3600
THIRD = "c7" * 32
START = NOW - 24 * HOUR


@pytest.fixture
async def service(test_db, events, monkeypatch):  # noqa: F811
    """Two observers with viewpoints on. No broker."""

    async def no_reader(self, settings):
        await asyncio.Event().wait()

    monkeypatch.setattr(LanObserverService, "_read", no_reader)
    clock = SimpleNamespace(now=NOW)
    asked: list[int] = []

    async def own_keys():
        return {OWN}

    async def own_packets(hashes):
        asked.append(len(hashes))
        return await _own_radio_has(hashes)

    service = LanObserverService(clock=lambda: clock.now)
    service.test_clock, service.test_asked = clock, asked
    service.test_start = lambda: service.start(own_keys, own_packets, _own_radio_gaps)
    await service.test_start()
    for key, name in ((KEY, "Attic"), (OTHER, "Shed")):
        await service.add_observer(key, name=name, color=None, enabled=True)
    await configure(service, viewpoints=True)
    await filled(service)
    yield service
    await service.stop()


async def filled(service) -> None:
    if service._filling is not None:
        await service._filling


async def heard(service, *packets, key: str = KEY, direction: str = "rx") -> None:
    for raw in packets:
        assert await send(service, raw, key, direction) == "accepted"
    await flush(service)


async def traffic(service, *keys, extra: bool = False, bucket: int = HOUR, start: int = START):
    return await service.traffic(
        list(keys or (KEY, OTHER)),
        start_ts=start,
        end_ts=service.test_clock.now + 1,
        bucket_seconds=bucket,
        extra=extra,
    )


async def total(service, *keys, extra: bool = False) -> int:
    return (await traffic(service, *keys, extra=extra)).total_packets


# ── off ─────────────────────────────────────────────────────────────────


async def test_nothing_is_counted_or_asked_while_it_is_off(service, test_db):
    await configure(service)
    service.test_asked.clear()
    await heard(service, raw_packet(1))
    await service.prune()
    assert service.test_asked == []
    assert await count(test_db, "lan_hourly_packets") == 0
    assert await count(test_db, "lan_hourly_receptions") == 0


async def test_no_counts_without_reading_packets(service):
    await heard(service, raw_packet(1))
    await configure(service, viewpoints=True, read_packets=False)
    assert not service.viewpoints_on


async def test_the_switch_reads_one_more_topic_and_so_connects_again(service):
    task = service._task
    await configure(service, viewpoints=True)
    assert service._task is task
    await configure(service)
    assert service._task is not task


# ── counting ────────────────────────────────────────────────────────────


async def test_a_packet_of_two_observers_counts_once(service):
    await heard(service, raw_packet(1), raw_packet(2))
    await heard(service, raw_packet(1, ["b1"]), raw_packet(3), key=OTHER)
    assert await total(service, KEY) == 2
    assert await total(service, OTHER) == 2
    both = await traffic(service)
    assert both.total_packets == 3
    assert both.receptions == {KEY: 2, OTHER: 2}
    assert await total(service, THIRD) == 0


async def test_another_path_is_another_reception_of_the_same_packet(service):
    await heard(service, raw_packet(1), raw_packet(1, ["b1"]), raw_packet(1))
    answer = await traffic(service, KEY)
    assert (answer.total_packets, answer.receptions) == (1, {KEY: 2})


async def test_a_sent_packet_is_no_reception(service, test_db):
    await heard(service, raw_packet(1), direction="tx")
    answer = await traffic(service, KEY)
    assert (answer.total_packets, answer.receptions) == (0, {KEY: 0})
    # The other one heard it: counted for that one alone.
    await heard(service, raw_packet(1), key=OTHER)
    assert await total(service, KEY) == 0
    assert await total(service, OTHER) == 1


async def test_a_packet_stays_in_the_hour_it_was_first_reported(service):
    await heard(service, raw_packet(1))
    service.test_clock.now += HOUR
    await heard(service, raw_packet(1, ["b1"]), key=OTHER)
    answer = await traffic(service)
    assert [cell.packets for cell in answer.cells] == [1]
    assert answer.start_ts + answer.cells[0].bucket * HOUR == NOW - NOW % HOUR


async def test_the_same_answer_as_our_own_radio_gives(service):
    """Kinds, routes and hash sizes have the names of ``GET /packets/type-traffic``."""
    path = "a1a2a3b1b2b3"
    kinds = [kind.value for kind in decoder.PayloadType]
    for payload_type in [*kinds, 0x40 >> 2 | 5]:  # the last: a group text of version 1
        for route in range(4):
            codes = b"\1\2\3\4" if route in (0, 3) else b""
            for size in (1, 2, 3):
                hops = bytes([(size - 1) << 6 | 6 // size]) + bytes.fromhex(path)
                tail = bytes([payload_type, route, size]) * 3
                raw = bytes([payload_type << 2 | route]) + codes + hops + tail
                await process_raw_packet(raw, NOW)
                await send(service, raw)
    await flush(service)
    theirs = await traffic(service, KEY)
    ours = await PacketTypeMinutesRepository.window(theirs.start_ts, NOW + 1, HOUR)
    assert theirs.total_packets == (len(kinds) + 1) * 4 * 3
    cells = [cell.model_dump(exclude={"data_source"}) for cell in theirs.cells]
    for cell in cells:
        cell["count"] = cell.pop("packets")

    def key(cell):
        return tuple(str(value) for value in cell.values())

    assert sorted(cells, key=key) == sorted(ours["cells"], key=key)
    assert (theirs.bucket_seconds, theirs.bucket_count) == (HOUR, ours["bucket_count"])


def test_the_names_are_those_of_the_decoder():
    assert {k.value: k.name for k in decoder.PayloadType} | {
        counts.OTHER_VERSION: decoder.OTHER_VERSION_PAYLOAD_TYPE
    } == counts.KINDS
    assert {k.name.replace("_", "").lower(): k.value for k in decoder.RouteType} == {
        name.lower(): value for value, name in counts.ROUTES.items()
    }


async def test_wider_buckets(service):
    await heard(service, raw_packet(1))
    service.test_clock.now += HOUR
    await heard(service, raw_packet(2))
    answer = await traffic(service, bucket=6 * HOUR, start=NOW - NOW % HOUR)
    assert [(cell.bucket, cell.packets) for cell in answer.cells] == [(0, 2)]


# ── merged: what our own radio does not have ────────────────────────────


async def merged(service) -> int:
    """As the browser does it: our own answer, then the extra."""
    own = await PacketTypeMinutesRepository.window(START, service.test_clock.now + 1, HOUR)
    return own["total_packets"] + await total(service, extra=True)


async def test_a_packet_everybody_heard_counts_once(service):
    await RawPacketRepository.create(raw_packet(1), NOW)
    await heard(service, raw_packet(1), raw_packet(2))
    await heard(service, raw_packet(1, ["b1"]), key=OTHER)
    assert await total(service) == 2
    assert await total(service, extra=True) == 1
    assert await merged(service) == 2


async def test_our_radio_hears_it_later(service):
    """First reported by an observer, then stored by our own radio."""
    await heard(service, raw_packet(1), raw_packet(2))
    assert await merged(service) == 2
    service.test_clock.now += 60
    await RawPacketRepository.create(raw_packet(1), service.test_clock.now)
    assert await merged(service) == 2
    assert await total(service) == 2  # without our own radio nothing changes
    # And an observer that reports it after that changes nothing either.
    await heard(service, raw_packet(1, ["b1"]), key=OTHER)
    assert await merged(service) == 2


async def test_an_old_packet_is_not_asked_for_again_and_again(service):
    await heard(service, raw_packet(1))
    service.test_clock.now += counts.LATE_SECONDS * 2
    await service.recheck()
    service.test_clock.now += counts.LATE_SECONDS * 2
    service.test_asked.clear()
    await service.recheck()
    assert service.test_asked == []


async def restart(service, *, later: int) -> None:
    await service.stop()
    service.test_clock.now += later
    await service.test_start()
    await filled(service)


async def test_after_a_restart_it_asks_on_from_where_it_was(service):
    await heard(service, raw_packet(1))
    await RawPacketRepository.create(raw_packet(1), NOW)
    await restart(service, later=12 * HOUR)
    assert await merged(service) == 1


async def test_a_restart_does_not_reopen_settled_answers(service):
    """One of our own packets of that hour is deleted after the last question."""
    await RawPacketRepository.create(raw_packet(9), NOW)
    await heard(service, raw_packet(1))
    service.test_clock.now += HOUR
    await service.prune()
    await RawPacketRepository.prune_older_than(NOW + 1)
    # Changing a setting keeps where it was, too.
    await configure(service, viewpoints=True, packet_days=2)
    await restart(service, later=60)
    answer = await traffic(service, extra=True)
    assert (answer.total_packets, answer.unknown) == (1, 0)
    await restart(service, later=12 * HOUR)
    answer = await traffic(service, extra=True)
    assert (answer.total_packets, answer.unknown) == (1, 0)


async def test_a_clock_that_was_ahead_does_not_stop_the_asking(service):
    service.test_clock.now += 30 * 86400
    await service.recheck()
    await restart(service, later=-30 * 86400)
    await heard(service, raw_packet(1))
    await RawPacketRepository.create(raw_packet(1), NOW)
    assert await merged(service) == 1


# ── the packets that were there before ──────────────────────────────────


async def test_stored_packets_are_counted_when_it_is_turned_on(service, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_ROWS", 4)
    await configure(service)
    await RawPacketRepository.create(raw_packet(0), NOW)
    await heard(service, *(raw_packet(n) for n in range(10)))
    await heard(service, raw_packet(1), key=OTHER)
    assert await total(service) == 0
    await configure(service, viewpoints=True)
    await filled(service)
    assert await total(service) == 10
    assert await total(service, extra=True) == 9
    assert (await traffic(service)).filling is False


async def test_counted_once_however_often_it_is_switched_or_restarted(service):
    await heard(service, raw_packet(1))
    await configure(service)
    await heard(service, raw_packet(2))
    await heard(service, raw_packet(1, ["b1"]), key=OTHER)
    for _ in range(2):
        await configure(service, viewpoints=True)
        await filled(service)
        await service.stop()
        await service.test_start()
        await filled(service)
    answer = await traffic(service)
    assert (answer.total_packets, answer.receptions) == (2, {KEY: 2, OTHER: 1})


async def test_it_says_that_it_is_still_counting(service):
    await configure(service)
    await heard(service, raw_packet(1))
    go = asyncio.Event()

    async def slow(hashes):
        await go.wait()
        return set()

    service._own_packets = slow
    turning_on = asyncio.create_task(configure(service, viewpoints=True))
    while service._filling is None:
        await asyncio.sleep(0)
    assert (await traffic(service)).filling is True
    go.set()
    await turning_on
    await filled(service)
    assert (await traffic(service)).filling is False


async def test_the_filling_enters_the_marker_and_is_not_marked_itself(service, monkeypatch):
    await configure(service)
    await heard(service, raw_packet(1))
    seen = []
    real = service_module.counts.count_stored

    async def spy(*args):
        seen.append(outbound_guard.is_handling_lan_data())
        return await real(*args)

    monkeypatch.setattr(service_module.counts, "count_stored", spy)
    await configure(service, viewpoints=True)
    await filled(service)
    assert seen and all(seen)
    assert not outbound_guard.is_handling_lan_data()


async def test_counts_and_packets_are_stored_together_or_not_at_all(service, test_db, monkeypatch):
    async def broken(*args):
        raise RuntimeError("no")

    monkeypatch.setattr(service_module.counts, "count_receptions", broken)
    await send(service, raw_packet(1))
    await flush(service)
    assert await count(test_db, "lan_receptions") == 0


# ── our own packets that are no longer stored ───────────────────────────


async def test_a_gap_is_an_hour_with_fewer_packets_than_were_counted(test_db):
    hour = NOW // HOUR * HOUR
    for number, when in enumerate((hour - HOUR, hour - 1, hour, hour + 5)):
        await RawPacketRepository.create(raw_packet(number), when)
    hours = [hour - 2 * HOUR, hour - HOUR, hour]
    assert await _own_radio_gaps(hours) == set()
    await RawPacketRepository.prune_older_than(hour - 1)
    assert await _own_radio_gaps(hours) == {hour - HOUR}
    assert await _own_radio_gaps([]) == set()


async def test_packets_our_radio_threw_away_are_not_counted_twice(service):
    """Retention took our copy of the older packets before viewpoints were turned on."""
    await configure(service)
    now = NOW
    await RawPacketRepository.create(raw_packet(1), now)
    await heard(service, raw_packet(1), raw_packet(2))
    service.test_clock.now = later = now + 6 * HOUR
    await RawPacketRepository.create(raw_packet(3), later)
    await heard(service, raw_packet(3), raw_packet(4))
    await RawPacketRepository.prune_older_than(now + 1)

    await configure(service, viewpoints=True)
    await filled(service)
    # 1 may be ours, 2 as well for all we know; 4 is not.
    answer = await traffic(service, extra=True)
    assert (answer.total_packets, answer.unknown) == (1, 2)
    assert answer.known_from == now // HOUR * HOUR + HOUR
    assert await merged(service) == 3
    # Through the observers alone they are all there.
    alone = await traffic(service)
    assert (alone.total_packets, alone.unknown, alone.known_from) == (4, 0, None)


async def test_asking_again_does_not_take_a_lost_packet_for_one_we_lack(service):
    """Our radio stored it after the observer's report, and it was deleted before we asked."""
    await heard(service, raw_packet(1), raw_packet(2))
    service.test_clock.now += 30
    await RawPacketRepository.create(raw_packet(1), service.test_clock.now)
    await RawPacketRepository.prune_older_than(service.test_clock.now + 1)
    answer = await traffic(service, extra=True)
    assert (answer.total_packets, answer.unknown) == (0, 2)


async def test_an_unknown_packet_that_our_radio_has_after_all(service):
    await configure(service)
    await RawPacketRepository.create(raw_packet(9), NOW)
    await heard(service, raw_packet(1))
    await RawPacketRepository.prune_older_than(NOW + 1)
    await configure(service, viewpoints=True)
    await filled(service)
    assert (await traffic(service, extra=True)).unknown == 1
    await RawPacketRepository.create(raw_packet(1), NOW + 60)
    service.test_clock.now += 60
    await heard(service, raw_packet(1, ["b1"]), key=OTHER)
    answer = await traffic(service, extra=True)
    assert (answer.total_packets, answer.unknown) == (0, 0)


async def test_it_says_how_far_the_counts_go_back(service):
    assert (await traffic(service)).counted_from is None
    await heard(service, raw_packet(1))
    service.test_clock.now += 3 * HOUR
    await heard(service, raw_packet(2), key=OTHER)
    first = NOW // HOUR * HOUR
    assert (await traffic(service)).counted_from == first
    assert (await traffic(service, OTHER)).counted_from == first + 3 * HOUR
    # Also when they lie before the window.
    assert (await traffic(service, start=NOW + 2 * HOUR)).counted_from == first


# ── the filling goes on, and stays out of the way ───────────────────────


async def test_the_filling_goes_on_after_an_error(service, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_ROWS", 4)
    monkeypatch.setattr(service_module, "BACKOFF_MIN", 0.01)
    await configure(service)
    await heard(service, *(raw_packet(n) for n in range(10)))
    real, calls = service_module.counts.count_stored, []

    async def locked(*args):
        calls.append((await traffic(service)).filling)
        if len(calls) in (2, 3):
            raise RuntimeError("database is locked")
        await real(*args)

    monkeypatch.setattr(service_module.counts, "count_stored", locked)
    await configure(service, viewpoints=True)
    await filled(service)
    assert await total(service) == 10
    assert calls == [True] * 5
    assert (await traffic(service)).filling is False


async def test_the_filling_rests_between_batches(service, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_ROWS", 2)
    await configure(service)
    await heard(service, *(raw_packet(n) for n in range(6)))
    rests = []
    real = asyncio.sleep

    async def sleep(seconds, *args):
        rests.append(seconds)
        await real(0)

    monkeypatch.setattr(service_module.asyncio, "sleep", sleep)
    await configure(service, viewpoints=True)
    await filled(service)
    assert len([seconds for seconds in rests if seconds >= service_module.REST_MIN_SECONDS]) >= 3


async def test_the_start_does_not_wait_for_our_own_radio(service):
    await heard(service, raw_packet(1))
    await service.stop()
    go = asyncio.Event()

    async def slow(hashes):
        await go.wait()
        return set(hashes)

    async def own_keys():
        return {OWN}

    await asyncio.wait_for(service.start(own_keys, slow, _own_radio_gaps), 2)
    # The answer does not wait either; it says that it is not complete.
    answer = await asyncio.wait_for(traffic(service, extra=True), 2)
    assert answer.filling is True
    go.set()
    await filled(service)
    answer = await traffic(service, extra=True)
    assert (answer.filling, answer.total_packets) == (False, 0)


# ── how long it stays ───────────────────────────────────────────────────


async def test_counts_go_with_the_status_history_not_with_the_packets(service, test_db):
    await configure(service, viewpoints=True, packet_days=1, history_days=5)
    await heard(service, raw_packet(1))
    service.test_clock.now += 2 * 86400
    await service.prune()
    assert await count(test_db, "lan_receptions") == 0
    start = NOW - NOW % HOUR
    assert (await traffic(service, start=start)).total_packets == 1
    service.test_clock.now += 4 * 86400
    await service.prune()
    assert await count(test_db, "lan_hourly_packets") == 0
    assert await count(test_db, "lan_hourly_receptions") == 0


async def test_the_longest_window_is_counted_from_its_first_hour(service):
    """The page opens it at the whole hour; what is kept starts there too."""
    await configure(service, viewpoints=True, history_days=1)
    service.test_clock.now += HOUR // 3
    for n in range(27):
        await heard(service, raw_packet(n))
        service.test_clock.now += HOUR
    await service.prune()
    start = (service.test_clock.now - 86400) // HOUR * HOUR
    answer = await traffic(service, start=start)
    assert answer.counted_from == start
    assert answer.total_packets == 24


async def test_at_most_so_many_count_rows(service, test_db, monkeypatch):
    monkeypatch.setattr(counts, "MAX_ROWS", 3)
    for n in range(5):
        await heard(service, raw_packet(n))
        service.test_clock.now += HOUR
    await service.prune()
    answer = await traffic(service, start=NOW - NOW % HOUR)
    assert [cell.bucket for cell in answer.cells] == [2, 3, 4]


async def test_a_deleted_observer_leaves_the_counts(service, test_db):
    await heard(service, raw_packet(1), raw_packet(2))
    await heard(service, raw_packet(2), raw_packet(3), key=OTHER)
    await service.delete_observer(KEY)
    assert await total(service, KEY) == 0
    assert await total(service, OTHER) == 2
    assert await total(service) == 2
    async with test_db.readonly() as conn:
        async with conn.execute(
            "SELECT DISTINCT heard_by FROM lan_hourly_packets UNION SELECT heard_by FROM lan_packets"
        ) as cursor:
            assert [row[0] for row in await cursor.fetchall()] == [counts.token(OTHER)]
    assert await count(test_db, "lan_hourly_receptions") == 1
    # Added again and heard again: counted again, once.
    await service.add_observer(KEY, name="Attic", color=None, enabled=True)
    await heard(service, raw_packet(2))
    assert await total(service) == 2
    assert await total(service, KEY) == 1


# ── the API ─────────────────────────────────────────────────────────────

TRAFFIC = "/api/lan-observers/traffic"


@pytest.fixture
async def api(service, monkeypatch):
    from app.main import app
    from app.routers import lan_observers

    monkeypatch.setattr(lan_observers, "lan_observer_service", service)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def test_the_traffic_answer(api, service):
    await RawPacketRepository.create(raw_packet(1), NOW)
    await heard(service, raw_packet(1), raw_packet(2))
    window = {"start_ts": NOW - HOUR, "end_ts": NOW + 1, "observer": [KEY, OTHER]}
    answer = (await api.get(TRAFFIC, params=window)).json()
    assert answer["data_source"] == "lan_observer"
    assert answer["receptions"] == {KEY: 2, OTHER: 0}
    assert (answer["total_packets"], answer["filling"]) == (2, False)
    [cell] = answer["cells"]
    assert cell == {
        "data_source": "lan_observer",
        "bucket": 1,
        "payload_type": "GROUP_TEXT",
        "route_type": "Flood",
        "hash_size": 1,
        "packets": 2,
    }
    extra = (await api.get(TRAFFIC, params=window | {"extra": True})).json()
    # Reports are about packets our own radio has too, so they are not in the extra.
    assert (extra["total_packets"], extra["receptions"]) == (1, {})


@pytest.mark.parametrize(
    "changes",
    [
        {"observer": []},
        {"observer": ["zz"]},
        {"observer": [KEY.upper()]},
        {"end_ts": NOW - 2 * HOUR},
        {"start_ts": NOW - 32 * 86400},
        {"bucket_seconds": 5400},
        {"bucket_seconds": 0},
    ],
)
async def test_a_wrong_question_is_refused(api, changes):
    window = {"start_ts": NOW - HOUR, "end_ts": NOW + 1, "observer": [KEY]} | changes
    assert (await api.get(TRAFFIC, params=window)).status_code == 422


async def test_packets_of_some_observers(api, service):
    await heard(service, raw_packet(1), raw_packet(2))
    await heard(service, raw_packet(3), key=OTHER)
    url = "/api/lan-observers/packets"

    async def keys(**params):
        page = (await api.get(url, params=params)).json()
        assert all(packet["data_source"] == "lan_observer" for packet in page["packets"])
        return [packet["public_key"] for packet in page["packets"]], page["next_cursor"]

    assert await keys() == ([OTHER, KEY, KEY], None)
    assert await keys(observer=KEY) == ([KEY, KEY], None)
    assert await keys(observer=[KEY, OTHER]) == ([OTHER, KEY, KEY], None)
    first, cursor = await keys(observer=KEY, limit=1)
    assert first == [KEY]
    assert await keys(observer=KEY, limit=5, before_id=cursor) == ([KEY], None)


# Holds no report of an observer itself: settings, the link, lists of the items below.
WITHOUT_SOURCE = {
    "LanObserverOverview",
    "LanObserverSettings",
    "LanObserverLink",
    "LanPacketPage",
}


def _models(annotation) -> list[type[BaseModel]]:
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return [annotation]
    return [model for part in get_args(annotation) for model in _models(part)]


def test_everything_the_api_returns_names_its_source():
    from app.routers.lan_observers import router

    waiting = [m for route in router.routes for m in _models(route.response_model)]
    seen: set[str] = set()
    while waiting:
        model = waiting.pop()
        if model.__name__ in seen:
            continue
        seen.add(model.__name__)
        if model.__name__ in WITHOUT_SOURCE:
            waiting += [m for f in model.model_fields.values() for m in _models(f.annotation)]
            continue
        field = model.model_fields.get(outbound_guard.SOURCE_KEY)
        assert field is not None, f"{model.__name__} does not name its source"
        assert field.default == outbound_guard.DataSource.LAN_OBSERVER
    assert seen >= WITHOUT_SOURCE | {"LanPacket", "LanObserver", "LanStatusSample", "LanTraffic"}


def test_an_answer_is_refused_at_every_way_out():
    from app.lan_observer.models import LanTraffic

    answer = LanTraffic(
        start_ts=0,
        end_ts=HOUR,
        bucket_seconds=HOUR,
        bucket_count=1,
        total_packets=0,
        receptions={},
        filling=False,
        counted_from=None,
        unknown=0,
        known_from=None,
        cells=[],
    )
    for payload in (answer, answer.model_dump(mode="json")):
        with pytest.raises(outbound_guard.LanDataRefused):
            outbound_guard.check_outbound(outbound_guard.OutboundPath.FANOUT, payload)
    outbound_guard.reset_refusals()
