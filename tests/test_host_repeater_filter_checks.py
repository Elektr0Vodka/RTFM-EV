"""Host repeater: the DMC filter checks added up to dmc-dev bd30f19b, and the hourly budget.

Ported from the firmware tests ``test_filter_loop``, ``test_filter_path_first``,
``test_filter_small_checks``, ``test_filter_whitelist``, ``test_filter_whitelist_limit``
and ``test_channel_budget``. CLI replies have no counterpart here.
"""

import pytest
from nacl.signing import SigningKey
from pydantic import ValidationError

from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_checks import (
    DMC_CLOCK_SET_AFTER,
    AdvertTimes,
    ChannelBudget,
    dmc_path_match,
    dmc_path_repeats,
)
from app.services.host_repeater_engine import ForwardingEngine, RadioParams, RxFacts
from app.services.host_repeater_settings import (
    BlockedChannel,
    DmcTypeLimits,
    FilterRule,
    HostRepeaterSettings,
    RegionConfig,
)
from tests.test_host_repeater_dmc_filter import WALL, filtering, group_data, public, snap
from tests.test_host_repeater_engine import (
    ACK,
    DIRECT,
    FLOOD,
    GRP_TXT,
    NOW,
    OUR_KEY,
    TFLOOD,
    TXT,
    _hashtag_grp,
    _signed_advert,
    decide,
    engine,
    frame,
    grp_payload,
    region_codes,
)

HOUR = 3600
MIDNIGHT = DMC_CLOCK_SET_AFTER + 10 * 86400  # a set clock, exactly on a midnight
NEW_REASONS = {"filter_loop", "filter_unscoped", "filter_advert_time", "filter_whitelist"}


def grp(name: str, n: int = 0) -> bytes:
    """A readable group text on ``name``; ``n`` makes the packet unique."""
    payload = public(b"a: %d" % n) if name == "Public" else _hashtag_grp(name, WALL, b"a: %d" % n)
    return frame(FLOOD, GRP_TXT, 0x00, b"", payload)


def hash_byte(name: str) -> int:
    return grp(name)[2]


def only(*names: str) -> dict:
    return {
        "filter_whitelist_enabled": True,
        "filter_whitelist": [BlockedChannel(name=n) for n in names],
    }


# ── defaults ────────────────────────────────────────────────────────────


def test_every_new_check_is_off_by_default():
    s = HostRepeaterSettings()
    assert not s.filter_loop_check and not s.filter_advert_time and not s.filter_whitelist_enabled
    assert (s.filter_path_first, s.filter_unscoped_hops, s.filter_whitelist_limit) == (0, {}, 0)
    assert (s.filter_advert_skew_minutes, s.filter_whitelist_limit_hour) == (60, 0)


def test_a_document_saved_before_these_settings_loads_with_them_off():
    old = HostRepeaterSettings(filter_enabled=True, filter_paths=["A1"]).model_dump(
        mode="json", by_alias=True
    )
    for key in [k for k in old if k.startswith("filter_whitelist")] + [
        "filter_path_first",
        "filter_loop_check",
        "filter_unscoped_hops",
        "filter_advert_time",
        "filter_advert_skew_minutes",
    ]:
        del old[key]
    loaded = HostRepeaterSettings.model_validate(old)
    assert loaded == HostRepeaterSettings(filter_enabled=True, filter_paths=["A1"])


@pytest.mark.parametrize(
    "bad",
    [
        {"filter_path_first": 4},
        {"filter_unscoped_hops": {"GRP_TXT": 65}},
        {"filter_unscoped_hops": {"NOPE": 1}},
        {"filter_advert_skew_minutes": 0},
        {"filter_advert_skew_minutes": 10081},
        {"filter_whitelist": [{"name": "bots"}]},
        {"filter_whitelist": [{"hash": f"{i:02x}"} for i in range(17)]},
        {"filter_whitelist_limit": 10000},
        {"filter_whitelist_limit_hour": 24},
        {"filter_paths": [f"{i:02X}" for i in range(17)]},
    ],
)
def test_out_of_range_values_are_refused(bad):
    with pytest.raises(ValidationError):
        HostRepeaterSettings.model_validate(bad)


