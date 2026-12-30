"""Host repeater: made-up hops and airtime per neighbour (dmc-dev acfe4539).

Ported from the firmware rules ``ForgedHops.h`` and ``AirMeter.h`` with the checks
around them in ``Filter.cpp``. CLI replies have no counterpart here.
"""

import time

import pytest
from pydantic import ValidationError

from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_checks import AirMeter, dmc_forged_start, dmc_last_hop
from app.services.host_repeater_engine import (
    RadioParams,
    RxFacts,
    dmc_channel_hash,
    dmc_channel_secret,
)
from app.services.host_repeater_link import RadioSnapshot
from app.services.host_repeater_settings import (
    BlockedChannel,
    HostRepeaterSettings,
)
from tests.test_host_repeater_dmc_filter import WALL, filtering, snap
from tests.test_host_repeater_engine import (
    DIRECT,
    FLOOD,
    GRP_DATA,
    GRP_TXT,
    NOW,
    OUR_KEY,
    RADIO,
    TXT,
    engine,
    frame,
    grp_payload,
)

REQ, RESPONSE, ACK, ADVERT, ANON_REQ, PATH = 0x00, 0x01, 0x03, 0x04, 0x07, 0x08
A, B, C, D = (bytes.fromhex(h) for h in ("011e", "01c8", "0490", "beef"))
LISTED = ["011E", "01C8", "0490"]
MINUTE = 60.0


def flood(*hops: bytes, ptype: int = GRP_TXT, n: int = 0, payload: bytes | None = None) -> bytes:
    size = len(hops[0]) if hops else 2
    path_byte = (size - 1) << 6 | len(hops)
    return frame(FLOOD, ptype, path_byte, b"".join(hops), payload or grp_payload(n))


def judge(eng, raw: bytes, now: float = NOW, **facts):
    return eng.decide(raw, RxFacts(**facts), now, wall_now=WALL)


def busy(eng, neighbour: bytes, ms: int, now: float = NOW) -> None:
    eng._air.record(neighbour, ms, now)


# ── settings ────────────────────────────────────────────────────────────


def test_both_rules_are_off_by_default_and_old_documents_load():
    s = HostRepeaterSettings()
    assert (s.filter_forged_hops, s.filter_forged_run, s.filter_forged_dm) == ([], 3, False)
    assert (s.filter_air_gate, s.filter_air_limit) == (False, 0)
    old = s.model_dump(mode="json", by_alias=True)
    for key in [k for k in old if k.startswith(("filter_forged_", "filter_air_"))]:
        del old[key]
    assert HostRepeaterSettings.model_validate(old) == s


@pytest.mark.parametrize(
    "bad",
    [
        {"filter_forged_hops": ["01"]},
        {"filter_forged_hops": ["011E01C8"]},
        {"filter_forged_hops": ["01XX"]},
        {"filter_forged_hops": ["011E", "011e"]},
        {"filter_forged_hops": [f"{i:04X}" for i in range(129)]},
        {"filter_forged_run": 1},
        {"filter_forged_run": 9},
        {"filter_air_limit": -1},
        {"filter_air_limit": 101},
    ],
)
def test_out_of_range_values_are_refused(bad):
    with pytest.raises(ValidationError):
        HostRepeaterSettings(**bad)


def test_the_full_list_and_mixed_widths_are_accepted():
    s = HostRepeaterSettings(filter_forged_hops=[f"{i:04x}" for i in range(127)] + ["a1b2c3"])
    assert len(s.filter_forged_hops) == 128 and s.filter_forged_hops[-1] == "A1B2C3"


def test_rate_window_takes_the_firmwares_range():
    # Zero seconds: every packet opens a new window, so a limit never holds.
    types = {"GRP_TXT": {"hops_max": 64, "rate_limit": 1, "rate_secs": 0}}
    eng = filtering(filter_types=types)
    assert all(judge(eng, flood(D, n=n)).forward for n in range(4))
    types["GRP_TXT"]["rate_secs"] = 0xFFFFFFFF
    assert HostRepeaterSettings(filter_types=types)
    types["GRP_TXT"]["rate_secs"] += 1
    with pytest.raises(ValidationError):
        HostRepeaterSettings(filter_types=types)


