"""Golden vectors for the host repeater forwarding engine (plan 29, Phase 2).

Frames are built by hand from the MeshCore wire format; expected bytes follow
``src/Mesh.cpp`` (flood append, direct strip, routed ACK regeneration, multipart
ACK, TRACE SNR append) and the repeater / DMC / OpenHop gates.
"""

import hashlib
import hmac
import random
import time

import pytest
from Crypto.Cipher import AES
from nacl.signing import SigningKey

from app.channel_constants import PUBLIC_CHANNEL_KEY
from app.region_resolver import compute_transport_code
from app.services.host_repeater_engine import (
    AdvertLimiter,
    DmcLimiter,
    ForwardingEngine,
    RadioParams,
    RxFacts,
    TxDutyWindow,
    lora_airtime_ms,
    packet_hash,
    packet_score,
    rx_delay_ms,
)
from app.services.host_repeater_settings import (
    STORED_DOCUMENT,
    BlockedChannel,
    DmcTypeLimits,
    FilterRule,
    HostRepeaterSettings,
    PolicyConfig,
    PolicyRule,
    RegionConfig,
)

OUR_KEY = bytes([0xAB, 0xCD, 0xEF]) + bytes(range(29))
RADIO = RadioParams(freq_mhz=869.618, bw_khz=62.5, sf=8, cr=8)
NOW = 1000.0

FLOOD, TFLOOD, DIRECT, TDIRECT = 1, 0, 2, 3
REQ, TXT, ACK, ADVERT, GRP_TXT, GRP_DATA, TRACE, MULTIPART, CONTROL, RAW_CUSTOM = (
    0x00,
    0x02,
    0x03,
    0x04,
    0x05,
    0x06,
    0x09,
    0x0A,
    0x0B,
    0x0F,
)


def frame(
    route: int, ptype: int, path_byte: int, path: bytes, payload: bytes, codes: bytes = b""
) -> bytes:
    return bytes([(ptype << 2) | route]) + codes + bytes([path_byte]) + path + payload


def grp_payload(n: int = 0) -> bytes:
    # channel hash 0x42, 2-byte MAC, one 16-byte block; n makes payloads unique
    return bytes([0x42, 0x01, 0x02]) + bytes([n]) * 16


def engine(**overrides) -> ForwardingEngine:
    return ForwardingEngine(HostRepeaterSettings(**overrides), OUR_KEY, RADIO, rng=random.Random(1))


def decide(eng: ForwardingEngine, raw: bytes, now: float = NOW, **facts):
    return eng.decide(raw, RxFacts(**facts), now, wall_now=time.time())


# ── airtime / hash ──────────────────────────────────────────────────────


def test_airtime_matches_semtech_reference():
    # SF7 / 125 kHz / CR 4/5, 10 bytes, 8 preamble symbols: 41.216 ms (Semtech calculator)
    ms = lora_airtime_ms(10, RadioParams(868.0, 125.0, 7, 5), preamble_symbols=8)
    assert ms == pytest.approx(41.216, abs=0.001)


def test_airtime_accepts_cr_index_form():
    a = lora_airtime_ms(50, RadioParams(868.0, 62.5, 8, 8))
    b = lora_airtime_ms(50, RadioParams(868.0, 62.5, 8, 4))
    assert a == b


def test_trace_hash_includes_path_byte():
    payload = bytes(12)
    assert packet_hash(TRACE, payload, 1) != packet_hash(TRACE, payload, 2)
    assert packet_hash(GRP_TXT, payload, 1) == packet_hash(GRP_TXT, payload, 2)


# ── flood forwarding ────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("path_byte", "path", "new_path_byte", "ours"),
    [
        (0x02, bytes([0x11, 0x22]), 0x03, bytes([0xAB])),
        (0x41, bytes([0x11, 0x22]), 0x42, bytes([0xAB, 0xCD])),
        (0x81, bytes([0x11, 0x22, 0x33]), 0x82, bytes([0xAB, 0xCD, 0xEF])),
    ],
)
def test_flood_appends_our_hash_at_packet_hash_size(path_byte, path, new_path_byte, ours):
    payload = grp_payload()
    d = decide(engine(), frame(FLOOD, GRP_TXT, path_byte, path, payload))
    assert d.forward and d.reason == "flood"
    assert d.forwarded == frame(FLOOD, GRP_TXT, new_path_byte, path + ours, payload)
    assert d.priority == (new_path_byte & 0x3F)
    assert d.delay_ms is not None and 0 <= d.delay_ms <= 5000


def region_codes(name: str, ptype: int, payload: bytes) -> bytes:
    code = compute_transport_code(name, ptype, payload)
    assert code is not None
    return code.to_bytes(2, "little") + b"\x00\x00"


def scoped(name: str, n: int = 0, hops: int = 1) -> bytes:
    payload = grp_payload(n)
    path = bytes([0x11]) * hops
    return frame(TFLOOD, GRP_TXT, hops, path, payload, region_codes(name, GRP_TXT, payload))


def region(name: str, parent: str | None = None, deny: bool = False) -> RegionConfig:
    return RegionConfig(name=name, parent=parent, deny_flood=deny)


def test_transport_flood_keeps_codes_and_needs_a_listed_allowed_region():
    payload = grp_payload()
    codes = region_codes("nl", GRP_TXT, payload)
    raw = frame(TFLOOD, GRP_TXT, 0x01, b"\x11", payload, codes)
    # The host pipeline's known_regions match does not count: only the host list does.
    assert decide(engine(), raw, region="nl").reason == "unknown_region"
    d = decide(engine(regions=[region("nl")]), raw)
    assert d.forward
    assert d.forwarded == frame(TFLOOD, GRP_TXT, 0x02, b"\x11\xab", payload, codes)
    assert decide(engine(regions=[region("be")]), raw).reason == "unknown_region"
    denied = engine(regions=[region("nl", deny=True)])
    assert decide(denied, raw).reason == "region_denied"


