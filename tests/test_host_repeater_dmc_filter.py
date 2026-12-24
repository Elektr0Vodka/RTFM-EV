"""The host repeater's DMC packet filter against the firmware's own expectations.

Ported from the DMC repeater tests (dmc-dev 0ecf6d4c): ``test_filter_extras``,
``test_filter_audit``, ``test_filter_policy``, ``test_filter_behaviour``,
``test_filter_limits`` and ``test_filter_channel``. CLI replies have no counterpart
here; the settings they change and the packets they decide about do.
"""

import hashlib
import hmac

import pytest
from Crypto.Cipher import AES
from nacl.signing import SigningKey
from pydantic import ValidationError

from app.services.host_repeater_engine import (
    DMC_ADVERT_CACHE_SIZE,
    AdvertOriginWindow,
    DmcLimiter,
    ForwardingEngine,
    RxFacts,
    dmc_path_match,
    dmc_valid_utf8,
)
from app.services.host_repeater_settings import (
    STORED_DOCUMENT,
    BlockedChannel,
    DmcTypeLimits,
    FilterAllow,
    FilterRule,
    HostRepeaterSettings,
)
from tests.test_host_repeater_engine import (
    ACK,
    DIRECT,
    FLOOD,
    GRP_DATA,
    GRP_TXT,
    NOW,
    OUR_KEY,
    TXT,
    _colliding_secret,
    _hashtag_grp,
    _public_grp,
    _signed_advert,
    decide,
    engine,
    frame,
)

KEY128 = "0123456789abcdef0123456789abcdef"
KEY256 = "00112233445566778899aabbccddeeff102132435465768798a9bacbdcedfe0f"
WALL = 1_790_000_000
HOUR = 3600.0


def private(secret: bytes, body: bytes, stamp: int = WALL) -> bytes:
    """A group text under a raw channel key: the MAC uses all of it, AES 16 bytes."""
    plain = stamp.to_bytes(4, "little") + b"\x00" + body
    plain += bytes(-len(plain) % 16)
    ct = AES.new(secret[:16], AES.MODE_ECB).encrypt(plain)
    mac = hmac.new(secret.ljust(32, b"\0"), ct, hashlib.sha256).digest()[:2]
    return bytes([hashlib.sha256(secret).digest()[0]]) + mac + ct


def public(body: bytes, stamp: int = WALL) -> bytes:
    return _public_grp(stamp, body)


def judge(eng: ForwardingEngine, payload: bytes, *, path_byte=0x00, path=b"", now=NOW, **facts):
    raw = frame(FLOOD, GRP_TXT, path_byte, path, payload)
    return eng.decide(raw, RxFacts(**facts), now, wall_now=WALL)


def filtering(**overrides) -> ForwardingEngine:
    return engine(filter_enabled=True, **overrides)


def snap(eng: ForwardingEngine) -> dict:
    return eng.filter_snapshot(WALL)


def rule(pattern: str) -> FilterRule:
    return FilterRule(pattern=pattern)


# ── watched channels by key (test_filter_extras) ────────────────────────


@pytest.mark.parametrize("key", [KEY128, KEY256])
def test_private_channel_rules_apply_once_its_key_is_watched(key):
    secret = bytes.fromhex(key)
    spam = private(secret, b"Spam: hi")
    assert judge(filtering(filter_sender_rules=[rule("Spam")]), spam).forward
    eng = filtering(
        filter_sender_rules=[rule("Spam")],
        filter_watch=["ops"],
        filter_watch_keys={"ops": key.upper()},
    )
    assert judge(eng, spam).reason == "filter_sender"
    assert judge(eng, private(secret, b"Alice: hi")).forward


def test_age_limit_covers_private_channels():
    eng = filtering(filter_age_minutes=60, filter_watch=["ops"], filter_watch_keys={"ops": KEY128})
    old = private(bytes.fromhex(KEY128), b"Alice: old news", WALL - 100 * 86400)
    assert judge(eng, old).reason == "filter_age"


