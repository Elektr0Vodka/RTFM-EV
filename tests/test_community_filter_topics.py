"""Community MQTT: DMC observer ``filter`` topic, own ``neighbors`` topic, config extras."""

from __future__ import annotations

import json
import time
from types import SimpleNamespace

import pytest

from app.fanout import community_mqtt as cm
from app.lan_observer import messages
from app.services.host_repeater import HostRepeaterRuntime
from app.services.host_repeater_settings import (
    BlockedChannel,
    FilterAllow,
    FilterRule,
    HostRepeaterSettings,
    RegionConfig,
)


def _runtime(state: str = "shadow", **settings) -> HostRepeaterRuntime:
    rt = HostRepeaterRuntime()
    rt.settings = HostRepeaterSettings(shadow_enabled=state != "off", **settings)
    rt.engine.configure(settings=rt.settings)
    return rt


def _publisher(monkeypatch, rt) -> tuple[cm.CommunityMqttPublisher, list]:
    pub = cm.CommunityMqttPublisher()
    published: list[tuple[str, dict, dict]] = []

    async def fake_publish(topic, payload, **kwargs):  # noqa: ANN001, ANN003
        published.append((topic, payload, kwargs))

    monkeypatch.setattr(pub, "publish", fake_publish)
    monkeypatch.setattr("app.keystore.get_public_key", lambda: b"\xaa\xbb")
    monkeypatch.setattr("app.services.host_repeater.host_repeater", rt)

    class _Repo:
        @staticmethod
        async def get():
            return SimpleNamespace(flood_scope="#nl")

    monkeypatch.setattr("app.repository.AppSettingsRepository", _Repo)
    return pub, published


def _settings(**kw) -> SimpleNamespace:
    base = {
        "community_mqtt_iata": "ams",
        "community_mqtt_publish_filter": True,
        "community_mqtt_filter_interval_ms": 60000,
        "community_mqtt_publish_own_neighbors": True,
    }
    base.update(kw)
    return SimpleNamespace(**base)


def test_format_filter_stats_matches_the_observer_shape():
    rt = _runtime(
        filter_enabled=True,
        filter_paths=["A1B2"],
        filter_sender_rules=[FilterRule(pattern="Bob", secs=60)],
        filter_watch=["#bots"],
        filter_advert_hours=48,
    )
    c = rt.engine.filter_counters
    c.hops["GRP_TXT"] = 3
    c.rate["TXT_MSG"] = 2
    c.hash_size[0] = 5
    c.hash_type["ADVERT"] = 5
    c.sources[0xA3] = 7
    c.air_ms = 1234.5
    rt.engine.add_tx(time.monotonic(), 4200)
    since = 1_700_000_000.0
    payload = cm._format_filter_stats(
        device_name="Node",
        public_key_hex="aabb",
        host_repeater_state="shadow",
        since=since,
        filter_snapshot=rt.engine.filter_snapshot(time.time()),
        region_gate=rt.engine.gate_snapshot(time.monotonic()),
        now=since + 90,
    )
    assert payload["origin_id"] == "AABB"
    assert payload["uptime_secs"] == 90
    assert payload["boot_id"] == (int(since) & 0xFFFF) | 1
    assert payload["enabled"] is True
    assert payload["dryrun"] is True  # shadow: nothing is really dropped
    assert payload["host_repeater"] == {"state": "shadow"}
    assert payload["totals"]["hops"] == 3 and payload["totals"]["rate"] == 2
    assert payload["hops"] == {"05": 3} and payload["rate"] == {"02": 2}
    assert payload["hash"] == {"size": {"1B": 5, "2B": 0, "3B": 0}, "top_types": {"04": 5}}
    assert payload["top_sources"] == [{"hash": "a3", "drops": 7}]
    assert payload["air_ms"] == 1234
    assert payload["advert"] == {
        "window_h": 48,
        "cache": 0,
        "cache_size": 65536,
        "time": {"enabled": False, "skew_mins": 60, "replay": 0, "future": 0},
    }
    assert payload["paths"] == [{"prefix": "A1B2", "drops": 0}]
    assert payload["senders"] == [
        {"pattern": "Bob", "secs": 60, "prob": 100, "drops": 0, "pass": 0}
    ]
    assert "texts" not in payload and "channels" not in payload
    assert payload["watch"] == ["#bots"]
    assert payload["snr"] == {"min_db": None} and "allow" not in payload
    assert payload["config"]["05"] == {"limit": 20, "secs": 60, "soft": 0, "hops_max": 32}
    # Field names as the observer firmware publishes them (MQTTFilterStatsJson.h).
    assert payload["region_gate"] == {
        "enabled": False,
        "duty": 7,
        "level": 0,
        "max_level": 0,
        "threshold": 5,
        "hysteresis": 2,
    }


