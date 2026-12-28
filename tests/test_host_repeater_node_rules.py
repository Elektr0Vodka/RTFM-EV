"""Host repeater: rules on one node or one conversation (dmc-dev acfe4539).

Ported from the firmware rules ``KeyRules.h``, ``FlowGuard.h`` and ``FlowLimiter.h`` with
their callers in ``Filter.cpp``. These are the only filter rules direct packets go through.
"""

import asyncio
import json
import time
from contextlib import asynccontextmanager
from types import SimpleNamespace

import pytest
from meshcore.events import EventType
from pydantic import ValidationError

from app.fanout import community_mqtt as cm
from app.models import ContactUpsert
from app.radio import RadioDisconnectedError
from app.repository import ContactRepository
from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_settings import FlowLimits, HostRepeaterSettings, KeyRule
from tests.test_host_repeater_dmc_filter import WALL, snap
from tests.test_host_repeater_engine import (
    DIRECT,
    FLOOD,
    GRP_TXT,
    NOW,
    OUR_KEY,
    RADIO,
    REQ,
    TRACE,
    TXT,
    RxFacts,
    engine,
    frame,
)
from tests.test_host_repeater_tx import _ORIG_ENSURE_TASK, _ORIG_STOP_TASK, HostRepeaterTx, err, ok
from tests.test_host_repeater_tx import setup as setup
from tests.test_host_repeater_tx import snap as tx_snap

RESPONSE, ADVERT, ANON_REQ, PATH = 0x01, 0x04, 0x07, 0x08
ALICE = bytes([0xA1]) + bytes(range(1, 32))
MALLORY = bytes([0xB2]) + bytes(range(31, 62))
MINUTE = 60.0
_serial = 0


@pytest.fixture(autouse=True)
def _any_signature(monkeypatch):
    monkeypatch.setattr(
        "app.services.host_repeater_engine.verify_advert_signature", lambda payload: True
    )


def filtering(**overrides):
    """The filter without its shared limits or our own airtime budget in the way."""
    types = {
        name: {"hops_max": 64, "rate_limit": 0, "rate_secs": 60}
        for name in HostRepeaterSettings().filter_types
    }
    types |= overrides.pop("filter_types", {})
    base = {"filter_enabled": True, "filter_types": types, "duty_cycle_enforced": False}
    return engine(**{**base, **overrides})


def packet(ptype: int, head: bytes, *, direct: bool = False, path: bytes = b"\x77") -> bytes:
    """A packet nobody sent before, one byte per hop."""
    global _serial
    _serial += 1
    path = OUR_KEY[:1] + path if direct else path
    body = head + _serial.to_bytes(4, "big") + bytes(70 if ptype == ADVERT else 16)
    return frame(DIRECT if direct else FLOOD, ptype, len(path), path, body)


def login(key: bytes, dest: int, **kw) -> bytes:
    return packet(ANON_REQ, bytes([dest]) + key, **kw)


def request(dest: int, src: int, ptype: int = REQ, **kw) -> bytes:
    return packet(ptype, bytes([dest, src]), **kw)


def judge(eng, raw: bytes, now: float = NOW, contacts: tuple[bytes, ...] = (), full: bool = True):
    """``full`` False: we know those contacts by the start of their key only."""
    facts = RxFacts(
        acl_hashes=frozenset(k[0] for k in contacts),
        acl_keys=frozenset(contacts) if full else frozenset(),
    )
    return eng.decide(raw, facts, now, wall_now=WALL)


def reasons(eng, packets, now: float = NOW, step: float = 0.0, **kw) -> list[str]:
    return [judge(eng, raw, now + i * step, **kw).reason for i, raw in enumerate(packets)]


def key_rule(key: bytes, size: int = 4, secs: int = 0) -> KeyRule:
    return KeyRule(prefix=key[:size].hex(), secs=secs)


def flows(**classes: tuple[int, int]) -> dict:
    return {
        "filter_flow": True,
        "filter_flow_classes": {k: FlowLimits(burst=b, secs=s) for k, (b, s) in classes.items()},
    }


# ── settings ────────────────────────────────────────────────────────────


def test_every_rule_is_off_by_default_and_old_documents_load():
    s = HostRepeaterSettings()
    assert (s.filter_keys, s.filter_flow, s.filter_flow_direct) == ([], False, False)
    assert (s.filter_sweep_targets, s.filter_dead_requests) == (0, 0)
    assert {k: (v.burst, v.secs) for k, v in s.filter_flow_classes.items()} == {
        "req": (3, 60),
        "conv": (6, 20),
        "group": (10, 12),
        "anon": (4, 150),
    }
    old = {
        k: v
        for k, v in s.model_dump(mode="json", by_alias=True).items()
        if k != "filter_keys" and not k.startswith(("filter_flow", "filter_sweep", "filter_dead"))
    }
    assert HostRepeaterSettings.model_validate(old) == s


