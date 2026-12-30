"""Automatic event sources (plan 49 phase 3): off until switched on, one event per
wave or change, and every event stays the user's to change."""

import contextlib
import importlib
import sqlite3
import time
from types import SimpleNamespace

import aiosqlite
import pytest

from app.database import SCHEMA_TABLES
from app.database import db as database
from app.event_sources import sources, waves
from app.migrations import latest_version, run_migrations, set_version
from app.repository.device_config_history import DeviceConfigHistoryRepository
from app.repository.event_marks import EventMarkRepository
from app.repository.event_sources import EventSourceRepository
from app.routers import event_marks as event_marks_router
from app.services import event_collector as event_collector_module
from app.services.event_collector import event_collector

URL = "/api/event-marks"
SOURCES = f"{URL}/sources"
HOUR = 3600
DAY = 24 * HOUR
NODE = "ab" * 32
OWN = "cd" * 32

NOW = int(time.time()) // HOUR * HOUR + 1800


@pytest.fixture
def radio(test_db, monkeypatch):
    """A connected own radio whose settings the test changes."""
    state = SimpleNamespace(
        meshcore=SimpleNamespace(
            self_info={
                "public_key": OWN,
                "name": "Own",
                "radio_freq": 869.618,
                "radio_bw": 62.5,
                "radio_sf": 8,
                "radio_cr": 8,
            }
        ),
        firmware_version="v1.18.0",
        is_connected=True,
    )
    monkeypatch.setattr(sources, "radio_manager", state)
    return state


async def _events(source: str | None = None) -> list:
    page = await EventMarkRepository.list(limit=1000, oldest_first=True)
    return [e for e in page.items if source is None or e.source == f"auto:{source}"]


async def _enable(source: str, *, now: int = NOW, **options):
    await event_collector.configure(source, enabled=True, now=now, **options)


async def _sql(db, query: str, rows: list[tuple]) -> None:
    async with db.tx() as conn:
        await conn.executemany(query, rows)


async def _packets(db, hour: int, count: int, payload="TEXT_MESSAGE", route="Flood") -> None:
    await _sql(
        db,
        "INSERT INTO packet_type_minutes (minute_ts, payload_type, route_type, hash_size, count) "
        "VALUES (?, ?, ?, 1, ?) ON CONFLICT (minute_ts, payload_type, route_type, hash_size) "
        "DO UPDATE SET count = count + excluded.count",
        [(hour, payload, route, count)],
    )


async def _quiet_history(db, hours: int = 48) -> None:
    for back in range(hours, 0, -1):
        await _packets(db, _hour(back), 20)


def _hour(back: int) -> int:
    return NOW // HOUR * HOUR - back * HOUR


async def _chat(db, hour: int, names: list[str], block: str) -> None:
    await _sql(
        db,
        "INSERT INTO messages (type, conversation_key, text, sender_timestamp, received_at, "
        "sender_name, spam_outcome, spam_block) VALUES ('CHAN', 'K', ?, ?, ?, ?, 'stopped', ?)",
        [(f"{block} {hour} {i}", hour + i, hour + i, name, block) for i, name in enumerate(names)],
    )


class TestSwitches:
    async def test_every_source_is_off_on_a_fresh_install(self, test_db, client, radio):
        listed = (await client.get(SOURCES)).json()
        assert {row["id"] for row in listed} == set(sources.SOURCES)
        assert not any(row["enabled"] for row in listed)
        assert all(row["events"] == 0 and row["last_error"] is None for row in listed)

    async def test_nothing_is_collected_while_every_source_is_off(self, test_db, radio, node):
        await DeviceConfigHistoryRepository.record(
            NODE, "owner_info", NOW - 100, {"firmware_version": "v1.0"}
        )
        await _quiet_history(test_db)
        await _packets(test_db, _hour(1), 5000)
        await event_collector.run_once(now=NOW)
        assert await _events() == []

    async def test_turning_off_adds_nothing_more_and_removes_nothing(self, test_db, radio):
        await _enable("radio_settings", lang="en")
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        await event_collector.configure("radio_settings", enabled=False, now=NOW + 120)
        radio.meshcore.self_info["radio_sf"] = 9
        await event_collector.run_once(now=NOW + 7200)
        assert [e.title for e in await _events()] == ["Radio settings: SF 8 to SF 7"]

    async def test_a_change_made_while_off_is_not_reported_later(self, test_db, radio):
        await _enable("radio_settings", lang="en")
        await event_collector.configure("radio_settings", enabled=False, now=NOW + 1)
        radio.meshcore.self_info["radio_sf"] = 7
        await _enable("radio_settings", now=NOW + 2)
        await event_collector.run_once(now=NOW + 60)
        assert await _events() == []

    async def test_unknown_source_is_refused(self, test_db, client):
        response = await client.put(f"{SOURCES}/nope", json={"enabled": True})
        assert response.status_code == 422

    async def test_api_turns_a_source_on_in_the_users_language(self, test_db, client, radio):
        response = await client.put(
            f"{SOURCES}/radio_settings", json={"enabled": True, "lang": "nl"}
        )
        assert response.status_code == 200
        assert response.json()["enabled"] is True
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=int(time.time()) + 60)
        assert [e.title for e in await _events()] == ["Radio-instellingen: SF 8 naar SF 7"]


@pytest.fixture
async def node(test_db):
    """A contact, as the device history needs one."""
    await _sql(test_db, "INSERT INTO contacts (public_key) VALUES (?)", [(NODE,)])