def test_bad_keys_and_names_are_refused():
    for key in ("0123", KEY128[:-1] + "g", KEY128 + "0"):
        with pytest.raises(ValidationError) as exc:
            HostRepeaterSettings(filter_watch=["ops"], filter_watch_keys={"ops": key})
        assert exc.value.errors()[0]["type"] == "filter_watch_key"
        assert key not in exc.value.errors()[0]["msg"] and key not in str(exc.value)
    with pytest.raises(ValidationError):
        HostRepeaterSettings(filter_watch=["Public"], filter_watch_keys={"Public": KEY128})
    with pytest.raises(ValidationError):
        HostRepeaterSettings(filter_watch=["ops", "ops"], filter_watch_keys={"ops": KEY128})
    with pytest.raises(ValidationError) as exc:
        HostRepeaterSettings(filter_watch=["ops"])  # no '#' and no key
    assert exc.value.errors()[0]["type"] == "filter_watch_name"


def test_removing_a_watched_channel_wipes_its_key():
    s = HostRepeaterSettings(filter_watch=["#bots"], filter_watch_keys={"ops": KEY128})
    assert s.filter_watch_keys == {}


def test_the_key_is_not_in_the_repr():
    s = HostRepeaterSettings(filter_watch=["ops"], filter_watch_keys={"ops": KEY128})
    assert KEY128 not in repr(s) and KEY128 not in str(s)


# ── allow exceptions (test_filter_extras) ───────────────────────────────


def test_allow_lets_a_sender_past_the_rules_on_its_channel():
    eng = filtering(
        filter_sender_rules=[rule("*")],
        filter_allow=[FilterAllow(pattern="Alice", channel="Public")],
    )
    assert judge(eng, public(b"Alice: hi")).forward
    assert judge(eng, public(b"Bob: hi")).reason == "filter_sender"
    assert snap(eng)["allow"] == [
        {"pattern": "Alice", "channel": "Public", "hash": "11", "hits": 1}
    ]
    assert snap(eng)["totals"]["allow"] == 1


def test_allow_covers_text_rules_too():
    eng = filtering(
        filter_text_rules=[rule("BEACON")], filter_allow=[FilterAllow(pattern="Bot[0-9]")]
    )
    assert judge(eng, public(b"Bot1: BEACON")).forward
    assert judge(eng, public(b"Eve: BEACON")).reason == "filter_text"
    assert snap(eng)["allow"] == [{"pattern": "Bot[0-9]", "channel": "any", "hits": 1}]


def test_allow_is_scoped_to_its_channel():
    eng = filtering(
        filter_sender_rules=[rule("Alice")],
        filter_watch=["ops", "#bots"],
        filter_watch_keys={"ops": KEY128},
        filter_allow=[FilterAllow(pattern="Alice", channel="ops")],
    )
    assert judge(eng, private(bytes.fromhex(KEY128), b"Alice: hi")).forward
    assert judge(eng, public(b"Alice: hi")).reason == "filter_sender"
    assert judge(eng, _hashtag_grp("#bots", WALL, b"Alice: hi")).reason == "filter_sender"


def test_allow_does_not_bypass_age_channel_block_or_rate():
    allow = [FilterAllow(pattern="Alice")]
    nobody = [rule("Nobody")]
    aged = filtering(filter_age_minutes=60, filter_sender_rules=nobody, filter_allow=allow)
    assert judge(aged, public(b"Alice: old", WALL - 7200)).reason == "filter_age"
    blocked = filtering(
        filter_channels=[BlockedChannel(name="Public")],
        filter_sender_rules=nobody,
        filter_allow=allow,
    )
    assert judge(blocked, public(b"Alice: hi")).reason == "filter_channel"
    limited = filtering(
        filter_types={"GRP_TXT": DmcTypeLimits(hops_max=32, rate_limit=1, rate_secs=60)},
        filter_sender_rules=nobody,
        filter_allow=allow,
    )
    assert judge(limited, public(b"Alice: 1")).forward
    assert judge(limited, public(b"Alice: 2")).reason == "filter_rate"