def test_a_name_can_match_on_its_hash_byte_alone():
    # Channel hash 0x42 of the test payload, which no key verifies.
    name = next(
        f"#c{i}" for i in range(5000) if dmc_channel_hash(dmc_channel_secret(f"#c{i}")) == 0x42
    )
    exact = filtering(filter_channels=[BlockedChannel(name=name)])
    assert judge(exact, flood(D)).forward
    loose = filtering(filter_channels=[BlockedChannel(name=name, hash_only=True)])
    assert judge(loose, flood(D)).reason == "filter_channel"
    assert snap(loose)["channels"] == [{"hash": "42", "name": name, "drops": 1}]
    assert BlockedChannel(hash="42", hash_only=True).hash_only is False


# ── made-up hops ────────────────────────────────────────────────────────


def test_only_hops_of_the_same_width_match():
    forged = {A, B, bytes.fromhex("0490aa")}
    assert dmc_forged_start(A + B + D, 2, forged, 2)
    assert not dmc_forged_start(A + D + B, 2, forged, 2)
    assert not dmc_forged_start(A, 2, forged, 2)
    # A 3-byte hop is not cut down to a 2-byte entry.
    assert not dmc_forged_start(A + b"\x01" + B + b"\x01", 3, forged, 2)
    assert not dmc_forged_start(b"\x01\x01\x01", 1, forged, 2)


def test_a_channel_flood_that_starts_with_listed_hops_is_dropped():
    eng = filtering(filter_forged_hops=LISTED)
    assert judge(eng, flood(C, A, B, D, n=1)).reason == "filter_forged"
    assert judge(eng, flood(A, A, A, n=2)).reason == "filter_forged"
    assert judge(eng, flood(A, B, n=3)).forward
    assert judge(eng, flood(D, A, B, C, n=4)).forward
    assert judge(eng, flood(A, B, C, ptype=GRP_DATA, n=5)).reason == "filter_forged"
    # Other traffic over a real route of the same repeaters is left alone.
    assert judge(eng, flood(A, B, C, ptype=TXT, n=6)).forward
    stats = snap(eng)
    assert stats["forged"] == {"listed": 3, "run": 3, "drops": 3, "dm": False, "dm_drops": 0}
    assert stats["totals"]["forged"] == 3 and stats["top_sources"] == []


def test_an_empty_list_drops_nothing_and_the_run_can_be_changed():
    assert judge(filtering(), flood(A, B, C)).forward
    eng = filtering(filter_forged_hops=LISTED, filter_forged_run=2)
    assert judge(eng, flood(A, B, D)).reason == "filter_forged"


def test_direct_messages_are_dropped_only_when_asked():
    raw = [flood(C, A, B, D, ptype=TXT, n=1), flood(A, B, C, n=2)]
    off = filtering(filter_forged_hops=LISTED)
    assert [judge(off, r).forward for r in raw] == [True, False]
    on = filtering(filter_forged_hops=LISTED, filter_forged_dm=True)
    assert [judge(on, r).reason for r in raw] == ["filter_forged_dm", "filter_forged"]
    stats = snap(on)
    # Counted apart, so the channel count keeps its meaning.
    assert stats["forged"] == {"listed": 3, "run": 3, "drops": 1, "dm": True, "dm_drops": 1}
    assert (stats["totals"]["forged"], stats["totals"]["forged_dm"]) == (1, 1)
    # A direct message names its sender, a channel message does not.
    assert stats["top_sources"] == [{"hash": "01", "drops": 1}]
    assert stats["air_ms"] > 0