def test_region_names_are_stored_without_hash_and_validated():
    settings = HostRepeaterSettings(regions=[{"name": "#nl"}, {"name": "nl-nh", "parent": "#nl"}])
    assert [(r.name, r.parent) for r in settings.regions] == [("nl", None), ("nl-nh", "nl")]
    bad = [
        {"regions": [{"name": "nl"}, {"name": "nl"}]},
        {"regions": [{"name": "nl-nh", "parent": "nl"}]},
        {"regions": [{"name": "a", "parent": "b"}, {"name": "b", "parent": "a"}]},
        {"regions": [{"name": "nl"}], "home_region": "be"},
        {"regions": [{"name": "has space"}]},
        {"regions": [{"name": "x" * 31}]},
        {"regions": [{"name": f"r{i}"} for i in range(33)]},
    ]
    for doc in bad:
        with pytest.raises(ValueError):
            HostRepeaterSettings.model_validate(doc)


def test_legacy_region_rules_document_still_loads():
    # The document shadow mode saved before the region map existed (live DB, v1).
    legacy = HostRepeaterSettings().model_dump(mode="json", by_alias=True)
    for key in (
        "regions",
        "home_region",
        "dc_gate_enabled",
        "dc_gate_duty_threshold",
        "dc_gate_duty_hysteresis",
    ):
        legacy.pop(key)
    legacy["region_rules"] = {}
    legacy["shadow_enabled"] = True
    loaded = HostRepeaterSettings.model_validate(legacy)
    assert loaded.shadow_enabled and loaded.regions == []
    converted = HostRepeaterSettings.model_validate({"region_rules": {"nl": "deny", "be": "allow"}})
    assert [(r.name, r.deny_flood) for r in converted.regions] == [("nl", True), ("be", False)]


# ── DMC duty-cycle region gating ────────────────────────────────────────


# TxDutyWindow: the cases of DMC ``test/test_region_gating/test_tx_duty_window.cpp``.


def test_duty_window_idle_reads_zero():
    duty = TxDutyWindow()
    assert [duty.percent(t) for t in (1.0, 61.0, 601.0)] == [0, 0, 0]


@pytest.mark.parametrize(("airtime_ms", "percent"), [(6000, 10), (15_000, 25), (2400, 4)])
def test_duty_window_reads_the_true_share_of_a_minute(airtime_ms, percent):
    duty = TxDutyWindow()
    duty.add(0.0, airtime_ms)
    assert duty.percent(0.0) == percent


def test_duty_window_clamps_at_100():
    duty = TxDutyWindow()
    duty.add(0.0, 60_000)
    assert duty.percent(0.0) == 100
    duty.add(0.0, 60_000)
    assert duty.percent(0.0) == 100


def test_duty_window_slots_accumulate_and_expire():
    duty = TxDutyWindow()
    duty.add(0.0, 3000)
    duty.add(10.0, 3000)
    assert duty.percent(10.0) == 10
    assert duty.percent(59.9) == 10
    assert duty.percent(60.0) == 5  # the first slot is a full window old
    assert duty.percent(70.0) == 0


def test_duty_window_long_idle_clears_it_and_it_still_works():
    duty = TxDutyWindow()
    duty.add(0.0, 30_000)
    assert duty.percent(0.0) == 50
    assert duty.percent(6000.0) == 0
    duty.add(6000.0, 12_000)
    assert duty.percent(6000.0) == 20


def test_duty_window_steady_sending_reads_its_duty():
    duty = TxDutyWindow()
    for t in range(0, 600, 5):
        duty.add(float(t), 200.0)  # 4 % of wall time
    assert duty.percent(599.0) == 4


TREE = [region("nl"), region("nl-nh", "nl"), region("nl-nh-ams", "nl-nh")]


def gated_engine(**overrides) -> ForwardingEngine:
    return engine(regions=TREE, dc_gate_enabled=True, **overrides)


def test_gate_closes_layers_outside_in_and_protects_the_innermost():
    eng = gated_engine()
    eng.add_tx(NOW, 3600)  # 6 % of the last minute, over the default 5
    snap = eng.gate_snapshot(NOW)
    # Checks run every 10 s; the first one ran before the airtime was spent.
    assert snap["duty_percent"] == 6 and snap["level"] == 0 and snap["max_level"] == 3
    assert (snap["threshold"], snap["hysteresis"]) == (5, 2)
    snap = eng.gate_snapshot(NOW + 10)
    assert snap["level"] == 1 and snap["wildcard_gated"] and snap["gated_regions"] == []
    plain = frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(1))
    assert decide(eng, plain, now=NOW + 10).reason == "region_gated"
    assert decide(eng, scoped("nl", 2), now=NOW + 10).forward

    snap = eng.gate_snapshot(NOW + 20)
    assert snap["level"] == 2 and snap["gated_regions"] == ["nl"]
    assert decide(eng, scoped("nl", 3), now=NOW + 20).reason == "region_gated"
    assert decide(eng, scoped("nl-nh", 4), now=NOW + 20).forward

    snap = eng.gate_snapshot(NOW + 30)
    assert snap["level"] == 3 and snap["gated_regions"] == ["nl", "nl-nh"]
    assert decide(eng, scoped("nl-nh-ams", 5), now=NOW + 30).forward
    # Max level reached: stays there while the duty cycle is above the threshold.
    assert eng.gate_snapshot(NOW + 40)["level"] == 3


def test_gate_holds_between_the_margins_and_recovers_inside_out():
    eng = gated_engine()
    eng.add_tx(NOW, 1200)
    eng.add_tx(NOW + 5, 2400)
    assert eng.gate_snapshot(NOW + 30)["level"] == 3
    # 4 %: under the threshold (5) but not under threshold - hysteresis (3): hold.
    eng.add_tx(NOW + 55, 2400)
    snap = eng.gate_snapshot(NOW + 90)
    assert snap["duty_percent"] == 4 and snap["level"] == 3
    # The window empties; layers re-open one per check, with up to 30 s of jitter each.
    levels = [eng.gate_snapshot(NOW + t)["level"] for t in range(100, 260, 5)]
    assert sorted(levels, reverse=True) == levels and set(levels) == {3, 2, 1, 0}
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(9)), now=NOW + 260).forward