class TestChanges:
    async def test_radio_change_is_about_the_own_radio(self, test_db, radio):
        await _enable("radio_settings", lang="en")
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        (event,) = await _events()
        assert (event.subject_type, event.subject_key, event.starts_at) == ("radio", OWN, NOW + 60)

    async def test_changes_close_together_are_one_event(self, test_db, radio):
        await _enable("radio_settings", lang="en")
        for step, sf in enumerate((7, 9), start=1):
            radio.meshcore.self_info["radio_sf"] = sf
            await event_collector.run_once(now=NOW + step * 60)
        (event,) = await _events()
        assert event.title == "Radio settings: SF 8 to SF 9"
        assert (event.starts_at, event.ends_at) == (NOW + 60, NOW + 120)

    async def test_at_most_a_capped_number_of_events_a_day(self, test_db, radio):
        day = NOW // DAY * DAY
        await _enable("radio_settings", now=day, lang="en")
        for step in range(30):
            radio.meshcore.self_info["radio_sf"] = 7 + step % 2
            radio.meshcore.self_info["radio_bw"] = 62.5 + step
            await event_collector.run_once(now=day + 60 + step * 1800)
        assert len(await _events()) == event_collector.DAY_CAP

    async def test_node_firmware_from_the_history_the_app_keeps(self, test_db, radio, node):
        for at, version in ((NOW - 3 * DAY, "v1.18.0"), (NOW - 2 * DAY, "v1.19.1")):
            await DeviceConfigHistoryRepository.record(
                NODE, "owner_info", at, {"firmware_version": version}
            )
        await _enable("firmware", lang="en", look_back=True)
        (event,) = await _events()
        assert event.title == "Firmware v1.18.0 to v1.19.1"
        assert (event.subject_type, event.subject_key, event.starts_at) == (
            "contact",
            NODE,
            NOW - 2 * DAY,
        )

    async def test_from_now_on_leaves_the_history_alone(self, test_db, radio, node):
        for at, version in ((NOW - 3 * DAY, "v1.18.0"), (NOW - 2 * DAY, "v1.19.1")):
            await DeviceConfigHistoryRepository.record(
                NODE, "owner_info", at, {"firmware_version": version}
            )
        await _enable("firmware", lang="en")
        assert await _events() == []

    async def test_preview_promises_no_more_than_the_daily_cap(self, test_db, radio, node):
        day = NOW // DAY * DAY - DAY
        for step in range(30):
            await DeviceConfigHistoryRepository.record(
                NODE, "owner_info", day + step, {"firmware_version": f"v{step}"}
            )
        found = await event_collector.preview("firmware", look_back=True)
        assert len(found) == event_collector.DAY_CAP

    async def test_own_radio_firmware(self, test_db, radio):
        await _enable("own_firmware", lang="en")
        radio.firmware_version = "v1.19.1"
        await event_collector.run_once(now=NOW + 60)
        (event,) = await _events("own_firmware")
        assert (event.title, event.subject_type) == ("Firmware v1.18.0 to v1.19.1", "radio")

    async def test_another_commit_of_the_same_version_is_a_new_firmware(self, test_db, radio):
        radio.firmware_version = "v1.19.0-a292187"
        await _enable("own_firmware", lang="en")
        radio.firmware_version = "v1.19.0-b3c4d5e"
        await event_collector.run_once(now=NOW + 60)
        assert [e.title for e in await _events()] == ["Firmware v1.19.0-a292187 to v1.19.0-b3c4d5e"]

    @pytest.mark.parametrize(
        ("source", "subject"), [("own_firmware", "radio"), ("firmware", "contact")]
    )
    async def test_own_radio_and_repeaters_have_their_own_switch(
        self, test_db, radio, node, source, subject
    ):
        await DeviceConfigHistoryRepository.record(
            NODE, "owner_info", NOW - 100, {"firmware_version": "v1.0"}
        )
        await _enable(source, lang="en")
        radio.firmware_version = "v1.19.1"
        await DeviceConfigHistoryRepository.record(
            NODE, "owner_info", NOW + 30, {"firmware_version": "v2.0"}
        )
        await event_collector.run_once(now=NOW + 60)
        assert [e.subject_type for e in await _events()] == [subject]

    async def test_app_update(self, test_db, radio, monkeypatch):
        build = SimpleNamespace(version="1.0", commit_hash="aaaaaaa1")
        monkeypatch.setattr(sources, "get_app_build_info", lambda: build)
        await _enable("app_update", lang="en")
        build.commit_hash = "bbbbbbb2"
        await event_collector.run_once(now=NOW + 60)
        (event,) = await _events()
        assert event.title == "RTFM-EV updated to 1.0 (bbbbbbb)"

    async def test_a_new_radio(self, test_db, radio):
        await _sql(
            test_db,
            "INSERT INTO radio_identities (public_key, name, first_connected, last_connected) "
            "VALUES (?, 'Heltec', ?, ?)",
            [(OWN, NOW - DAY, NOW)],
        )
        await _enable("radio_identity", lang="en", look_back=True)
        (event,) = await _events()
        assert (event.title, event.subject_key, event.starts_at) == (
            "Radio added: Heltec",
            OWN,
            NOW - DAY,
        )

    async def test_spam_guard_lockdown_is_one_period(self, test_db, radio, monkeypatch):
        detector = SimpleNamespace(lockdowns=[], blocks={})
        monkeypatch.setattr(sources, "spam_guard", SimpleNamespace(detector=detector))
        await _enable("spam_lockdown", lang="en")
        detector.lockdowns.append([NOW + 60, NOW + 960])
        await event_collector.run_once(now=NOW + 120)
        detector.lockdowns.append([NOW + 1000, NOW + 1900])
        await event_collector.run_once(now=NOW + 2000)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (NOW + 60, NOW + 1900)

    async def test_host_repeater_armed_period(self, test_db, radio, monkeypatch):
        repeater = SimpleNamespace(armed=False, armed_since=None)
        monkeypatch.setattr(sources, "host_repeater_tx", repeater)
        await _enable("host_repeater", lang="en")
        repeater.armed, repeater.armed_since = True, float(NOW + 30)
        await event_collector.run_once(now=NOW + 60)
        await event_collector.run_once(now=NOW + 600)
        repeater.armed, repeater.armed_since = False, None
        await event_collector.run_once(now=NOW + 900)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (NOW + 30, NOW + 600)


