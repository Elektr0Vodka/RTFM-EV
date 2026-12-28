"""Host repeater: armed mode and shadow mode each have their own allowances.

Shadow mode relays nothing, so what it lets through may not use up what an armed repeater
still has, and the other way round nothing it does gives an armed repeater a fresh start.
What was really heard counts in both.
"""

import time

import pytest

from app.services.host_repeater_settings import FlowLimits, HostRepeaterSettings, KeyRule
from tests.test_host_repeater_dmc_filter import public
from tests.test_host_repeater_engine import FLOOD, GRP_TXT, REQ, frame
from tests.test_host_repeater_node_rules import (
    ADVERT,
    ALICE,
    PATH,
    RESPONSE,
    hear,
    login,
    packet,
    request,
    runtime_with,
    stamped,
)
from tests.test_host_repeater_node_rules import _any_signature as _any_signature
from tests.test_host_repeater_tx import setup as setup
from tests.test_host_repeater_tx import snap

ONE_AN_HOUR = {"throttle_seconds": 3600}


def advert() -> bytes:
    return packet(ADVERT, ALICE)


def channel_message() -> bytes:
    return packet(GRP_TXT, b"\x42")


def spam() -> bytes:
    text = b"Bob: spam %d" % time.perf_counter_ns()
    return frame(FLOOD, GRP_TXT, 1, b"\x77", public(text, int(time.time())))


def limits(name: str) -> dict:
    types = {k: {"hops_max": 64, "rate_limit": 0, "rate_secs": 60} for k in _TYPES}
    return {"filter_types": types | {name: {"hops_max": 64, "rate_limit": 1, "rate_secs": 3600}}}


_TYPES = HostRepeaterSettings().filter_types
_POLICY = {
    "enabled": True,
    "rules": [
        {
            "id": "slow",
            "if": {"field": "payload_type", "op": "equals", "value": REQ},
            "then": {"action": "drop", **ONE_AN_HOUR},
        }
    ],
}

ALLOWANCES = {
    "advert window": ({"filter_advert_hours": 12}, advert, "filter_advert"),
    "advert limiter": ({"advert_limiter_enabled": True}, advert, "advert_rate"),
    "rate per type": (limits("REQ"), lambda: request(0x10, 0x20), "filter_rate"),
    "throttled policy rule": ({"policy": _POLICY}, lambda: request(0x10, 0x20), "policy_drop"),
    "throttled text rule": (
        {"filter_text_rules": [{"pattern": "spam", "secs": 3600}]},
        spam,
        "filter_text",
    ),
    "whitelist budget": (
        {
            "filter_whitelist_enabled": True,
            "filter_whitelist": [{"hash": "5a"}],
            "filter_whitelist_limit": 1,
        },
        channel_message,
        "filter_whitelist",
    ),
    "key rule": (
        {"filter_keys": [KeyRule(prefix=ALICE[:4].hex(), secs=3600)]},
        lambda: login(ALICE, 0x10),
        "filter_key",
    ),
    "conversation": (
        {"filter_flow": True, "filter_flow_classes": {"req": FlowLimits(burst=1, secs=3600)}},
        lambda: request(0x10, 0x20),
        "filter_flow",
    ),
    "airtime per minute": (
        {"duty_cycle_enforced": True, "max_airtime_per_minute_ms": 600},
        lambda: request(0x10, 0x20),
        "duty_cycle",
    ),
    "unanswered request": (
        {"filter_dead_requests": 1},
        lambda: request(0x10, 0x20),
        "filter_dead",
    ),
}
each_allowance = pytest.mark.parametrize(
    ("rules", "make", "reason"), ALLOWANCES.values(), ids=ALLOWANCES
)


def with_rules(setup, rules: dict):
    base = {"duty_cycle_enforced": False, "auto_rearm_after_reconnect": True}
    return runtime_with(setup.runtime, **{**base, **rules})


@each_allowance
@pytest.mark.asyncio
async def test_arming_starts_with_the_full_allowance(setup, test_db, rules, make, reason):
    rt = with_rules(setup, rules)
    assert [await hear(rt, make()) for _ in range(2)] == ["flood", reason]
    setup.tx.arm(confirm=True)
    assert [await hear(rt, make()) for _ in range(2)] == ["flood", reason]


@each_allowance
@pytest.mark.asyncio
async def test_a_reconnect_gives_no_new_allowance(setup, test_db, rules, make, reason):
    rt = with_rules(setup, rules)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())  # really sent
    await setup.tx._tick(time.monotonic(), snap(connected=False))
    assert not setup.tx.armed and setup.tx.rearm_pending
    await setup.tx._tick(time.monotonic(), snap())
    assert setup.tx.armed
    assert await hear(rt, make()) == reason