def test_hysteresis_as_high_as_the_threshold_never_reopens():
    eng = gated_engine(dc_gate_duty_threshold=5, dc_gate_duty_hysteresis=5)
    eng.add_tx(NOW, 6000)
    assert eng.gate_snapshot(NOW + 30)["level"] == 3
    assert eng.gate_snapshot(NOW + 600)["level"] == 3


def test_home_region_is_never_gated():
    eng = gated_engine(home_region="nl")
    eng.add_tx(NOW, 6000)
    snap = eng.gate_snapshot(NOW + 30)
    assert snap["level"] == 3 and snap["gated_regions"] == ["nl-nh"]
    assert decide(eng, scoped("nl", 1), now=NOW + 30).forward


def test_flat_list_only_gates_the_wildcard_and_no_regions_never_gates():
    flat = engine(regions=[region("nl"), region("be")], dc_gate_enabled=True)
    flat.add_tx(NOW, 6000)
    snap = flat.gate_snapshot(NOW + 30)
    assert snap["max_level"] == 1 and snap["level"] == 1 and snap["gated_regions"] == []
    assert decide(flat, scoped("be", 1), now=NOW + 30).forward
    none = engine(dc_gate_enabled=True)
    none.add_tx(NOW, 6000)
    assert none.gate_snapshot(NOW + 30)["level"] == 0
    assert decide(none, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(2)), now=NOW + 30).forward


def test_gate_off_never_gates_and_outside_the_eu_band_it_works_the_same():
    off = engine(regions=TREE)
    off.add_tx(NOW, 6000)
    assert off.gate_snapshot(NOW + 30)["level"] == 0
    us = ForwardingEngine(
        HostRepeaterSettings(regions=TREE, dc_gate_enabled=True),
        OUR_KEY,
        RadioParams(freq_mhz=910.525, bw_khz=62.5, sf=8, cr=8),
        rng=random.Random(1),
    )
    us.add_tx(NOW, 6000)
    snap = us.gate_snapshot(NOW + 30)
    assert snap["duty_percent"] == 10 and snap["level"] == 3


def test_a_decision_alone_is_not_airtime():
    """The runtime reports what was sent (``HostRepeaterRuntime.on_forward_sent``)."""
    eng = gated_engine()
    for n in range(5):
        assert decide(eng, scoped("nl", n + 10), now=NOW).forward
    assert eng.gate_snapshot(NOW)["duty_percent"] == 0


def test_a_stored_budget_threshold_is_left_behind_and_the_gate_stays_on():
    stored = HostRepeaterSettings(regions=TREE, flood_max=12).model_dump(mode="json", by_alias=True)
    del stored["dc_gate_duty_threshold"], stored["dc_gate_duty_hysteresis"]
    stored |= {"dc_gate_enabled": True, "dc_gate_threshold": 70, "dc_gate_hysteresis": 10}
    loaded = HostRepeaterSettings.model_validate(stored, context=STORED_DOCUMENT)
    assert loaded.dc_gate_enabled and loaded.flood_max == 12 and len(loaded.regions) == 3
    assert (loaded.dc_gate_duty_threshold, loaded.dc_gate_duty_hysteresis) == (5, 2)
    saved = loaded.model_dump(mode="json", by_alias=True)
    assert "dc_gate_threshold" not in saved and "dc_gate_hysteresis" not in saved


def test_plain_flood_stays_plain_and_can_be_denied():
    raw = frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload())
    d = decide(engine(), raw)
    assert d.forwarded is not None and d.forwarded[0] & 0x03 == FLOOD
    assert decide(engine(unscoped_flood_allow=False), raw).reason == "unscoped_denied"


def zero_code(n: int = 0, hops: int = 1, code1: int = 0) -> bytes:
    """A transport flood with transport code 0, which firmware 1.18 treats as un-scoped."""
    path = bytes([0x11]) * hops
    codes = b"\x00\x00" + code1.to_bytes(2, "little")
    return frame(TFLOOD, GRP_TXT, hops, path, grp_payload(n), codes)


def test_zero_code_flood_follows_the_wildcard():
    # RegionMap::findMatch (#3568, DMC MeshCore #22): code 0 is the wildcard.
    d = decide(engine(), zero_code(1))
    assert d.forward
    assert d.forwarded == frame(TFLOOD, GRP_TXT, 0x02, b"\x11\xab", grp_payload(1), bytes(4))
    assert decide(engine(), zero_code(2, code1=0x1234)).forward
    # A listed region does not change that; '*' is what decides.
    assert decide(engine(regions=[region("nl")]), zero_code(3)).forward


def test_zero_code_flood_obeys_denied_wildcard():
    raw = zero_code(1)
    assert decide(engine(unscoped_flood_allow=False), raw).reason == "unscoped_denied"
    # A real code still matches its region while '*' is denied.
    eng = engine(regions=[region("nl")], unscoped_flood_allow=False)
    assert decide(eng, scoped("nl", 2)).forward


def test_zero_code_flood_obeys_the_wildcard_gate():
    eng = gated_engine()
    eng.add_tx(NOW, 6000)
    assert eng.gate_snapshot(NOW + 10)["wildcard_gated"]
    assert decide(eng, zero_code(1), now=NOW + 10).reason == "region_gated"
    assert decide(eng, scoped("nl", 2), now=NOW + 10).forward


def test_zero_code_flood_obeys_flood_max_unscoped():
    raw = zero_code(1, hops=2)
    assert decide(engine(flood_max_unscoped=2), raw).reason == "flood_max"
    assert decide(engine(flood_max_unscoped=3), raw).forward
    # Scoped floods are not held to flood.max.unscoped.
    assert decide(engine(regions=[region("nl")], flood_max_unscoped=0), scoped("nl", 2)).forward


def test_duplicate_is_dropped_even_with_a_different_path():
    eng = engine()
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x01, b"\x11", grp_payload())).forward
    again = decide(eng, frame(FLOOD, GRP_TXT, 0x02, b"\x11\x22", grp_payload()))
    assert again.reason == "duplicate"