class TestWaves:
    async def test_level_is_a_multiple_of_the_median_with_a_minimum(self):
        assert waves.level([10, 20, 30], multiple=10, minimum=50) == 200
        assert waves.level([0, 0, 0], multiple=10, minimum=50) == 50

    async def test_hours_over_the_level_merge_into_periods(self):
        series = {_hour(6): 100, _hour(5): 100, _hour(3): 120, _hour(0): 90}
        found = waves.periods(series, level=50, now=NOW)
        assert [(w.start, w.end, w.peak) for w in found] == [
            (_hour(6), _hour(2), 120),
            (_hour(0), NOW, 90),
        ]

    async def test_one_event_per_wave_and_it_grows(self, test_db, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(3), lang="en")
        await _packets(test_db, _hour(2), 900)
        await event_collector.run_once(now=_hour(1) + 60)
        await _packets(test_db, _hour(1), 1200)
        await event_collector.run_once(now=NOW)
        (event,) = await _events()
        assert event.title == "Packet spike seen"
        assert (event.starts_at, event.ends_at) == (_hour(2), _hour(0))
        assert event.kind == "packet_flood"
        assert "1220" in event.note

    async def test_a_deleted_wave_does_not_come_back(self, test_db, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(3), lang="en")
        await _packets(test_db, _hour(2), 900)
        await event_collector.run_once(now=_hour(1) + 60)
        (event,) = await _events()
        await EventMarkRepository.delete(event.id)
        await _packets(test_db, _hour(1), 900)
        await event_collector.run_once(now=NOW)
        assert await _events() == []

    async def test_an_edited_wave_keeps_the_users_values(self, test_db, client, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(3), lang="en")
        await _packets(test_db, _hour(2), 900)
        await event_collector.run_once(now=_hour(1) + 60)
        (event,) = await _events()
        await client.patch(f"{URL}/{event.id}", json={"title": "My title", "starts_at": _hour(9)})
        await _packets(test_db, _hour(1), 900)
        await event_collector.run_once(now=NOW)
        (after,) = await _events()
        assert (after.title, after.starts_at, after.edited) == ("My title", _hour(9), True)

    async def test_preview_counts_without_storing(self, test_db, client, radio):
        await _quiet_history(test_db)
        await _packets(test_db, _hour(5), 900)
        response = await client.post(f"{SOURCES}/spam_packet_flood/preview", json={})
        assert response.json()["count"] == 1
        assert await _events() == []
        higher = await client.post(
            f"{SOURCES}/spam_packet_flood/preview", json={"minimum": 100_000}
        )
        assert higher.json()["count"] == 0

    async def test_direct_flood_needs_many_destinations(self, test_db, radio):
        for hour, destinations in ((_hour(6), 3), (_hour(2), 200)):
            await _packets(test_db, hour, 400)
            await _sql(
                test_db,
                "INSERT INTO raw_packets (timestamp, data, payload_type, route_type) "
                "VALUES (?, ?, 'TEXT_MESSAGE', 'Flood')",
                [
                    (hour + i, bytes([0x09, 0x00, i % destinations, 1, i // 256, i % 256]))
                    for i in range(400)
                ],
            )
        await _enable("spam_direct_flood", lang="en", look_back=True)
        (event,) = await _events()
        assert event.starts_at == _hour(2)

    async def test_new_node_burst(self, test_db, radio):
        await _sql(
            test_db,
            "INSERT INTO contacts (public_key, first_seen) VALUES (?, ?)",
            [(f"{i:064x}", _hour(2) + i) for i in range(60)]
            + [(f"{1000 + back:064x}", _hour(back)) for back in range(3, 40)],
        )
        await _enable("spam_new_nodes", lang="en", look_back=True)
        (event,) = await _events()
        assert event.starts_at == _hour(2)

    async def test_copies_chatter_and_forged_paths_come_from_spam_guard(self, test_db, radio):
        await _chat(test_db, _hour(48), ["old"], "dedupe")
        await _chat(test_db, _hour(6), ["a"] * 40, "dedupe")
        await _chat(test_db, _hour(4), [f"n{i}" for i in range(15)], "campaign")
        await _chat(test_db, _hour(2), ["f"] * 25, "rotation")
        for source in ("spam_copies", "spam_chatter", "spam_forged_path"):
            await _enable(source, lang="en", look_back=True)
        assert [e.starts_at for e in await _events("spam_copies")] == [_hour(6)]
        assert [e.starts_at for e in await _events("spam_chatter")] == [_hour(4)]
        assert [e.starts_at for e in await _events("spam_forged_path")] == [_hour(2)]


class TestFailures:
    async def test_a_failing_source_is_shown_and_the_others_run(self, test_db, radio, monkeypatch):
        await _enable("app_update", lang="en")
        await _enable("radio_settings", lang="en")

        async def broken(_context):
            raise RuntimeError("table is gone")

        monkeypatch.setitem(
            sources.SOURCES,
            "app_update",
            sources.SOURCES["app_update"]._replace(collect=broken),
        )
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        stored = await EventSourceRepository.get("app_update")
        assert stored.last_error == "RuntimeError: table is gone"
        assert len(await _events()) == 1


class _CutOff(Exception):
    pass


class _Cutting:
    """A connection that stops after ``steps`` statements or commits."""

    def __init__(self, conn, steps: int) -> None:
        self._conn, self._steps = conn, steps

    def _step(self) -> None:
        if self._steps == 0:
            raise _CutOff
        self._steps -= 1

    def execute(self, *args):
        self._step()
        return self._conn.execute(*args)

    async def commit(self) -> None:
        self._step()
        await self._conn.commit()


class TestMigration:
    @pytest.mark.parametrize("half_done", [False, True])
    async def test_upgrade_and_a_run_that_stopped_halfway(self, tmp_path, half_done):
        async with aiosqlite.connect(tmp_path / "old.db") as conn:
            conn.row_factory = aiosqlite.Row
            await conn.executescript(SCHEMA_TABLES)
            await run_migrations(conn)
            if not half_done:
                await conn.execute("DROP TABLE event_sources")
            else:
                await conn.execute("INSERT INTO event_sources (id, enabled) VALUES ('kept', 1)")
            await set_version(conn, 208)
            await conn.commit()

            await run_migrations(conn)
            cursor = await conn.execute("SELECT id FROM event_sources")
            assert [row["id"] for row in await cursor.fetchall()] == (["kept"] if half_done else [])
        assert latest_version() >= 209

    @pytest.mark.parametrize("stop", range(7))
    async def test_a_run_cut_off_at_any_step_finishes_the_next_time(self, tmp_path, stop):
        migration = importlib.import_module("app.migrations._209_create_event_sources")
        path = tmp_path / "old.db"
        async with aiosqlite.connect(path) as conn:
            conn.row_factory = aiosqlite.Row
            await conn.executescript(SCHEMA_TABLES)
            await run_migrations(conn)
            await conn.execute("DROP TABLE event_sources")
            await conn.execute("DROP INDEX idx_event_marks_ongoing")
            for column in ("ongoing", "user_start", "user_end"):
                await conn.execute(f"ALTER TABLE event_marks DROP COLUMN {column}")
            await set_version(conn, 208)
            await conn.commit()
            with pytest.raises(_CutOff):
                await migration.migrate(_Cutting(conn, stop))
        async with aiosqlite.connect(path) as conn:
            conn.row_factory = aiosqlite.Row
            await run_migrations(conn)
            cursor = await conn.execute("PRAGMA table_info(event_marks)")
            columns = {row["name"] for row in await cursor.fetchall()}
            assert {"ongoing", "user_start", "user_end"} <= columns
            cursor = await conn.execute(
                "SELECT COUNT(*) FROM sqlite_master "
                "WHERE name IN ('event_sources', 'idx_event_marks_ongoing')"
            )
            assert (await cursor.fetchone())[0] == 2


@pytest.fixture
def broadcasts(monkeypatch):
    seen: list = []
    monkeypatch.setattr(event_collector_module, "broadcast_event", lambda *a: seen.append(a))
    return seen


@pytest.fixture(autouse=True)
def _forget_hours():
    """The collector remembers hours for the process; each test has its own data."""
    event_collector._hours.clear()


def _count_writes(monkeypatch) -> list:
    writes: list = []
    original = type(database).tx

    def counting(self):
        writes.append(1)
        return original(self)

    monkeypatch.setattr(type(database), "tx", counting)
    return writes


def _repeater(monkeypatch, armed_since: float | None = None):
    state = SimpleNamespace(armed=armed_since is not None, armed_since=armed_since)
    monkeypatch.setattr(sources, "host_repeater_tx", state)
    return state


def _lockdowns(monkeypatch):
    detector = SimpleNamespace(lockdowns=[], blocks={})
    monkeypatch.setattr(sources, "spam_guard", SimpleNamespace(detector=detector))
    return detector


class TestFirmwareFormats:
    async def test_a_build_date_is_not_a_new_firmware(self, test_db, radio, node):
        for step in range(3):
            await DeviceConfigHistoryRepository.record(
                NODE,
                "owner_info",
                NOW - 900 + step * 100,
                {"firmware_version": "v1.15.0", "x": step},
            )
            await DeviceConfigHistoryRepository.record(
                NODE,
                "radio_settings",
                NOW - 850 + step * 100,
                {"firmware_version": "v1.15.0 (Build: 19 Apr 2026)", "x": step},
            )
        await _enable("firmware", lang="en", look_back=True)
        assert await _events() == []
        await DeviceConfigHistoryRepository.record(
            NODE, "radio_settings", NOW + 60, {"firmware_version": "v1.16.0 (Build: 1 May 2026)"}
        )
        await event_collector.run_once(now=NOW + 120)
        assert [e.title for e in await _events()] == ["Firmware v1.15.0 to v1.16.0"]


class TestOpenPeriods:
    async def test_an_armed_repeater_is_written_when_it_starts_and_ends(
        self, test_db, radio, monkeypatch, broadcasts
    ):
        repeater = _repeater(monkeypatch)
        await _enable("host_repeater", lang="en")
        repeater.armed, repeater.armed_since = True, float(NOW)
        for minute in range(1, 61):
            await event_collector.run_once(now=NOW + minute * 60)
        (event,) = await _events()
        assert (event.ends_at, len(broadcasts)) == (None, 1)
        repeater.armed, repeater.armed_since = False, None
        for minute in range(61, 65):
            await event_collector.run_once(now=NOW + minute * 60)
        (event,) = await _events()
        assert (event.ends_at, len(broadcasts)) == (NOW + 3600, 2)

    async def test_switching_off_ends_the_open_period(self, test_db, radio, monkeypatch):
        repeater = _repeater(monkeypatch)
        await _enable("host_repeater", lang="en")
        repeater.armed, repeater.armed_since = True, float(NOW)
        await event_collector.run_once(now=NOW + 600)
        await event_collector.configure("host_repeater", enabled=False, now=NOW + 700)
        (event,) = await _events()
        assert event.ends_at == NOW + 600

    async def test_a_running_lockdown_is_open_ended(self, test_db, radio, monkeypatch, broadcasts):
        detector = _lockdowns(monkeypatch)
        await _enable("spam_lockdown", lang="en")
        detector.lockdowns.append([NOW + 60, NOW + 960])
        for now in (NOW + 120, NOW + 180, NOW + 240):
            await event_collector.run_once(now=now)
        (event,) = await _events()
        assert (event.ends_at, len(broadcasts)) == (None, 1)
        for now in (NOW + 1000, NOW + 1060):
            await event_collector.run_once(now=now)
        (event,) = await _events()
        assert (event.ends_at, len(broadcasts)) == (NOW + 960, 2)

    async def test_a_cancelled_manual_lockdown_ends_when_last_seen(
        self, test_db, radio, monkeypatch
    ):
        detector = _lockdowns(monkeypatch)
        await _enable("spam_lockdown", lang="en")
        detector.blocks["lockdown"] = SimpleNamespace(
            source="lockdown", created=NOW + 60, expires=NOW + 9000
        )
        await event_collector.run_once(now=NOW + 120)
        await event_collector.run_once(now=NOW + 300)
        detector.blocks.clear()
        await event_collector.run_once(now=NOW + 600)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (NOW + 60, NOW + 300)

    async def test_a_period_with_no_length_has_no_end(self, test_db, client, radio, monkeypatch):
        repeater = _repeater(monkeypatch, float(NOW - 5000))
        await _enable("host_repeater", lang="en")
        repeater.armed, repeater.armed_since = False, None
        await event_collector.run_once(now=NOW + 60)
        (event,) = await _events()
        assert event.ends_at is None
        response = await client.patch(f"{URL}/{event.id}", json={"hidden": True})
        assert response.status_code == 200


class TestWavePeaks:
    async def test_the_highest_peak_survives_old_data_being_removed(self, test_db, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(10), lang="en")
        for back, count in ((9, 5000), (8, 400), (7, 310)):
            await _packets(test_db, _hour(back), count)
        await event_collector.run_once(now=NOW)
        await _sql(test_db, "DELETE FROM packet_type_minutes WHERE minute_ts < ?", [(_hour(7),)])
        await event_collector.run_once(now=NOW + 700)
        (event,) = await _events()
        assert "Peak 5020 " in event.note
        assert event.starts_at == _hour(9)

    async def test_waves_two_quiet_hours_apart_are_two_and_stay_put(
        self, test_db, radio, broadcasts
    ):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(12), lang="en")
        await _packets(test_db, _hour(8), 5000)
        await _packets(test_db, _hour(5), 900)
        await event_collector.run_once(now=NOW)
        before = [(e.note, e.starts_at, e.ends_at) for e in await _events()]
        assert len(before) == 2
        broadcasts.clear()
        for step in range(1, 7):
            await event_collector.run_once(now=NOW + step * 600)
        assert [(e.note, e.starts_at, e.ends_at) for e in await _events()] == before
        assert broadcasts == []

    async def test_a_wave_split_by_a_higher_level_stays_one_event(self, test_db, radio, broadcasts):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(9), lang="en")
        for back, count in ((8, 5000), (7, 500), (6, 500), (5, 500), (4, 900)):
            await _packets(test_db, _hour(back), count)
        await event_collector.run_once(now=NOW)
        ((note, start, end),) = [(e.note, e.starts_at, e.ends_at) for e in await _events()]
        await event_collector.configure("spam_packet_flood", minimum=600, now=NOW + 1)
        broadcasts.clear()
        for step in range(1, 5):
            await event_collector.run_once(now=NOW + step * 600)
        assert [(e.note, e.starts_at, e.ends_at) for e in await _events()] == [(note, start, end)]
        assert broadcasts == []

    async def test_a_wave_in_the_running_hour_has_no_end_yet(self, test_db, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(1), lang="en")
        await _packets(test_db, _hour(0), 900)
        await event_collector.run_once(now=NOW)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (_hour(0), None)
        await event_collector.run_once(now=_hour(0) + HOUR + 60)
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (_hour(0), _hour(0) + HOUR)


class TestOldWaves:
    async def test_a_deleted_wave_stays_deleted_after_months(self, test_db, radio):
        await _chat(test_db, _hour(60), ["old"], "dedupe")
        await _enable("spam_copies", now=_hour(6), lang="en")
        await _chat(test_db, _hour(5), ["a"] * 40, "dedupe")
        await _chat(test_db, _hour(4), ["b"] * 80, "dedupe")
        await event_collector.run_once(now=NOW)
        (event,) = await _events()
        await EventMarkRepository.delete(event.id)
        await event_collector.configure("spam_copies", minimum=50, now=NOW + 1)
        for days in (50, 99, 101, 102):
            await event_collector.run_once(now=NOW + days * DAY)
        assert await _events() == []

    async def test_a_running_source_reads_the_last_14_days(self, test_db, radio, monkeypatch):
        scanned: list = []

        async def collect(context):
            scanned.append((context.now - context.scan_from) // DAY)
            return []

        monkeypatch.setitem(
            sources.SOURCES, "spam_copies", sources.SOURCES["spam_copies"]._replace(collect=collect)
        )
        await _enable("spam_copies", lang="en")
        for days in (1, 30, 200):
            await event_collector.run_once(now=NOW + days * DAY)
        assert scanned == [14, 14, 14, 14]


class TestCost:
    async def test_a_run_with_nothing_new_writes_only_its_own_row(
        self, test_db, radio, node, monkeypatch
    ):
        await _enable("firmware", now=NOW - 50 * DAY, lang="en")
        for i in range(150):
            await DeviceConfigHistoryRepository.record(
                NODE, "owner_info", NOW - 49 * DAY + i * 20000, {"firmware_version": f"v{i}"}
            )
        await event_collector.run_once(now=NOW)
        writes = _count_writes(monkeypatch)
        await event_collector.run_once(now=NOW + 60)
        assert len(writes) == 1

    async def test_each_past_hour_is_read_for_destinations_once(
        self, test_db, client, radio, monkeypatch
    ):
        await _quiet_history(test_db)
        for back in (6, 3):
            await _packets(test_db, _hour(back), 400)
            await _sql(
                test_db,
                "INSERT INTO raw_packets (timestamp, data, payload_type, route_type) "
                "VALUES (?, ?, 'TEXT_MESSAGE', 'Flood')",
                [(_hour(back) + i, bytes([0x09, 0x00, i % 3, 1, 0, i % 256])) for i in range(50)],
            )
        read: list = []
        original = sources._many_destinations

        async def counted(hour):
            read.append(hour)
            return await original(hour)

        monkeypatch.setattr(sources, "_many_destinations", counted)
        for minimum in (200, 250, 300):
            await client.post(f"{SOURCES}/spam_direct_flood/preview", json={"minimum": minimum})
        await _enable("spam_direct_flood", lang="en", look_back=True)
        await event_collector.run_once(now=NOW + 700)
        assert sorted(read) == [_hour(6), _hour(3)]


class TestPreviewAndCaps:
    async def test_the_preview_counts_what_would_be_added(self, test_db, radio):
        await _quiet_history(test_db, 72)
        await _packets(test_db, _hour(8), 900)
        await _enable("spam_packet_flood", lang="en", look_back=True)
        (event,) = await _events()
        await EventMarkRepository.delete(event.id)
        await event_collector.configure("spam_packet_flood", enabled=False)
        await _packets(test_db, _hour(9), 900)
        found = await event_collector.preview("spam_packet_flood", look_back=True)
        await _enable("spam_packet_flood", look_back=True)
        assert len(found) == len(await _events())

    async def test_all_sources_together_have_a_daily_cap(self, test_db, radio, monkeypatch):
        monkeypatch.setattr(event_collector_module, "TOTAL_DAY_CAP", 1)
        await _quiet_history(test_db)
        await _chat(test_db, _hour(60), ["old"], "dedupe")
        await _enable("spam_packet_flood", now=_hour(6), lang="en")
        await _enable("spam_copies", now=_hour(6), lang="en")
        await _packets(test_db, _hour(5), 900)
        await _chat(test_db, _hour(5), ["a"] * 40, "dedupe")
        await event_collector.run_once(now=NOW)
        assert len(await _events()) == 1

    async def test_close_frequencies_read_differently(self, test_db, radio):
        radio.meshcore.self_info["radio_freq"] = 869.4621
        await _enable("radio_settings", lang="en")
        radio.meshcore.self_info["radio_freq"] = 869.4624
        await event_collector.run_once(now=NOW + 60)
        assert [e.title for e in await _events()] == [
            "Radio settings: 869.4621 MHz to 869.4624 MHz"
        ]


async def _listed(client, source: str) -> dict:
    return next(row for row in (await client.get(SOURCES)).json() if row["id"] == source)


class TestCapNotice:
    async def test_the_overall_cap_leaves_the_radios_own_changes_alone(
        self, test_db, client, radio, monkeypatch
    ):
        monkeypatch.setattr(event_collector_module, "TOTAL_DAY_CAP", 0)
        await _enable("radio_settings", lang="en")
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        assert len(await _events()) == 1
        assert (await _listed(client, "radio_settings"))["capped"] is False

    async def test_a_refused_change_shows_on_the_source_that_day(
        self, test_db, client, radio, monkeypatch
    ):
        # NOW is from when this file loaded, and a test run can pass midnight UTC.
        monkeypatch.setattr(event_marks_router, "time", SimpleNamespace(time=lambda: NOW))
        monkeypatch.setattr(event_collector_module, "DAY_CAP", 0)
        await _enable("radio_settings", lang="en")
        assert (await _listed(client, "radio_settings"))["capped"] is False
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        await event_collector.run_once(now=NOW + 120)
        assert (await _listed(client, "radio_settings"))["capped"] is True

    async def test_the_notice_of_an_earlier_day_is_gone(self, test_db, client, radio, monkeypatch):
        monkeypatch.setattr(event_collector_module, "DAY_CAP", 0)
        await _enable("radio_settings", now=NOW - 3 * DAY, lang="en")
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW - 3 * DAY + 60)
        assert (await _listed(client, "radio_settings"))["capped"] is False

    async def test_a_refused_wave_is_not_reported_again_the_next_day(
        self, test_db, radio, monkeypatch
    ):
        monkeypatch.setattr(event_collector_module, "DAY_CAP", 0)
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(3), lang="en")
        await _packets(test_db, _hour(2), 900)
        await event_collector.run_once(now=NOW)
        await event_collector.run_once(now=NOW + DAY)
        stored = await EventSourceRepository.get("spam_packet_flood")
        assert stored.state["capped_at"] == NOW


