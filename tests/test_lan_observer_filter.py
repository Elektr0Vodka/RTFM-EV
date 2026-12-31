"""LAN observers: the packet filter statistics of the ``filter`` topic. Receive-only.

The message is shaped like the DMC observer firmware's ``MQTTFilterStatsJson.h``, with
invented names and numbers, and fed straight into the handler. No broker, no radio.
"""

import asyncio
import json
import typing
from types import SimpleNamespace

import pytest
from pydantic import BaseModel

from app import outbound_guard
from app.companion_bridge.server import CompanionBridge
from app.fanout import community_mqtt
from app.fanout.manager import FanoutManager
from app.fanout.mqtt_base import BaseMqttPublisher
from app.lan_observer import filters, messages, models, repository
from app.lan_observer.messages import Rejected
from app.lan_observer.models import LanFilterTotals, LanObserverSettingsUpdate
from app.outbound_guard import OutboundPath, check_outbound
from app.radio import RadioManager
from tests.test_lan_observer import (
    KEY,
    NOW,
    OTHER,
    STATUS_TOPIC,
    _fresh_counters,  # noqa: F401  (autouse fixture)
    api,  # noqa: F401  (fixture)
    events,  # noqa: F401  (fixture)
    fake_broker,  # noqa: F401  (fixture)
    fixture,
    only_observer,
    service,  # noqa: F401  (fixture)
    wait_for,
)

TOPIC = f"meshcore/XYZ/{KEY.upper()}/filter"
NEW_RULES = {"forged", "forged_dm", "air_gate", "rules"}


def message(without=(), totals=None, **changes) -> bytes:
    """The example message; ``totals`` changes counters, None takes one out."""
    data = json.loads(fixture("filter.json"))
    data["totals"] |= totals or {}
    data["totals"] = {k: v for k, v in data["totals"].items() if v is not None}
    return json.dumps({k: v for k, v in (data | changes).items() if k not in without}).encode()


def older_firmware(totals=None, **changes) -> bytes:
    totals = dict.fromkeys(NEW_RULES - {"rules"}) | (totals or {})
    return message(without=NEW_RULES, totals=totals, **changes)


def read(payload: bytes):
    return messages.read_filter(payload, KEY).data


def values(dumped: dict) -> dict:
    """What the observer reported, without the source that is put with it."""
    assert dumped["data_source"] == "lan_observer"
    return {name: value for name, value in dumped.items() if name != "data_source"}


async def switch_on(service, **changes):  # noqa: F811
    fields = {"enabled": True, "broker_host": "broker.lan", "read_filter": True} | changes
    await service.save_settings(LanObserverSettingsUpdate(**fields))


# ── reading a message ───────────────────────────────────────────────────


def test_all_fields():
    report = messages.read_filter(fixture("filter.json"), KEY)
    assert (report.name, report.reported_at) == ("Attic Observer", 1798107334)
    data = report.data
    assert (data.enabled, data.dryrun, data.uptime_secs, data.boot_id, data.air_ms) == (
        True,
        False,
        86400,
        4711,
        214500,
    )
    # Every counter of the firmware is known here, and none is mixed up.
    assert values(data.totals.model_dump()) == json.loads(fixture("filter.json"))["totals"]
    assert values(data.forged.model_dump()) == {"listed": 52, "run": 3, "dm": True}
    assert values(data.air_gate.model_dump()) == {
        "enabled": True,
        "limit": 10.5,
        "no_limit": False,
        "over": 1,
    }


def test_names_patterns_and_keys_are_not_kept():
    kept = read(fixture("filter.json")).model_dump_json()
    for private in ("invented", "A1B2", "pattern", "channels", "paths", "watch"):
        assert private not in kept
    # The one place with these names has only numbers.
    assert values(json.loads(kept)["rules"]) == {
        "senders": 9,
        "senders_max": 64,
        "texts": 12,
        "texts_max": 32,
        "cut": 3,
    }
    assert "senders" not in json.loads(kept)


def test_older_firmware_reads_as_unknown_not_as_zero():
    data = read(older_firmware())
    assert data.totals.forged is data.totals.forged_dm is data.totals.air_gate is None
    assert values(data.forged.model_dump()) == {"listed": None, "run": None, "dm": None}
    assert set(values(data.air_gate.model_dump()).values()) == {None}
    assert set(values(data.rules.model_dump()).values()) == {None}
    assert data.totals.path == 412