def test_seen_table_entry_expires_after_ttl():
    eng = engine(seen_ttl_seconds=300)
    raw = frame(FLOOD, GRP_TXT, 0x01, b"\x11", grp_payload())
    assert decide(eng, raw, now=NOW).forward
    assert decide(eng, raw, now=NOW + 301).forward


@pytest.mark.parametrize("ptype", [RAW_CUSTOM, TRACE, CONTROL, MULTIPART])
def test_types_the_firmware_never_flood_forwards(ptype):
    d = decide(engine(), frame(FLOOD, ptype, 0x00, b"", bytes(20)))
    assert d.reason == "type_not_forwarded"


def test_flood_max_variants():
    raw = frame(FLOOD, GRP_TXT, 0x02, b"\x11\x22", grp_payload())
    assert decide(engine(flood_max=2), raw).reason == "flood_max"
    assert decide(engine(flood_max_unscoped=2), raw).reason == "flood_max"
    assert decide(engine(flood_max=3), raw).forward


def test_loop_detect_minimal_one_byte_threshold_is_four():
    three = bytes([0xAB, 0x11, 0xAB, 0x22, 0xAB])
    four = three + b"\xab"
    assert decide(engine(), frame(FLOOD, GRP_TXT, len(three), three, grp_payload(1))).forward
    assert decide(engine(), frame(FLOOD, GRP_TXT, len(four), four, grp_payload(2))).reason == "loop"
    assert decide(
        engine(loop_detect="off"), frame(FLOOD, GRP_TXT, len(four), four, grp_payload(3))
    ).forward


def test_path_full_when_our_hash_does_not_fit():
    path = bytes(64)  # 32 hops of 2-byte hashes
    raw = frame(FLOOD, GRP_TXT, 0x40 | 32, path, grp_payload())
    assert decide(engine(loop_detect="off"), raw).reason == "path_full"


def test_for_us_and_own_origin_are_not_forwarded():
    raw = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0xAB, 0x22]) + bytes(18))
    assert decide(engine(), raw, for_us=True).reason == "for_us"
    raw2 = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x22, 0xAB]) + bytes(18))
    assert decide(engine(), raw2, own_origin=True).reason == "own_origin"


def test_incomplete_peer_packet_is_malformed():
    raw = frame(FLOOD, TXT, 0x00, b"", bytes([0x11, 0x22, 0x01, 0x02]))
    assert decide(engine(), raw).reason == "malformed"


def test_advert_needs_valid_signature_and_is_not_ours():
    key = SigningKey.generate()
    pub = bytes(key.verify_key)
    ts = (123456).to_bytes(4, "little")
    app_data = b"\x81node"
    sig = key.sign(pub + ts + app_data).signature
    good = pub + ts + sig + app_data
    assert decide(engine(), frame(FLOOD, ADVERT, 0x00, b"", good)).forward
    bad = pub + ts + bytes(64) + app_data
    assert decide(engine(), frame(FLOOD, ADVERT, 0x00, b"", bad)).reason == "bad_signature"
    ours = OUR_KEY + ts + sig + app_data
    assert decide(engine(), frame(FLOOD, ADVERT, 0x00, b"", ours)).reason == "own_origin"
    far = frame(FLOOD, ADVERT, 8, bytes(range(1, 9)), good)
    assert decide(engine(), far).reason == "flood_max"  # flood.max.advert default 8


def test_too_large_for_the_raw_send_command():
    payload = bytes([0x42, 1, 2]) + bytes(16 * 10)  # 163 bytes
    raw = frame(FLOOD, GRP_TXT, 0x44, bytes(8), payload)  # 1 + 1 + 8 + 163 = 173
    d = decide(engine(loop_detect="off"), raw)
    assert d.reason == "too_large"


def test_duty_cycle_window_drops_when_budget_is_used():
    eng = engine(max_airtime_per_minute_ms=400)
    first = decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(1)))
    assert first.forward and first.airtime_ms and first.airtime_ms < 400
    second = decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(2)))
    assert second.reason == "duty_cycle"
    later = decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(3)), now=NOW + 61)
    assert later.forward


# ── direct forwarding ───────────────────────────────────────────────────


def test_direct_strips_our_hash_priority_zero():
    payload = bytes([0x33, 0x44]) + bytes(18)
    d = decide(engine(), frame(DIRECT, TXT, 0x02, b"\xab\x22", payload))
    assert d.forward and d.reason == "direct"
    assert d.forwarded == frame(DIRECT, TXT, 0x01, b"\x22", payload)
    assert d.priority == 0


def test_direct_two_byte_hash_strip():
    payload = bytes(20)
    raw = frame(DIRECT, REQ, 0x42, b"\xab\xcd\x11\x22", payload)
    d = decide(engine(), raw)
    assert d.forwarded == frame(DIRECT, REQ, 0x41, b"\x11\x22", payload)


def test_direct_not_next_hop_and_zero_hop():
    assert decide(engine(), frame(DIRECT, TXT, 0x01, b"\x22", bytes(20))).reason == "not_next_hop"
    assert decide(engine(), frame(DIRECT, TXT, 0x00, b"", bytes(20))).reason == "zero_hop"


def test_routed_ack_is_regenerated_as_plain_direct_without_delay():
    codes = bytes([1, 2, 3, 4])
    payload = bytes([9, 8, 7, 6])
    d = decide(engine(), frame(TDIRECT, ACK, 0x02, b"\xab\x33", payload, codes))
    assert d.reason == "ack" and d.delay_ms == 0.0 and d.priority == 0
    assert d.forwarded == bytes([(ACK << 2) | DIRECT, 0x01, 0x33]) + payload


def test_multipart_ack_relayed_as_plain_ack_with_spacing():
    payload = bytes([(2 << 4) | ACK, 9, 8, 7, 6])
    d = decide(engine(), frame(DIRECT, MULTIPART, 0x02, b"\xab\x33", payload))
    assert d.reason == "multipart_ack"
    assert d.delay_ms == 900.0
    assert d.forwarded == bytes([(ACK << 2) | DIRECT, 0x01, 0x33, 9, 8, 7, 6])
    other = bytes([(2 << 4) | TXT, 9, 8, 7, 6])
    assert decide(engine(), frame(DIRECT, MULTIPART, 0x02, b"\xab\x33", other)).reason == (
        "multipart_unsupported"
    )