def test_allow_refuses_duplicates_unknown_channels_and_bad_patterns():
    def parse(*entries: dict) -> HostRepeaterSettings:
        return HostRepeaterSettings.model_validate({"filter_allow": list(entries)})

    on_public = {"pattern": "Alice", "channel": "Public"}
    with pytest.raises(ValidationError):
        parse(on_public, on_public)
    # The same sender on another channel is a different exception.
    three = parse(on_public, {"pattern": "Alice", "channel": "#x"}, {"pattern": "Alice"})
    assert len(three.filter_allow) == 3
    for entry, code in (
        ({"pattern": "Alice", "channel": "nosuchchannel"}, "filter_allow_channel"),
        ({"pattern": "Bot[0-9"}, "filter_pattern_syntax"),
    ):
        with pytest.raises(ValidationError) as exc:
            parse(entry)
        assert exc.value.errors()[0]["type"] == code
    with pytest.raises(ValidationError):
        parse({"pattern": "x" * 16})
    with pytest.raises(ValidationError):
        parse(*({"pattern": f"a{n}"} for n in range(9)))


# ── extended patterns in the engine ─────────────────────────────────────


def test_extended_patterns_decide_packets():
    eng = filtering(
        filter_sender_rules=[rule("Bot[0-9]{2}")], filter_text_rules=[rule("^ping$|^test$")]
    )
    assert judge(eng, public(b"Bot42: hello")).reason == "filter_sender"
    assert judge(eng, public(b"Alice: ping")).reason == "filter_text"
    assert judge(eng, public(b"Alice: ping me later")).forward


def test_a_broken_pattern_is_refused_on_save_but_a_stored_one_still_loads():
    doc = {"filter_enabled": True, "filter_sender_rules": [{"pattern": "Bot[0"}], "flood_max": 12}
    with pytest.raises(ValidationError) as exc:
        HostRepeaterSettings.model_validate(doc)
    error = exc.value.errors()[0]
    assert error["type"] == "filter_pattern_syntax" and error["ctx"] == {"value": "Bot[0"}
    # Saved before the syntax existed: the rest of the document must survive.
    stored = HostRepeaterSettings.model_validate(doc, context=STORED_DOCUMENT)
    assert stored.flood_max == 12
    eng = engine()
    eng.configure(settings=stored)
    assert judge(eng, public(b"Bot[0: hi")).forward  # a broken pattern never matches


# ── minimum SNR (test_filter_extras, SnrGate) ───────────────────────────


def test_snr_gate_is_off_by_default_and_drops_only_below_the_minimum():
    assert judge(filtering(), public(b"Alice: hi"), snr=-20.0).forward
    eng = filtering(filter_snr_min=-7.5)
    assert judge(eng, public(b"Alice: 1"), snr=-7.75).reason == "filter_snr"
    assert judge(eng, public(b"Alice: 2"), snr=-7.5).forward
    assert judge(eng, public(b"Alice: 3"), snr=5.0).forward
    assert judge(eng, public(b"Alice: 4")).forward  # no reading: not judged
    assert snap(eng)["snr"] == {"min_db": -7.5} and snap(eng)["totals"]["snr"] == 1


def test_snr_gate_leaves_direct_and_priority_packets_alone():
    eng = filtering(filter_snr_min=0)
    direct = frame(DIRECT, TXT, 0x01, OUR_KEY[:1], bytes([0x55, 0x66]) + bytes(18))
    assert decide(eng, direct, snr=-10.0).forward
    peer = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x54, 0x66]) + bytes(18))
    assert decide(eng, peer, snr=-10.0, acl_hashes=frozenset({0x66})).forward
    other = frame(FLOOD, TXT, 0x01, b"\x11", bytes([0x55, 0x67]) + bytes(18))
    assert decide(eng, other, snr=-10.0).reason == "filter_snr"
    assert snap(eng)["top_sources"] == [{"hash": "67", "drops": 1}]


def test_snr_gate_runs_first_and_counts_in_dry_run():
    eng = filtering(filter_snr_min=0, filter_min_hash_bytes=3, filter_dryrun=True)
    result = judge(eng, public(b"Alice: hi"), snr=-1.0)
    assert result.forward and result.filter_dryrun == "filter_snr"
    s = snap(eng)
    assert s["totals"]["snr"] == 1 and s["totals"]["hash"] == 0
    assert s["dryrun_hits"] == 1 and s["air_ms"] > 0