async def _armed(monkeypatch):
    """A repeater that was armed at NOW and has its event."""
    repeater = _repeater(monkeypatch)
    await _enable("host_repeater", lang="en")
    repeater.armed, repeater.armed_since = True, float(NOW)
    await event_collector.run_once(now=NOW + 600)
    return repeater


async def _disarm(repeater, *, now: int = NOW + 1200) -> None:
    repeater.armed, repeater.armed_since = False, None
    await event_collector.run_once(now=now)


class TestEditedOpenPeriods:
    async def test_a_note_does_not_keep_the_period_open(self, test_db, client, radio, monkeypatch):
        repeater = await _armed(monkeypatch)
        (event,) = await _events()
        await client.patch(f"{URL}/{event.id}", json={"note": "Mine"})
        await _disarm(repeater)
        (event,) = await _events()
        assert (event.note, event.ends_at, event.ongoing) == ("Mine", NOW + 600, False)

    async def test_an_edited_lockdown_gets_its_end(self, test_db, client, radio, monkeypatch):
        detector = _lockdowns(monkeypatch)
        await _enable("spam_lockdown", lang="en")
        detector.lockdowns.append([NOW + 60, NOW + 960])
        await event_collector.run_once(now=NOW + 120)
        (event,) = await _events()
        await client.patch(f"{URL}/{event.id}", json={"title": "Mine"})
        await event_collector.run_once(now=NOW + 1000)
        (event,) = await _events()
        assert (event.title, event.ends_at, event.ongoing) == ("Mine", NOW + 960, False)

    async def test_switching_off_ends_an_edited_one(self, test_db, client, radio, monkeypatch):
        await _armed(monkeypatch)
        (event,) = await _events()
        await client.patch(f"{URL}/{event.id}", json={"note": "Mine"})
        await event_collector.configure("host_repeater", enabled=False, now=NOW + 700)
        (event,) = await _events()
        assert (event.ends_at, event.ongoing) == (NOW + 600, False)

    async def test_an_end_the_user_gave_stays(self, test_db, client, radio, monkeypatch):
        repeater = await _armed(monkeypatch)
        (event,) = await _events()
        response = await client.patch(f"{URL}/{event.id}", json={"ends_at": NOW + 100})
        assert response.json()["ongoing"] is False
        await _disarm(repeater)
        (event,) = await _events()
        assert event.ends_at == NOW + 100

    async def test_an_end_the_user_removed_stays_removed(self, test_db, client, radio, monkeypatch):
        repeater = await _armed(monkeypatch)
        await _disarm(repeater)
        (event,) = await _events()
        await client.patch(f"{URL}/{event.id}", json={"ends_at": None})
        await event_collector.run_once(now=NOW + 1300)
        (event,) = await _events()
        assert (event.ends_at, event.ongoing) == (None, False)