def test_trace_appends_snr_priority_five():
    head = bytes(8) + bytes([0x00])  # tag, auth, flags (1-byte hashes)
    hashes = bytes([0x55, 0xAB, 0x66])
    raw = frame(DIRECT, TRACE, 0x01, b"\x14", head + hashes)
    d = decide(engine(), raw, snr=7.25)
    assert d.reason == "trace" and d.priority == 5
    assert d.forwarded == frame(DIRECT, TRACE, 0x02, b"\x14\x1d", head + hashes)
    neg = decide(engine(), raw, snr=-3.5)
    assert neg.forwarded is not None and neg.forwarded[3] == 0xF2  # int8(-14)
    end = frame(DIRECT, TRACE, 0x03, b"\x01\x02\x03", head + hashes)
    assert decide(engine(), end).reason == "trace_end"
    other = frame(DIRECT, TRACE, 0x00, b"", head + hashes)
    assert decide(engine(), other).reason == "not_next_hop"


def test_high_bit_control_is_zero_hop_only():
    raw = frame(DIRECT, CONTROL, 0x01, b"\xab", bytes([0x80]) + bytes(5))
    assert decide(engine(), raw).reason == "control_zero_hop"


def test_no_identity_or_radio_means_no_decision():
    raw = frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload())
    assert (
        ForwardingEngine(HostRepeaterSettings(), None, RADIO).decide(raw, RxFacts(), NOW).reason
        == "no_identity"
    )
    assert (
        ForwardingEngine(HostRepeaterSettings(), OUR_KEY, None).decide(raw, RxFacts(), NOW).reason
        == "no_radio"
    )


# ── OpenHop policy (evaluated first) ────────────────────────────────────


def rule(rid: str, cond: dict, action: str) -> PolicyRule:
    return PolicyRule.model_validate({"id": rid, "if": cond, "then": {"action": action}})


def test_policy_drop_runs_before_everything_including_direct():
    policy = PolicyConfig(
        enabled=True,
        rules=[rule("r1", {"field": "payload_type", "op": "equals", "value": TXT}, "drop")],
    )
    d = decide(engine(policy=policy), frame(DIRECT, TXT, 0x02, b"\xab\x22", bytes(20)))
    assert d.reason == "policy_drop" and d.policy_rule_id == "r1"


def test_policy_allow_does_not_bypass_gates_and_log_only_is_recorded():
    policy = PolicyConfig(
        enabled=True,
        rules=[
            rule("allow-all", {"field": "hop_count", "op": "greater_or_equal", "value": 0}, "allow")
        ],
    )
    eng = engine(policy=policy)
    raw = frame(FLOOD, GRP_TXT, 0x01, b"\x11", grp_payload())
    assert decide(eng, raw).forward
    assert decide(eng, raw).reason == "duplicate"
    log_policy = PolicyConfig(
        enabled=True,
        rules=[rule("watch", {"field": "channel_hash", "op": "equals", "value": "42"}, "log_only")],
    )
    d = decide(engine(policy=log_policy), raw)
    assert d.forward and d.policy_rule_id == "watch" and d.policy_action == "log_only"


def test_policy_default_action_and_groups():
    policy = PolicyConfig.model_validate(
        {
            "enabled": True,
            "default_action": "drop",
            "objects": {"channel_hash_groups": {"ok": ["42"]}},
            "rules": [
                {
                    "id": "keep",
                    "if": {"field": "channel_hash", "op": "in", "value": "@channel_hash_groups.ok"},
                    "then": {"action": "allow"},
                }
            ],
        }
    )
    eng = engine(policy=policy)
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload())).forward
    other = bytes([0x43, 1, 2]) + bytes(16)
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", other)).reason == "policy_drop"


# ── DMC filter ──────────────────────────────────────────────────────────


def test_dmc_limiter_hard_and_soft():
    hard = DmcLimiter(2, 60)
    assert [hard.allow(0, 0) for _ in range(3)] == [True, True, False]
    assert hard.allow(61, 0)  # new window
    soft = DmcLimiter(4, 60, soft=2)
    results = [soft.allow(0, 255) for _ in range(5)]
    assert results == [True, True, False, False, False]  # rnd 255 fails the ramp
    soft2 = DmcLimiter(4, 60, soft=2)
    assert [soft2.allow(0, 0) for _ in range(5)] == [True, True, True, False, False]


def test_dmc_filter_hops_hash_channel_rate():
    types = {"GRP_TXT": DmcTypeLimits(hops_max=2, rate_limit=1, rate_secs=60)}
    eng = engine(filter_enabled=True, filter_types=types)
    assert (
        decide(eng, frame(FLOOD, GRP_TXT, 0x02, b"\x11\x22", grp_payload(1))).reason
        == "filter_hops"
    )
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(2))).forward
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(3))).reason == "filter_rate"

    blocked = engine(filter_enabled=True, filter_channels=[BlockedChannel(hash="42")])
    assert (
        decide(blocked, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload())).reason == "filter_channel"
    )

    min2 = engine(filter_enabled=True, filter_min_hash_bytes=2)
    assert decide(min2, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload())).reason == "filter_hash"


def test_dmc_channel_block_does_not_consume_rate_budget():
    types = {"GRP_TXT": DmcTypeLimits(hops_max=32, rate_limit=1, rate_secs=60)}
    eng = engine(
        filter_enabled=True, filter_types=types, filter_channels=[BlockedChannel(hash="42")]
    )
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(1))).reason == "filter_channel"
    other = bytes([0x43, 1, 2]) + bytes(16)
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", other)).forward


def test_dmc_acl_bypass_and_direct_exempt():
    types = {"TXT_MSG": DmcTypeLimits(hops_max=0, rate_limit=1, rate_secs=60)}
    eng = engine(filter_enabled=True, filter_types=types)
    raw = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x55, 0x66]) + bytes(18))
    assert decide(eng, raw).reason == "filter_hops"
    raw2 = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x55, 0x67]) + bytes(18))
    assert decide(eng, raw2, acl_hashes=frozenset({0x67})).forward
    direct = frame(DIRECT, TXT, 0x02, b"\xab\x22", bytes(20))
    assert decide(eng, direct).forward


