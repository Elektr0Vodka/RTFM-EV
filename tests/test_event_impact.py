"""Before and after an event: windows, points, medians and the API (plan 49 phase 4)."""

import json
import time
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from app.models import EventMark
from app.repository.event_marks import EventCategoryRepository
from app.repository.settings import AppSettingsRepository
from app.services import event_impact as impact
from app.services.airtime_util import counter_pairs

URL = "/api/event-marks"
HOUR = 3600
DAY = 86400
NODE = "ab" * 32
CHANNEL = "AB" * 16


def _now() -> int:
    """A whole hour, so that windows fall on whole hours."""
    return int(time.time()) // HOUR * HOUR


def _event(**fields) -> EventMark:
    base = {
        "id": 1,
        "category_id": 1,
        "title": "Event",
        "starts_at": 0,
        "subject_type": "install",
        "source": "manual",
        "edited": False,
        "hidden": False,
        "created_at": 0,
        "updated_at": 0,
    }
    return EventMark(**{**base, **fields})


async def _create(client, **fields) -> int:
    note = next(c.id for c in await EventCategoryRepository.list() if c.builtin == "note")
    body = {"category_id": note, "title": "Event", **fields}
    response = await client.post(URL, json=body)
    assert response.status_code == 200, response.text
    return response.json()["id"]


async def _compare(client, event_id: int, *metrics: str, days: int = 1) -> dict:
    response = await client.get(
        f"{URL}/{event_id}/impact", params={"days": days, "metric": list(metrics)}
    )
    assert response.status_code == 200, response.text
    return response.json()


def _result(body: dict, metric: str) -> dict:
    return next(r for r in body["results"] if r["metric"] == metric)


async def _noise(db, start: int, end: int, value: int, radio: int | None = None) -> None:
    """One noise floor sample a minute."""
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT INTO noise_floor_samples (timestamp, noise_floor_dbm, radio_identity_id) "
            "VALUES (?, ?, ?)",
            [(ts, value, radio) for ts in range(start, end, 60)],
        )


async def _packets(db, start: int, hours: int, per_hour: int) -> None:
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT INTO packet_type_minutes (minute_ts, payload_type, route_type, hash_size, "
            "count) VALUES (?, 'ADVERT', 'Flood', 1, ?)",
            [(start + h * HOUR + 120, per_hour) for h in range(hours)],
        )


async def _airtime(db, samples: list[tuple]) -> None:
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT INTO airtime_history (timestamp, tx_air_secs, rx_air_secs, recv_errors) "
            "VALUES (?, ?, ?, ?)",
            samples,
        )


async def _telemetry(db, table: str, rows: list[tuple[int, dict]], key: str = NODE) -> None:
    async with db.tx() as conn:
        await conn.execute(
            "INSERT OR IGNORE INTO contacts (public_key, name, type) VALUES (?, 'Test node', 2)",
            (key,),
        )
        await conn.executemany(
            f"INSERT INTO {table} (public_key, timestamp, data) VALUES (?, ?, ?)",
            [(key, ts, json.dumps(data)) for ts, data in rows],
        )


class TestStatistics:
    def test_median_and_middle_half(self):
        assert impact.quartiles([1, 2, 3, 4, 5]) == (2, 3, 4)
        assert impact.quartiles([4, 1, 3, 2]) == (1.75, 2.5, 3.25)

    def test_one_value_and_none(self):
        assert impact.quartiles([7]) == (7, 7, 7)
        assert impact.quartiles([]) == (None, None, None)


class TestAnchors:
    now = 1_000_000 * 60

    def test_a_moment_has_both_sides_at_its_time(self):
        start = self.now - 10 * DAY
        got = impact.anchors(_event(starts_at=start), self.now)
        assert (got.before_end, got.after_start, got.after_reason, got.during) == (
            start,
            start,
            None,
            None,
        )

    def test_a_period_is_in_neither_side(self):
        start, end = self.now - 10 * DAY, self.now - 9 * DAY
        got = impact.anchors(_event(starts_at=start, ends_at=end), self.now)
        assert (got.before_end, got.after_start, got.during) == (start, end, (start, end))

    def test_a_running_event_has_no_after(self):
        start = self.now - DAY
        got = impact.anchors(_event(starts_at=start, ongoing=True), self.now)
        assert (got.after_start, got.after_reason, got.during) == (
            None,
            "running",
            (start, self.now),
        )

    def test_a_period_that_ends_later_is_not_over(self):
        start = self.now - HOUR
        got = impact.anchors(_event(starts_at=start, ends_at=self.now + HOUR), self.now)
        assert (got.after_start, got.after_reason, got.during) == (
            None,
            "not_over",
            (start, self.now),
        )

    def test_seconds_go_to_the_minute_outside_the_event(self):
        got = impact.anchors(_event(starts_at=self.now - DAY + 30), self.now)
        assert (got.before_end, got.after_start) == (self.now - DAY, self.now - DAY + 60)