def test_an_ordinary_direct_message_passes_with_the_option_on():
    eng = filtering(filter_forged_hops=LISTED, filter_forged_dm=True)
    assert judge(eng, flood(A, B, ptype=TXT, n=1)).forward  # shorter than the run
    assert judge(eng, flood(D, A, B, C, ptype=TXT, n=2)).forward
    assert judge(eng, flood(A, D, B, ptype=TXT, n=3)).forward
    # One byte per hop never matches, also not on the first byte of an entry.
    assert judge(eng, flood(A[:1], B[:1], C[:1], ptype=TXT, n=4)).forward
    empty = filtering(filter_forged_dm=True)
    assert judge(empty, flood(A, B, C, ptype=TXT, n=5)).forward
    assert snap(eng)["totals"]["forged_dm"] == snap(empty)["totals"]["forged_dm"] == 0


@pytest.mark.parametrize("ptype", [REQ, RESPONSE, ACK, ADVERT, ANON_REQ, PATH])
def test_other_types_are_never_touched_by_the_option(ptype, monkeypatch):
    monkeypatch.setattr(
        "app.services.host_repeater_engine.verify_advert_signature", lambda payload: True
    )
    payload = bytes([0x42, 0x01]) + bytes(range(110))
    eng = filtering(filter_forged_hops=LISTED, filter_forged_dm=True)
    assert judge(eng, flood(A, B, C, ptype=ptype, payload=payload)).forward


def test_a_direct_route_is_never_touched_by_the_option():
    ours = OUR_KEY[:2]
    eng = filtering(filter_forged_hops=[*LISTED, ours.hex()], filter_forged_dm=True)
    path = ours + A + B
    assert judge(eng, frame(DIRECT, TXT, 0x43, path, grp_payload(1))).forward
    assert judge(eng, frame(FLOOD, TXT, 0x43, A + B + C, grp_payload(2))).reason == (
        "filter_forged_dm"
    )


@pytest.mark.parametrize("contact", [0x42, 0x01])  # receiver, sender
def test_messages_of_an_access_list_contact_pass_the_option(contact):
    eng = filtering(filter_forged_hops=LISTED, filter_forged_dm=True)
    raw = flood(A, B, C, ptype=TXT)
    assert judge(eng, raw, acl_hashes=frozenset({contact})).forward
    assert snap(eng)["totals"]["forged_dm"] == 0


def test_dry_run_counts_direct_messages_and_forwards():
    eng = filtering(filter_dryrun=True, filter_forged_hops=LISTED, filter_forged_dm=True)
    got = judge(eng, flood(A, B, C, ptype=TXT))
    assert (got.forward, got.filter_dryrun) == (True, "filter_forged_dm")
    assert (snap(eng)["totals"]["forged"], snap(eng)["totals"]["forged_dm"]) == (0, 1)


def test_dry_run_counts_both_rules_and_forwards():
    eng = filtering(
        filter_dryrun=True, filter_forged_hops=LISTED, filter_air_gate=True, filter_air_limit=1
    )
    first = judge(eng, flood(A, B, C, n=1))
    busy(eng, D, 36_000)
    second = judge(eng, flood(D, n=2))
    assert (first.forward, first.filter_dryrun) == (True, "filter_forged")
    assert (second.forward, second.filter_dryrun) == (True, "filter_air")
    assert snap(eng)["totals"]["forged"] == 1 and snap(eng)["totals"]["air_gate"] == 1


# ── airtime meter ───────────────────────────────────────────────────────


def test_last_hop_is_the_first_two_bytes_of_the_neighbour():
    assert dmc_last_hop(A + D, 2) == D
    assert dmc_last_hop(A + b"\x99" + D + b"\x01", 3) == D
    assert dmc_last_hop(b"\x01\x02", 1) is None and dmc_last_hop(b"", 2) is None


def test_meter_counts_an_hour_in_bins_of_five_minutes():
    meter = AirMeter()
    meter.record(A, 402, 0.0)  # counted in units of 5 ms
    meter.record(A, 1000, 30 * MINUTE)
    meter.record(B, 2, 30 * MINUTE)  # rounds to nothing
    assert meter.used_ms(A, 59 * MINUTE) == 1400
    assert meter.used_ms(A, 60 * MINUTE) == 1000
    assert meter.used_ms(A, 90 * MINUTE) == 0 and meter.rows(90 * MINUTE) == []