def test_a_zero_stays_a_zero():
    data = read(
        message(
            totals={"forged": 0, "air_gate": 0},
            forged={"listed": 0, "run": 3},
            air_gate={"enabled": False, "limit": 10, "over": 0},
        )
    )
    assert (data.totals.forged, data.totals.air_gate, data.forged.listed) == (0, 0, 0)
    assert (data.air_gate.enabled, data.air_gate.over) == (False, 0)


@pytest.mark.parametrize(
    ("gate", "limit", "no_limit"),
    [
        ({"enabled": True, "limit": None}, None, True),
        ({"enabled": True, "limit": 10}, 10.0, False),
        ({"enabled": True, "limit": 2.7}, 2.7, False),
        ({"enabled": True}, None, None),
        ({}, None, None),
        # Ours, so the sender cannot say it.
        ({"no_limit": True}, None, None),
    ],
)
def test_no_limit_is_not_the_same_as_unknown(gate, limit, no_limit):
    data = read(message(air_gate=gate))
    assert (data.air_gate.limit, data.air_gate.no_limit) == (limit, no_limit)


def test_part_of_a_rule_leaves_the_rest_unknown():
    data = read(message(forged={"listed": 4}, totals={"forged": None}))
    assert values(data.forged.model_dump()) == {"listed": 4, "run": None, "dm": None}
    assert data.totals.forged is None


@pytest.mark.parametrize(
    "changes",
    [
        {"totals": None},
        {"totals": [1]},
        {"totals": "many"},
        {"totals": {"hops": "3"}},
        {"totals": {"hops": True}},
        {"totals": {"hops": 1.5}},
        {"totals": {"hops": -1}},
        {"totals": {"forged": 2**40}},
        {"totals": {"air_gate": {}}},
        {"enabled": 1},
        {"dryrun": "no"},
        {"uptime_secs": -5},
        {"boot_id": "x"},
        {"air_ms": 10**30},
        {"forged": None},
        {"forged": 3},
        {"forged": {"listed": "52"}},
        {"forged": {"run": 10**6}},
        {"forged": {"dm": 1}},
        {"totals": {"forged_dm": -1}},
        {"rules": {"senders": "9"}},
        {"rules": {"cut": -1}},
        {"rules": [9, 64]},
        {"air_gate": []},
        {"air_gate": {"enabled": 1}},
        {"air_gate": {"limit": "10"}},
        {"air_gate": {"limit": True}},
        {"air_gate": {"limit": 101}},
        {"air_gate": {"limit": -1}},
        {"air_gate": {"over": 0.5}},
        {"origin": 5},
    ],
)
def test_a_wrong_field_refuses_the_message(changes):
    data = json.loads(fixture("filter.json")) | changes
    with pytest.raises(Rejected) as rejected:
        read(json.dumps(data).encode())
    assert rejected.value.reason == "wrong_field"


def test_a_message_without_counters_is_refused():
    with pytest.raises(Rejected, match="wrong_field"):
        read(message(without={"totals"}))


@pytest.mark.parametrize("value", ["NaN", "Infinity", "-Infinity"])
@pytest.mark.parametrize("place", ['"limit": 10.5', '"boot_id": 4711', '"path": 412'])
def test_nan_and_infinity_are_refused(value, place):
    text = fixture("filter.json").decode()
    assert place in text
    with pytest.raises(Rejected, match="not_json"):
        read(text.replace(place, f"{place.split(':')[0]}: {value}").encode())


def test_a_number_too_large_for_a_float_is_refused():
    text = fixture("filter.json").decode().replace('"limit": 10.5', '"limit": 1e999')
    with pytest.raises(Rejected, match="wrong_field"):
        read(text.encode())


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        (b"", "not_json"),
        (b"[]", "not_json"),
        (b"{", "not_json"),
        (b"\xff\xfe", "not_json"),
        (b"[" * 16_000, "not_json"),
        (message(junk=json.loads("[" * 50 + "]" * 50)), "wrong_field"),
        (b" " * 70_000, "too_large"),
        (message(junk="x" * 17_000), "too_large"),
        (message(origin_id=OTHER), "wrong_origin"),
    ],
)
def test_junk_is_refused(payload, reason):
    with pytest.raises(Rejected) as rejected:
        read(payload)
    assert rejected.value.reason == reason