@pytest.mark.asyncio
async def test_the_totals_of_the_advert_limiter_go_on_after_arming(setup, test_db):
    rules, make, _ = ALLOWANCES["advert limiter"]
    rt = with_rules(setup, rules)
    for _ in range(2):
        assert [await hear(rt, make()) for _ in range(2)] == ["flood", "advert_rate"]
        setup.tx.arm(confirm=True)
    limiter = rt.engine.advert_limiter_snapshot()
    assert (limiter["allowed"], limiter["dropped"], limiter["tracked"]) == (2, 2, 1)


def dead_figures(rt) -> dict:
    return rt.engine.filter_snapshot(time.time(), time.monotonic())["flow"]["dead"]


async def lose_connection(setup):
    await setup.tx._tick(time.monotonic(), snap(connected=False))
    assert not setup.tx.armed and setup.tx.rearm_pending


@each_allowance
@pytest.mark.asyncio
async def test_shadow_mode_in_between_gives_no_new_allowance(setup, test_db, rules, make, reason):
    rt = with_rules(setup, rules)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    for _ in range(2):
        setup.tx.disarm("user")
        assert await hear(rt, packet(PATH, bytes([0x33, 0x44]))) in ("flood", reason)
        setup.tx.arm(confirm=True)
        assert await hear(rt, make()) == reason


@each_allowance
@pytest.mark.asyncio
async def test_shadow_mode_before_a_late_rearm_uses_nothing_up(setup, test_db, rules, make, reason):
    rt = with_rules(setup, rules)
    setup.tx.arm(confirm=True)
    await lose_connection(setup)
    await setup.tx._tick(time.monotonic(), snap(client_repeat=True))
    assert not setup.tx.armed and setup.tx.rearm_pending
    assert [await hear(rt, make()) for _ in range(2)] == ["flood", reason]
    await setup.tx._tick(time.monotonic(), snap())
    assert setup.tx.armed
    assert [await hear(rt, make()) for _ in range(2)] == ["flood", reason]


@pytest.mark.asyncio
async def test_an_answer_heard_in_shadow_mode_lifts_the_hold_of_armed_mode(setup, test_db):
    rt = with_rules(setup, {"filter_dead_requests": 1})
    setup.tx.arm(confirm=True)
    assert [await hear(rt, request(0x10, 0x20)) for _ in range(2)] == ["flood", "filter_dead"]
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    assert await hear(rt, request(0x20, 0x10, RESPONSE)) == "flood"
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    assert dead_figures(rt)["revived"] == 1


@pytest.mark.asyncio
async def test_an_answer_that_lifts_the_hold_of_both_modes_counts_once(setup, test_db):
    rt = with_rules(setup, {"filter_dead_requests": 1})
    assert [await hear(rt, request(0x10, 0x20)) for _ in range(2)] == ["flood", "filter_dead"]
    setup.tx.arm(confirm=True)
    assert [await hear(rt, request(0x10, 0x20)) for _ in range(2)] == ["flood", "filter_dead"]
    await setup.tx._send(setup.tx._queue.popleft())
    assert await hear(rt, request(0x20, 0x10, RESPONSE)) == "flood"
    assert dead_figures(rt)["revived"] == 1
    rt.engine.reset_filter_counters()
    assert dead_figures(rt)["revived"] == 0


@pytest.mark.asyncio
async def test_the_figures_follow_the_mode_before_the_next_packet(setup, test_db):
    rt = with_rules(setup, {"filter_dead_requests": 1, **GATE})
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    now = time.monotonic()
    for ago in (30, 20, 10, 0):
        rt.engine.add_tx(now - ago, 6000, pretended=True)

    def figures():
        return dead_figures(rt)["held"], rt.engine.gate_snapshot(now)["duty_percent"] > 0

    assert figures() == (1, True)
    setup.tx.arm(confirm=True)
    assert figures() == (0, False)
    setup.tx.disarm("user")
    assert figures() == (1, True)


CLEARED = {
    "conversation": lambda e: e.clear_flow_memory(),
    "unanswered request": lambda e: e.clear_flow_memory(),
    "advert window": lambda e: e.clear_advert_memory(),
    "whitelist budget": lambda e: e.reset_whitelist_limit(),
}


@pytest.mark.parametrize("name", CLEARED)
@pytest.mark.asyncio
async def test_a_clear_button_reaches_armed_mode_while_disarmed(setup, test_db, name):
    rules, make, _ = ALLOWANCES[name]
    rt = with_rules(setup, rules)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    assert await hear(rt, packet(PATH, bytes([0x33, 0x44]))) == "flood"
    CLEARED[name](rt.engine)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"


OFF = {
    "conversation": {"filter_flow": False},
    "unanswered request": {"filter_dead_requests": 0},
    "advert window": {"filter_advert_hours": 0},
    "whitelist budget": {"filter_whitelist_limit": 0},
    "key rule": {"filter_keys": []},
    "throttled text rule": {"filter_text_rules": []},
}


