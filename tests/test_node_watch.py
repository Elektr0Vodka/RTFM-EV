"""Node watch: rules (silent, battery, SNR), re-alert guard, recovery, push, API."""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.models import NodeWatchRules, NodeWatchSettingsModel
from app.node_watch import (
    BATTERY_MAX_AGE,
    DAY,
    HOUR,
    RE_ALERT_COOLDOWN,
    SnrBucket,
    battery_percent,
    check_battery,
    check_silent,
    check_snr,
    default_silent_hours,
    relay_prefixes,
    snr_measure,
    weighted_median,
)
from app.repository.contacts import ContactRepository
from app.repository.node_watch import NodeWatchRepository
from app.repository.repeater_telemetry import RepeaterTelemetryRepository
from app.routers import node_watch as node_watch_router
from app.services.node_watch import node_watch_service, push_text

NOW = 1_800_000_000
REPEATER = "a1b2c3" + "0" * 58
OTHER_REPEATER = "a1ffff" + "1" * 58
COMPANION = "c0ffee" + "2" * 58


def _push_mock():
    return patch("app.push.manager.push_manager.dispatch_alert", new_callable=AsyncMock)


def _ws_mock():
    return patch("app.websocket.ws_manager.broadcast", new_callable=AsyncMock)


async def _contact(key: str, *, type_: int, name: str, last_seen: int | None = None) -> None:
    await ContactRepository.upsert(
        {"public_key": key, "name": name, "type": type_, "last_seen": last_seen}
    )


async def _hour(db, hour_ts: int, relay_hex: str, snr_mean: float, count: int) -> None:
    await db.conn.execute(
        "INSERT INTO relay_reception_hourly (hour_ts, relay_hex, receptions, packets, "
        "first_arrivals, unique_packets, snr_sum, snr_count, snr_best, rssi_sum, rssi_count, "
        "rssi_best, last_seen) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, 0, 0, NULL, ?)",
        (
            hour_ts,
            relay_hex,
            count,
            count,
            snr_mean * count,
            count,
            snr_mean,
            hour_ts + 1800,
        ),
    )
    await db.conn.commit()


# --- pure rules ---------------------------------------------------------------


class TestSilentRule:
    def test_defaults_per_type(self):
        assert default_silent_hours(2) == 24
        assert default_silent_hours(3) == 24
        assert default_silent_hours(1) == 72
        assert default_silent_hours(4) == 72
        assert default_silent_hours(0) == 72

    def test_fires_after_threshold(self):
        d = check_silent(
            last_heard=NOW - 25 * HOUR,
            listening_since=NOW - 30 * DAY,
            now=NOW,
            hours=24,
            open_detail=None,
        )
        assert d is not None and d.action == "fire"
        assert d.value == 25.0
        assert d.detail == {"last_heard": NOW - 25 * HOUR, "hours": 24}

    def test_quiet_under_threshold(self):
        assert (
            check_silent(
                last_heard=NOW - 23 * HOUR,
                listening_since=NOW - 30 * DAY,
                now=NOW,
                hours=24,
                open_detail=None,
            )
            is None
        )

    def test_counts_only_while_listening(self):
        # Heard 3 days ago, but the radio only connected 2 hours ago.
        args = {"last_heard": NOW - 3 * DAY, "now": NOW, "hours": 24, "open_detail": None}
        assert check_silent(listening_since=NOW - 2 * HOUR, **args) is None
        assert check_silent(listening_since=None, **args) is None

    def test_back_clears_when_heard_after_the_raise(self):
        detail = {"last_heard": NOW - 30 * HOUR, "hours": 24}
        still = check_silent(
            last_heard=NOW - 30 * HOUR, listening_since=None, now=NOW, hours=24, open_detail=detail
        )
        assert still is None
        back = check_silent(
            last_heard=NOW - 60, listening_since=None, now=NOW, hours=24, open_detail=detail
        )
        assert back is not None and back.action == "clear"
        assert back.value == NOW - 60