# ── loop check (PathLoop.h) ─────────────────────────────────────────────


@pytest.mark.parametrize(
    ("path", "size", "loop"),
    [
        ("A1B2C3D4", 2, False),
        ("A1B2C3D4A1B2", 2, True),
        ("A1B2A1B2", 2, True),
        ("A1B2C3D4E5F6A1B2C3", 3, True),
        ("A1B2C3A1B2C4", 3, False),
        ("11A1B2A1B222", 2, False),  # the repeat lies across entry boundaries
        ("A1A1A1", 1, False),
        ("A1B2", 2, False),
        ("", 2, False),
    ],
)
def test_path_repeats(path, size, loop):
    assert dmc_path_repeats(bytes.fromhex(path), size) is loop


def test_loop_check_drops_a_looped_flood_only():
    looped = frame(FLOOD, GRP_TXT, 0x43, bytes.fromhex("A1B2C3D4A1B2"), grp_payload(1))
    straight = frame(FLOOD, GRP_TXT, 0x43, bytes.fromhex("A1B2C3D4E5F6"), grp_payload(2))
    assert decide(filtering(), looped).forward
    eng = filtering(filter_loop_check=True)
    assert decide(eng, looped).reason == "filter_loop"
    assert decide(eng, straight).forward
    direct = frame(DIRECT, TXT, 0x43, bytes.fromhex("ABCDA1B2A1B2"), bytes(18))
    assert decide(eng, direct).forward
    got = snap(eng)
    assert got["totals"]["loop"] == 1
    assert got["loop"] == {"enabled": True, "types": {"GRP_TXT": 1}}


def test_a_looped_flood_does_not_use_the_rate_budget():
    eng = filtering(
        filter_loop_check=True,
        filter_types={"GRP_TXT": DmcTypeLimits(hops_max=32, rate_limit=1, rate_secs=60)},
    )
    for n in range(3):
        raw = frame(FLOOD, GRP_TXT, 0x42, bytes.fromhex("A1B2A1B2"), grp_payload(n))
        assert decide(eng, raw).reason == "filter_loop"
    assert decide(eng, frame(FLOOD, GRP_TXT, 0x00, b"", grp_payload(9))).forward


def test_order_hash_size_then_loop_then_path():
    raw = frame(FLOOD, GRP_TXT, 0x42, bytes.fromhex("A1B2A1B2"), grp_payload())
    every = {"filter_loop_check": True, "filter_paths": ["A1"]}
    assert decide(filtering(filter_min_hash_bytes=3, **every), raw).reason == "filter_hash"
    assert decide(filtering(**every), raw).reason == "filter_loop"
    assert decide(filtering(filter_paths=["A1"]), raw).reason == "filter_path"


# ── path prefixes: first hops, 16 entries ───────────────────────────────


def test_path_match_first_hops():
    path = bytes.fromhex("11112222333344445555")
    prefixes = [bytes.fromhex("3333")]
    assert [dmc_path_match(path, 2, prefixes, n) for n in (0, 1, 2, 3)] == [0, -1, -1, 0]
    # A long prefix still matches the shorter hash; entries are never joined.
    assert dmc_path_match(path, 2, [bytes.fromhex("11112233")], 1) == 0
    assert dmc_path_match(path, 2, [bytes.fromhex("1122")], 2) == -1