class TestWindows:
    now = 500_000 * HOUR

    def _anchor(self, age: int) -> impact.Anchors:
        at = self.now - age
        return impact.Anchors(before_end=at, after_start=at)

    def test_full_length_on_both_sides(self):
        got = impact.windows(self._anchor(10 * DAY), 3, 0, self.now)
        assert got.before == (self.now - 13 * DAY, self.now - 10 * DAY)
        assert got.after == (self.now - 10 * DAY, self.now - 7 * DAY)
        assert got.comparable and got.cut == []

    def test_the_future_cuts_both_sides_to_whole_days(self):
        got = impact.windows(self._anchor(DAY + 5 * HOUR), 3, 0, self.now)
        assert got.after[1] - got.after[0] == DAY
        assert got.before[1] - got.before[0] == DAY
        assert got.cut == ["future"]

    def test_under_a_day_whole_hours(self):
        got = impact.windows(self._anchor(5 * HOUR + 1800), 3, 0, self.now)
        assert got.before[1] - got.before[0] == 5 * HOUR
        assert got.after[1] - got.after[0] == 5 * HOUR

    def test_retention_cuts_both_sides(self):
        got = impact.windows(self._anchor(10 * DAY), 7, self.now - 12 * DAY, self.now)
        assert got.before == (self.now - 12 * DAY, self.now - 10 * DAY)
        assert got.after == (self.now - 10 * DAY, self.now - 8 * DAY)
        assert got.cut == ["retention"]

    def test_before_past_the_retention_leaves_only_after(self):
        got = impact.windows(self._anchor(40 * DAY), 3, self.now - 30 * DAY, self.now)
        assert got.before is None and got.after is None and not got.comparable
        got = impact.windows(self._anchor(31 * DAY), 3, self.now - 30 * DAY, self.now)
        assert got.before is None and not got.comparable
        assert got.after == (self.now - 30 * DAY, self.now - 28 * DAY)

    def test_summer_time_the_windows_keep_their_length(self):
        """The clocks of Amsterdam go forward at 02:00 on 29 March 2026."""
        zone = ZoneInfo("Europe/Amsterdam")
        at = int(datetime(2026, 3, 29, 12, 0, tzinfo=zone).timestamp())
        got = impact.windows(impact.Anchors(at, at), 1, 0, at + 10 * DAY)
        assert got.before == (at - DAY, at) and got.after == (at, at + DAY)
        # 24 hours before noon on the 29th is 11:00 on the 28th by the clock.
        assert datetime.fromtimestamp(got.before[0], zone).hour == 11
        assert datetime.fromtimestamp(got.after[1], zone).hour == 12