def test_the_largest_message_of_the_firmware_fits():
    """About 10.2 KB, in a buffer of 12 KB."""
    assert read(message(junk="x" * (12_288 - len(message()) - 12))).totals.path == 412


# ── the switch ──────────────────────────────────────────────────────────


def test_the_topic_is_asked_for_only_when_it_is_read():
    assert not any("filter" in t for t in messages.subscriptions("p", packets=True))
    asked = messages.subscriptions("p", packets=False, filters=True)
    assert [t for t in asked if t.endswith("/filter")] == ["p/+/filter", "p/+/+/filter"]
    assert not any(t.endswith("/packets") for t in asked)


async def test_off_by_default_and_then_not_subscribed(service, fake_broker):  # noqa: F811
    assert (await service.overview()).settings.read_filter is False
    await switch_on(service, read_filter=False)
    await wait_for(lambda: service.link().state == "connected")
    assert not any("filter" in t for t in fake_broker.opened[-1].topics)
    # One that comes in anyway is not looked at.
    assert await service.handle(TOPIC, fixture("filter.json")) == "other_topic"
    observer = await only_observer(service)
    assert observer.filter is observer.last_seen is None


async def test_the_switch_connects_again_with_the_topic(service, fake_broker):  # noqa: F811
    await switch_on(service, read_filter=False)
    await wait_for(lambda: service.link().state == "connected")
    await switch_on(service)
    await wait_for(lambda: len(fake_broker.opened) == 2 and fake_broker.opened[1].topics)
    assert "meshcore/+/+/filter" in fake_broker.opened[1].topics
    # It lives through a restart.
    assert (await repository.LanObserverRepository.get_settings()).read_filter is True
    await switch_on(service, read_filter=False)
    assert await service.handle(TOPIC, fixture("filter.json")) == "other_topic"


async def test_an_observer_that_is_switched_off_or_not_listed_is_not_read(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
):
    await switch_on(service)
    other = f"meshcore/XYZ/{OTHER}/filter"
    assert await service.handle(other, message(origin_id=OTHER)) == "not_listed"
    assert await service.handle(TOPIC, message(), retained=True) == "retained"
    await service.update_observer(KEY, enabled=False)
    assert await service.handle(TOPIC, message()) == "disabled"
    assert (await only_observer(service)).filter is None


# ── what is stored ──────────────────────────────────────────────────────


async def test_the_newest_values_over_the_api(service, fake_broker, api):  # noqa: F811
    await switch_on(service)
    assert await service.handle(TOPIC, message()) == "accepted"
    [observer] = (await api.get("/api/lan-observers")).json()["observers"]
    assert observer["last_seen"] == NOW
    shown = observer["filter"]
    assert (shown["received_at"], shown["reported_at"]) == (NOW, 1798107334)
    assert shown["data"]["totals"]["forged"] == 17
    assert values(shown["data"]["forged"]) == {"listed": 52, "run": 3, "dm": True}
    assert shown["data"]["air_gate"]["limit"] == 10.5


async def test_unknown_is_never_zero_from_message_to_api(service, fake_broker, api):  # noqa: F811
    await switch_on(service)
    assert await service.handle(TOPIC, older_firmware()) == "accepted"
    [observer] = (await api.get("/api/lan-observers")).json()["observers"]
    data = observer["filter"]["data"]
    assert data["totals"]["forged"] is data["totals"]["air_gate"] is None
    assert values(data["forged"]) == {"listed": None, "run": None, "dm": None}
    assert values(data["air_gate"]) == {
        "enabled": None,
        "limit": None,
        "no_limit": None,
        "over": None,
    }
    service.test_clock.now += 300
    await service.handle(TOPIC, older_firmware(totals={"path": 512}))
    [row] = (await api.get(f"/api/lan-observers/observers/{KEY}/filter-history")).json()
    assert row["forged"] is row["forged_dm"] is row["air_gate"] is None
    assert row["dropped"] == 1200  # 100 in 5 minutes


async def test_no_limit_survives_the_database(service, fake_broker):  # noqa: F811
    await switch_on(service)
    await service.handle(TOPIC, message(air_gate={"enabled": True, "limit": None, "over": 0}))
    gate = (await only_observer(service)).filter.data.air_gate
    assert (gate.limit, gate.no_limit) == (None, True)