def test_private_watch_channels_are_not_published():
    rt = _runtime(
        filter_enabled=True,
        filter_watch=["#bots", "my-private"],
        filter_watch_keys={"my-private": "0123456789abcdef0123456789abcdef"},
        filter_allow=[
            FilterAllow(pattern="Alice", channel="my-private"),
            FilterAllow(pattern="Bob", channel="Public"),
        ],
        filter_snr_min=-7.5,
    )
    payload = cm._format_filter_stats(
        device_name="",
        public_key_hex="aa",
        host_repeater_state="armed",
        since=0.0,
        filter_snapshot=rt.engine.filter_snapshot(time.time()),
        region_gate=rt.engine.gate_snapshot(time.monotonic()),
    )
    assert payload["watch"] == ["#bots"]
    assert payload["allow"] == [
        {"pattern": "Alice", "channel": None, "hits": 0},
        {"pattern": "Bob", "channel": "Public", "hash": "11", "hits": 0},
    ]
    assert payload["snr"] == {"min_db": -7.5}
    assert "my-private" not in str(payload) and "0123456789" not in str(payload)


def test_filter_dryrun_reflects_setting_when_armed():
    rt = _runtime()
    snap = rt.engine.filter_snapshot(time.time())
    gate = rt.engine.gate_snapshot(time.monotonic())
    kwargs = {
        "device_name": "",
        "public_key_hex": "aa",
        "since": 0.0,
        "filter_snapshot": snap,
        "region_gate": gate,
    }
    assert cm._format_filter_stats(host_repeater_state="armed", **kwargs)["dryrun"] is False
    snap["dryrun"] = True
    assert cm._format_filter_stats(host_repeater_state="armed", **kwargs)["dryrun"] is True


@pytest.mark.asyncio
async def test_filter_topic_needs_the_toggle_and_an_active_host_repeater(monkeypatch):
    rt = _runtime("off")
    pub, published = _publisher(monkeypatch, rt)
    assert not await pub._publish_filter(_settings())  # host repeater off
    rt.settings = HostRepeaterSettings(shadow_enabled=True)
    assert not await pub._publish_filter(_settings(community_mqtt_publish_filter=False))
    assert await pub._publish_filter(_settings())
    topic, payload, kwargs = published[0]
    assert topic == "meshcore/AMS/AABB/filter"
    assert kwargs.get("retain") is None
    assert payload["host_repeater"]["state"] == "shadow"


@pytest.mark.asyncio
async def test_published_filter_counts_the_neighbours_over_the_air_limit(monkeypatch):
    """Through ``_publish_filter``: the airtime rows need the clock it passes along."""
    rt = _runtime(filter_enabled=True, filter_air_gate=True, filter_air_limit=1)
    rt.engine._air.record(bytes.fromhex("beef"), 50_000, time.monotonic())  # over 1% of an hour
    rt.engine._air.record(bytes.fromhex("a1b2"), 1_000, time.monotonic())
    pub, published = _publisher(monkeypatch, rt)
    assert await pub._publish_filter(_settings())
    assert published[0][1]["air_gate"] == {"enabled": True, "limit": 1.0, "over": 1}