@pytest.mark.parametrize(
    "bad",
    [
        {"filter_keys": [{"prefix": "A1B2C3"}]},
        {"filter_keys": [{"prefix": "A1B2C3D4E"}]},
        {"filter_keys": [{"prefix": "A1B2C3D4E5F6071899"}]},
        {"filter_keys": [{"prefix": "nothexxx"}]},
        {"filter_keys": [{"prefix": "A1B2C3D4", "secs": 65536}]},
        {"filter_keys": [{"prefix": "a1b2c3d4"}, {"prefix": "A1B2C3D4"}]},
        {"filter_keys": [{"prefix": f"{i:08X}"} for i in range(17)]},
        {"filter_flow_classes": {"other": {"burst": 1, "secs": 1}}},
        {"filter_flow_classes": {"req": {"burst": 256, "secs": 1}}},
        {"filter_flow_classes": {"req": {"burst": 1, "secs": 0}}},
        {"filter_flow_acl": 0},
        {"filter_flow_acl": 17},
        {"filter_sweep_targets": 9},
        {"filter_sweep_minutes": 0},
        {"filter_dead_requests": 51},
        {"filter_dead_minutes": 1441},
    ],
)
def test_out_of_range_values_are_refused(bad):
    with pytest.raises(ValidationError):
        HostRepeaterSettings.model_validate(bad)


# ── direct packets with these rules off ─────────────────────────────────


@pytest.mark.parametrize("ptype", [REQ, RESPONSE, TXT, PATH, ANON_REQ, ADVERT, GRP_TXT])
def test_direct_packets_pass_the_filter_as_before(ptype):
    # Strict limits for floods: none of them is for a direct packet.
    eng = filtering(
        filter_min_hash_bytes=3,
        filter_snr_min=20,
        filter_types={
            name: {"hops_max": 0, "rate_limit": 1, "rate_secs": 60}
            for name in HostRepeaterSettings().filter_types
        },
    )
    packets = [packet(ptype, ALICE, direct=True) for _ in range(20)]
    assert reasons(eng, packets) == ["direct"] * 20
    assert not any(snap(eng)["totals"].values())


# ── rules by public key ─────────────────────────────────────────────────


@pytest.mark.parametrize("direct", [False, True])
def test_key_rule_blocks_adverts_and_logins_of_one_node(direct):
    eng = filtering(filter_keys=[key_rule(MALLORY)])
    raws = [packet(ADVERT, MALLORY, direct=direct), login(MALLORY, 0x10, direct=direct)]
    assert reasons(eng, raws) == ["filter_key"] * 2
    others = [
        packet(ADVERT, ALICE, direct=direct),
        login(ALICE, 0x10, direct=direct),
        request(0x10, MALLORY[0], direct=direct),
        request(0x10, MALLORY[0], TXT, direct=direct),
    ]
    assert "filter_key" not in reasons(eng, others)
    data = snap(eng)
    assert data["keys"] == [{"prefix": MALLORY[:4].hex().upper(), "secs": 0, "drops": 2}]
    assert data["totals"]["key"] == 2
    assert data["top_sources"] == [{"hash": "b2", "drops": 2}]


def test_key_rule_also_stops_a_contact():
    eng = filtering(filter_keys=[key_rule(MALLORY)])
    assert judge(eng, login(MALLORY, 0x10), contacts=(MALLORY,)).reason == "filter_key"


def test_longest_key_rule_wins():
    other = MALLORY[:4] + ALICE[4:]
    eng = filtering(filter_keys=[key_rule(MALLORY), key_rule(MALLORY, 8, secs=60)])
    assert judge(eng, login(MALLORY, 0x10)).forward
    assert judge(eng, login(other, 0x10)).reason == "filter_key"


def test_throttled_key_gets_one_packet_per_period():
    eng = filtering(filter_keys=[key_rule(MALLORY, secs=60)])
    raws = [login(MALLORY, 0x10) for _ in range(4)]
    times = [0.0, 59.9, 60.0, 119.0]
    got = [judge(eng, raw, NOW + t).reason for raw, t in zip(raws, times, strict=True)]
    assert got == ["flood", "filter_key", "flood", "filter_key"]


def test_a_packet_another_rule_drops_does_not_use_up_the_period():
    types = {"ANON_REQ": {"hops_max": 2, "rate_limit": 0, "rate_secs": 60}}
    eng = filtering(filter_keys=[key_rule(MALLORY, secs=60)], filter_types=types)
    assert judge(eng, login(MALLORY, 0x10, path=b"\x01\x02\x03")).reason == "filter_hops"
    assert judge(eng, login(MALLORY, 0x10), NOW + 1).forward


def test_a_packet_over_our_airtime_budget_does_not_use_up_the_period():
    eng = filtering(
        filter_keys=[key_rule(MALLORY, secs=600)],
        max_airtime_per_minute_ms=0,
        duty_cycle_enforced=True,
    )
    assert judge(eng, login(MALLORY, 0x10)).reason == "duty_cycle"
    eng.configure(settings=eng.settings.model_copy(update={"max_airtime_per_minute_ms": 60000}))
    assert judge(eng, login(MALLORY, 0x10), NOW + 1).forward