def test_all_drops_together_leaves_out_what_was_not_dropped():
    totals = LanFilterTotals(hops=1, rate=2, allow=100, forged=4)
    assert totals.dropped() == 7
    assert LanFilterTotals(allow=5).dropped() is None


async def feed(service, reports, start=NOW):  # noqa: F811
    """One report every 5 minutes; uptime goes on unless it is given."""
    for step, changes in enumerate(reports):
        service.test_clock.now = start + step * 300
        payload = message(**({"uptime_secs": 1000 + step * 300} | changes))
        assert await service.handle(TOPIC, payload) == "accepted"


async def stored(test_db) -> list[dict]:
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT * FROM lan_filter_history ORDER BY received_at") as cursor:
            return [dict(row) for row in await cursor.fetchall()]


async def test_history_is_light_and_ends(service, fake_broker, test_db):  # noqa: F811
    await switch_on(service)
    for minute in range(31):
        service.test_clock.now = NOW + minute * 60
        assert await service.handle(TOPIC, message(totals={"forged": minute})) == "accepted"
    rows = await stored(test_db)
    assert 5 <= len(rows) <= 8  # not one per message
    assert [r["forged"] for r in rows] == sorted(r["forged"] for r in rows)
    assert (rows[0]["uptime_secs"], rows[0]["boot_id"], rows[0]["dryrun"]) == (86400, 4711, 0)

    service.test_clock.now = NOW + 8 * 86400
    await service.prune()
    assert await stored(test_db) == []


async def test_rows_per_observer_are_capped(service, fake_broker, test_db, monkeypatch):  # noqa: F811
    """The days alone are no limit when the clock of this server was set back."""
    monkeypatch.setattr(filters, "MAX_ROWS", 5)
    await switch_on(service)
    await feed(service, [{"totals": {"forged": step}} for step in range(12)])
    assert [r["forged"] for r in await stored(test_db)] == [7, 8, 9, 10, 11]


async def test_drops_per_hour(service, fake_broker):  # noqa: F811
    await switch_on(service)
    await feed(service, [{"totals": {"forged": 10}}, {"totals": {"forged": 40}}])
    [point] = await service.filter_rates(KEY, hours=24)
    assert (point.start, point.time, point.dry_run) == (NOW, NOW + 300, False)
    assert (point.dropped, point.forged, point.air_gate) == (360, 360, 0)
    assert point.forged_dm == 0


async def test_dropped_direct_messages_per_hour(service, fake_broker, test_db):  # noqa: F811
    await switch_on(service)
    await feed(service, [{"totals": {"forged_dm": 10}}, {"totals": {"forged_dm": 40}}])
    assert [r["forged_dm"] for r in await stored(test_db)] == [10, 40]
    [point] = await service.filter_rates(KEY, hours=24)
    assert (point.dropped, point.forged, point.forged_dm) == (360, 0, 360)


async def test_firmware_without_the_direct_message_option(service, fake_broker, test_db):  # noqa: F811
    """It has the rule itself, so only the two newer values are unknown."""
    without = {"forged": {"listed": 52, "run": 3}, "totals": {"forged_dm": None}}
    data = read(message(**without))
    assert (data.forged.listed, data.forged.run, data.forged.dm) == (52, 3, None)
    assert (data.totals.forged, data.totals.forged_dm) == (17, None)
    await switch_on(service)
    more = without | {"totals": {"forged_dm": None, "forged": 47}}
    updated = {"totals": {"forged": 47, "forged_dm": 5000}}
    await feed(service, [without, more, updated])
    assert [r["forged_dm"] for r in await stored(test_db)] == [None, None, 5000]
    # An update that adds the counter is no burst of drops.
    [point] = await service.filter_rates(KEY, hours=24)
    assert (point.dropped, point.forged, point.forged_dm) == (360, 360, None)