class TestOngoing:
    async def test_an_open_period_is_in_every_later_range(
        self, test_db, client, radio, monkeypatch
    ):
        repeater = await _armed(monkeypatch)
        later = {"start_ts": NOW + 3 * DAY, "end_ts": NOW + 4 * DAY}
        (item,) = (await client.get(URL, params=later)).json()["items"]
        assert (item["ongoing"], item["ends_at"]) == (True, None)
        assert (await client.get(URL, params={"start_ts": NOW + DAY})).json()["total"] == 1
        await _disarm(repeater)
        assert (await client.get(URL, params=later)).json()["total"] == 0

    async def test_a_moment_is_not_ongoing(self, test_db, radio):
        await _enable("radio_settings", lang="en")
        radio.meshcore.self_info["radio_sf"] = 7
        await event_collector.run_once(now=NOW + 60)
        (event,) = await _events()
        assert event.ongoing is False


async def _three_waves(db) -> None:
    await _quiet_history(db)
    for back, count in ((9, 900), (8, 500), (7, 500), (6, 900), (5, 500), (4, 500), (3, 900)):
        await _packets(db, _hour(back), count)
    await _enable("spam_packet_flood", now=_hour(10), lang="en", minimum=600)
    await event_collector.run_once(now=NOW)
    assert len(await _events()) == 3