def test_a_changed_key_rule_starts_fresh_and_keeps_the_total():
    eng = filtering(filter_keys=[key_rule(MALLORY, secs=600)])
    assert reasons(eng, [login(MALLORY, 0x10), login(MALLORY, 0x10)]) == ["flood", "filter_key"]
    changed = eng.settings.model_copy(update={"filter_keys": [key_rule(MALLORY, secs=500)]})
    eng.configure(settings=changed)
    assert snap(eng)["keys"][0]["drops"] == 0 and snap(eng)["totals"]["key"] == 1
    assert judge(eng, login(MALLORY, 0x10), NOW + 1).forward


# ── limit per conversation ──────────────────────────────────────────────


def test_a_noisy_pair_runs_out_and_others_keep_their_share():
    eng = filtering(**flows(req=(3, 60)))
    noisy = [request(0x10, 0x20) for _ in range(5)]
    assert reasons(eng, noisy) == ["flood"] * 3 + ["filter_flow"] * 2
    # The answers are part of a conversation of their own: the bytes are the other way round.
    assert judge(eng, request(0x20, 0x10, RESPONSE)).forward
    assert judge(eng, request(0x11, 0x20)).forward
    # A third of the bucket is back after a third of the time.
    assert judge(eng, request(0x10, 0x20), NOW + 19.9).reason == "filter_flow"
    assert judge(eng, request(0x10, 0x20), NOW + 20).forward
    flow = eng.filter_snapshot(WALL, NOW + 20)["flow"]
    assert flow["classes"]["req"] == {"burst": 3, "secs": 60, "drops": 3}
    assert flow["table"]["tracked"] == 3 and flow["direct_drops"] == 0


def test_direct_packets_count_only_when_asked():
    eng = filtering(**flows(req=(1, 60)))
    assert reasons(eng, [request(0x10, 0x20, direct=True) for _ in range(5)]) == ["direct"] * 5
    eng = filtering(**flows(req=(1, 60)), filter_flow_direct=True)
    got = reasons(eng, [request(0x10, 0x20, direct=True) for _ in range(3)])
    assert got == ["direct", "filter_flow", "filter_flow"]
    assert snap(eng)["flow"]["direct_drops"] == 2


def test_direct_routing_itself_is_never_filtered():
    eng = filtering(**flows(req=(1, 60)), filter_flow_direct=True, filter_keys=[key_rule(ALICE)])
    trace = bytes(8) + b"\x00" + OUR_KEY[:1]
    ack = frame(DIRECT, 0x03, 2, OUR_KEY[:1] + b"\x77", b"\x01\x02\x03\x04")
    assert judge(eng, frame(DIRECT, TRACE, 0, b"", trace)).reason == "trace"
    assert judge(eng, ack).reason == "ack"


def test_a_dropped_direct_packet_can_still_pass_later():
    eng = filtering(**flows(req=(1, 60)), filter_flow_direct=True)
    assert judge(eng, request(0x10, 0x20, direct=True)).forward
    again = request(0x10, 0x20, direct=True)
    assert judge(eng, again).reason == "filter_flow"
    assert judge(eng, again, NOW + 60).forward  # not remembered as a duplicate
    assert judge(eng, again, NOW + 120).reason == "duplicate"


@pytest.mark.parametrize(
    "contacts, full, passed",
    [((), True, 1), ((ALICE,), True, 3), ((ALICE,), False, 1)],
)
def test_a_contact_gets_more_logins_only_when_its_whole_key_is_known(contacts, full, passed):
    eng = filtering(**flows(anon=(1, 600)), filter_flow_acl=3, filter_acl_bypass="contacts")
    raws = [login(ALICE, 0x10) for _ in range(5)]
    got = reasons(eng, raws, contacts=contacts, full=full)
    assert got.count("filter_flow") == 5 - passed


def test_channel_messages_are_told_apart_by_their_first_repeater():
    eng = filtering(**flows(group=(1, 60)))
    group = [packet(GRP_TXT, b"\x42", path=p) for p in (b"\x01", b"\x02", b"\x01\x02")]
    assert reasons(eng, group) == ["flood", "flood", "filter_flow"]


def test_an_even_pace_halves_the_refill():
    # One packet per 10 s fits the refill exactly; at half speed it does not.
    eng = filtering(**flows(req=(1, 10)))
    got = reasons(eng, [request(0x10, 0x20) for _ in range(10)], step=10.0)
    # The first gap only sets the pace, the four after it make the machine.
    assert got[:5] == ["flood"] * 5 and got[5:8] == ["filter_flow", "flood", "filter_flow"]
    assert eng.filter_snapshot(WALL, NOW + 90)["flow"]["table"]["machine"] == 1


def test_a_class_without_a_burst_is_not_limited():
    eng = filtering(**flows(req=(0, 60)))
    assert reasons(eng, [request(0x10, 0x20) for _ in range(20)]) == ["flood"] * 20