def test_a_full_meter_forgets_the_quietest_neighbour():
    meter = AirMeter()
    for i in range(AirMeter.NEIGHBOURS):
        meter.record(bytes([1, i]), 1000 + 10 * i, 0.0)
    meter.record(D, 500, 0.0)
    assert meter.used_ms(bytes([1, 0]), 0.0) == 0
    meter.record(C, 500, 0.0)  # D is the quietest now
    assert meter.used_ms(D, 0.0) == 0 and meter.used_ms(bytes([1, 1]), 0.0) == 1010
    assert [key for key, _ in meter.rows(0.0)][0] == bytes([1, 31])


def test_every_received_flood_counts_also_with_the_filter_off():
    eng = engine()
    for _ in range(3):  # duplicates were on the air too
        eng.record_heard(flood(A, D), NOW)
    eng.record_heard(frame(DIRECT, TXT, 0x41, D, grp_payload()), NOW)
    eng.record_heard(b"\x01", NOW)
    rows = eng.filter_snapshot(WALL, NOW)["air"]["neighbours"]
    assert [r["hash"] for r in rows] == ["beef"] and rows[0]["used_ms"] > 0
    single = rows[0]["used_ms"] / 3
    eng.record_heard(flood(A, D), NOW)
    assert eng.filter_snapshot(WALL, NOW)["air"]["neighbours"][0]["used_ms"] == 4 * single
    eng.clear_air_meter()
    assert eng.filter_snapshot(WALL, NOW)["air"]["neighbours"] == []


def test_spam_with_only_made_up_hops_is_not_credited_to_the_last_one():
    eng = filtering(filter_forged_hops=LISTED)
    eng.record_heard(flood(A, B, C), NOW)
    eng.record_heard(flood(A, B), NOW)
    eng.record_heard(flood(A, B, C, D), NOW)
    eng.record_heard(flood(A, B, A, ptype=TXT), NOW)
    rows = eng.filter_snapshot(WALL, NOW)["air"]["neighbours"]
    assert sorted(r["hash"] for r in rows) == ["011e", "01c8", "beef"]


def test_a_made_up_direct_message_is_credited_unless_the_option_is_on():
    for on in (False, True):
        eng = filtering(filter_forged_hops=LISTED, filter_forged_dm=on)
        eng.record_heard(flood(A, B, C, ptype=TXT), NOW)
        eng.record_heard(flood(A, B, C, ptype=REQ), NOW)
        eng.record_heard(flood(A, B, C, D, ptype=TXT), NOW)
        rows = eng.filter_snapshot(WALL, NOW)["air"]["neighbours"]
        used = {r["hash"]: r["used_ms"] for r in rows}
        assert used["0490"] == used["beef"] * (1 if on else 2)


# ── airtime gate ────────────────────────────────────────────────────────


def test_gate_stops_channel_traffic_and_adverts_of_a_busy_neighbour():
    eng = filtering(filter_air_gate=True, filter_air_limit=1)
    busy(eng, D, 35_995)
    assert judge(eng, flood(A, D, n=1)).forward
    busy(eng, D, 5)  # 1 % of an hour is 36 s: at the limit is over it
    assert judge(eng, flood(A, D, n=2)).reason == "filter_air"
    assert judge(eng, flood(D + b"\x01", n=3)).reason == "filter_air"
    assert judge(eng, flood(A, D, ptype=TXT, n=4)).forward
    assert judge(eng, flood(D, A, n=5)).forward
    stats = eng.filter_snapshot(WALL, NOW)
    assert stats["totals"]["air_gate"] == 2
    assert {k: stats["air"][k] for k in ("enabled", "limit", "over", "drops")} == {
        "enabled": True,
        "limit": 1.0,
        "over": 1,
        "drops": 2,
    }
    assert judge(eng, flood(A, D, n=6), NOW + 3600).forward