@pytest.mark.asyncio
async def test_own_neighbors_published_once_per_completed_poll(monkeypatch):
    rt = _runtime(
        regions=[RegionConfig(name="nl"), RegionConfig(name="be", deny_flood=True)],
    )
    pub, published = _publisher(monkeypatch, rt)
    assert not await pub._publish_own_neighbors(_settings())  # no poll finished yet
    rt.neighbors.put("cc" * 32, 5.5)
    rt.neighbors.entries["cc" * 32].status = "responded"
    rt.neighbors.entries["cc" * 32].scopes = "*,nl"
    rt.neighbors.put("dd" * 32, 1.0)  # never queried
    rt.neighbors.poll.last_finished = time.time()
    rt.neighbors.poll.queried = 1
    rt.neighbors.version = 1
    assert await pub._publish_own_neighbors(_settings())
    assert not await pub._publish_own_neighbors(_settings())  # same poll: once
    topic, payload, _ = published[0]
    assert topic == "meshcore/AMS/AABB/neighbors"
    assert payload["self"] == {"scopes": "*,nl", "default_scope": "nl"}
    assert payload["total_neighbors"] == 2 and payload["queried_neighbors"] == 1
    by_key = {n["pubkey"]: n for n in payload["neighbors"]}
    assert by_key["CC" * 32]["status"] == "responded"
    assert by_key["CC" * 32]["scopes"] == "*,nl"
    assert by_key["DD" * 32]["status"] == "timeout"
    assert "subject_id" not in payload
    assert not await pub._publish_own_neighbors(
        _settings(community_mqtt_publish_own_neighbors=False)
    )


def test_config_carries_filter_interval_neighbors_interval_and_timing():
    hr = HostRepeaterSettings(
        rx_delay_base=5.0, neighbor_poll_enabled=True, neighbor_poll_interval_hours=48
    )
    payload = cm._format_node_config(
        device_name="n",
        public_key_hex="aa",
        self_info={},
        device_info=None,
        stats=None,
        host_repeater_settings=hr,
        host_repeater_state="shadow",
        flood_scope=None,
        fanout_config={"publish_filter": True, "filter_interval_ms": 120000},
    )
    assert isinstance(payload["boot_id"], int) and payload["boot_id"] & 1
    assert payload["radio"]["rx_delay"] == 5.0
    assert payload["radio"]["tx_delay_factor"] == 1.0
    assert payload["radio"]["direct_tx_delay_factor"] == 0.5
    assert payload["mqtt"]["filter_interval"] == 120000
    assert payload["mqtt"]["neighbors_interval"] == 48 * 3_600_000
    off = cm._format_node_config(
        device_name="n",
        public_key_hex="aa",
        self_info={},
        device_info=None,
        stats=None,
        host_repeater_settings=None,
        host_repeater_state=None,
        flood_scope=None,
        fanout_config={},
    )
    assert off["mqtt"]["filter_interval"] == 0
    assert "neighbors_interval" not in off["mqtt"] and "radio" not in off


def _counted_runtime() -> HostRepeaterRuntime:
    """Every newer filter rule set and counting, with made-up numbers."""
    rt = _runtime(
        filter_enabled=True,
        filter_loop_check=True,
        filter_advert_time=True,
        filter_advert_skew_minutes=30,
        filter_path_first=1,
        filter_unscoped_hops={"GRP_TXT": 0, "ADVERT": 2},
        filter_whitelist_enabled=True,
        filter_whitelist=[BlockedChannel(name="#bots")],
        filter_whitelist_limit=20,
        filter_whitelist_limit_hour=3,
    )
    c = rt.engine.filter_counters
    c.loop["GRP_TXT"] = 20
    c.unscoped["ADVERT"] = 9
    c.whitelist = 44
    c.path_later = 6
    c.advert_replay, c.advert_future = 11, 4
    c.limit_passed, c.limit_over, c.limit_checks = 61, 40, 2
    return rt