def _public_grp(timestamp: int, text: bytes) -> bytes:
    key = bytes.fromhex(PUBLIC_CHANNEL_KEY)
    plain = timestamp.to_bytes(4, "little") + b"\x00" + text
    plain += bytes(-len(plain) % 16)
    ct = AES.new(key, AES.MODE_ECB).encrypt(plain)
    mac = hmac.new(key + bytes(16), ct, hashlib.sha256).digest()[:2]
    return bytes([0x11]) + mac + ct


def test_dmc_malformed_public_scan():
    eng = engine(filter_enabled=True, filter_malformed=True)
    good = _public_grp(int(time.time()), b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", good)).forward
    stale = _public_grp(int(time.time()) - 8 * 86400, b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", stale)).reason == "filter_malformed"
    empty = _public_grp(int(time.time()), b"")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", empty)).reason == "filter_malformed"
    bad_utf8 = _public_grp(int(time.time()), b"\xff\xfe")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", bad_utf8)).reason == "filter_malformed"
    assert eng.filter_counters.malformed == {"short": 0, "time": 1, "empty": 1, "utf8": 1}


def _colliding_secret(target: int) -> bytes:
    for i in range(100_000):
        secret = hashlib.sha256(b"private-%d" % i).digest()[:16]
        if hashlib.sha256(secret).digest()[0] == target:
            return secret
    raise AssertionError("no colliding secret found")


def _grp(secret: bytes, timestamp: int, text: bytes) -> bytes:
    plain = timestamp.to_bytes(4, "little") + b"\x00" + text
    plain += bytes(-len(plain) % 16)
    ct = AES.new(secret, AES.MODE_ECB).encrypt(plain)
    mac = hmac.new(secret + bytes(16), ct, hashlib.sha256).digest()[:2]
    return bytes([hashlib.sha256(secret).digest()[0]]) + mac + ct


def test_dmc_malformed_scan_leaves_a_private_channel_on_publics_hash_byte_alone():
    """Public's key cannot open it, so there is no content to judge."""
    eng = engine(filter_enabled=True, filter_malformed=True)
    payload = _grp(_colliding_secret(0x11), int(time.time()), b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", payload)).forward
    assert eng.filter_counters.malformed == {"short": 0, "time": 0, "empty": 0, "utf8": 0}


def test_dmc_channel_block_by_name_checks_the_key():
    own = hashlib.sha256(b"#bot").digest()[:16]
    hash_byte = hashlib.sha256(own).digest()[0]
    eng = engine(filter_enabled=True, filter_channels=[BlockedChannel(name="#bot")])
    now = int(time.time())
    other = _grp(_colliding_secret(hash_byte), now, b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", other)).forward
    blocked = _hashtag_grp("#bot", now, b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", blocked)).reason == "filter_channel"
    assert eng.filter_snapshot(time.time())["channels"] == [
        {"hash": f"{hash_byte:02x}", "name": "#bot", "drops": 1}
    ]


def test_dmc_channel_block_by_name_works_for_public():
    eng = engine(filter_enabled=True, filter_channels=[BlockedChannel(name="Public")])
    payload = _public_grp(int(time.time()), b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", payload)).reason == "filter_channel"


def test_dmc_channel_block_counts_name_and_hash_entries_apart():
    hash_byte = hashlib.sha256(hashlib.sha256(b"#bot").digest()[:16]).digest()[0]
    eng = engine(
        filter_enabled=True,
        filter_channels=[BlockedChannel(name="#bot"), BlockedChannel(hash=f"{hash_byte:02x}")],
    )
    other = _grp(_colliding_secret(hash_byte), int(time.time()), b"alice: hi")
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", other)).reason == "filter_channel"
    drops = [c["drops"] for c in eng.filter_snapshot(time.time())["channels"]]
    assert drops == [0, 1]


@pytest.mark.parametrize(
    "fields",
    [
        {},
        {"hash": "42", "name": "#bot"},
        {"name": "bot"},
        {"name": "#"},
        {"name": "#two words"},
        {"name": "#" + "x" * 31},
    ],
)
def test_blocked_channel_needs_one_hash_or_one_valid_name(fields):
    with pytest.raises(ValueError):
        BlockedChannel(**fields)


def test_dmc_malformed_skips_the_week_window_while_the_clock_is_unset():
    eng = engine(filter_enabled=True, filter_malformed=True)
    unset_clock = 1715731200.0  # 15 May 2024, the fw default boot date
    old = _public_grp(int(unset_clock) - 30 * 86400, b"alice: hi")
    raw = frame(FLOOD, GRP_TXT, 0x00, b"", old)
    assert eng.decide(raw, RxFacts(), NOW, wall_now=unset_clock).forward
    zero = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(0, b"alice: hi"))
    assert eng.decide(zero, RxFacts(), NOW, wall_now=unset_clock).reason == "filter_malformed"


def _hashtag_grp(name: str, timestamp: int, text: bytes) -> bytes:
    secret = hashlib.sha256(name.encode()).digest()[:16]
    plain = timestamp.to_bytes(4, "little") + b"\x00" + text
    plain += bytes(-len(plain) % 16)
    ct = AES.new(secret, AES.MODE_ECB).encrypt(plain)
    mac = hmac.new(secret + bytes(16), ct, hashlib.sha256).digest()[:2]
    return bytes([hashlib.sha256(secret).digest()[0]]) + mac + ct


def test_dmc_path_prefix_block_matches_whole_entries():
    eng = engine(filter_enabled=True, filter_paths=["a1b2", "C3"])
    assert eng.settings.filter_paths == ["A1B2", "C3"]
    two_byte = frame(FLOOD, GRP_TXT, 0x41, bytes([0xA1, 0xB2]), grp_payload(1))  # 1 hop, 2-byte
    assert decide(eng, two_byte).reason == "filter_path"
    # A1B2 is one 2-byte ID: it is never cut down to the 1-byte entry A1.
    one_byte = frame(FLOOD, GRP_TXT, 0x02, bytes([0xA1, 0xB2]), grp_payload(2))
    assert decide(eng, one_byte).forward
    via_c3 = frame(FLOOD, GRP_TXT, 0x02, bytes([0x10, 0xC3]), grp_payload(3))
    assert decide(eng, via_c3).reason == "filter_path"
    assert eng.filter_snapshot(time.time())["paths"] == [
        {"prefix": "A1B2", "drops": 1},
        {"prefix": "C3", "drops": 1},
    ]
    with pytest.raises(ValueError):
        HostRepeaterSettings(filter_paths=["abc"])
    with pytest.raises(ValueError):
        HostRepeaterSettings(filter_paths=["a1", "A1"])


def test_dmc_advert_origin_window():
    key = SigningKey.generate()
    eng = engine(filter_enabled=True, filter_advert_hours=1)
    assert decide(eng, _signed_advert(key, 1)).forward
    assert decide(eng, _signed_advert(key, 2), now=NOW + 60).reason == "filter_advert"
    assert decide(eng, _signed_advert(key, 3), now=NOW + 3601).forward
    snap = eng.filter_snapshot(time.time())
    assert {k: snap["advert"][k] for k in ("window_h", "cache", "cache_size")} == {
        "window_h": 1,
        "cache": 1,
        "cache_size": 65536,
    }
    assert snap["totals"]["advert"] == 1


def test_dmc_sender_rules_block_throttle_and_first_match():
    now_wall = int(time.time())
    eng = engine(
        filter_enabled=True,
        filter_sender_rules=[
            FilterRule(pattern="Bob", secs=60),
            FilterRule(pattern="Spam*"),
        ],
    )

    def msg(n: int, text: bytes, now: float = NOW):
        return decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(now_wall + n, text)), now)

    assert msg(1, b"SpamBot: buy").reason == "filter_sender"
    assert msg(2, b"Bob: one").forward  # throttle pass
    assert msg(3, b"Bob: two", NOW + 10).reason == "filter_sender"
    assert msg(4, b"Bob: three", NOW + 61).forward  # next window
    assert msg(5, b"Alice: hi").forward
    snap = eng.filter_snapshot(time.time())
    assert snap["senders"] == [
        {"pattern": "Bob", "secs": 60, "prob": 100, "drops": 1, "pass": 2},
        {"pattern": "Spam*", "secs": 0, "prob": 100, "drops": 1, "pass": 0},
    ]


def test_dmc_text_rules_and_watch_list():
    now_wall = int(time.time())
    eng = engine(filter_enabled=True, filter_text_rules=[FilterRule(pattern="^BEACON")])
    beacon = _hashtag_grp("#bots", now_wall, b"bot: BEACON 1")
    # #bots is not watched: its text cannot be read.
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", beacon)).forward
    watched = engine(
        filter_enabled=True,
        filter_text_rules=[FilterRule(pattern="^BEACON")],
        filter_watch=["#bots"],
    )
    assert decide(watched, frame(FLOOD, GRP_TXT, 0x00, b"", beacon)).reason == "filter_text"
    mid = _hashtag_grp("#bots", now_wall, b"bot: a BEACON")
    assert decide(watched, frame(FLOOD, GRP_TXT, 0x00, b"", mid)).forward  # ^ = prefix only
    with pytest.raises(ValueError):
        HostRepeaterSettings(filter_watch=["bots"])
    with pytest.raises(ValueError):
        HostRepeaterSettings(filter_sender_rules=[FilterRule(pattern="x" * 16)])


def test_dmc_rule_dosing_steps_aside_on_a_failed_roll():
    eng = engine(filter_enabled=True, filter_sender_rules=[FilterRule(pattern="*", prob=50)])
    now_wall = int(time.time())
    reasons = [
        decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(now_wall + n, b"a: b"))).reason
        for n in range(200)
    ]
    dropped = reasons.count("filter_sender")
    assert 60 < dropped < 140


def test_dmc_message_age_limit():
    now_wall = time.time()
    eng = engine(filter_enabled=True, filter_age_minutes=60)
    old = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(int(now_wall) - 3700, b"a: old"))
    assert eng.decide(old, RxFacts(), NOW, wall_now=now_wall).reason == "filter_age"
    fresh = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(int(now_wall) - 60, b"a: new"))
    assert eng.decide(fresh, RxFacts(), NOW, wall_now=now_wall).forward
    # Symmetric: a stamp more than the limit ahead is dropped as well, one
    # within the limit (a sender clock running slightly fast) is not.
    future = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(int(now_wall) + 7200, b"a: f"))
    assert eng.decide(future, RxFacts(), NOW, wall_now=now_wall).reason == "filter_age"
    near = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(int(now_wall) + 120, b"a: n"))
    assert eng.decide(near, RxFacts(), NOW, wall_now=now_wall).forward
    # Inactive while the clock is unset.
    unset = 1715731200.0
    stale = frame(FLOOD, GRP_TXT, 0x00, b"", _public_grp(int(unset) - 86400, b"a: x"))
    assert eng.decide(stale, RxFacts(), NOW, wall_now=unset).forward
    assert eng.filter_snapshot(unset)["age"] == {"max_mins": 60, "clock_set": False}