class TestBatteryRule:
    def test_percent_curves(self):
        assert battery_percent(4.2, None) == 100
        assert battery_percent(3.42, "lipo") == 20
        assert battery_percent(3.0, None) == 0
        assert battery_percent(3.125, "lifepo4") == 50
        assert battery_percent(5.0, "nmc") == 100

    def _check(self, volts, *, pct=20, v=3.5, is_open=False, age=HOUR, chemistry=None):
        return check_battery(
            volts=volts,
            reading_at=NOW - age,
            chemistry=chemistry,
            now=NOW,
            pct_threshold=pct,
            volts_threshold=v,
            is_open=is_open,
        )

    def test_volts_threshold(self):
        d = self._check(3.48, pct=None)
        assert d is not None and d.action == "fire" and d.value == 3.48
        assert self._check(3.6, pct=None) is None

    def test_percent_threshold(self):
        # LiFePO4 3.0 V is 38 %; at 20 % (2.81 V) it fires, the volts rule is off.
        assert self._check(3.0, v=None, chemistry="lifepo4") is None
        d = self._check(2.81, v=None, chemistry="lifepo4")
        assert d is not None and d.detail["pct"] == 20

    def test_either_threshold_fires(self):
        # LiPo 3.48 V = 25 %: the 3.5 V rule fires before the 20 % one.
        d = self._check(3.48)
        assert d is not None and d.action == "fire" and d.detail["pct"] == 25

    def test_clear_needs_margin_on_every_set_threshold(self):
        assert self._check(3.55, is_open=True) is None  # 3.5 + 0.1 not reached
        d = self._check(3.65, is_open=True)
        assert d is not None and d.action == "clear"

    def test_stale_or_missing_reading_is_not_judged(self):
        assert self._check(3.0, age=BATTERY_MAX_AGE + 1) is None
        assert (
            check_battery(
                volts=None,
                reading_at=None,
                chemistry=None,
                now=NOW,
                pct_threshold=20,
                volts_threshold=3.5,
                is_open=False,
            )
            is None
        )
        assert self._check(3.0, pct=None, v=None) is None


class TestSnrRule:
    def test_weighted_median(self):
        assert weighted_median([(1.0, 1), (5.0, 10), (9.0, 1)]) == 5.0
        assert weighted_median([]) is None
        assert weighted_median([(3.0, 0)]) is None

    def _buckets(self, recent: float, baseline: float, recent_n: int, baseline_n: int):
        out = [SnrBucket(NOW - 2 * HOUR, recent * recent_n, recent_n)]
        out.append(SnrBucket(NOW - 3 * DAY, baseline * baseline_n, baseline_n))
        # Older than 8 days: ignored.
        out.append(SnrBucket(NOW - 9 * DAY, -20.0 * 50, 50))
        return out

    def test_measure_windows(self):
        m = snr_measure(self._buckets(2.0, 9.0, 25, 40), NOW)
        assert (m.recent_median, m.recent_samples) == (2.0, 25)
        assert (m.baseline_median, m.baseline_samples) == (9.0, 40)
        assert m.drop == 7.0

    def test_drop_fires(self):
        m = snr_measure(self._buckets(2.0, 9.0, 25, 40), NOW)
        d = check_snr(m, drop_db=6, min_samples=20, is_open=False)
        assert d is not None and d.action == "fire" and d.value == 7.0
        assert d.detail["baseline_samples"] == 40

    def test_small_drop_does_not_fire(self):
        m = snr_measure(self._buckets(4.0, 9.0, 25, 40), NOW)
        assert check_snr(m, drop_db=6, min_samples=20, is_open=False) is None

    def test_needs_min_samples_in_both_windows(self):
        few_recent = snr_measure(self._buckets(2.0, 9.0, 19, 40), NOW)
        few_base = snr_measure(self._buckets(2.0, 9.0, 25, 19), NOW)
        assert check_snr(few_recent, drop_db=6, min_samples=20, is_open=False) is None
        assert check_snr(few_base, drop_db=6, min_samples=20, is_open=False) is None
        assert check_snr(few_recent, drop_db=6, min_samples=19, is_open=False) is not None

    def test_clear_has_hysteresis(self):
        # Drop 5 dB: under the 6 dB line but not under 6 - 2.
        m5 = snr_measure(self._buckets(4.0, 9.0, 25, 40), NOW)
        assert check_snr(m5, drop_db=6, min_samples=20, is_open=True) is None
        m3 = snr_measure(self._buckets(6.0, 9.0, 25, 40), NOW)
        d = check_snr(m3, drop_db=6, min_samples=20, is_open=True)
        assert d is not None and d.action == "clear"

    def test_relay_prefixes_skip_shared_and_non_relays(self):
        assert relay_prefixes(REPEATER, 2, [REPEATER]) == ["a1", "a1b2", "a1b2c3"]
        assert relay_prefixes(REPEATER, 2, [OTHER_REPEATER]) == ["a1b2", "a1b2c3"]
        assert relay_prefixes(COMPANION, 1, []) == []


# --- service ----------------------------------------------------------------