def test_a_full_table_makes_room_and_counts_it():
    eng = filtering(**flows(req=(1, 3600)))
    for src in range(33):
        assert judge(eng, request(0x10, src), NOW + src).forward
    assert eng.filter_snapshot(WALL, NOW + 33)["flow"]["evicted"] == 1
    # The oldest conversation was forgotten, the next one was not.
    assert judge(eng, request(0x10, 1), NOW + 33).reason == "filter_flow"
    assert judge(eng, request(0x10, 0), NOW + 33).forward


# ── logins to many nodes ────────────────────────────────────────────────


def test_a_key_may_log_in_to_so_many_nodes():
    eng = filtering(filter_sweep_targets=2, filter_sweep_minutes=10)
    raws = [login(MALLORY, d) for d in (0x10, 0x11, 0x12, 0x10)]
    assert reasons(eng, raws) == ["flood", "flood", "filter_sweep", "flood"]
    assert judge(eng, login(ALICE, 0x12)).forward
    # The time counts from the first login.
    assert judge(eng, login(MALLORY, 0x12), NOW + 10 * MINUTE - 1).reason == "filter_sweep"
    assert judge(eng, login(MALLORY, 0x12), NOW + 10 * MINUTE).forward
    sweep = eng.filter_snapshot(WALL, NOW + 10 * MINUTE)["flow"]["sweep"]
    assert sweep == {"targets": 2, "mins": 10, "drops": 2, "tracked": 1}


def test_contacts_may_log_in_anywhere_when_their_whole_key_is_known():
    eng = filtering(filter_sweep_targets=1)
    raws = [login(ALICE, d) for d in (0x10, 0x11, 0x12)]
    assert "filter_sweep" not in reasons(eng, raws, contacts=(ALICE,))
    raws = [login(ALICE, d) for d in (0x10, 0x11, 0x12)]
    assert reasons(eng, raws, contacts=(ALICE,), full=False).count("filter_sweep") == 2


def test_direct_logins_count_only_when_asked():
    for direct_too, dropped in ((False, 0), (True, 2)):
        eng = filtering(filter_sweep_targets=1, filter_flow_direct=direct_too)
        raws = [login(MALLORY, d, direct=True) for d in (0x10, 0x11, 0x12)]
        assert reasons(eng, raws).count("filter_sweep") == dropped


def test_a_login_another_rule_drops_uses_no_target():
    types = {"ANON_REQ": {"hops_max": 2, "rate_limit": 0, "rate_secs": 60}}
    eng = filtering(filter_sweep_targets=1, filter_types=types)
    assert judge(eng, login(MALLORY, 0x10, path=b"\x01\x02\x03")).reason == "filter_hops"
    assert judge(eng, login(MALLORY, 0x11)).forward


# ── requests nobody answers ─────────────────────────────────────────────


def dead_engine(**kw):
    return filtering(filter_dead_requests=2, filter_dead_minutes=10, **kw)


def test_unanswered_requests_wait_until_the_target_answers():
    eng = dead_engine()
    assert (
        reasons(eng, [request(0x10, 0x20) for _ in range(4)]) == ["flood"] * 2 + ["filter_dead"] * 2
    )
    assert judge(eng, request(0x10, 0x20), NOW + 10 * MINUTE).forward
    assert judge(eng, request(0x10, 0x20), NOW + 11 * MINUTE).reason == "filter_dead"
    # An answer from somebody else changes nothing, one from the target lifts it.
    judge(eng, request(0x20, 0x11, RESPONSE), NOW + 12 * MINUTE)
    assert judge(eng, request(0x10, 0x20), NOW + 12 * MINUTE).reason == "filter_dead"
    judge(eng, request(0x20, 0x10, RESPONSE), NOW + 13 * MINUTE)
    assert judge(eng, request(0x10, 0x20), NOW + 13 * MINUTE).forward
    dead = eng.filter_snapshot(WALL, NOW + 13 * MINUTE)["flow"]["dead"]
    assert (dead["drops"], dead["revived"], dead["held"], dead["tracked"]) == (4, 1, 0, 1)


@pytest.mark.parametrize("ptype", [RESPONSE, PATH, TXT])
def test_an_answer_over_a_direct_route_counts(ptype):
    eng = dead_engine()
    reasons(eng, [request(0x10, 0x20) for _ in range(3)])
    assert judge(eng, request(0x20, 0x10, ptype, direct=True)).forward
    assert judge(eng, request(0x10, 0x20)).forward


def test_direct_requests_are_never_held():
    eng = dead_engine(filter_flow_direct=True)
    assert reasons(eng, [request(0x10, 0x20, direct=True) for _ in range(6)]) == ["direct"] * 6


def test_requests_from_or_to_a_contact_are_never_held():
    eng = dead_engine()
    to_alice = [request(ALICE[0], 0x20) for _ in range(5)]
    from_alice = [request(0x10, ALICE[0]) for _ in range(5)]
    got = reasons(eng, to_alice + from_alice, contacts=(ALICE,))
    assert "filter_dead" not in got