def test_path_first_only_looks_where_the_packet_entered():
    def heard(eng, path: str, n: int):
        raw = frame(FLOOD, GRP_TXT, 0x40 | len(path) // 4, bytes.fromhex(path), grp_payload(n))
        return decide(eng, raw)

    anywhere = filtering(filter_paths=["A1B2"])
    assert heard(anywhere, "11112222A1B2", 1).reason == "filter_path"
    eng = filtering(filter_paths=["A1B2"], filter_path_first=1)
    assert heard(eng, "A1B22222", 1).reason == "filter_path"
    assert heard(eng, "11112222A1B2", 2).forward
    assert heard(eng, "1111", 3).forward
    got = snap(eng)
    assert got["path_first"] == {"hops": 1, "later": 1}
    assert got["totals"]["path"] == 1 and got["paths"][0]["drops"] == 1


def test_sixteen_path_prefixes():
    prefixes = [f"{0xA0 + i:02X}" for i in range(16)]
    eng = filtering(filter_paths=prefixes)
    for i in (0, 8, 15):
        raw = frame(FLOOD, GRP_TXT, 0x01, bytes([0xA0 + i]), grp_payload(i))
        assert decide(eng, raw).reason == "filter_path"
    assert [p["drops"] for p in snap(eng)["paths"]].count(1) == 3


# ── hop limit for floods without a region ───────────────────────────────


def test_unscoped_hop_limit_leaves_scoped_floods_alone():
    eng = filtering(filter_unscoped_hops={"GRP_TXT": 2}, regions=[RegionConfig(name="nl")])

    def heard(n: int, hops: int, codes: bytes | None = None):
        payload, path = grp_payload(n), bytes([0x11]) * hops
        if codes is None:
            return decide(eng, frame(FLOOD, GRP_TXT, hops, path, payload))
        codes = codes or region_codes("nl", GRP_TXT, payload)
        return decide(eng, frame(TFLOOD, GRP_TXT, hops, path, payload, codes))

    assert heard(1, 1).forward
    assert heard(2, 2).reason == "filter_unscoped"
    assert heard(3, 5, b"").forward  # scoped to a listed region
    assert heard(4, 2, bytes(4)).reason == "filter_unscoped"  # code 0 names no region
    # Other types are untouched.
    assert decide(eng, frame(FLOOD, ACK, 0x05, b"\x11" * 5, bytes(4))).forward
    got = snap(eng)
    assert got["unscoped"] == {"hops_max": {"GRP_TXT": 2}, "drops": {"GRP_TXT": 2}}
    assert got["totals"]["unscoped"] == 2


def test_unscoped_limit_zero_drops_neighbours_and_the_type_limit_comes_first():
    eng = filtering(
        filter_unscoped_hops={"GRP_TXT": 0},
        filter_types={"GRP_TXT": DmcTypeLimits(hops_max=1, rate_limit=0, rate_secs=60)},
    )
    assert decide(eng, grp("#a")).reason == "filter_unscoped"
    raw = frame(FLOOD, GRP_TXT, 0x01, b"\x11", grp_payload())
    assert decide(eng, raw).reason == "filter_hops"


# ── advert time (AdvertTime.h) ──────────────────────────────────────────


def test_advert_times_replay_and_future():
    t, key, now = AdvertTimes(), b"k" * 32, WALL
    assert t.check(key, now, now, 60) is None
    t.record(key, now, now, 60)
    assert t.check(key, now, now, 60) == "replay"
    assert t.check(key, now - 1, now, 60) == "replay"
    assert t.check(key, now + 1, now, 60) is None
    assert t.check(b"o" * 32, now - 1, now, 60) is None  # another node
    assert t.check(key, now + 3600, now, 60) is None
    assert t.check(key, now + 3601, now, 60) == "future"
    # Our clock not set: nothing is too far ahead, a replay still is one.
    assert t.check(key, now + 10**6, 1000, 60) is None
    assert t.check(key, now, 1000, 60) == "replay"
    # The node's clock not set: never judged, never recorded.
    t.record(key, 5000, now, 60)
    assert t.check(key, 5000, now, 60) is None and t.check(key, now, now, 60) == "replay"


def test_a_stamp_recorded_while_our_clock_was_unset_does_not_hold_the_node():
    t, key = AdvertTimes(), b"k" * 32
    t.record(key, WALL + 400 * 86400, 1000, 60)
    assert t.check(key, WALL, WALL, 60) is None
    t.record(key, WALL, WALL, 60)
    assert t.check(key, WALL, WALL, 60) == "replay"


def advert(eng: ForwardingEngine, key: SigningKey, stamp: int, now: float = NOW):
    return eng.decide(_signed_advert(key, stamp), RxFacts(), now, wall_now=WALL)


def test_advert_time_check():
    key = SigningKey.generate()
    off = filtering()
    assert advert(off, key, WALL).forward and advert(off, key, WALL - 100).forward
    eng = filtering(filter_advert_time=True, filter_advert_skew_minutes=10)
    assert advert(eng, key, WALL + 601).reason == "filter_advert_time"
    assert advert(eng, key, WALL + 600).forward
    assert advert(eng, key, WALL).reason == "filter_advert_time"
    assert advert(eng, SigningKey.generate(), WALL).forward
    got = snap(eng)
    assert got["advert"]["time"] == {"enabled": True, "skew_mins": 10, "replay": 1, "future": 1}
    assert got["totals"]["advert_time"] == 2


def test_an_advert_that_is_not_relayed_leaves_no_stamp():
    key = SigningKey.generate()
    eng = filtering(
        filter_advert_time=True,
        filter_types={"ADVERT": DmcTypeLimits(hops_max=8, rate_limit=1, rate_secs=60)},
    )
    assert advert(eng, SigningKey.generate(), WALL).forward
    assert advert(eng, key, WALL + 50).reason == "filter_rate"
    assert advert(eng, key, WALL, now=NOW + 100).forward  # older, but the newer never went out


def test_advert_time_comes_before_the_advert_window():
    key = SigningKey.generate()
    eng = filtering(filter_advert_time=True, filter_advert_hours=1)
    assert advert(eng, key, WALL).forward
    assert advert(eng, key, WALL - 1).reason == "filter_advert_time"
    assert advert(eng, key, WALL + 1).reason == "filter_advert"


# ── channel whitelist ───────────────────────────────────────────────────


def test_whitelist_relays_only_listed_channels():
    assert decide(filtering(filter_whitelist=[BlockedChannel(name="#a")]), grp("#b")).forward
    eng = filtering(**only("#a"))
    assert decide(eng, grp("#a")).forward
    assert decide(eng, grp("#b")).reason == "filter_whitelist"
    assert decide(eng, grp("Public")).reason == "filter_whitelist"
    # A payload on #a's hash byte that its key does not open is not #a.
    foreign = frame(FLOOD, GRP_TXT, 0x00, b"", bytes([hash_byte("#a"), 1, 2]) + bytes(16))
    assert decide(eng, foreign).reason == "filter_whitelist"
    got = snap(eng)
    assert got["whitelist"]["enabled"] and got["whitelist"]["channels"] == 1
    assert got["totals"]["whitelist"] == 3


def test_an_empty_whitelist_has_no_effect():
    assert decide(filtering(filter_whitelist_enabled=True), grp("#b")).forward


def test_a_hash_entry_covers_the_whole_hash_byte():
    entry = BlockedChannel(hash=f"{hash_byte('#a'):02x}")
    eng = filtering(filter_whitelist_enabled=True, filter_whitelist=[entry])
    foreign = frame(FLOOD, GRP_TXT, 0x00, b"", bytes([hash_byte("#a"), 1, 2]) + bytes(16))
    assert decide(eng, foreign).forward and decide(eng, grp("#a")).forward
    assert decide(eng, grp("#b")).reason == "filter_whitelist"


def test_the_block_list_comes_before_the_whitelist():
    eng = filtering(filter_channels=[BlockedChannel(name="#a")], **only("#a"))
    assert decide(eng, grp("#a")).reason == "filter_channel"


def test_whitelist_and_other_payloads():
    eng = filtering(**only("#a"))
    assert decide(eng, frame(FLOOD, ACK, 0x00, b"", bytes(4))).forward
    assert decide(eng, frame(FLOOD, TXT, 0x00, b"", bytes(18))).forward
    assert decide(eng, group_data(_hashtag_grp("#a", WALL, b"x"))).forward
    assert decide(eng, group_data(_hashtag_grp("#b", WALL, b"x"))).reason == "filter_whitelist"


def test_a_listed_channel_still_meets_the_content_rules():
    eng = filtering(filter_sender_rules=[FilterRule(pattern="a")], **only("Public"))
    assert decide(eng, grp("Public")).reason == "filter_sender"


def test_unlisted_traffic_does_not_use_the_rate_budget():
    limits = {"GRP_TXT": DmcTypeLimits(hops_max=32, rate_limit=1, rate_secs=60)}
    eng = filtering(filter_types=limits, **only("#a"))
    assert [decide(eng, grp("#b", n)).reason for n in range(3)] == ["filter_whitelist"] * 3
    assert decide(eng, grp("#a", 1)).forward
    assert decide(eng, grp("#a", 2)).reason == "filter_rate"


def test_dry_run_counts_the_new_checks_and_forwards():
    raw = frame(FLOOD, GRP_TXT, 0x42, bytes.fromhex("A1B2A1B2"), grp_payload())
    cases = [
        (filtering(filter_dryrun=True, filter_loop_check=True), raw, "loop"),
        (filtering(filter_dryrun=True, filter_unscoped_hops={"GRP_TXT": 1}), raw, "unscoped"),
        (filtering(filter_dryrun=True, **only("#a")), raw, "whitelist"),
    ]
    for eng, packet, name in cases:
        d = decide(eng, packet)
        assert d.forward and d.filter_dryrun == f"filter_{name}"
        assert snap(eng)["totals"][name] == 1 and snap(eng)["dryrun_hits"] == 1


# ── whitelist: daily limit ──────────────────────────────────────────────


def at(eng: ForwardingEngine, raw: bytes, hours: float):
    """Judge ``raw`` ``hours`` after midnight, wall clock and uptime moving together."""
    return eng.decide(raw, RxFacts(), NOW + hours * HOUR, wall_now=MIDNIGHT + hours * HOUR)


def test_unlisted_channels_get_a_daily_budget_per_hash_byte():
    eng = filtering(filter_whitelist_limit=2, **only("#a"))
    assert [at(eng, grp("#b", n), 10).forward for n in range(3)] == [True, True, False]
    assert at(eng, group_data(_hashtag_grp("#b", WALL, b"x")), 10).reason == "filter_whitelist"
    assert at(eng, grp("#c"), 10).forward
    assert all(at(eng, grp("#a", n), 10).forward for n in range(5))
    limit = eng.filter_snapshot(MIDNIGHT + 10 * HOUR, NOW + 10 * HOUR)["whitelist"]["limit"]
    assert (limit["per_day"], limit["passed"], limit["over"], limit["blocked"]) == (2, 3, 2, 1)
    assert limit["next_check_secs"] == 14 * HOUR
    assert limit["unlisted"] == [
        {"hash": f"{hash_byte('#b'):02x}", "count": 4, "state": "over"},
        {"hash": f"{hash_byte('#c'):02x}", "count": 1, "state": "ok"},
    ]


def test_over_the_limit_stays_blocked_the_next_day_then_is_released():
    eng = filtering(filter_whitelist_limit=1, **only("#a"))
    assert [at(eng, grp("#b", n), 10).forward for n in range(2)] == [True, False]
    assert at(eng, grp("#b", 2), 25).reason == "filter_whitelist"  # held for the whole day
    assert at(eng, grp("#b", 3), 49).forward
    assert snap(eng)["whitelist"]["limit"]["checks"] == 2


def test_reset_gives_a_fresh_budget_and_limit_off_forgets_the_counts():
    eng = filtering(filter_whitelist_limit=1, **only("#a"))
    assert [at(eng, grp("#b", n), 10).forward for n in range(2)] == [True, False]
    eng.reset_whitelist_limit()
    assert at(eng, grp("#b", 2), 10).forward
    s = eng.settings
    eng.configure(settings=s.model_copy(update={"filter_whitelist_limit": 0}))
    assert at(eng, grp("#b", 3), 10).reason == "filter_whitelist"
    eng.configure(settings=s)
    assert at(eng, grp("#b", 4), 10).forward


def test_other_setting_changes_keep_the_counts():
    eng = filtering(filter_whitelist_limit=1, **only("#a"))
    assert [at(eng, grp("#b", n), 10).forward for n in range(2)] == [True, False]
    changed = eng.settings.model_copy(update={"filter_loop_check": True})
    eng.configure(settings=changed)
    assert at(eng, grp("#b", 2), 10).reason == "filter_whitelist"


class Sim:
    """A budget with a clock and an uptime that move together unless a test moves one."""

    def __init__(self, epoch: float, hour: int = 0) -> None:
        self.b, self.now, self.epoch, self.hour = ChannelBudget(), 5.0, epoch, hour
        self.b.tick(self.now, epoch, hour, 3)

    def advance(self, hours: int) -> bool:
        ran = False
        for _ in range(hours * 6):
            self.now += 600
            if self.epoch:
                self.epoch += 600
            ran = self.b.tick(self.now, self.epoch, self.hour, 3) or ran
        return ran

    def send(self, h: int, n: int = 1) -> bool:
        return [self.b.allow(h, 3) for _ in range(n)][-1]

    def held(self, h: int) -> bool:
        return any(r["state"] == "held" for r in self.b.rows(3) if r["hash"] == f"{h:02x}")


def test_budget_checks_at_the_set_hour():
    s = Sim(MIDNIGHT + 10 * HOUR, hour=4)
    assert not s.advance(17) and s.advance(1)  # 04:00
    assert not s.advance(23) and s.advance(1)
    early = Sim(MIDNIGHT + 23 * HOUR)  # started an hour before the check
    assert early.advance(1) and not early.advance(23) and early.advance(1)


def test_budget_holds_while_a_channel_keeps_going_over():
    s = Sim(MIDNIGHT + 10 * HOUR)
    s.send(0x5A, 10)
    assert s.advance(14) and s.held(0x5A)
    for _ in range(2):
        s.send(0x5A, 10)
        assert s.advance(24) and s.held(0x5A)
    assert s.advance(24) and not s.held(0x5A)


def test_budget_clock_jumps_never_release_early():
    s = Sim(MIDNIGHT + 10 * HOUR)
    s.send(0x5A, 4)
    assert s.advance(14) and s.held(0x5A)
    s.advance(1)
    s.epoch += 3 * 86400
    assert not s.advance(18) and s.held(0x5A)
    assert s.advance(1) and not s.held(0x5A)  # 20 h of uptime since the check
    back = Sim(MIDNIGHT + 23 * HOUR)
    assert back.advance(1)
    back.advance(1)
    back.epoch -= 6 * HOUR
    assert not back.advance(24) and back.advance(1)  # forced at 26 h


def test_budget_without_a_clock_checks_every_24_hours_of_uptime():
    s = Sim(0)
    s.send(0x5A, 4)
    assert not s.advance(23) and s.advance(1) and s.held(0x5A)
    assert not s.advance(23) and s.advance(1) and not s.held(0x5A)
    late = Sim(0)
    late.advance(2)
    late.epoch = MIDNIGHT + 1800  # setting the clock is not passing a check hour
    assert not late.advance(23) and late.advance(1)


def test_budget_list_shows_blocked_channels_first():
    s = Sim(MIDNIGHT + 10 * HOUR)
    s.send(0xC3, 4)
    assert s.advance(14)
    for h, n in ((0xC3, 1), (0x7F, 2), (0x5A, 6), (0x01, 1)):
        s.send(h, n)
    assert [(r["hash"], r["count"], r["state"]) for r in s.b.rows(3)] == [
        ("5a", 6, "over"),
        ("c3", 1, "held"),
        ("7f", 2, "ok"),
        ("01", 1, "ok"),
    ]


# ── hourly airtime budget of the band in use ────────────────────────────

ONE_PERCENT = RadioParams(freq_mhz=868.3, bw_khz=62.5, sf=8, cr=8)


def flood(n: int) -> bytes:
    return frame(FLOOD, GRP_TXT, 0x00, b"", n.to_bytes(4, "little") + bytes(150))


def test_forwarding_stops_below_the_bands_hourly_limit_and_recovers():
    eng = ForwardingEngine(HostRepeaterSettings(), OUR_KEY, ONE_PERCENT)
    eng.armed = True
    # 1 % of an hour is 36 s; the default per-minute budget would allow 216 s.
    assert eng.hour_budget_ms() == pytest.approx(32_400)
    now, sent, n, refused_at = NOW, 0.0, 0, None
    while refused_at is None:
        d = eng.decide(flood(n), RxFacts(), now, wall_now=WALL)
        if d.forward:
            sent += d.airtime_ms or 0
        else:
            assert d.reason == "duty_cycle"
            refused_at = now
        n, now = n + 1, now + 40
        assert n < 500
    assert 30_000 < sent <= 32_400
    assert not eng.decide(flood(n), RxFacts(), refused_at + 600, wall_now=WALL).forward
    # An hour after the first forwards there is room again, without anyone acting.
    assert eng.decide(flood(n + 1), RxFacts(), NOW + 3601, wall_now=WALL).forward


def test_the_hourly_budget_counts_own_sends_and_only_real_forwards_when_armed():
    eng = ForwardingEngine(HostRepeaterSettings(), OUR_KEY, ONE_PERCENT)
    shadow = eng.decide(flood(1), RxFacts(), NOW, wall_now=WALL)
    assert shadow.forward and eng.hour_used_ms(NOW) == shadow.airtime_ms
    eng.armed = True  # what shadow mode would have sent was never transmitted
    assert eng.hour_used_ms(NOW) == 0
    eng.add_own_tx(NOW, 32_000.0)
    assert eng.decide(flood(2), RxFacts(), NOW + 1, wall_now=WALL).reason == "duty_cycle"
    assert eng.decide(flood(3), RxFacts(), NOW + 3601, wall_now=WALL).forward


def test_the_hourly_budget_follows_the_band():
    ten = engine()  # 869.618 MHz: 10 %, above what the per-minute budget can use in an hour
    assert ten.hour_budget_ms() == pytest.approx(324_000)
    assert ten.settings.max_airtime_per_minute_ms * 60 < 324_000
    elsewhere = ForwardingEngine(HostRepeaterSettings(), OUR_KEY, RadioParams(915.0, 250.0, 10, 5))
    assert elsewhere.hour_budget_ms() is None


def test_runtime_reports_the_hourly_budget_and_own_sends():
    rt = HostRepeaterRuntime()
    rt.settings = HostRepeaterSettings(shadow_enabled=True)
    rt.engine.configure(settings=rt.settings, public_key=OUR_KEY, radio=ONE_PERCENT)
    for secs in (100, 103):
        rt.on_stats_sample({"packets": {"recv": 1}, "rx_air_secs": 1, "tx_air_secs": secs})
    airtime = rt.stats_snapshot(868.3)["airtime"]
    assert airtime["hour_budget_ms"] == pytest.approx(32_400)
    assert airtime["hour_used_ms"] == pytest.approx(3000)