class TestEvaluate:
    async def test_silent_alert_guard_and_back(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        node_watch_service.note_radio(True, NOW - 10 * DAY)

        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW)
        assert [(p, e.kind) for p, e in transitions] == [("fired", "silent")]
        event = transitions[0][1]
        assert event.value == 30.0 and event.notified and event.name == "Hilltop"
        assert ws.await_args.args[0] == "node_watch"
        assert ws.await_args.args[1]["phase"] == "fired"
        assert ws.await_args.args[1]["notify"] is True
        push.assert_awaited_once()
        kwargs = push.await_args.kwargs
        assert kwargs["kind"] == "node_watch"
        assert kwargs["title"] == "Hilltop went silent"
        assert kwargs["url_hash"] == f"#contact/{REPEATER}"
        assert kwargs["i18n"]["title"] == "push_node_watch_silent_title"
        assert kwargs["i18n"]["params"]["hours"] == "30"

        # Re-alert guard: the open event blocks a second alert for the same silence.
        with _ws_mock() as ws, _push_mock() as push:
            assert await node_watch_service.evaluate(NOW + 600) == []
        ws.assert_not_awaited()
        push.assert_not_awaited()

        # Heard again: cleared, with a "back" note.
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW + 900)
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW + 1200)
        assert [(p, e.kind) for p, e in transitions] == [("cleared", "silent")]
        assert transitions[0][1].clear_value == NOW + 900
        assert push.await_args.kwargs["title"] == "Hilltop is back"
        assert push.await_args.kwargs["i18n"]["params"]["hours"] == "30.2"
        assert await NodeWatchRepository.open_events() == []

    async def test_node_clock_ahead_does_not_hide_silence(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await test_db.conn.execute(
            "UPDATE contacts SET last_advert = ? WHERE public_key = ?", (NOW + DAY, REPEATER)
        )
        await test_db.conn.commit()
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock(), _push_mock():
            transitions = await node_watch_service.evaluate(NOW)
        assert [(p, e.kind) for p, e in transitions] == [("fired", "silent")]

    async def test_raised_again_soon_is_stored_quietly(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock(), _push_mock():
            await node_watch_service.evaluate(NOW)
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW + 60)
        with _ws_mock(), _push_mock():
            await node_watch_service.evaluate(NOW + 120)
        # Silent again within the cooldown (short threshold to get there quickly).
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=1))
        later = NOW + 2 * HOUR
        assert later - NOW < RE_ALERT_COOLDOWN
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(later)
        assert [(p, e.kind, e.notified) for p, e in transitions] == [("fired", "silent", False)]
        assert ws.await_args.args[1]["notify"] is False
        push.assert_not_awaited()

    async def test_battery_alert_and_recovery_without_note(self, test_db):
        await _contact(REPEATER, type_=2, name="Solar", last_seen=NOW)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        await RepeaterTelemetryRepository.record(REPEATER, NOW - 60, {"battery_volts": 3.41})
        with _ws_mock(), _push_mock() as push, patch("time.time", return_value=NOW):
            transitions = await node_watch_service.evaluate(NOW)
        assert [(p, e.kind) for p, e in transitions] == [("fired", "battery")]
        assert transitions[0][1].detail["pct"] == 19
        assert push.await_args.kwargs["title"] == "Solar: low battery"
        assert push.await_args.kwargs["body"] == "3.41 V (19%)."

        await RepeaterTelemetryRepository.record(REPEATER, NOW + 60, {"battery_volts": 3.9})
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW + 120)
        assert [(p, e.kind) for p, e in transitions] == [("cleared", "battery")]
        assert ws.await_args.args[1]["notify"] is False
        push.assert_not_awaited()

    async def test_snr_drop_from_relay_history(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        base_hour = NOW - NOW % HOUR
        for day in range(2, 6):
            await _hour(test_db, base_hour - day * DAY, "a1b2", 10.0, 10)
        for h in range(1, 4):
            await _hour(test_db, base_hour - h * HOUR, "a1b2c3", 3.0, 10)
        with _ws_mock(), _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW)
        assert [(p, e.kind) for p, e in transitions] == [("fired", "snr")]
        detail = transitions[0][1].detail
        assert (detail["recent"], detail["baseline"], detail["drop"]) == (3.0, 10.0, 7.0)
        assert (detail["recent_samples"], detail["baseline_samples"]) == (30, 40)
        assert push.await_args.kwargs["i18n"]["title"] == "push_node_watch_snr_title"

    async def test_snr_needs_min_samples(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW)
        await NodeWatchRepository.upsert(
            REPEATER, NodeWatchRules(silent_hours=24, snr_min_samples=50)
        )
        base_hour = NOW - NOW % HOUR
        for day in range(2, 6):
            await _hour(test_db, base_hour - day * DAY, "a1b2", 10.0, 10)
        await _hour(test_db, base_hour - HOUR, "a1b2", 3.0, 10)
        with _ws_mock(), _push_mock():
            assert await node_watch_service.evaluate(NOW) == []

    async def test_switched_off_rule_clears_quietly(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock(), _push_mock():
            await node_watch_service.evaluate(NOW)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent=False, silent_hours=24))
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW + 60)
        assert [(p, e.kind) for p, e in transitions] == [("cleared", "silent")]
        assert ws.await_args.args[1]["notify"] is False
        push.assert_not_awaited()

    async def test_push_switch_off_still_broadcasts(self, test_db):
        await _contact(COMPANION, type_=1, name="Phone", last_seen=NOW - 80 * HOUR)
        await NodeWatchRepository.upsert(COMPANION, NodeWatchRules(silent_hours=72))
        await NodeWatchRepository.put_settings(NodeWatchSettingsModel(push=False))
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await node_watch_service.evaluate(NOW)
        assert [e.kind for _, e in transitions] == ["silent"]
        assert ws.await_args.args[1]["notify"] is True
        push.assert_not_awaited()

    async def test_radio_not_connected_raises_no_silence(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await NodeWatchRepository.upsert(REPEATER, NodeWatchRules(silent_hours=24))
        node_watch_service.note_radio(False, NOW)
        with _ws_mock(), _push_mock():
            assert await node_watch_service.evaluate(NOW) == []

    def test_push_text_cleared_kinds(self):
        from app.models import NodeWatchEvent

        battery = NodeWatchEvent(
            id=1, public_key=REPEATER, kind="battery", notified=True, fired_at=NOW
        )
        assert push_text(battery, "X", "cleared") is None
        silent = NodeWatchEvent(
            id=2,
            public_key=REPEATER,
            kind="silent",
            notified=True,
            fired_at=NOW,
            detail={"last_heard": None},
            clear_value=NOW,
        )
        title, body, i18n = push_text(silent, "X", "cleared")
        assert (title, body) == ("X is back", "Heard again.")
        assert i18n["body"] == "push_node_watch_back_body_any"


# --- API --------------------------------------------------------------------


class TestApi:
    async def test_watch_defaults_by_type_and_unwatch(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW)
        await _contact(COMPANION, type_=1, name="Phone", last_seen=NOW)
        rep = await node_watch_router.put_watch(REPEATER, None)
        comp = await node_watch_router.put_watch(COMPANION, None)
        assert (rep.silent_hours, rep.rules.silent_hours) == (24, 24)
        assert comp.silent_hours == 72
        assert rep.rules.battery_pct == 20 and rep.rules.battery_volts == 3.5
        assert rep.rules.snr_drop_db == 6.0 and rep.rules.snr_min_samples == 20
        assert rep.status.snr_available is True
        assert comp.status.snr_available is False
        assert [w.name for w in await node_watch_router.list_watches()] == ["Hilltop", "Phone"]

        updated = await node_watch_router.put_watch(
            REPEATER, NodeWatchRules(silent_hours=12, battery_pct=None, snr=False)
        )
        assert updated.silent_hours == 12 and updated.rules.battery_pct is None
        assert updated.created_at == rep.created_at

        assert (await node_watch_router.delete_watch(REPEATER)) == {"deleted": True}
        assert await node_watch_router.get_watch(REPEATER) is None
        with pytest.raises(HTTPException) as exc:
            await node_watch_router.delete_watch(REPEATER)
        assert exc.value.status_code == 404

    async def test_unknown_or_bad_key(self, test_db):
        with pytest.raises(HTTPException) as exc:
            await node_watch_router.put_watch("f" * 64, None)
        assert exc.value.status_code == 404
        with pytest.raises(HTTPException) as exc:
            await node_watch_router.put_watch("nothex", None)
        assert exc.value.status_code == 422

    async def test_unwatch_closes_open_events_and_keeps_history(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await node_watch_router.put_watch(REPEATER, None)
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock(), _push_mock():
            await node_watch_service.evaluate(NOW)
        watch = await node_watch_router.get_watch(REPEATER)
        assert [e.kind for e in watch.open_events] == ["silent"]
        await node_watch_router.delete_watch(REPEATER)
        events = await node_watch_router.list_events(public_key=REPEATER, limit=10)
        assert len(events) == 1 and events[0].cleared_at is not None

    async def test_settings_round_trip(self, test_db):
        assert (await node_watch_router.get_settings()).push is True
        await node_watch_router.put_settings(NodeWatchSettingsModel(push=False))
        assert (await node_watch_router.get_settings()).push is False

    async def test_deleting_the_contact_removes_watch_and_events(self, test_db):
        await _contact(REPEATER, type_=2, name="Hilltop", last_seen=NOW - 30 * HOUR)
        await node_watch_router.put_watch(REPEATER, None)
        node_watch_service.note_radio(True, NOW - 10 * DAY)
        with _ws_mock(), _push_mock():
            await node_watch_service.evaluate(NOW)
        await ContactRepository.delete(REPEATER)
        assert await node_watch_router.list_watches() == []
        assert await node_watch_router.list_events(public_key=None, limit=10) == []