def test_dmc_dryrun_counts_but_forwards():
    types = {"GRP_TXT": DmcTypeLimits(hops_max=2, rate_limit=0, rate_secs=60)}
    eng = engine(filter_enabled=True, filter_dryrun=True, filter_types=types)
    result = decide(eng, frame(FLOOD, GRP_TXT, 0x02, b"\x11\x22", grp_payload(1)))
    assert result.forward and result.filter_dryrun == "filter_hops"
    snap = eng.filter_snapshot(time.time())
    assert snap["dryrun"] is True and snap["dryrun_hits"] == 1
    assert snap["hops"] == {"GRP_TXT": 1} and snap["air_ms"] > 0
    clean = decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(2)))
    assert clean.forward and clean.filter_dryrun is None
    eng.reset_filter_counters()
    assert eng.filter_snapshot(time.time())["totals"]["hops"] == 0


def test_dmc_filter_snapshot_counts_hash_and_sources():
    eng = engine(filter_enabled=True, filter_min_hash_bytes=2)
    raw = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x55, 0x66]) + bytes(18))
    assert decide(eng, raw).reason == "filter_hash"
    snap = eng.filter_snapshot(time.time())
    assert snap["hash"]["size"] == {"1B": 1, "2B": 0, "3B": 0, "4B": 0}
    assert snap["hash"]["top_types"] == {"TXT_MSG": 1}
    assert snap["top_sources"] == [{"hash": "66", "drops": 1}]
    assert snap["config"]["GRP_TXT"] == {"limit": 20, "secs": 60, "soft": 0, "hops_max": 32}