# ── dry-run, clearing, reporting ────────────────────────────────────────


@pytest.mark.parametrize("direct, kind", [(False, "flood"), (True, "direct")])
def test_dry_run_counts_and_forwards(direct, kind):
    eng = filtering(filter_keys=[key_rule(MALLORY)], filter_dryrun=True)
    decision = judge(eng, login(MALLORY, 0x10, direct=direct))
    assert (decision.reason, decision.filter_dryrun) == (kind, "filter_key")
    data = snap(eng)
    assert data["totals"]["key"] == 1 and data["dryrun_hits"] == 1 and data["air_ms"] > 0


def test_clearing_and_switching_off_forget_the_conversations():
    on = {**flows(req=(1, 3600)), "filter_sweep_targets": 1, "filter_dead_requests": 1}
    eng = filtering(**on)

    def fill():
        judge(eng, request(0x10, 0x20))
        judge(eng, login(MALLORY, 0x10))
        flow = eng.filter_snapshot(WALL, NOW)["flow"]
        assert flow["table"]["tracked"] and flow["sweep"]["tracked"] and flow["dead"]["tracked"]

    def empty():
        flow = eng.filter_snapshot(WALL, NOW)["flow"]
        return not (flow["table"]["tracked"] or flow["sweep"]["tracked"] or flow["dead"]["tracked"])

    fill()
    eng.clear_flow_memory()
    assert empty()
    fill()
    settings = eng.settings
    eng.configure(settings=settings.model_copy(update={"filter_dryrun": True}))
    assert not empty()  # an unrelated save keeps them
    off = {"filter_flow": False, "filter_sweep_targets": 0, "filter_dead_requests": 0}
    eng.configure(settings=settings.model_copy(update=off))
    eng.configure(settings=settings)
    assert empty()


def test_mqtt_gets_no_more_of_a_key_than_its_first_byte():
    eng = filtering(filter_keys=[key_rule(MALLORY)], **flows(req=(1, 60)))
    reasons(eng, [login(MALLORY, 0x10), request(0x10, 0x20), request(0x10, 0x20)])
    payload = cm._format_filter_stats(
        device_name="Node",
        public_key_hex="ab" * 32,
        host_repeater_state="armed",
        since=0.0,
        filter_snapshot=eng.filter_snapshot(WALL, NOW),
        region_gate=eng.gate_snapshot(NOW),
    )
    assert payload["totals"]["key"] == 1 and payload["totals"]["flow"] == 1
    assert payload["flow"]["classes"]["req"] == {"burst": 1, "secs": 60, "drops": 1}
    assert payload["flow"]["sweep"]["targets"] == 0 and payload["flow"]["dead"]["requests"] == 0
    assert "keys" not in payload
    assert {s["hash"] for s in payload["top_sources"]} == {MALLORY[:1].hex(), "20"}
    assert MALLORY[:2].hex() not in json.dumps(payload).lower()


@pytest.mark.asyncio
async def test_published_message_has_the_live_counts(monkeypatch):
    """Through ``_publish_filter``: what is followed now needs the clock it passes along."""
    rt = HostRepeaterRuntime()
    rt.settings = HostRepeaterSettings(
        shadow_enabled=True,
        filter_enabled=True,
        filter_sweep_targets=3,
        filter_dead_requests=1,
        **flows(req=(5, 600)),
    )
    rt.engine.configure(settings=rt.settings, public_key=OUR_KEY, radio=RADIO)
    now = time.monotonic()
    reasons(rt.engine, [login(MALLORY, 0x10)], now - 60)
    # An even pace, so the conversation also counts as a machine.
    reasons(rt.engine, [request(0x10, 0x20, RESPONSE) for _ in range(6)], now - 60, step=10.0)
    reasons(rt.engine, [request(0x11, 0x21)], now)
    pub, sent = cm.CommunityMqttPublisher(), []

    async def publish(topic, payload, **kwargs):
        sent.append(payload)

    monkeypatch.setattr(pub, "publish", publish)
    monkeypatch.setattr(pub, "_self_identity", lambda: ("Node", "ab" * 32))
    monkeypatch.setattr("app.services.host_repeater.host_repeater", rt)
    settings = SimpleNamespace(community_mqtt_publish_filter=True, community_mqtt_iata="AMS")
    assert await pub._publish_filter(settings)
    flow = sent[0]["flow"]
    assert flow["table"] == {"tracked": 3, "slots": 32, "machine": 1}
    assert flow["sweep"]["tracked"] == 1
    assert (flow["dead"]["tracked"], flow["dead"]["held"]) == (2, 2)