@pytest.mark.parametrize(
    "second",
    [
        {"totals": {"forged": 3}},  # statistics cleared
        {"totals": {"forged": 900, "forged_dm": 3}},
        {"totals": {"forged": 900}, "uptime_secs": 5},
        # Down for long enough that uptime and counters are higher again.
        {"totals": {"forged": 900}, "boot_id": 9},
        {"totals": {"forged": 900}, "dryrun": True},
        # Another set of counters, though the total went up.
        {"totals": {"forged": 90_000, "loop": None}},
    ],
)
async def test_reports_that_do_not_compare_give_no_point(service, fake_broker, second):  # noqa: F811
    await switch_on(service)
    after = second | {"totals": second["totals"] | {"path": 415}}
    if "uptime_secs" in second:
        after["uptime_secs"] = 305
    await feed(service, [{"totals": {"forged": 40}}, second, after])
    [point] = await service.filter_rates(KEY, hours=24)
    # It goes on after it, and the start shows what is missing.
    assert (point.start, point.time, point.dropped) == (NOW + 300, NOW + 600, 36)
    assert point.dry_run is second.get("dryrun", False)


async def test_a_report_that_lacks_counters_makes_no_spike(service, fake_broker):  # noqa: F811
    await switch_on(service)
    await feed(service, [{"totals": {"rate": 100_000}}])
    service.test_clock.now += 300
    data = json.loads(message(uptime_secs=1300)) | {"totals": {"hops": 200}}
    assert await service.handle(TOPIC, json.dumps(data).encode()) == "accepted"
    await feed(
        service,
        [
            {"totals": {"rate": 100_010}, "uptime_secs": 1600},
            {"totals": {"rate": 100_020}, "uptime_secs": 1900},
        ],
        start=NOW + 600,
    )
    points = await service.filter_rates(KEY, hours=24)
    assert [(p.time, p.dropped) for p in points] == [(NOW + 900, 120)]


async def test_a_dry_run_is_a_stretch_of_its_own(service, fake_broker):  # noqa: F811
    """Also inside one bucket of a long period, where real and would-be drops add up apart."""
    await switch_on(service)
    dry = [False] * 3 + [True] * 3 + [False] * 2
    await feed(
        service,
        [{"dryrun": on, "totals": {"path": 1000 + step * 25}} for step, on in enumerate(dry)],
    )
    for hours in (24, 24 * 90):
        points = await service.filter_rates(KEY, hours=hours)
        assert {p.dropped for p in points} == {300}
        assert {p.dry_run for p in points} == {False, True}
    assert [(p.time - NOW, p.dry_run) for p in await service.filter_rates(KEY, hours=24)] == [
        (300, False),
        (600, False),
        (1200, True),
        (1500, True),
        (2100, False),
    ]


async def test_rows_without_their_counters_do_not_compare(service, fake_broker, test_db):  # noqa: F811
    """From before they were stored: a report that lacked some made a spike."""
    await switch_on(service)
    async with test_db.tx() as conn:
        await conn.executemany(
            "INSERT INTO lan_filter_history (public_key, received_at, dropped, counters) "
            "VALUES (?, ?, ?, ?)",
            [
                (KEY, NOW - 1200 + i * 240, dropped, counters)
                for i, (dropped, counters) in enumerate(
                    [(100_000, None), (200, None), (100_010, None), (100_020, 1), (100_030, 1)]
                )
            ],
        )
    points = await service.filter_rates(KEY, hours=24)
    assert [(p.time, p.dropped) for p in points] == [(NOW - 240, 150)]


@pytest.mark.parametrize("step", [25, 0])
async def test_a_short_dry_run_is_told_when_something_was_dropped(service, fake_broker, step):  # noqa: F811
    """One dry report has no point of its own, and nobody knows on which side a drop was."""
    await switch_on(service)
    reports = [
        {"dryrun": dry, "totals": {"path": 1000 + i * step}}
        for i, dry in enumerate([False, False, True, False, False])
    ]
    await feed(service, reports)
    points = await service.filter_rates(KEY, hours=24)
    assert [p.dry_run for p in points] == [False, False]
    first, last = points
    assert first.switched is None
    # Seen in the report before the last one, the first that was no dry run again.
    assert last.switched == (last.start if step else None)