# ── Phase 4: score-based delays ─────────────────────────────────────────


def test_packet_score_ports_packet_score_int():
    # RadioLibWrappers.cpp: 0 below the SF floor, (snr - floor) / 10 * (1 - len / 256), clamped.
    assert packet_score(-10.0, 8, 20) == 0.0
    assert packet_score(-10.1, 8, 20) == 0.0
    assert packet_score(-5.0, 8, 128) == pytest.approx(0.25)
    assert packet_score(20.0, 8, 20) == 1.0
    assert packet_score(-7.4, 7, 0) == pytest.approx(0.01)
    assert packet_score(None, 8, 20) is None
    assert packet_score(5.0, 6, 20) is None  # unknown SF: no score, delays stay off


def test_rx_delay_formula_threshold_and_cap():
    # MyMesh::calcRxDelay: (base ^ (0.85 - score) - 1) * airtime; < 50 ms means "now".
    assert rx_delay_ms(0.0, 100.0, 0.0) == 0.0
    assert rx_delay_ms(None, 100.0, 10.0) == 0.0
    assert rx_delay_ms(0.85, 100.0, 10.0) == 0.0
    assert rx_delay_ms(0.0, 100.0, 10.0) == pytest.approx((10**0.85 - 1) * 100.0)
    assert rx_delay_ms(0.8, 100.0, 10.0) == 0.0  # 12.2 ms, under the 50 ms threshold
    assert rx_delay_ms(0.0, 100_000.0, 20.0) == 32_000.0


def test_engine_holds_only_weak_floods():
    eng = engine(rx_delay_base=10.0)
    weak = frame(FLOOD, GRP_TXT, 0x02, bytes([0x11, 0x22]), grp_payload())
    assert eng.rx_delay_ms(weak, -9.9) > 50.0
    assert eng.rx_delay_ms(weak, 20.0) == 0.0  # score 1: strong receptions are judged now
    assert eng.rx_delay_ms(weak, None) == 0.0
    direct = frame(DIRECT, REQ, 0x01, bytes([0xAB]), bytes(20))
    assert eng.rx_delay_ms(direct, -9.9) == 0.0  # Dispatcher only queues floods
    assert engine().rx_delay_ms(weak, -9.9) == 0.0  # default off


def test_use_score_for_tx_shrinks_the_random_delay_for_strong_receptions():
    raw = frame(FLOOD, GRP_TXT, 0x02, bytes([0x11, 0x22]), grp_payload())
    plain = decide(engine(tx_delay_factor=10.0), raw, snr=20.0)
    scored = decide(engine(tx_delay_factor=10.0, use_score_for_tx=True), raw, snr=20.0)
    assert plain.forward and scored.forward and plain.delay_ms >= 50.0
    assert scored.score == 1.0 and scored.delay_ms == pytest.approx(plain.delay_ms * 0.2)
    # A reception at the SNR floor keeps the full delay; unknown SNR too.
    floor = decide(engine(tx_delay_factor=10.0, use_score_for_tx=True), raw, snr=-10.0)
    assert floor.score == 0.0 and floor.delay_ms == pytest.approx(plain.delay_ms)
    unknown = decide(engine(tx_delay_factor=10.0, use_score_for_tx=True), raw)
    assert unknown.score is None and unknown.delay_ms == pytest.approx(plain.delay_ms)


# ── Phase 4: per-source advert limiter ──────────────────────────────────


def test_advert_limiter_bucket_refill_and_min_interval():
    lim = AdvertLimiter(2, 1, 100, 10)
    assert lim.allow(b"a", 0.0)
    assert not lim.allow(b"a", 5.0)  # min interval
    assert lim.allow(b"a", 20.0)  # second token
    assert not lim.allow(b"a", 40.0)  # bucket empty
    assert lim.allow(b"b", 40.0)  # other node, own bucket
    assert lim.allow(b"a", 120.0)  # one token refilled at t=100
    assert not lim.allow(b"a", 140.0)
    assert (lim.allowed, lim.dropped, lim.tracked) == (4, 3, 2)


def _signed_advert(key: SigningKey, ts: int) -> bytes:
    pub = bytes(key.verify_key)
    stamp = ts.to_bytes(4, "little")
    app_data = b"\x81node"
    sig = key.sign(pub + stamp + app_data).signature
    return frame(FLOOD, ADVERT, 0x00, b"", pub + stamp + sig + app_data)


def test_engine_advert_rate_limits_repeat_adverts_per_source():
    key = SigningKey.generate()
    eng = engine(
        advert_limiter_enabled=True,
        advert_bucket_capacity=1,
        advert_min_interval_seconds=0,
        advert_refill_interval_seconds=3600,
    )
    assert decide(eng, _signed_advert(key, 1)).forward
    second = decide(eng, _signed_advert(key, 2), now=NOW + 60)
    assert second.reason == "advert_rate"
    other = decide(eng, _signed_advert(SigningKey.generate(), 2), now=NOW + 60)
    assert other.forward
    assert decide(eng, _signed_advert(key, 3), now=NOW + 3700).forward  # refilled
    snap = eng.advert_limiter_snapshot()
    assert snap == {"enabled": True, "tracked": 2, "allowed": 3, "dropped": 1}
    off = engine()
    assert decide(off, _signed_advert(key, 1)).forward
    assert decide(off, _signed_advert(key, 2), now=NOW + 60).forward