async def _lower_the_level() -> None:
    await event_collector.configure("spam_packet_flood", minimum=300, now=NOW + 1)


class TestJoinedWaves:
    async def test_waves_joined_by_a_lower_level_become_one_event(self, test_db, radio):
        await _three_waves(test_db)
        await _lower_the_level()
        (event,) = await _events()
        assert (event.starts_at, event.ends_at) == (_hour(9), _hour(2))

    async def test_an_event_the_user_changed_stays(self, test_db, client, radio):
        await _three_waves(test_db)
        second = (await _events())[1]
        await client.patch(f"{URL}/{second.id}", json={"title": "Mine"})
        await _lower_the_level()
        assert [e.title for e in await _events()] == ["Packet spike seen", "Mine"]

    async def test_a_removed_first_wave_takes_nothing_with_it(self, test_db, radio):
        await _three_waves(test_db)
        await EventMarkRepository.delete((await _events())[0].id)
        await _lower_the_level()
        assert [e.starts_at for e in await _events()] == [_hour(6), _hour(3)]


class TestImportOfAnOpenPeriod:
    @pytest.mark.parametrize("fmt", ["json", "csv"])
    async def test_no_second_copy_once_it_has_closed(
        self, test_db, client, radio, monkeypatch, fmt
    ):
        repeater = await _armed(monkeypatch)
        exported = (await client.get(f"{URL}/export", params={"format": fmt})).text
        await _disarm(repeater)
        result = await client.post(f"{URL}/import", json={"format": fmt, "content": exported})
        assert (result.json()["added"], result.json()["skipped"]) == (0, 1)
        assert len(await _events()) == 1

    async def test_the_markdown_export_says_it_is_still_going_on(
        self, test_db, client, radio, monkeypatch
    ):
        await _armed(monkeypatch)
        exported = (await client.get(f"{URL}/export", params={"format": "md"})).text
        assert "still going on" in exported