@pytest.mark.parametrize(
    ("given", "stored"),
    [(-7.5, -7.5), (4.25, 4.25), (0, 0), (-7.1, -7.25), (-30, -30), (20, 20)],
)
def test_snr_minimum_is_kept_in_quarter_steps(given, stored):
    assert HostRepeaterSettings(filter_snr_min=given).filter_snr_min == stored


@pytest.mark.parametrize("value", [-31, -30.01, 21, float("nan"), float("inf")])
def test_snr_minimum_out_of_range_is_refused(value):
    with pytest.raises(ValidationError):
        HostRepeaterSettings(filter_snr_min=value)


# ── advert window (AdvertLimiter, test_filter_audit) ────────────────────


def test_advert_window_holds_for_the_window_and_restarts():
    window = AdvertOriginWindow(1)
    key = bytes(range(32))
    assert window.check(key, 1.0)
    assert window.check(key, 1.0)  # a check alone records nothing
    window.record(key, 1.0)
    assert not window.check(key, 1.0 + HOUR - 1)
    assert window.check(key, 1.0 + HOUR)
    window.record(key, 1.0 + HOUR)
    assert not window.check(key, 2.0 + HOUR)
    assert AdvertOriginWindow(0).check(key, 0.0)


def test_advert_window_keys_on_the_whole_public_key():
    window = AdvertOriginWindow(1)
    a = bytes(range(32))
    b = a[:31] + bytes([a[31] ^ 1])
    window.record(a, 0.0)
    assert window.check(b, 1.0) and not window.check(a, 1.0)


def test_thousands_of_origins_are_held_back_without_false_hits():
    window = AdvertOriginWindow(6)
    keys = [hashlib.sha256(b"%d" % n).digest() for n in range(3 * 2048)]
    for n, key in enumerate(keys):
        assert window.check(key, n)
        window.record(key, n)
    assert window.count == len(keys) < DMC_ADVERT_CACHE_SIZE
    assert not any(window.check(key, 6 * HOUR - 1) for key in keys)


def test_changing_the_advert_window_clears_history():
    key = SigningKey.generate()
    eng = filtering(filter_advert_hours=1)
    assert decide(eng, _signed_advert(key, 1)).forward
    eng.configure(settings=eng.settings.model_copy(update={"flood_max": 60}))
    assert decide(eng, _signed_advert(key, 2)).reason == "filter_advert"  # same window: kept
    eng.configure(settings=eng.settings.model_copy(update={"filter_advert_hours": 2}))
    assert decide(eng, _signed_advert(key, 3)).forward


def test_an_advert_the_rate_limit_dropped_is_not_held_back_for_the_window():
    limits = {"ADVERT": DmcTypeLimits(hops_max=8, rate_limit=1, rate_secs=60)}
    eng = filtering(filter_advert_hours=24, filter_types=limits)
    a, b = SigningKey.generate(), SigningKey.generate()
    assert decide(eng, _signed_advert(a, 1)).forward
    assert decide(eng, _signed_advert(b, 1)).reason == "filter_rate"
    later = NOW + 61
    assert decide(eng, _signed_advert(b, 2), later).forward
    assert decide(eng, _signed_advert(a, 2), later).reason == "filter_advert"


def test_a_gate_after_the_filter_does_not_start_the_window_either():
    eng = filtering(filter_advert_hours=24, max_airtime_per_minute_ms=0)
    key = SigningKey.generate()
    assert decide(eng, _signed_advert(key, 1)).reason == "duty_cycle"
    eng.configure(settings=eng.settings.model_copy(update={"duty_cycle_enforced": False}))
    assert decide(eng, _signed_advert(key, 2)).forward
    assert decide(eng, _signed_advert(key, 3)).reason == "filter_advert"


# ── path prefixes (PathBlockMatch, test_filter_policy) ──────────────────


@pytest.mark.parametrize(
    ("path", "size", "prefixes", "slot"),
    [
        ("1020A1B2", 2, ["A1B2C3"], 0),  # wider than the hash: on the bytes the path holds
        ("10A1", 1, ["A1B2"], -1),  # never cut down to one byte
        ("10A1", 1, ["A1B2", "A1"], 1),
        ("A1FFC3D4", 2, ["A1B2C3"], -1),
        ("A1B2C3", 3, ["A1B2C3D4"], 0),
        ("A1B2", 2, ["A1B2C3D4"], 0),
        ("A1", 1, ["A1B2C3D4"], -1),
        ("1020C3D4", 2, ["1020C3"], 0),
        ("FF1020C3", 2, ["1020C3"], -1),  # never spans two entries
    ],
)
def test_path_prefix_match(path, size, prefixes, slot):
    found = dmc_path_match(bytes.fromhex(path), size, [bytes.fromhex(p) for p in prefixes])
    assert found == slot