def test_gate_off_still_shows_who_is_over():
    eng = filtering(filter_air_limit=1)
    busy(eng, D, 36_000)
    assert judge(eng, flood(A, D)).forward
    air = eng.filter_snapshot(WALL, NOW)["air"]
    assert air["over"] == 1 and air["neighbours"][0]["over"] is True and air["drops"] == 0


@pytest.mark.parametrize(
    "freq, limit, over_ms",
    [(869.618, 10.0, 360_000), (869.0, 0.1, 3_600), (915.0, None, None)],
)
def test_the_automatic_limit_is_the_legal_one(freq, limit, over_ms):
    eng = filtering(filter_air_gate=True)
    eng.configure(radio=RadioParams(freq, 62.5, 8, 8))
    for part in range(2):  # one bin of five minutes holds 327 s at most
        busy(eng, D, (over_ms or 600_000) // 2, NOW - 600 * (1 - part))
    assert eng.filter_snapshot(WALL, NOW)["air"]["limit"] == limit
    # Outside the EU band there is no limit to apply, so nothing is dropped.
    assert judge(eng, flood(A, D)).reason == ("filter_air" if limit else "flood")


def test_channels_on_the_whitelist_pass_the_gate():
    listed = {
        "filter_air_gate": True,
        "filter_air_limit": 1,
        "filter_whitelist": [BlockedChannel(hash="42")],
    }
    for active in (True, False):
        eng = filtering(filter_whitelist_enabled=active, **listed)
        busy(eng, D, 36_000)
        assert judge(eng, flood(A, D)).forward is active


def test_order_path_then_made_up_hops_then_gate_then_hops():
    values: dict = {
        "filter_paths": ["011E"],
        "filter_forged_hops": LISTED,
        "filter_forged_run": 2,
        "filter_air_gate": True,
        "filter_air_limit": 1,
        "filter_types": {"GRP_TXT": {"hops_max": 0, "rate_limit": 0, "rate_secs": 60}},
    }
    raw = flood(A, B, D)
    for reason, off in (
        ("filter_path", {"filter_paths": []}),
        ("filter_forged", {"filter_forged_hops": []}),
        ("filter_air", {"filter_air_gate": False}),
        ("filter_hops", {}),
    ):
        eng = filtering(**values)
        busy(eng, D, 36_000)
        assert judge(eng, raw).reason == reason
        values.update(off)


def test_order_of_the_option_is_that_of_the_channel_rule():
    limits = {"hops_max": 0, "rate_limit": 0, "rate_secs": 60}
    values: dict = {
        "filter_paths": ["011E"],
        "filter_forged_hops": LISTED,
        "filter_forged_dm": True,
        "filter_types": {"TXT_MSG": limits},
    }
    for reason, off in (
        ("filter_path", {"filter_paths": []}),
        ("filter_forged_dm", {"filter_forged_dm": False}),
        ("filter_hops", {}),
    ):
        assert judge(filtering(**values), flood(A, B, C, ptype=TXT)).reason == reason
        values.update(off)


# ── runtime ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_the_runtime_meters_a_held_flood_once(monkeypatch):
    rt = HostRepeaterRuntime()
    rt.settings = HostRepeaterSettings(rx_delay_base=10.0)
    monkeypatch.setattr(HostRepeaterRuntime, "shadow_active", property(lambda self: True))
    held = []
    monkeypatch.setattr(rt, "_hold", lambda *args: held.append(args))
    rt.engine.configure(settings=rt.settings)
    radio = RadioSnapshot(True, OUR_KEY, "Node", RADIO, None, None, None, False)
    await rt.observe(
        flood(A, D),
        snr=-9.0,
        rssi=-120,
        arrival=time.monotonic(),
        result=None,
        pre=None,
        radio=radio,
    )
    assert len(held) == 1
    rows = rt.engine.filter_snapshot(WALL, time.monotonic())["air"]["neighbours"]
    assert [r["hash"] for r in rows] == ["beef"]