class TestFirmwareHistory:
    async def test_only_nodes_with_a_new_read_are_read_again(
        self, test_db, radio, node, monkeypatch
    ):
        other = "ef" * 32
        await _sql(test_db, "INSERT INTO contacts (public_key) VALUES (?)", [(other,)])
        for key in (NODE, other):
            await DeviceConfigHistoryRepository.record(
                key, "owner_info", NOW - 100, {"firmware_version": "v1.0"}
            )
        await _enable("firmware", lang="en")
        read: list = []
        original = sources._rows

        async def counted(query, params=()):
            rows = await original(query, params)
            if "device_config_history" in query and "version" in query:
                read.extend(row["public_key"] for row in rows)
            return rows

        monkeypatch.setattr(sources, "_rows", counted)
        await event_collector.run_once(now=NOW + 60)
        assert read == []
        await DeviceConfigHistoryRepository.record(
            NODE, "owner_info", NOW + 90, {"firmware_version": "v2.0"}
        )
        await event_collector.run_once(now=NOW + 120)
        assert set(read) == {NODE}
        assert [e.title for e in await _events()] == ["Firmware v1.0 to v2.0"]


class TestStoppedRun:
    async def test_no_event_is_left_open_when_the_run_is_cut_off(self, test_db, radio, monkeypatch):
        repeater = _repeater(monkeypatch)
        await _enable("host_repeater", lang="en")
        repeater.armed, repeater.armed_since = True, float(NOW)
        # The source's own row cannot be written, as when the app stops right there.
        await _sql(
            test_db,
            "CREATE TRIGGER stop BEFORE INSERT ON event_sources "
            "BEGIN SELECT RAISE(ABORT, 'stopped'); END",
            [()],
        )
        with contextlib.suppress(sqlite3.Error):
            await event_collector.run_once(now=NOW + 600)
        await _sql(test_db, "DROP TRIGGER stop", [()])
        repeater.armed, repeater.armed_since = False, None
        await event_collector.run_once(now=NOW + 1200)
        await event_collector.configure("host_repeater", enabled=False, now=NOW + 1300)
        assert [e for e in await _events() if e.ongoing] == []


class TestHiddenKeptWave:
    async def test_a_hidden_first_wave_takes_no_visible_one_with_it(self, test_db, client, radio):
        await _three_waves(test_db)
        first = (await _events())[0]
        await client.patch(f"{URL}/{first.id}", json={"hidden": True})
        await _lower_the_level()
        assert [(e.hidden, e.ongoing) for e in await _events()] == [
            (True, False),
            (False, False),
            (False, False),
        ]

    async def test_a_visible_open_wave_left_behind_is_not_ongoing(self, test_db, client, radio):
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=_hour(4), lang="en", minimum=600)
        # Added after the switch: the run at that time must not see these hours.
        for back, count in ((3, 900), (2, 500), (1, 500), (0, 900)):
            await _packets(test_db, _hour(back), count)
        await event_collector.run_once(now=NOW)
        first, second = await _events()
        assert second.ongoing is True
        await client.patch(f"{URL}/{first.id}", json={"hidden": True})
        await _lower_the_level()
        assert [(e.id, e.ongoing) for e in await _events()][1:] == [(second.id, False)]


async def _busy_quiet_busy(db, client, patch: dict) -> object:
    """A wave the user changed while open, then a quiet hour, then more of it."""
    hour = _hour(0)
    await _quiet_history(db)
    await _enable("spam_packet_flood", now=NOW - 10, lang="en")
    await _packets(db, hour, 900)
    await event_collector.run_once(now=NOW + 700)
    (event,) = await _events()
    assert event.ongoing is True
    await client.patch(f"{URL}/{event.id}", json=patch)
    await event_collector.run_once(now=hour + HOUR + 700)
    await _packets(db, hour + 2 * HOUR, 900)
    await event_collector.run_once(now=hour + 2 * HOUR + 900)
    await event_collector.run_once(now=hour + 6 * HOUR)
    (event,) = await _events()
    return event


class TestOwnTimes:
    async def test_a_note_does_not_freeze_the_times(self, test_db, client, radio):
        event = await _busy_quiet_busy(test_db, client, {"note": "Mine"})
        assert (event.note, event.ends_at, event.ongoing) == ("Mine", _hour(0) + 3 * HOUR, False)

    async def test_the_start_the_user_gave_stays_and_the_end_follows(self, test_db, client, radio):
        event = await _busy_quiet_busy(test_db, client, {"starts_at": _hour(9)})
        assert (event.starts_at, event.ends_at) == (_hour(9), _hour(0) + 3 * HOUR)

    async def test_the_end_the_user_gave_stays_through_more_of_the_wave(
        self, test_db, client, radio
    ):
        event = await _busy_quiet_busy(test_db, client, {"ends_at": _hour(0) + 100})
        assert (event.ends_at, event.ongoing) == (_hour(0) + 100, False)


class TestCapNoticeAfterMidnight:
    async def test_a_wave_from_before_midnight_refused_after_it(self, test_db, radio, monkeypatch):
        monkeypatch.setattr(event_collector_module, "DAY_CAP", 0)
        midnight = NOW // DAY * DAY
        await _quiet_history(test_db)
        await _enable("spam_packet_flood", now=midnight - 2 * HOUR, lang="en")
        await _packets(test_db, midnight - HOUR, 900)
        await event_collector.run_once(now=midnight + 300)
        stored = await EventSourceRepository.get("spam_packet_flood")
        assert stored.state["capped_at"] == midnight + 300


async def _own_category(client, name: str = "Spam Guard lockdown") -> int:
    body = {"name": name, "colour": "sky", "shape": "circle"}
    response = await client.post(f"{URL}/categories", json=body)
    assert response.status_code == 200, response.text
    return response.json()["id"]