# ── message content ─────────────────────────────────────────────────────


def test_utf8_check_refuses_non_characters_like_the_firmware():
    assert dmc_valid_utf8("hé 👍".encode())
    for bad in (b"\xff", b"\xc0\x80", b"\xed\xa0\x80", b"\xe2\x82"):
        assert not dmc_valid_utf8(bad)
    for codepoint in (0xFDD0, 0xFDEF, 0xFFFE, 0xFFFF, 0x1FFFE, 0x10FFFF):
        assert not dmc_valid_utf8(chr(codepoint).encode())
    eng = filtering(filter_malformed=True)
    assert judge(eng, public(b"a: \xef\xbf\xbe")).reason == "filter_malformed"


def test_rules_read_every_watched_channel_that_shares_a_hash_byte():
    first = _colliding_secret(0x42)
    second = next(
        s
        for s in (hashlib.sha256(b"other-%d" % i).digest()[:16] for i in range(100_000))
        if hashlib.sha256(s).digest()[0] == 0x42
    )
    eng = filtering(
        filter_sender_rules=[rule("Spammer")],
        filter_watch=["ops", "crew"],
        filter_watch_keys={"ops": first.hex(), "crew": second.hex()},
    )
    assert judge(eng, private(first, b"Spammer: one")).reason == "filter_sender"
    assert judge(eng, private(second, b"Spammer: two")).reason == "filter_sender"


def test_a_watched_channel_on_publics_hash_byte_is_read_but_not_scanned():
    secret = _colliding_secret(0x11)
    eng = filtering(
        filter_malformed=True,
        filter_sender_rules=[rule("Spammer")],
        filter_watch=["ops"],
        filter_watch_keys={"ops": secret.hex()},
    )
    assert judge(eng, private(secret, b"Spammer: hi")).reason == "filter_sender"
    assert judge(eng, public(b"Spammer: hi")).reason == "filter_sender"
    assert judge(eng, private(secret, b"")).forward
    assert judge(eng, public(b"")).reason == "filter_malformed"


# ── blocked channels (test_filter_channel, test_filter_behaviour) ───────


@pytest.mark.parametrize("by_key", [True, False])
def test_blocked_channel_does_not_use_the_group_text_budget(by_key):
    hash_byte = hashlib.sha256(hashlib.sha256(b"#spam").digest()[:16]).digest()[0]
    entry = BlockedChannel(name="#spam") if by_key else BlockedChannel(hash=f"{hash_byte:02x}")
    eng = filtering(
        filter_types={"GRP_TXT": DmcTypeLimits(hops_max=32, rate_limit=2, rate_secs=60)},
        filter_channels=[entry],
    )
    for n in range(3):
        assert judge(eng, _hashtag_grp("#spam", WALL + n, b"a: hi")).reason == "filter_channel"
    assert judge(eng, public(b"a: 1")).forward
    assert judge(eng, public(b"a: 2")).forward
    assert judge(eng, public(b"a: 3")).reason == "filter_rate"


def group_data(payload: bytes) -> bytes:
    return frame(FLOOD, GRP_DATA, 0x00, b"", payload)


@pytest.mark.parametrize("by_key", [True, False])
def test_the_channel_block_list_covers_group_data(by_key):
    """``channelListsDrop`` runs for GRP_DATA too, ahead of its rate limit."""
    hash_byte = hashlib.sha256(hashlib.sha256(b"#spam").digest()[:16]).digest()[0]
    entry = BlockedChannel(name="#spam") if by_key else BlockedChannel(hash=f"{hash_byte:02x}")
    eng = filtering(
        filter_types={"GRP_DATA": DmcTypeLimits(hops_max=8, rate_limit=2, rate_secs=60)},
        filter_channels=[entry],
    )
    for n in range(3):
        blocked = decide(eng, group_data(_hashtag_grp("#spam", WALL + n, b"a: hi")))
        assert blocked.reason == "filter_channel"
    # The blocked packets used none of the budget.
    assert decide(eng, group_data(public(b"a: 1"))).forward
    assert decide(eng, group_data(public(b"a: 2"))).forward
    assert decide(eng, group_data(public(b"a: 3"))).reason == "filter_rate"
    assert snap(eng)["channels"][0]["drops"] == 3


