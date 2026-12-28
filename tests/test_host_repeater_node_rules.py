"""Host repeater: rules on one node or one conversation (dmc-dev acfe4539).

Ported from the firmware rules ``KeyRules.h``, ``FlowGuard.h`` and ``FlowLimiter.h`` with
their callers in ``Filter.cpp``. These are the only filter rules direct packets go through.
"""

import json
import time
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.fanout import community_mqtt as cm
from app.models import ContactUpsert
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
        # Only the first byte of the sender can be read here: not enough for the rule.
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


def test_mqtt_gets_counts_but_no_keys():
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
    assert MALLORY[:4].hex() not in json.dumps(payload).lower()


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