async def _choose(client, source: str, category_id: int | None, *, move: bool = True) -> dict:
    response = await client.put(
        f"{SOURCES}/{source}/category", json={"category_id": category_id, "move": move}
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _listed(client, source: str) -> dict:
    return next(s for s in (await client.get(SOURCES)).json() if s["id"] == source)


async def _category_of(client, key: str) -> int:
    categories = (await client.get(f"{URL}/categories")).json()
    return next(c["id"] for c in categories if c["builtin"] == key)


@pytest.fixture
def lockdowns(radio, monkeypatch):
    """Spam Guard's lockdown spans, which the test changes."""
    detector = SimpleNamespace(lockdowns=[[NOW - 7200, NOW - 6000]], blocks={})
    monkeypatch.setattr(sources, "spam_guard", SimpleNamespace(detector=detector))
    return detector


async def _lockdown_events(client, *, category_id: int | None = None, **options) -> int:
    """Switch the source on with two lockdowns in the log."""
    if category_id is not None:
        await _choose(client, "spam_lockdown", category_id)
    await _enable("spam_lockdown", look_back=True, **options)
    return len(await _events("spam_lockdown"))


class TestCategory:
    async def test_every_source_has_the_standard_category_it_writes(self):
        assert set(sources.STANDARD_CATEGORY) == set(sources.SOURCES)

    async def test_choice_made_while_off_is_used_and_kept(self, test_db, client, lockdowns):
        own = await _own_category(client)
        assert (await _choose(client, "spam_lockdown", own))["category_id"] == own
        assert await _lockdown_events(client) == 1
        assert [e.category_id for e in await _events("spam_lockdown")] == [own]

        await event_collector.configure("spam_lockdown", enabled=False, now=NOW)
        await _enable("spam_lockdown", now=NOW + 60)
        await client.delete(f"{SOURCES}/spam_lockdown/events")
        listed = await _listed(client, "spam_lockdown")
        assert (listed["category_id"], listed["standard_category"]) == (own, "spam")

    async def test_an_extra_setting_does_not_confuse_the_level(self, test_db, client, radio):
        own = await _own_category(client)
        listed = await _choose(client, "spam_new_nodes", own)
        assert listed["level"] == {"multiple": 5, "minimum": 30}
        await _enable("spam_new_nodes")
        assert (await _listed(client, "spam_new_nodes"))["last_error"] is None

    async def test_only_a_category_of_the_user_can_be_chosen(self, test_db, client):
        for category_id in (await _category_of(client, "note"), 999_999):
            response = await client.put(
                f"{SOURCES}/spam_lockdown/category", json={"category_id": category_id}
            )
            assert response.status_code == 422
        assert (await _listed(client, "spam_lockdown"))["category_id"] is None

    async def test_deleting_the_category_goes_back_to_the_standard_one(
        self, test_db, client, lockdowns
    ):
        own = await _own_category(client)
        await _lockdown_events(client, category_id=own)
        assert (await client.delete(f"{URL}/categories/{own}")).status_code == 200

        assert (await EventSourceRepository.get("spam_lockdown")).settings == {}
        listed = await _listed(client, "spam_lockdown")
        assert (listed["category_id"], listed["events_in_category"]) == (None, 0)
        note = await _category_of(client, "note")
        assert [e.category_id for e in await _events("spam_lockdown")] == [note]

        lockdowns.lockdowns.append([NOW + 100, NOW + 200])
        await event_collector.run_once(now=NOW + 600)
        spam = await _category_of(client, "spam")
        assert [e.category_id for e in await _events("spam_lockdown")] == [note, spam]

    async def test_a_run_that_read_the_old_choice_does_not_bring_it_back(
        self, test_db, client, lockdowns
    ):
        own = await _own_category(client)
        await _lockdown_events(client, category_id=own)
        held = await EventSourceRepository.get("spam_lockdown")
        await client.delete(f"{URL}/categories/{own}")
        await EventSourceRepository.save(held)
        assert (await EventSourceRepository.get("spam_lockdown")).settings == {}

    async def test_move_takes_what_is_still_in_the_previous_category(
        self, test_db, client, lockdowns
    ):
        lockdowns.lockdowns.append([NOW - 3000, NOW - 2000])
        await _lockdown_events(client)
        first, second = await _events("spam_lockdown")
        outage = await _category_of(client, "outage")
        await client.patch(f"{URL}/{second.id}", json={"category_id": outage})
        own = await _own_category(client)
        assert (await _listed(client, "spam_lockdown"))["events_in_category"] == 1

        listed = await _choose(client, "spam_lockdown", own)

        assert listed["events_in_category"] == 1
        moved, kept = await _events("spam_lockdown")
        assert (moved.id, moved.category_id, moved.edited) == (first.id, own, False)
        assert (kept.id, kept.category_id) == (second.id, outage)
        # And back to the standard one.
        await _choose(client, "spam_lockdown", None)
        spam = await _category_of(client, "spam")
        assert [e.category_id for e in await _events("spam_lockdown")] == [spam, outage]
        await event_collector.run_once(now=NOW + 600)
        assert len(await _events("spam_lockdown")) == 2

    async def test_without_the_tick_the_events_stay(self, test_db, client, lockdowns):
        await _lockdown_events(client)
        own = await _own_category(client)
        listed = await _choose(client, "spam_lockdown", own, move=False)
        assert listed["events_in_category"] == 0
        spam = await _category_of(client, "spam")
        assert [e.category_id for e in await _events("spam_lockdown")] == [spam]
        # A stored event is updated where it is, a new one goes to the choice.
        lockdowns.lockdowns.append([NOW + 100, NOW + 200])
        await event_collector.run_once(now=NOW + 600)
        assert [e.category_id for e in await _events("spam_lockdown")] == [spam, own]

    async def test_an_ongoing_period_still_closes_after_a_move(self, test_db, client, lockdowns):
        lockdowns.lockdowns = [[NOW - 600, NOW + 600]]
        await _lockdown_events(client)
        own = await _own_category(client)
        await _choose(client, "spam_lockdown", own)
        await event_collector.run_once(now=NOW + 1200)
        (event,) = await _events("spam_lockdown")
        assert (event.category_id, event.ongoing, event.ends_at) == (own, False, NOW + 600)

    async def test_two_sources_can_share_a_category(self, test_db, client, lockdowns, monkeypatch):
        repeater = SimpleNamespace(armed=True, armed_since=NOW - 300)
        monkeypatch.setattr(sources, "host_repeater_tx", repeater)
        own = await _own_category(client, "Mine")
        for source in ("spam_lockdown", "host_repeater"):
            await _choose(client, source, own)
        await _enable("host_repeater")
        await _lockdown_events(client)
        assert [e.category_id for e in await _events()] == [own, own]
        # Moving one source's events leaves the other's.
        await _choose(client, "host_repeater", None)
        radio_category = await _category_of(client, "radio")
        assert [e.category_id for e in await _events("spam_lockdown")] == [own]
        assert [e.category_id for e in await _events("host_repeater")] == [radio_category]