def _filter_payload(rt: HostRepeaterRuntime, snapshot: dict) -> dict:
    return cm._format_filter_stats(
        device_name="Node",
        public_key_hex="ab" * 32,
        host_repeater_state="armed",
        since=0.0,
        filter_snapshot=snapshot,
        region_gate=rt.engine.gate_snapshot(time.monotonic()),
    )


def test_newer_filter_sections_use_the_firmware_names():
    rt = _counted_runtime()
    snapshot = rt.engine.filter_snapshot(time.time())
    # The hash bytes of unlisted channels are in the snapshot, not in the topic.
    snapshot["whitelist"]["limit"]["unlisted"] = [{"hash": "c7", "state": "blocked"}]
    payload = _filter_payload(rt, snapshot)
    # Every key inside ``advert`` is named here: a new one in the snapshot is published.
    assert payload["advert"] == {
        "window_h": 0,
        "cache": 0,
        "cache_size": 65536,
        "time": {"enabled": True, "skew_mins": 30, "replay": 11, "future": 4},
    }
    assert "time" not in snapshot["advert"]
    assert payload["totals"]["advert_time"] == 15
    assert payload["loop"] == {"enabled": True, "types": {"05": 20}}
    assert payload["whitelist"] == {
        "enabled": True,
        "channels": 1,
        "limit": {
            "per_day": 20,
            "hour": 3,
            "passed": 61,
            "over": 40,
            "checks": 2,
            "blocked": 0,
        },
    }
    assert payload["unscoped"] == {"hops_max": {"05": 0, "04": 2}, "drops": {"04": 9}}
    assert payload["path_first"] == {"hops": 1, "later": 6}
    assert payload["totals"]["loop"] == 20 and payload["totals"]["whitelist"] == 44


def test_our_lan_reader_accepts_our_own_filter_message():
    rt = _counted_runtime()
    payload = _filter_payload(rt, rt.engine.filter_snapshot(time.time()))
    raw = json.dumps(payload).encode()
    report = messages.read_filter(raw, "ab" * 32)
    assert report.name == "Node"
    assert report.data.enabled is True and report.data.dryrun is False
    assert report.data.totals.loop == 20
    assert report.data.totals.whitelist == 44
    assert report.data.totals.unscoped == 9
    assert report.data.totals.forged == 0 and report.data.totals.air_gate == 0
    assert report.data.totals.forged_dm == 0 and report.data.forged.dm is False
    assert report.data.totals.flow == 0 and report.data.totals.key == 0
    # Rules the host repeater does not have are unknown, not 0.
    assert report.data.totals.multipart is None


def test_made_up_hops_and_air_gate_publish_no_hashes():
    rt = _runtime(
        "armed",
        filter_enabled=True,
        filter_forged_hops=["011E", "BEEF"],
        filter_air_gate=True,
        filter_air_limit=5,
    )
    rt.engine.filter_counters.forged = 7
    rt.engine.filter_counters.forged_dm = 5
    rt.engine.filter_counters.air_gate = 3
    now = time.monotonic()
    rt.engine._air.record(bytes.fromhex("beef"), 200_000, now)
    payload = _filter_payload(rt, rt.engine.filter_snapshot(time.time(), now))
    assert payload["forged"] == {"listed": 2, "run": 3, "dm": False}
    assert payload["totals"]["forged_dm"] == 5
    assert payload["air_gate"] == {"enabled": True, "limit": 5.0, "over": 1}
    assert payload["totals"]["forged"] == 7 and payload["totals"]["air_gate"] == 3
    text = json.dumps(payload).lower()
    assert "beef" not in text and "011e" not in text