async def fill(test_db, rows: int, now: int) -> None:
    """Reports every 240 s up to ``now``, 10 drops each, with one restart in the middle."""
    async with test_db.tx() as conn:
        await conn.executemany(
            "INSERT INTO lan_filter_history (public_key, received_at, uptime_secs, boot_id, "
            "dropped, forged, air_gate, dryrun, counters) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 1)",
            [
                (KEY, now - (rows - 1 - i) * 240, i * 240, i >= rows // 2, i * 10, i)
                for i in range(rows)
            ],
        )


async def test_a_long_period_is_a_few_hundred_points(service, fake_broker, test_db, api):  # noqa: F811
    await switch_on(service, history_days=90)
    await fill(test_db, 32_400, NOW)
    path = f"/api/lan-observers/observers/{KEY}/filter-history?hours={24 * 90}"
    answer = await api.get(path)
    points = answer.json()
    assert 300 < len(points) <= filters.RATE_POINTS + 1
    assert len(answer.content) < 100_000
    # The restart in the middle is still there, in every period.
    restart = NOW - (32_400 - 1 - 16_200) * 240
    assert {p["reset"] for p in points} == {None, restart}
    first = next(p for p in points if p["reset"])
    assert first["bucket"] <= restart <= first["time"]
    # Averages, so nothing is lost or counted twice.
    assert {p["dropped"] for p in points} == {150}
    assert {p["forged"] for p in points} == {15}
    # Only new ones: the last bucket again, because it was not full.
    newer = (await api.get(f"{path}&after={points[-1]['bucket']}")).json()
    assert newer == [points[-1] | {"reset": None}]  # the restart is not in this answer


async def test_asking_again_gives_the_same_as_asking_once(service, fake_broker, test_db):  # noqa: F811
    await switch_on(service)
    await fill(test_db, 700, NOW)
    first = await service.filter_rates(KEY, hours=48)
    service.test_clock.now = NOW + 7200
    async with test_db.tx() as conn:
        await conn.execute(
            "INSERT INTO lan_filter_history SELECT public_key, received_at + 1200, uptime_secs, "
            "boot_id, dropped + 50, forged, air_gate, dryrun, counters, forged_dm FROM lan_filter_history "
            "WHERE received_at = ?",
            (NOW,),
        )
    last = first[-1].bucket
    newer = await service.filter_rates(KEY, hours=48, after=last)
    whole = await service.filter_rates(KEY, hours=48)
    since = whole[0].bucket

    def without_reset(points):  # an answer only knows those in its own time
        return [p.model_copy(update={"reset": None}) for p in points]

    joined = [p for p in first if since <= p.bucket < last] + newer
    assert without_reset(joined) == without_reset(whole)
    assert max(p.reset or 0 for p in joined) == max(p.reset or 0 for p in whole) > 0


async def test_removing_old_rows_uses_the_key(test_db):
    async with test_db.readonly() as conn:
        async with conn.execute(
            "EXPLAIN QUERY PLAN DELETE FROM lan_filter_history WHERE public_key IN "
            "(SELECT public_key FROM lan_observers) AND received_at < 5"
        ) as cursor:
            plan = " ".join(row["detail"] for row in await cursor.fetchall())
    assert "SEARCH lan_filter_history USING PRIMARY KEY" in plan
    assert "SCAN lan_filter_history" not in plan


async def test_a_removed_observer_gets_no_new_row(test_db):
    """``prune`` goes by the list, so such a row would stay for ever."""
    await filters.save(KEY, read(message()), name=None, reported_at=None, now=NOW)
    assert await stored(test_db) == []


async def test_switched_off_nothing_is_shown_and_it_ages_out(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
    events,  # noqa: F811
    api,  # noqa: F811
    test_db,
):
    await switch_on(service)
    await feed(service, [{}, {}])
    await switch_on(service, read_filter=False)
    events.clear()
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"
    await wait_for(lambda: events)
    assert events[0][1]["observer"]["filter"] is None
    [observer] = (await api.get("/api/lan-observers")).json()["observers"]
    assert observer["filter"] is None
    assert observer["status"] is not None
    path = f"/api/lan-observers/observers/{KEY}/filter-history"
    assert (await api.get(path)).json() == []

    # Switched on again it is back, until it is older than the history.
    await switch_on(service)
    assert (await only_observer(service)).filter is not None
    await switch_on(service, read_filter=False)
    service.test_clock.now = NOW + 8 * 86400
    await service.prune()
    assert await stored(test_db) == []
    async with test_db.readonly() as conn:
        async with conn.execute(
            "SELECT filter_stats, filter_received_at, filter_reported_at, status IS NOT NULL "
            "FROM lan_observers"
        ) as cursor:
            assert [tuple(row) for row in await cursor.fetchall()] == [(None, None, None, 1)]


async def test_deleting_an_observer_deletes_its_filter_data(service, fake_broker, test_db):  # noqa: F811
    await switch_on(service)
    await service.handle(TOPIC, message())
    await service.delete_observer(KEY)
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT COUNT(*) FROM lan_filter_history") as cursor:
            assert (await cursor.fetchone())[0] == 0
    with pytest.raises(KeyError):
        await service.filter_rates(KEY, hours=24)


async def test_the_history_of_an_unknown_observer_is_404(api):  # noqa: F811
    path = f"/api/lan-observers/observers/{OTHER}/filter-history"
    assert (await api.get(path)).status_code == 404


# ── the other topics go on ──────────────────────────────────────────────


async def test_bad_and_too_many_filter_messages_leave_the_status_alone(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
):
    await switch_on(service)
    await service.handle(TOPIC, message())
    before = (await only_observer(service)).filter
    outcomes = {await service.handle(TOPIC, b"{broken") for _ in range(200)}
    assert outcomes == {"not_json", "rate_limited"}
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"
    observer = await only_observer(service)
    assert observer.filter == before
    assert observer.status.data.battery_mv == 4012


async def test_an_error_while_storing_does_not_get_out(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
    monkeypatch,
    caplog,
):
    async def broken(*args, **kwargs):
        raise RuntimeError("Attic Observer 412")

    await switch_on(service)
    monkeypatch.setattr(filters, "save", broken)
    assert await service.handle(TOPIC, message()) == "error"
    assert "412" not in caplog.text
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"


# ── nothing leaves ──────────────────────────────────────────────────────


@pytest.fixture
def ways_out(monkeypatch) -> list[str]:
    """Every place that hands something to the radio, a broker or an integration."""
    used: list[str] = []

    def note(name: str):
        async def used_async(*args, **kwargs):
            used.append(name)

        return used_async

    for name in dir(FanoutManager):
        if name.startswith("broadcast_"):
            monkeypatch.setattr(FanoutManager, name, note(f"fanout {name}"))
    monkeypatch.setattr(FanoutManager, "_dispatch_matching", note("fanout"))
    monkeypatch.setattr(BaseMqttPublisher, "publish", note("mqtt publish"))
    monkeypatch.setattr(RadioManager, "_acquire_operation_lock", note("radio"))
    monkeypatch.setattr(CompanionBridge, "on_event", lambda *a, **k: used.append("phone app"))
    monkeypatch.setattr(
        "app.websocket.broadcast_event", lambda *a, **k: used.append("broadcast_event")
    )
    return used


async def test_a_filter_message_only_reaches_the_browser(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
    events,  # noqa: F811
    ways_out,
):
    """Read, stored, shown and pruned: one browser event of the LAN page, and nothing else."""
    await switch_on(service)
    events.clear()
    assert await service.handle(TOPIC, message()) == "accepted"
    await service.overview()
    await service.filter_rates(KEY, hours=24)
    await service.prune()
    await wait_for(lambda: events)
    assert [event for event, _ in events] == ["lan_observer"]
    [(_, shown)] = events
    assert shown["observer"]["data_source"] == "lan_observer"
    assert ways_out == []
    assert outbound_guard.refusals() == {}


@pytest.mark.parametrize("path", list(OutboundPath))
async def test_code_that_would_pass_it_on_is_refused(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
    monkeypatch,
    path,
):
    """Put a sender in the middle of the handling: each way out stops it."""
    await switch_on(service)

    async def forward(*args, **kwargs):
        check_outbound(path)

    monkeypatch.setattr(filters, "save", forward)
    assert await service.handle(TOPIC, message()) == "refused"
    assert outbound_guard.refusals() == {path.value: 1}


async def test_the_apps_own_filter_message_cannot_be_sent_from_here(
    service,  # noqa: F811
    fake_broker,  # noqa: F811
    monkeypatch,
):
    """The host repeater's ``filter`` topic goes the other way; through the real publisher."""
    await switch_on(service)
    sent: list[str] = []

    async def publish(topic, *args, **kwargs):
        sent.append(topic)

    publisher = community_mqtt.CommunityMqttPublisher()
    publisher._client, publisher.connected = SimpleNamespace(publish=publish), True

    async def forward(key, data, **kwargs):
        await publisher.publish(f"meshcore/XYZ/{key}/filter", data.model_dump())

    monkeypatch.setattr(filters, "save", forward)
    assert await service.handle(TOPIC, message()) == "refused"
    assert sent == []
    await publisher.publish("meshcore/XYZ/ours/filter", {})  # without the marker it does send
    assert sent == ["meshcore/XYZ/ours/filter"]


async def test_other_tables_stay_untouched(service, fake_broker, test_db):  # noqa: F811
    async def rows():
        found = {}
        async with test_db.readonly() as conn:
            async with conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'lan_%'"
            ) as cursor:
                tables = [row[0] for row in await cursor.fetchall()]
            for table in tables:
                async with conn.execute(f'SELECT * FROM "{table}"') as cursor:
                    found[table] = [tuple(row) for row in await cursor.fetchall()]
        return found

    await switch_on(service)
    before = await rows()
    assert len(before) > 50
    assert await service.handle(TOPIC, message()) == "accepted"
    assert await rows() == before


