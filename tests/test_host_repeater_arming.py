"""Host repeater: what arming does with the memories that shadow mode filled.

Shadow mode relays nothing, so an allowance it used up says nothing about what an armed
repeater sent. What was really heard stays. An armed period that goes on after a lost
connection keeps everything.
"""

import time

import pytest

from app.services.host_repeater_settings import FlowLimits, HostRepeaterSettings, KeyRule
from tests.test_host_repeater_dmc_filter import public
from tests.test_host_repeater_engine import FLOOD, GRP_TXT, REQ, frame
from tests.test_host_repeater_node_rules import (
    ADVERT,
    ALICE,
    hear,
    login,
    packet,
    request,
    runtime_with,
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
async def test_what_was_really_heard_stays(setup, test_db):
    rt = with_rules(setup, {"filter_advert_time": True})
    stamp = int(time.time())

    def stamped(at: int, serial: int) -> bytes:
        body = ALICE + at.to_bytes(4, "little") + bytes([serial]) * 70
        return frame(FLOOD, ADVERT, 0x41, b"\x77\x78", body)

    seen = request(0x10, 0x20)
    assert await hear(rt, seen) == "flood"
    assert await hear(rt, stamped(stamp, 1)) == "flood"
    heard = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert heard and heard[0]["used_ms"] > 0
    setup.tx.arm(confirm=True)
    # A copy still on the air, and an advert older than one already heard.
    assert await hear(rt, seen) == "duplicate"
    assert await hear(rt, stamped(stamp - 60, 2)) == "filter_advert_time"
    assert await hear(rt, stamped(stamp + 1, 3)) == "flood"
    after = rt.engine.filter_snapshot(time.time(), time.monotonic())["air"]["neighbours"]
    assert after[0]["used_ms"] >= heard[0]["used_ms"]


@pytest.mark.asyncio
async def test_arming_again_without_shadow_mode_gives_no_new_allowance(setup, test_db):
    rt = with_rules(setup, {"filter_advert_hours": 12, "shadow_enabled": False})
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.tx.disarm("user")
    setup.tx.arm(confirm=True)
    assert await hear(rt, advert()) == "filter_advert"