@pytest.mark.parametrize("name", OFF)
@pytest.mark.asyncio
async def test_switching_a_rule_off_while_disarmed_reaches_armed_mode(setup, test_db, name):
    rules, make, _ = ALLOWANCES[name]
    rt = with_rules(setup, rules)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    assert await hear(rt, packet(PATH, bytes([0x33, 0x44]))) == "flood"
    on = rt.settings
    rt.engine.configure(settings=on.model_copy(update=OFF[name]))
    rt.engine.configure(settings=on)
    setup.tx.arm(confirm=True)
    assert await hear(rt, make()) == "flood"


@pytest.mark.asyncio
async def test_turning_shadow_mode_on_gives_armed_mode_no_new_allowance(setup, test_db):
    rt = with_rules(setup, {"filter_advert_hours": 12, "shadow_enabled": False})
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    assert await rt.save(rt.version, rt.settings.model_copy(update={"shadow_enabled": True}))
    assert await hear(rt, advert()) == "flood"
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "filter_advert"


# ── a pending re-arm ────────────────────────────────────────────────────


@pytest.mark.parametrize("switch", ["admin_enabled", "auto_rearm_after_reconnect"])
@pytest.mark.asyncio
async def test_switching_off_cancels_a_pending_rearm(setup, test_db, switch):
    rt = with_rules(setup, {})
    setup.tx.arm(confirm=True)
    await lose_connection(setup)
    on = rt.settings
    assert await rt.save(rt.version, on.model_copy(update={switch: False}))
    assert not setup.tx.rearm_pending and not rt.public_state()["rearm_pending"]
    assert await rt.save(rt.version, on)
    await setup.tx._tick(time.monotonic(), snap())
    assert not setup.tx.armed  # only with a confirmation


@pytest.mark.asyncio
async def test_another_save_keeps_a_pending_rearm(setup, test_db):
    rt = with_rules(setup, {})
    setup.tx.arm(confirm=True)
    await lose_connection(setup)
    assert await rt.save(rt.version, rt.settings.model_copy(update={"filter_advert_hours": 3}))
    await setup.tx._tick(time.monotonic(), snap())
    assert setup.tx.armed


@pytest.mark.asyncio
async def test_what_was_really_heard_stays(setup, test_db):
    rt = with_rules(setup, {"filter_advert_time": True})
    stamp = int(time.time())
    seen = request(0x10, 0x20)
    assert await hear(rt, seen) == "flood"
    assert await hear(rt, stamped(stamp)) == "flood"
    heard = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert heard and heard[0]["used_ms"] > 0
    setup.tx.arm(confirm=True)
    # A copy still on the air, and an advert older than one already heard.
    assert await hear(rt, seen) == "duplicate"
    assert await hear(rt, stamped(stamp - 60)) == "filter_advert_time"
    assert await hear(rt, stamped(stamp + 1)) == "flood"
    after = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert after[0]["used_ms"] >= heard[0]["used_ms"]


@pytest.mark.asyncio
async def test_turning_shadow_mode_on_keeps_what_was_heard(setup, test_db):
    rt = with_rules(setup, {"filter_advert_time": True, "shadow_enabled": False})
    stamp = int(time.time())
    seen = request(0x10, 0x20)
    setup.tx.arm(confirm=True)
    assert [await hear(rt, raw) for raw in (seen, stamped(stamp))] == ["flood", "flood"]
    while setup.tx._queue:
        await setup.tx._send(setup.tx._queue.popleft())
    neighbours = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert neighbours
    setup.tx.disarm("user")
    assert await rt.save(rt.version, rt.settings.model_copy(update={"shadow_enabled": True}))
    after = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert after == neighbours
    setup.tx.arm(confirm=True)
    assert await hear(rt, seen) == "duplicate"
    assert await hear(rt, stamped(stamp - 60)) == "filter_advert_time"


@pytest.mark.asyncio
async def test_arming_again_without_shadow_mode_gives_no_new_allowance(setup, test_db):
    rt = with_rules(setup, {"filter_advert_hours": 12, "shadow_enabled": False})
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "filter_advert"


# ── the region gate ─────────────────────────────────────────────────────


GATE = {
    "dc_gate_enabled": True,
    "regions": [{"name": "nl"}, {"name": "nl-ut", "parent": "nl"}],
}


@pytest.mark.asyncio
async def test_pretended_airtime_does_not_close_the_gate_of_armed_mode(setup, test_db):
    eng = with_rules(setup, GATE).engine
    for second in range(0, 40, 10):
        eng.add_tx(second, 6000, pretended=True)
    assert eng.gate_snapshot(40)["level"] == 2
    eng.armed = True
    assert eng.gate_snapshot(40)["level"] == 0


@pytest.mark.parametrize("armed", [False, True])
@pytest.mark.asyncio
async def test_what_the_radio_sent_counts_for_the_gate_in_both(setup, test_db, armed):
    eng = with_rules(setup, GATE).engine
    for second in range(0, 40, 10):
        eng.add_tx(second, 6000)
    eng.armed = armed
    assert eng.gate_snapshot(40)["level"] == 2