@pytest.mark.asyncio
async def test_only_contacts_with_a_whole_key_are_known_by_key(test_db):
    await ContactRepository.upsert(ContactUpsert(public_key=ALICE.hex()))
    await ContactRepository.set_favorite(ALICE.hex(), True)
    await ContactRepository.upsert(ContactUpsert(public_key=MALLORY.hex()))
    await ContactRepository.upsert(ContactUpsert(public_key="c3c3c3c3c3c3"))
    runtime = HostRepeaterRuntime()
    runtime._contacts_at = 0.0
    await runtime._refresh_contacts()
    known = {}
    for mode in ("favorites", "contacts", "off"):
        runtime.settings = HostRepeaterSettings(filter_acl_bypass=mode)
        known[mode] = (runtime._acl_keys(), runtime._acl_bytes())
    assert known["favorites"] == ({ALICE}, {ALICE[0]})
    assert known["contacts"] == ({ALICE, MALLORY}, {ALICE[0], MALLORY[0]})
    assert known["off"] == (frozenset(), frozenset())
    assert time.monotonic() >= runtime._contacts_at > 0


# ── through the runtime: what a packet that is not sent after all counted ────


async def hear(rt, raw: bytes, *, late: float = 0.0) -> str:
    decision = await rt.observe(
        raw,
        snr=5.0,
        rssi=-90,
        arrival=time.monotonic() - late,
        result={},
        pre=None,
        radio=tx_snap(),
    )
    assert decision is not None
    return decision.reason


def stamped(stamp: int, key: bytes = ALICE) -> bytes:
    """An advert nobody sent before, with this time in it."""
    body = packet(ADVERT, key + stamp.to_bytes(4, "little"))[3:]
    return frame(FLOOD, ADVERT, 0x41, b"\x77\x78", body)


def runtime_with(rt, **rules):
    base = {"admin_enabled": True, "shadow_enabled": True, "filter_enabled": True}
    rt.settings = HostRepeaterSettings(**{**base, **rules})
    rt.engine.configure(settings=rt.settings)
    return rt


@pytest.mark.asyncio
async def test_a_packet_that_comes_too_late_counts_for_nothing(test_db):
    rt = runtime_with(HostRepeaterRuntime(), filter_dead_requests=2)
    assert [await hear(rt, request(0x10, 0x20), late=60) for _ in range(2)] == ["too_late"] * 2
    assert [await hear(rt, request(0x10, 0x20)) for _ in range(3)] == [
        "flood",
        "flood",
        "filter_dead",
    ]

    rt = runtime_with(HostRepeaterRuntime(), filter_keys=[key_rule(MALLORY, secs=600)])
    assert await hear(rt, login(MALLORY, 0x10), late=60) == "too_late"
    assert [await hear(rt, login(MALLORY, 0x10)) for _ in range(2)] == ["flood", "filter_key"]

    rt = runtime_with(HostRepeaterRuntime(), filter_sweep_targets=1)
    assert await hear(rt, login(MALLORY, 0x10), late=60) == "too_late"
    assert await hear(rt, login(MALLORY, 0x11)) == "flood"
    assert await hear(rt, login(MALLORY, 0x12)) == "filter_sweep"

    rt = runtime_with(HostRepeaterRuntime(), filter_advert_hours=12, filter_advert_time=True)
    stamp = int(time.time())
    assert await hear(rt, stamped(stamp), late=60) == "too_late"
    assert await hear(rt, stamped(stamp)) == "flood"
    assert await hear(rt, stamped(stamp)) == "filter_advert_time"
    assert await hear(rt, stamped(stamp + 1)) == "filter_advert"


RULES = {
    "filter_dead_requests": 1,
    "filter_sweep_targets": 1,
    "filter_keys": [key_rule(ALICE, secs=600)],
}


async def _queue_full(s):
    for i in range(s.runtime.settings.max_pending_forwards):
        assert await hear(s.runtime, frame(FLOOD, GRP_TXT, 1, b"\x77", bytes([i]) * 20)) == "flood"
    assert s.tx.stats.dropped_queue_full == 3


async def _deadline(s):
    await s.tx._tick(time.monotonic() + 3600, tx_snap())
    assert s.tx.stats.dropped_too_late == 3


async def _radio_busy(s):
    s.radio.busy = True
    for job in s.tx._queue:
        job.send_at = job.deadline = 0.0
        await s.tx._send(job)
    s.tx._queue.clear()
    assert s.tx.stats.dropped_lock_busy == 3


async def _disarmed(s):
    s.tx.disarm("user")
    assert s.tx.stats.dropped_disarmed == 3
    s.tx.arm(confirm=True)


async def _refused(s):
    s.radio.results = [err(6)] * 3
    for job in s.tx._queue:
        await s.tx._send(job)
    s.tx._queue.clear()
    assert s.tx.stats.send_errors == 3


@pytest.mark.parametrize("lose", [_queue_full, _deadline, _radio_busy, _refused, _disarmed])
@pytest.mark.asyncio
async def test_a_forward_the_sender_drops_counts_for_nothing(setup, test_db, lose):
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, **RULES)
    setup.tx.arm(confirm=True)
    # A request, a login and a throttled login, each at the limit of its own rule.
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    assert await hear(rt, login(MALLORY, 0x11)) == "flood"
    assert await hear(rt, login(ALICE, 0x12)) == "flood"
    assert await hear(rt, request(0x10, 0x20)) == "filter_dead"
    assert await hear(rt, login(MALLORY, 0x13)) == "filter_sweep"
    assert await hear(rt, login(ALICE, 0x12)) == "filter_key"
    await lose(setup)
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    assert await hear(rt, login(MALLORY, 0x13)) == "flood"
    assert await hear(rt, login(ALICE, 0x12)) == "flood"


