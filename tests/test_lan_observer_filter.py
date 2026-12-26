"""LAN observers: the packet filter statistics of the ``filter`` topic. Receive-only.

The message is shaped like the DMC observer firmware's ``MQTTFilterStatsJson.h``, with
invented names and numbers, and fed straight into the handler. No broker, no radio.
"""

import asyncio
import json
from types import SimpleNamespace

import pytest

from app import outbound_guard
from app.companion_bridge.server import CompanionBridge
from app.fanout import community_mqtt
from app.fanout.manager import FanoutManager
from app.fanout.mqtt_base import BaseMqttPublisher
from app.lan_observer import filters, messages, repository
from app.lan_observer.messages import Rejected
from app.lan_observer.models import (
    LanFilterSample,
    LanFilterTotals,
    LanObserverSettingsUpdate,
)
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
NEW_RULES = {"forged", "air_gate"}


def message(without=(), totals=None, **changes) -> bytes:
    """The example message; ``totals`` changes counters, None takes one out."""
    data = json.loads(fixture("filter.json"))
    data["totals"] |= totals or {}
    data["totals"] = {k: v for k, v in data["totals"].items() if v is not None}
    return json.dumps({k: v for k, v in (data | changes).items() if k not in without}).encode()


def older_firmware(**changes) -> bytes:
    return message(without=NEW_RULES, totals=dict.fromkeys(NEW_RULES), **changes)


def read(payload: bytes):
    return messages.read_filter(payload, KEY).data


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
    assert data.totals.model_dump() == json.loads(fixture("filter.json"))["totals"]
    assert data.forged.model_dump() == {"listed": 52, "run": 3}
    assert data.air_gate.model_dump() == {
        "enabled": True,
        "limit": 10.5,
        "no_limit": False,
        "over": 1,
    }


def test_names_patterns_and_keys_are_not_kept():
    kept = read(fixture("filter.json")).model_dump_json()
    for private in ("invented", "A1B2", "pattern", "channels", "senders", "paths", "watch"):
        assert private not in kept


def test_older_firmware_reads_as_unknown_not_as_zero():
    data = read(older_firmware())
    assert data.totals.forged is data.totals.air_gate is None
    assert data.forged.model_dump() == {"listed": None, "run": None}
    assert set(data.air_gate.model_dump().values()) == {None}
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
    assert data.forged.model_dump() == {"listed": 4, "run": None}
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
    assert shown["data"]["forged"] == {"listed": 52, "run": 3}
    assert shown["data"]["air_gate"]["limit"] == 10.5


async def test_unknown_is_never_zero_from_message_to_api(service, fake_broker, api):  # noqa: F811
    await switch_on(service)
    assert await service.handle(TOPIC, older_firmware()) == "accepted"
    [observer] = (await api.get("/api/lan-observers")).json()["observers"]
    data = observer["filter"]["data"]
    assert data["totals"]["forged"] is data["totals"]["air_gate"] is None
    assert data["forged"] == {"listed": None, "run": None}
    assert data["air_gate"] == {"enabled": None, "limit": None, "no_limit": None, "over": None}
    [row] = (await api.get(f"/api/lan-observers/observers/{KEY}/filter-history")).json()
    assert row["forged"] is row["air_gate"] is None
    assert row["dropped"] > 0


async def test_no_limit_survives_the_database(service, fake_broker):  # noqa: F811
    await switch_on(service)
    await service.handle(TOPIC, message(air_gate={"enabled": True, "limit": None, "over": 0}))
    gate = (await only_observer(service)).filter.data.air_gate
    assert (gate.limit, gate.no_limit) == (None, True)


def test_all_drops_together_leaves_out_what_was_not_dropped():
    totals = LanFilterTotals(hops=1, rate=2, allow=100, forged=4)
    assert totals.dropped() == 7
    assert LanFilterTotals(allow=5).dropped() is None


async def test_history_is_light_and_ends(service, fake_broker):  # noqa: F811
    await switch_on(service)
    for minute in range(31):
        service.test_clock.now = NOW + minute * 60
        assert await service.handle(TOPIC, message(totals={"forged": minute})) == "accepted"
    rows = await service.filter_history(KEY, hours=24)
    assert 5 <= len(rows) <= 8  # not one per message
    assert [r.forged for r in rows] == sorted(r.forged for r in rows)
    assert (rows[0].uptime_secs, rows[0].boot_id) == (86400, 4711)

    service.test_clock.now = NOW + 8 * 86400
    await service.prune()
    assert await service.filter_history(KEY, hours=24 * 30) == []


async def test_rows_per_observer_are_capped(service, fake_broker, monkeypatch):  # noqa: F811
    """The days alone are no limit when the clock of this server was set back."""
    monkeypatch.setattr(filters, "MAX_ROWS", 5)
    await switch_on(service)
    for step in range(12):
        service.test_clock.now = NOW + step * 300
        await service.handle(TOPIC, message(totals={"forged": step}))
    rows = await service.filter_history(KEY, hours=24)
    assert [r.forged for r in rows] == [7, 8, 9, 10, 11]


async def test_a_restart_is_stored_as_it_was_reported(service, fake_broker):  # noqa: F811
    """No rate is worked out here: the browser needs the lower value to see the restart."""
    await switch_on(service)
    await service.handle(TOPIC, message(totals={"forged": 900}))
    service.test_clock.now += 300
    after = message(totals={"forged": 2}, uptime_secs=30, boot_id=9)
    assert await service.handle(TOPIC, after) == "accepted"
    rows = await service.filter_history(KEY, hours=24)
    assert [(r.forged, r.uptime_secs, r.boot_id) for r in rows] == [(900, 86400, 4711), (2, 30, 9)]


async def test_deleting_an_observer_deletes_its_filter_data(service, fake_broker, test_db):  # noqa: F811
    await switch_on(service)
    await service.handle(TOPIC, message())
    await service.delete_observer(KEY)
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT COUNT(*) FROM lan_filter_history") as cursor:
            assert (await cursor.fetchone())[0] == 0
    with pytest.raises(KeyError):
        await service.filter_history(KEY, hours=24)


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
    await service.filter_history(KEY, hours=24)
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
    row = LanFilterSample(received_at=1)
    with pytest.raises(outbound_guard.LanDataRefused):
        check_outbound(OutboundPath.MQTT_PUBLISH, row)
    with pytest.raises(outbound_guard.LanDataRefused):
        check_outbound(OutboundPath.MQTT_PUBLISH, row.model_dump())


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