class TestCounters:
    def test_pairs_leave_out_resets_gaps_and_other_radios(self):
        samples = [
            {"timestamp": 0, "n": 10, "radio_identity_id": 1},
            {"timestamp": 60, "n": 20, "radio_identity_id": 1},
            {"timestamp": 120, "n": 5, "radio_identity_id": 1},
            {"timestamp": 1000, "n": 9, "radio_identity_id": 1},
            {"timestamp": 1060, "n": 30, "radio_identity_id": 2},
        ]
        got = [(a["timestamp"], b["timestamp"]) for a, b, _ in counter_pairs(samples, 300, ("n",))]
        assert got == [(0, 60)]

    def test_node_rate_across_a_restart(self):
        rows = [
            (0, {"recv_errors": 100, "uptime_seconds": 1000}),
            (HOUR, {"recv_errors": 130, "uptime_seconds": 1000 + HOUR}),
            # Restarted: the counter went down.
            (2 * HOUR, {"recv_errors": 4, "uptime_seconds": 200}),
            (3 * HOUR, {"recv_errors": 16, "uptime_seconds": 200 + HOUR}),
            # Restarted and already past the old value: only the uptime shows it.
            (4 * HOUR, {"recv_errors": 90, "uptime_seconds": 60}),
        ]
        assert impact.counter_rates(rows, "recv_errors", "uptime_seconds") == [
            (0, 30.0),
            (2 * HOUR, 12.0),
        ]

    def test_airtime_counter_reads_as_share_of_the_time(self):
        rows = [(0, {"airtime_seconds": 0}), (HOUR, {"airtime_seconds": 36})]
        assert impact.counter_rates(rows, "airtime_seconds", None) == [(0, 1.0)]

    def test_hourly_airtime_and_errors_with_a_reset(self):
        # 60 s samples: 0.6 s TX and one error a minute, a restart at minute 90.
        samples = []
        for i in range(181):
            n = i if i < 90 else i - 90
            samples.append(
                {
                    "timestamp": i * 60,
                    "tx_air_secs": n * 3 // 5,
                    "rx_air_secs": n * 6,
                    "recv_errors": n,
                }
            )
        window = (0, 3 * HOUR)
        errors = impact.airtime_hours(window, samples, "rx_errors")
        assert [round(v) for _, v in errors] == [60, 60, 60]
        assert [v for _, v in impact.airtime_hours(window, samples, "rx_airtime")] == [
            10.0,
            10.0,
            10.0,
        ]

    def test_rx_airtime_fixed_at_zero_is_not_quiet(self):
        samples = [
            {"timestamp": i * 60, "tx_air_secs": i, "rx_air_secs": 0, "recv_errors": None}
            for i in range(61)
        ]
        assert impact.airtime_hours((0, HOUR), samples, "rx_airtime") == []
        assert impact.airtime_hours((0, HOUR), samples, "rx_errors") == []

    def test_an_hour_half_covered_is_no_point(self):
        samples = [
            {"timestamp": i * 60, "tx_air_secs": i, "rx_air_secs": i, "recv_errors": i}
            for i in range(31)
        ]
        assert impact.airtime_hours((0, HOUR), samples, "tx_airtime") == []