@pytest.mark.asyncio
async def test_a_forward_that_was_sent_or_may_have_been_keeps_counting(setup, test_db):
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, **RULES)
    setup.tx.arm(confirm=True)
    no_answer = SimpleNamespace(type=EventType.ERROR, payload={"reason": "no_event_received"})
    for result in (ok(), no_answer):
        rt.engine.clear_flow_memory()
        assert await hear(rt, request(0x10, 0x20)) == "flood"
        setup.radio.results = [result]
        await setup.tx._send(setup.tx._queue.popleft())
        assert await hear(rt, request(0x10, 0x20)) == "filter_dead"


@pytest.mark.parametrize("error", [TimeoutError, OSError, RadioDisconnectedError])
@pytest.mark.asyncio
async def test_an_error_counts_as_not_sent_only_before_the_hand_over(setup, test_db, error):
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, **RULES)
    out = []

    async def send_then_fail(data, priority=0):
        out.append(data)
        raise error("no answer")

    setup.radio._send = send_then_fail
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    assert len(out) == 1
    setup.tx.arm(confirm=True)  # a lost connection disarmed it
    assert await hear(rt, request(0x10, 0x20)) == "filter_dead"

    @asynccontextmanager
    async def fail_first(name, **kwargs):
        raise error("no radio")
        yield

    rt.engine.clear_flow_memory()
    setup.tx.arm(confirm=True)
    working, setup.radio.radio_operation = setup.radio.radio_operation, fail_first
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    setup.radio.radio_operation = working
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == "flood"


@pytest.mark.parametrize("sending", [False, True], ids=["waits for the radio", "being sent"])
@pytest.mark.asyncio
async def test_disarming_gives_back_only_what_was_not_handed_over(
    setup, test_db, monkeypatch, sending
):
    monkeypatch.setattr(HostRepeaterTx, "_ensure_task", _ORIG_ENSURE_TASK)
    monkeypatch.setattr(HostRepeaterTx, "_stop_task", _ORIG_STOP_TASK)
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, tx_delay_factor=0.0, **RULES)
    busy = asyncio.Event()

    async def never_answers(data, priority=0):
        busy.set()
        await asyncio.Event().wait()

    setup.radio.busy, setup.radio._send = not sending, never_answers
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == "flood"
    for _ in range(200):
        if busy.is_set() or setup.tx.stats.lock_retries:
            break
        await asyncio.sleep(0.01)
    assert setup.tx.queued == 0
    task = setup.tx._task
    setup.tx.disarm("user")
    await asyncio.gather(task, return_exceptions=True)
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == ("filter_dead" if sending else "flood")


@pytest.mark.asyncio
async def test_arming_forgets_what_shadow_mode_counted(setup, test_db):
    rt = runtime_with(setup.runtime, **RULES)
    first = [request(0x10, 0x20), login(MALLORY, 0x11), login(ALICE, 0x12)]

    def again():
        return [request(0x10, 0x20), login(MALLORY, 0x13), login(ALICE, 0x12)]

    assert [await hear(rt, raw) for raw in first] == ["flood"] * 3
    held = ["filter_dead", "filter_sweep", "filter_key"]
    assert [await hear(rt, raw) for raw in again()] == held
    setup.tx.arm(confirm=True)
    assert [await hear(rt, raw) for raw in again()] == ["flood"] * 3
    assert [await hear(rt, raw) for raw in [request(0x10, 0x20), login(MALLORY, 0x14)]] == held[:2]
    # Arming while armed changes nothing.
    setup.tx.arm(confirm=True)
    assert await hear(rt, request(0x10, 0x20)) == "filter_dead"


@pytest.mark.parametrize("lose", [_queue_full, _deadline, _radio_busy, _refused, _disarmed])
@pytest.mark.asyncio
async def test_an_advert_the_sender_drops_does_not_hold_its_node(setup, test_db, lose):
    rt = runtime_with(
        setup.runtime, duty_cycle_enforced=False, filter_advert_hours=12, filter_advert_time=True
    )
    setup.tx.arm(confirm=True)
    stamp = int(time.time())
    for key in (ALICE, MALLORY, OUR_KEY):
        assert await hear(rt, stamped(stamp, key)) == "flood"
        assert await hear(rt, stamped(stamp, key)) == "filter_advert_time"
        assert await hear(rt, stamped(stamp + 1, key)) == "filter_advert"
    await lose(setup)
    for key in (ALICE, MALLORY, OUR_KEY):
        assert await hear(rt, stamped(stamp, key)) == "flood"