def test_a_blocked_name_leaves_group_data_of_a_colliding_channel_alone():
    hash_byte = hashlib.sha256(hashlib.sha256(b"#spam").digest()[:16]).digest()[0]
    other = private(_colliding_secret(hash_byte), b"a: hi")
    eng = filtering(filter_channels=[BlockedChannel(name="#spam")])
    assert decide(eng, group_data(other)).forward


def test_group_data_gets_none_of_the_text_checks():
    eng = filtering(
        filter_malformed=True, filter_age_minutes=1, filter_sender_rules=[rule("Spammer")]
    )
    assert decide(eng, group_data(public(b"Spammer: hi", WALL - 86400))).forward
    assert decide(eng, group_data(public(b""))).forward


# ── rate limiter (test_soft_limiter, test_filter_limits) ────────────────


def test_rate_limiter_keeps_limiting_past_65535_packets():
    limiter = DmcLimiter(5, 3600)
    assert sum(limiter.allow(5000.0, 0) for _ in range(70_000)) == 5


def test_rate_limiter_opens_a_new_window_when_the_clock_steps_back():
    limiter = DmcLimiter(1, 60)
    assert limiter.allow(10_000.0, 0) and not limiter.allow(10_001.0, 0)
    assert limiter.allow(5_000.0, 0) and not limiter.allow(5_001.0, 0)


def test_default_rate_limit_applies_to_acks():
    eng = filtering()
    acks = (frame(FLOOD, ACK, 0x00, b"", n.to_bytes(4, "little")) for n in range(1, 7))
    assert [decide(eng, raw).forward for raw in acks] == [True] * 5 + [False]


# ── per-entry counts (test_filter_audit) ────────────────────────────────


def test_an_entry_added_again_does_not_inherit_the_drops_of_the_removed_one():
    entries = {
        "filter_sender_rules": [rule("Spammer")],
        "filter_text_rules": [rule("buy")],
        "filter_paths": ["A1"],
        "filter_channels": [BlockedChannel(name="#spam")],
        "filter_allow": [FilterAllow(pattern="Friend")],
    }
    eng = filtering(**entries)
    with_entries = eng.settings
    assert judge(eng, public(b"Spammer: hi")).reason == "filter_sender"
    assert judge(eng, public(b"Eve: buy")).reason == "filter_text"
    assert judge(eng, public(b"Friend: buy")).forward
    via = judge(eng, public(b"Alice: hi"), path_byte=0x01, path=b"\xa1")
    assert via.reason == "filter_path"
    assert judge(eng, _hashtag_grp("#spam", WALL, b"a: hi")).reason == "filter_channel"
    before = snap(eng)["totals"]
    assert [before[k] for k in ("sender", "text", "path", "channel", "allow")] == [1] * 5

    eng.configure(settings=with_entries.model_copy(update={name: [] for name in entries}))
    eng.configure(settings=with_entries)
    s = snap(eng)
    assert s["totals"] == before  # totals are kept
    assert s["senders"][0]["drops"] == s["texts"][0]["drops"] == 0
    assert s["paths"][0]["drops"] == s["channels"][0]["drops"] == 0
    assert s["allow"][0]["hits"] == 0


def test_new_settings_are_off_by_default_and_older_documents_load():
    old = {"filter_enabled": True, "filter_watch": ["#bots"], "filter_advert_hours": 24}
    s = HostRepeaterSettings.model_validate(old, context=STORED_DOCUMENT)
    assert s.filter_snr_min is None and s.filter_allow == [] and s.filter_watch_keys == {}
    assert s.filter_watch == ["#bots"] and s.filter_advert_hours == 24
    assert snap(filtering())["snr"] == {"min_db": None}