class TestOwnRadio:
    async def test_medians_quiet_hours_and_hours_not_listened(self, test_db, client):
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at)
        await _noise(test_db, at - DAY, at, -110)
        await _noise(test_db, at, at + DAY, -100)
        # Before: 10 packets an hour, but the last 6 hours none: really quiet.
        await _packets(test_db, at - DAY, 18, 10)
        # After: 30 an hour.
        await _packets(test_db, at, 24, 30)
        body = await _compare(client, event, "own:noise_floor:", "own:packets:")

        assert {m["id"] for m in body["metrics"]} == {"own:noise_floor:", "own:packets:"}
        noise = _result(body, "own:noise_floor:")
        assert (noise["before"]["median"], noise["after"]["median"]) == (-110, -100)
        assert noise["difference"] == 10 and noise["before"]["count"] == 24
        packets = _result(body, "own:packets:")
        assert packets["before"]["count"] == 24
        assert (packets["before"]["q1"], packets["before"]["median"]) == (7.5, 10)
        assert packets["difference"] == 20

    async def test_hours_the_app_did_not_listen_are_not_zeros(self, test_db, client):
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at)
        await _noise(test_db, at - 13 * HOUR, at, -110)
        await _noise(test_db, at, at + DAY, -110)
        await _packets(test_db, at - 13 * HOUR, 13, 10)
        await _packets(test_db, at, 24, 10)
        packets = _result(await _compare(client, event, "own:packets:"), "own:packets:")
        assert (packets["before"]["count"], packets["after"]["count"]) == (13, 24)
        assert packets["before"]["median"] == 10 and packets["difference"] == 0

    async def test_too_few_points_give_no_difference(self, test_db, client):
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at)
        await _noise(test_db, at - 11 * HOUR, at, -110)
        await _noise(test_db, at, at + DAY, -100)
        noise = _result(await _compare(client, event, "own:noise_floor:"), "own:noise_floor:")
        assert noise["reason"] == "too_few" and noise["difference"] is None
        assert (noise["min_points"], noise["before"]["count"], noise["after"]["count"]) == (
            12,
            11,
            24,
        )

    async def test_retention_cuts_both_sides(self, test_db, client):
        # The data goes back almost 2 days before the event: 1 whole day is used.
        await AppSettingsRepository.update(noise_floor_retention_days=5)
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at)
        await _noise(test_db, at - 3 * DAY, at + 3 * DAY, -110)
        noise = _result(
            await _compare(client, event, "own:noise_floor:", days=3), "own:noise_floor:"
        )
        assert noise["cut"] == ["retention"]
        assert noise["before"]["end"] - noise["before"]["start"] == DAY
        assert noise["after"]["end"] - noise["after"]["start"] == DAY

    async def test_a_period_is_shown_apart(self, test_db, client):
        at = _now() - 5 * DAY
        event = await _create(client, starts_at=at, ends_at=at + DAY)
        await _noise(test_db, at - DAY, at, -110)
        await _noise(test_db, at, at + DAY, -60)
        await _noise(test_db, at + DAY, at + 2 * DAY, -100)
        noise = _result(await _compare(client, event, "own:noise_floor:"), "own:noise_floor:")
        assert (noise["before"]["median"], noise["during"]["median"]) == (-110, -60)
        assert noise["after"]["median"] == -100 and noise["difference"] == 10
        assert noise["after"]["start"] == at + DAY

    async def test_a_running_event_has_no_after(self, test_db, client):
        at = _now() - 2 * DAY
        event = await _create(client, starts_at=at)
        async with test_db.tx() as conn:
            await conn.execute("UPDATE event_marks SET ongoing = 1 WHERE id = ?", (event,))
        await _noise(test_db, at - DAY, at + DAY, -110)
        noise = _result(await _compare(client, event, "own:noise_floor:"), "own:noise_floor:")
        assert noise["reason"] == "running" and noise["after"] is None
        assert noise["difference"] is None and noise["before"]["count"] == 24

    async def test_radio_event_reads_that_radio_only(self, test_db, client):
        at = _now() - 3 * DAY
        async with test_db.tx() as conn:
            for radio_id, key in ((1, "11" * 32), (2, "22" * 32)):
                await conn.execute(
                    "INSERT INTO radio_identities (id, public_key, name, first_connected, "
                    "last_connected, status) VALUES (?, ?, 'R', 1, 1, 'active')",
                    (radio_id, key),
                )
        await _noise(test_db, at - DAY, at, -110, radio=1)
        await _noise(test_db, at, at + DAY, -90, radio=2)
        install = await _create(client, starts_at=at)
        body = await _compare(client, install, "own:noise_floor:")
        assert body["radios_differ"] is True
        assert _result(body, "own:noise_floor:")["difference"] == 20
        mine = await _create(client, starts_at=at, subject_type="radio", subject_key="11" * 32)
        body = await _compare(client, mine, "own:noise_floor:")
        assert body["radios_differ"] is False
        assert _result(body, "own:noise_floor:")["difference"] is None
        unknown = await _create(client, starts_at=at, subject_type="radio", subject_key="33" * 32)
        assert (await _compare(client, unknown))["metrics"] == []