@pytest.mark.asyncio
async def test_a_disarm_gives_back_two_adverts_of_one_node(setup, test_db):
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, filter_advert_time=True)
    setup.tx.arm(confirm=True)
    stamp = int(time.time())
    for later in (0, 10):
        assert await hear(rt, stamped(stamp + later)) == "flood"
    setup.tx.disarm("user")
    setup.tx.arm(confirm=True)
    assert await hear(rt, stamped(stamp)) == "flood"


@pytest.mark.asyncio
async def test_an_advert_that_was_sent_holds_its_node(setup, test_db):
    rt = runtime_with(setup.runtime, duty_cycle_enforced=False, filter_advert_hours=12)
    setup.tx.arm(confirm=True)
    assert await hear(rt, stamped(int(time.time()))) == "flood"
    await setup.tx._send(setup.tx._queue.popleft())
    assert await hear(rt, stamped(int(time.time()))) == "filter_advert"


def test_giving_back_an_advert_leaves_a_later_one():
    eng = filtering(filter_advert_hours=1, filter_advert_time=True)
    eng.armed = True
    stamp = 1_798_000_000
    first = eng.decide(stamped(stamp), RxFacts(), NOW, wall_now=stamp)
    later = eng.decide(stamped(stamp + 3600), RxFacts(), NOW + 3600, wall_now=stamp + 3600)
    assert first.forward and later.forward
    eng.give_back(first.claim)
    again = eng.decide(stamped(stamp + 3601), RxFacts(), NOW + 3601, wall_now=stamp + 3601)
    assert again.reason == "filter_advert"
    again = eng.decide(stamped(stamp + 3600), RxFacts(), NOW + 7200, wall_now=stamp + 7200)
    assert again.reason == "filter_advert_time"
    eng.give_back(later.claim)  # back to the stamp before it, which was relayed
    again = eng.decide(stamped(stamp), RxFacts(), NOW + 7200, wall_now=stamp + 7200)
    assert again.reason == "filter_advert_time"
    again = eng.decide(stamped(stamp + 1), RxFacts(), NOW + 7200, wall_now=stamp + 7200)
    assert again.forward


def test_giving_back_leaves_what_others_did_since():
    eng = filtering(filter_dead_requests=3, filter_dead_minutes=10)
    eng.armed = True
    forwards = [judge(eng, request(0x10, 0x20)) for _ in range(3)]
    assert judge(eng, request(0x10, 0x20)).reason == "filter_dead"
    eng.give_back(forwards[0].claim)  # two still count: one more may go
    assert reasons(eng, [request(0x10, 0x20) for _ in range(2)]) == ["flood", "filter_dead"]
    # An answer started the count over: the old requests no longer matter.
    judge(eng, request(0x20, 0x10, RESPONSE))
    fresh = [judge(eng, request(0x10, 0x20), NOW + 1) for _ in range(3)]
    for old in forwards:
        eng.give_back(old.claim)
    assert judge(eng, request(0x10, 0x20), NOW + 1).reason == "filter_dead"
    assert all(d.forward for d in fresh)
    # The one request of a period, dropped by the sender, may be tried again.
    late = judge(eng, request(0x10, 0x20), NOW + 602)
    assert late.forward and judge(eng, request(0x10, 0x20), NOW + 603).reason == "filter_dead"
    eng.give_back(late.claim)
    assert judge(eng, request(0x10, 0x20), NOW + 604).forward

    eng = filtering(filter_sweep_targets=1)
    eng.armed = True
    twice = [judge(eng, login(MALLORY, 0x10)) for _ in range(2)]
    eng.give_back(twice[0].claim)  # the other login to that node was sent
    assert judge(eng, login(MALLORY, 0x11)).reason == "filter_sweep"
    eng.give_back(twice[1].claim)
    assert judge(eng, login(MALLORY, 0x11)).forward


def test_a_forward_without_these_rules_claims_nothing():
    assert judge(filtering(), request(0x10, 0x20)).claim is None
    assert judge(filtering(**flows(req=(5, 60))), request(0x10, 0x20)).claim is None


@pytest.mark.asyncio
async def test_a_contact_known_by_part_of_its_key_is_a_stranger_everywhere(test_db):
    await ContactRepository.upsert(ContactUpsert(public_key=ALICE[:6].hex()))
    await ContactRepository.upsert(ContactUpsert(public_key=MALLORY.hex()))
    rt = runtime_with(HostRepeaterRuntime(), filter_acl_bypass="contacts")
    await rt._refresh_contacts()
    assert rt._acl_bytes() == {MALLORY[0]} and rt._acl_keys() == {MALLORY}


def test_only_logins_from_a_contact_are_left_out_of_the_login_check():
    eng = filtering(filter_sweep_targets=1)
    own = [login(MALLORY, 0x10), login(MALLORY, ALICE[0])]
    assert reasons(eng, own, contacts=(ALICE,)) == ["flood", "filter_sweep"]
    assert reasons(eng, [login(ALICE, d) for d in (1, 2)], contacts=(ALICE,)) == ["flood"] * 2