def test_what_is_read_says_where_it_came_from():
    """So the guard refuses it by its content as well."""
    row = models.LanFilterRate(bucket=0, start=1, time=2)
    report = read(message())
    status = models.LanStatus(battery_mv=4000)
    for part in (row, report, report.totals, report.forged, status):
        dumped = part.model_dump(mode="json")
        for payload in (part, dumped, {"a": [{"b": dumped}]}, {"a": (part,)}, [part]):
            with pytest.raises(outbound_guard.LanDataRefused):
                check_outbound(OutboundPath.MQTT_PUBLISH, payload)


def test_a_message_cannot_say_another_source():
    assert read(message(data_source="own_radio")).data_source == "lan_observer"


def _parts(model: type[BaseModel]) -> set[type]:
    """The models inside this one, at any depth."""

    def models_in(annotation) -> set[type]:
        if isinstance(annotation, type) and issubclass(annotation, BaseModel):
            return {annotation} | _parts(annotation)
        return set().union(*(models_in(part) for part in typing.get_args(annotation)))

    return set().union(*(models_in(field.annotation) for field in model.model_fields.values()))


def test_everything_that_holds_something_an_observer_sent_names_its_source():
    """A part taken out of an answer is refused as well, not only the whole."""
    ours = {models.LanObserverSettings, models.LanObserverSettingsUpdate, models.LanObserverLink}
    ours |= {models.LanObserverCreate, models.LanObserverUpdate, models.LanPacketLookup}
    every = {
        model
        for model in vars(models).values()
        if isinstance(model, type)
        and issubclass(model, BaseModel)
        and model is not BaseModel
        and not model.__name__.startswith("_")
    }
    assert models.LanFilterSnapshot in _parts(models.LanObserverOverview)
    silent = {
        model.__name__
        for model in every - ours
        if "data_source" not in model.model_fields | model.model_computed_fields
    }
    assert silent == set()
    # What is handed on as a dict has only its fields.
    snapshots = {models.LanStatusSnapshot, models.LanConfigSnapshot, models.LanFilterSnapshot}
    assert all("data_source" in model.model_fields for model in snapshots)


async def test_the_newest_report_is_refused_outside_the_handler(service, fake_broker):  # noqa: F811
    """Read back later, by code that does not run inside the marker."""
    await switch_on(service)
    await service.handle(TOPIC, message())
    await service.handle(STATUS_TOPIC, fixture("status.json"))
    observer = await only_observer(service)
    for part in (observer.filter, observer.status):
        for payload in (part, part.model_dump(), part.data, part.data.model_dump()):
            with pytest.raises(outbound_guard.LanDataRefused):
                await FanoutManager().broadcast_raw(payload)


async def test_the_ways_out_above_do_notice(ways_out, monkeypatch):
    """Else an empty list proves nothing."""
    from app import websocket
    from app.radio import radio_manager

    websocket.broadcast_event("message", {})
    await FanoutManager().broadcast_raw({})
    await community_mqtt.CommunityMqttPublisher().publish("t", {})
    async with asyncio.timeout(5):
        await radio_manager._acquire_operation_lock("x", blocking=True)
    CompanionBridge().on_event("message", {})
    assert ways_out == [
        "broadcast_event",
        "fanout broadcast_raw",
        "mqtt publish",
        "radio",
        "phone app",
    ]