class TestNodeAndChannel:
    async def test_node_values_from_stored_telemetry_and_adverts(self, test_db, client):
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at, subject_type="contact", subject_key=NODE)
        rows = [
            (
                at - DAY + i * 3 * HOUR,
                {
                    "battery_volts": 4.0 if i < 8 else 3.8,
                    "noise_floor_dbm": 0,
                    "recv_errors": i * 3,
                    "uptime_seconds": 100 + i * 3 * HOUR,
                    "lpp_sensors": [{"channel": 2, "type_name": "temperature", "value": 20 + i}],
                },
            )
            for i in range(16)
        ]
        await _telemetry(test_db, "repeater_telemetry_history", rows)
        async with test_db.tx() as conn:
            await conn.executemany(
                "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, "
                "observed_at) VALUES ('self', ?, ?, ?, ?)",
                [(NODE, "traffic", 5.0, at - HOUR * i) for i in range(1, 6)]
                + [(NODE, "traffic", 9.0, at + HOUR * i) for i in range(5)]
                # A neighbour report is another measurement: not in it.
                + [(NODE, "repeater_query", -20.0, at + HOUR)],
            )
        ids = [
            "link:snr:",
            "repeater_telemetry:battery_volts:",
            "repeater_telemetry:recv_errors:",
            "repeater_telemetry:temperature:2",
        ]
        body = await _compare(client, event, *ids)
        offered = {m["id"]: m["kind"] for m in body["metrics"]}
        assert offered == {
            "link:snr:": "reading",
            "repeater_telemetry:battery_volts:": "reading",
            "repeater_telemetry:recv_errors:": "rate",
            "repeater_telemetry:temperature:2": "reading",
        }
        assert _result(body, "link:snr:")["difference"] == 4
        battery = _result(body, "repeater_telemetry:battery_volts:")
        assert battery["difference"] == pytest.approx(-0.2)
        assert (battery["before"]["count"], battery["after"]["count"]) == (8, 8)
        errors = _result(body, "repeater_telemetry:recv_errors:")
        # 3 errors per 3 hours; a pair across the two windows belongs to neither.
        assert (errors["before"]["count"], errors["before"]["median"]) == (7, 1.0)

    async def test_snmp_history_and_the_row_cap(self, test_db, client):
        await AppSettingsRepository.update(telemetry_max_rows_per_node=20)
        at = _now() - 2 * DAY
        event = await _create(client, starts_at=at, subject_type="contact", subject_key=NODE)
        await _telemetry(
            test_db,
            "snmp_history",
            [(at - DAY + i * HOUR, {"battery_mv": 4000, "mcu_temp_c": -127}) for i in range(48)],
        )
        await _telemetry(
            test_db,
            "contact_telemetry_history",
            [
                (at - 10 * HOUR + i * HOUR, {"lpp_sensors": [
                    {"channel": 1, "type_name": "voltage", "value": 4.1}
                ]})
                for i in range(20)
            ],
        )  # fmt: skip
        body = await _compare(client, event, "snmp:battery_mv:", "contact_telemetry:voltage:1")
        assert "snmp:mcu_temp_c:" not in {m["id"] for m in body["metrics"]}
        snmp = _result(body, "snmp:battery_mv:")
        assert snmp["cut"] == [] and snmp["before"]["count"] == 24
        capped = _result(body, "contact_telemetry:voltage:1")
        assert capped["cut"] == ["retention"]
        assert capped["before"]["count"] == capped["after"]["count"] == 10

    async def test_messages_of_a_channel(self, test_db, client):
        at = _now() - 3 * DAY
        event = await _create(client, starts_at=at, subject_type="channel", subject_key=CHANNEL)
        await _noise(test_db, at - DAY, at + DAY, -110)
        async with test_db.tx() as conn:
            rows = [(at - DAY + h * HOUR + 5, 0, f"a{h}") for h in range(24)]
            rows += [(at + h * HOUR + n, 0, f"b{h}-{n}") for h in range(24) for n in range(3)]
            rows += [(at + HOUR, 1, "mine")]
            await conn.executemany(
                "INSERT INTO messages (type, conversation_key, text, received_at, outgoing) "
                "VALUES ('CHAN', ?, ?, ?, ?)",
                [(CHANNEL, text, ts, out) for ts, out, text in rows],
            )
        body = await _compare(client, event, "channel:messages:")
        assert [m["id"] for m in body["metrics"]] == ["channel:messages:"]
        got = _result(body, "channel:messages:")
        assert (got["before"]["median"], got["after"]["median"], got["difference"]) == (1, 3, 2)


class TestApi:
    async def test_other_events_in_the_windows(self, test_db, client):
        at = _now() - 10 * DAY
        event = await _create(client, starts_at=at, title="Antenna")
        await _create(client, starts_at=at - 2 * HOUR, title="Before it", note="secret")
        await _create(client, starts_at=at - 30 * DAY, ends_at=at + HOUR, title="Long one")
        await _create(client, starts_at=at + 2 * DAY, title="Too late")
        body = await _compare(client, event)
        assert [e["title"] for e in body["other_events"]] == ["Long one", "Before it"]
        assert body["other_total"] == 2
        assert all(e["note"] is None for e in body["other_events"])
        assert body["results"] == []

    async def test_only_offered_metrics_are_compared(self, test_db, client):
        event = await _create(client, starts_at=_now() - 3 * DAY)
        body = await _compare(client, event, "own:packets:", "snmp:battery_mv:", "nonsense")
        assert body["metrics"] == [] and body["results"] == []

    async def test_bad_window_and_unknown_event(self, test_db, client):
        event = await _create(client, starts_at=_now())
        assert (await client.get(f"{URL}/{event}/impact", params={"days": 2})).status_code == 422
        assert (await client.get(f"{URL}/999999/impact")).status_code == 404
