"""Route watch: matcher, judgement, evaluator transitions, day strip, push, API."""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.models import RouteWatchInput, RouteWatchSettingsModel
from app.repository.contacts import ContactRepository
from app.repository.route_watch import RouteWatchRepository
from app.route_watch import (
    DAY,
    HOUR,
    RE_ALERT_COOLDOWN,
    Reception,
    RouteSpec,
    evaluate,
    hop_matches,
    judge,
    match_path,
    matched_per_day,
    normalize_node,
    split_hops,
    utc_day,
    worse_quality,
    worse_state,
)
from app.routers import route_watch as router
from app.services.route_watch import push_text, route_watch_service

NOW = 1_800_000_000  # 2027-01-15 08:00 UTC
A = "aa11" + "0" * 60
B = "bb22" + "1" * 60
C = "cc33" + "2" * 60


def _push_mock():
    return patch("app.push.manager.push_manager.dispatch_alert", new_callable=AsyncMock)


def _ws_mock():
    return patch("app.websocket.ws_manager.broadcast", new_callable=AsyncMock)


def _now(ts: int = NOW):
    return patch("app.services.route_watch.time.time", return_value=ts)


def _rec(path: list[str], at: int, h: str, width: int = 2, raw_id: int | None = None) -> Reception:
    return Reception(
        observed_at=at,
        payload_hash=h,
        hash_size=width,
        hops=tuple(path),
        raw_packet_id=raw_id,
        payload_type="GROUP_TEXT",
        snr=5.0,
    )


async def _store(db, path: list[str], at: int, h: str, width: int = 2) -> None:
    await db.conn.execute(
        "INSERT INTO packet_receptions (raw_packet_id, payload_hash, observed_at, snr, rssi, "
        "payload_type, route_type, hop_count, hash_size, last_hop_hex, path_hex) "
        "VALUES (NULL, ?, ?, 4.5, -90, 'GROUP_TEXT', 'Flood', ?, ?, ?, ?)",
        (bytes.fromhex(h), at, len(path), width, path[-1], "".join(path)),
    )
    await db.conn.commit()


async def _relay(key: str, name: str) -> None:
    await ContactRepository.upsert({"public_key": key, "name": name, "type": 2})


# --- pure matcher -------------------------------------------------------------


class TestMatcher:
    def test_normalize_node(self):
        assert normalize_node(" AA11 ") == "aa11"
        assert normalize_node("aa1") is None
        assert normalize_node("zz") is None
        assert normalize_node("") is None
        assert normalize_node("a" * 66) is None

    def test_split_hops(self):
        assert split_hops("aa11bb22cc33", 2, 3) == ["aa11", "bb22", "cc33"]
        assert split_hops("aabb", 1, 2) == ["aa", "bb"]
        assert split_hops("aabb", 2, 2) == []
        assert split_hops(None, 1, 1) == []

    def test_hop_compare_uses_the_shorter_side(self):
        assert hop_matches("aa11", A)  # 2-byte hop against a full key
        assert hop_matches("aa1100", "aa11")  # 3-byte hop against a 2-byte prefix
        assert not hop_matches("aa12", A)

    def test_in_order_subsequence_with_hops_between(self):
        m = match_path(
            ["ff00", "aa11", "dd44", "bb22", "cc33"],
            ["aa11", "cc33"],
            max_hop_span=8,
            max_path_length=None,
            reversible=False,
        )
        assert m is not None and (m.start, m.end, m.reversed) == (1, 4, False)

    def test_order_matters_unless_reversible(self):
        hops = ["cc33", "bb22", "aa11"]
        nodes = ["aa11", "bb22", "cc33"]
        assert (
            match_path(hops, nodes, max_hop_span=8, max_path_length=None, reversible=False) is None
        )
        m = match_path(hops, nodes, max_hop_span=8, max_path_length=None, reversible=True)
        assert m is not None and m.reversed

    def test_span_and_length_caps(self):
        hops = ["aa11", "0001", "0002", "0003", "bb22"]
        nodes = ["aa11", "bb22"]
        assert (
            match_path(hops, nodes, max_hop_span=3, max_path_length=None, reversible=False) is None
        )
        assert match_path(hops, nodes, max_hop_span=4, max_path_length=None, reversible=False)
        assert match_path(hops, nodes, max_hop_span=8, max_path_length=4, reversible=False) is None

    def test_tightest_start_wins(self):
        # aa11 twice: the later one gives the smaller span.
        hops = ["aa11", "0001", "0002", "aa11", "bb22"]
        m = match_path(
            hops, ["aa11", "bb22"], max_hop_span=1, max_path_length=None, reversible=False
        )
        assert m is not None and (m.start, m.end) == (3, 4)

    def test_judge(self):
        assert judge(15, [True, True], 5, 15) == ("healthy", "clear")
        assert judge(5, [True, True], 5, 15) == ("healthy", "marginal")
        assert judge(4, [True, True], 5, 15) == ("unhealthy", "failing")
        assert judge(0, [True, False], 5, 15) == ("no_coverage", "unknown")

    def test_worse(self):
        assert worse_state("healthy", "unhealthy") == "unhealthy"
        assert worse_state("unhealthy", "no_coverage") == "unhealthy"
        assert worse_state(None, "healthy") == "healthy"
        assert worse_state("no_coverage", None) == "no_coverage"
        assert worse_quality("clear", "marginal") == "marginal"


class TestEvaluate:
    def test_copies_count_once_and_window_applies(self):
        spec = RouteSpec(nodes=("aa11", "bb22"), threshold=2, clear_threshold=3)
        recs = [
            _rec(["aa11", "bb22"], NOW - 60, "01"),
            _rec(["aa11", "dd44", "bb22"], NOW - 50, "01"),  # second copy, same packet
            _rec(["aa11", "bb22"], NOW - 40, "02"),
            _rec(["aa11", "bb22"], NOW - 7 * HOUR, "03"),  # outside the 6 h window
        ]
        result = evaluate(spec, recs, now=NOW)
        assert result.matched == 2
        assert (result.state, result.quality) == ("healthy", "marginal")
        newest, oldest = result.packets
        assert newest.payload_hash == "02"
        assert oldest.copies == 2 and oldest.hops == ("aa11", "bb22")

    def test_narrow_hashes_are_ignored(self):
        spec = RouteSpec(nodes=("aa11", "bb22"), match_width=2, threshold=1)
        result = evaluate(spec, [_rec(["aa", "bb"], NOW - 60, "01", width=1)], now=NOW)
        assert result.matched == 0
        assert result.receptions_in_window == 0
        assert result.state == "no_coverage"

    def test_one_byte_width_matches_one_byte_paths(self):
        spec = RouteSpec(nodes=("aa11", "bb22"), match_width=1, threshold=1)
        result = evaluate(spec, [_rec(["aa", "bb"], NOW - 60, "01", width=1)], now=NOW)
        assert result.matched == 1

    def test_unhealthy_when_nodes_are_heard_apart(self):
        spec = RouteSpec(nodes=("aa11", "bb22"), threshold=1)
        recs = [_rec(["aa11", "dd44"], NOW - 60, "01"), _rec(["bb22"], NOW - 50, "02")]
        result = evaluate(spec, recs, now=NOW)
        assert result.nodes_heard == [True, True]
        assert (result.state, result.quality) == ("unhealthy", "failing")

    def test_matched_per_day_counts_a_packet_on_its_first_day(self):
        spec = RouteSpec(nodes=("aa11", "bb22"))
        midnight = NOW - NOW % DAY
        recs = [
            _rec(["aa11", "bb22"], midnight - 10, "01"),
            _rec(["aa11", "bb22"], midnight + 10, "01"),
            _rec(["aa11", "bb22"], midnight + 20, "02"),
        ]
        per_day = matched_per_day(spec, recs, since=midnight - DAY, now=NOW)
        assert per_day == {utc_day(midnight - 10): 1, utc_day(midnight): 1}


# --- evaluator with storage ------------------------------------------------------


async def _route(**knobs) -> int:
    body = {"name": "A to B", "nodes": ["aa11", "bb22"], "threshold": 2, "clear_threshold": 4}
    body.update(knobs)
    return await RouteWatchRepository.create(RouteWatchInput(**body), created_at=NOW - DAY)


class TestEvaluator:
    async def test_healthy_then_unhealthy_alerts_then_recovers(self, test_db):
        route_id = await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        await _store(test_db, ["aa11", "bb22"], NOW - 100, "01")
        await _store(test_db, ["aa11", "bb22"], NOW - 90, "02")
        with _ws_mock() as ws, _push_mock() as push:
            assert await route_watch_service.evaluate(NOW) == []
            route = await RouteWatchRepository.get(route_id)
            assert route is not None and route.state == "healthy"

            # Seven hours later both packets are out of the window; both nodes still heard.
            later = NOW + 7 * HOUR
            await _store(test_db, ["aa11", "ff00"], later - 60, "03")
            await _store(test_db, ["ff00", "bb22"], later - 50, "04")
            transitions = await route_watch_service.evaluate(later)
            assert [(p, e.state) for p, e in transitions] == [("fired", "unhealthy")]
            assert transitions[0][1].notified
            push.assert_awaited_once()
            assert push.await_args.kwargs["kind"] == "route_watch"
            assert push.await_args.kwargs["i18n"]["title"] == "push_route_watch_unhealthy_title"
            assert ws.await_args.args[0] == "route_watch"

            # Still bad: the open alert blocks a second one.
            assert await route_watch_service.evaluate(later + 300) == []

            # Healthy again: the alert clears with a recovery note.
            await _store(test_db, ["aa11", "bb22"], later + 400, "05")
            await _store(test_db, ["aa11", "bb22"], later + 410, "06")
            transitions = await route_watch_service.evaluate(later + 600)
            assert [(p, e.state) for p, e in transitions] == [("cleared", "unhealthy")]
            assert transitions[0][1].clear_matched == 2
            assert push.await_count == 2
            assert push.await_args.kwargs["i18n"]["title"] == "push_route_watch_back_title"

    async def test_never_healthy_does_not_alert(self, test_db):
        await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        with _ws_mock(), _push_mock() as push:
            assert await route_watch_service.evaluate(NOW) == []
        push.assert_not_awaited()

    async def test_bad_state_waits_for_a_full_listening_window(self, test_db):
        route_id = await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        await _store(test_db, ["aa11", "bb22"], NOW - 100, "01")
        await _store(test_db, ["aa11", "bb22"], NOW - 90, "02")
        with _ws_mock(), _push_mock() as push:
            await route_watch_service.evaluate(NOW)
            # The radio reconnects (restart): listening restarts too.
            route_watch_service.note_radio(False, NOW + 1)
            route_watch_service.note_radio(True, NOW + 2 * HOUR)
            assert await route_watch_service.evaluate(NOW + 7 * HOUR) == []
            route = await RouteWatchRepository.get(route_id)
            assert route is not None and route.state == "healthy"
            # Once the radio has listened for the whole 6 h window, it is judged.
            transitions = await route_watch_service.evaluate(NOW + 8 * HOUR + 1)
            assert [e.state for _, e in transitions] == ["no_coverage"]
            assert transitions[0][1].detail["missing"] == "AA11, BB22"
        push.assert_awaited_once()

    async def test_bad_again_soon_is_stored_quietly(self, test_db):
        route_id = await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        await RouteWatchRepository.set_judged(
            route_id, state="healthy", quality="marginal", matched=2, judged_at=NOW - 60
        )
        await RouteWatchRepository.fire(
            route_id=route_id,
            state="unhealthy",
            matched=0,
            detail={},
            notified=True,
            fired_at=NOW - RE_ALERT_COOLDOWN + HOUR,
        )
        opened = await RouteWatchRepository.open_events()
        await RouteWatchRepository.clear(opened[route_id].id, cleared_at=NOW - 120, clear_matched=2)
        with _ws_mock(), _push_mock() as push:
            transitions = await route_watch_service.evaluate(NOW)
        assert [(p, e.notified) for p, e in transitions] == [("fired", False)]
        push.assert_not_awaited()

    async def test_push_switch_off_still_broadcasts(self, test_db):
        route_id = await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        await RouteWatchRepository.set_judged(
            route_id, state="healthy", quality="marginal", matched=2, judged_at=NOW - 60
        )
        await RouteWatchRepository.put_settings(RouteWatchSettingsModel(push=False))
        with _ws_mock() as ws, _push_mock() as push:
            transitions = await route_watch_service.evaluate(NOW)
        assert len(transitions) == 1
        ws.assert_awaited_once()
        push.assert_not_awaited()

    async def test_day_strip_keeps_count_and_worst_state(self, test_db):
        route_id = await _route()
        route_watch_service.note_radio(True, NOW - DAY)
        await _store(test_db, ["aa11", "bb22"], NOW - 100, "01")
        await _store(test_db, ["aa11", "bb22"], NOW - 90, "02")
        with _ws_mock(), _push_mock():
            await route_watch_service.evaluate(NOW)
            await _store(test_db, ["aa11"], NOW + 7 * HOUR - 10, "03")
            await _store(test_db, ["bb22"], NOW + 7 * HOUR - 5, "04")
            await route_watch_service.evaluate(NOW + 7 * HOUR)
        days = await RouteWatchRepository.days([route_id], since_day="2000-01-01")
        yesterday, today = days[route_id]
        assert (yesterday.day, yesterday.matched, yesterday.state) == (utc_day(NOW - DAY), 0, None)
        assert today.day == utc_day(NOW)
        assert today.matched == 2
        assert (today.state, today.quality) == ("unhealthy", "failing")

    async def test_disabled_route_is_skipped(self, test_db):
        await _route(enabled=False)
        route_watch_service.note_radio(True, NOW - DAY)
        with _ws_mock(), _push_mock():
            assert await route_watch_service.evaluate(NOW) == []


class TestPushText:
    def test_texts_and_keys(self):
        from app.models import RouteWatchEvent

        event = RouteWatchEvent(
            id=1,
            route_id=1,
            state="unhealthy",
            matched=2,
            detail={"threshold": 5, "missing": ""},
            notified=True,
            fired_at=NOW,
        )
        title, body, i18n = push_text(event, "Hill", "fired", 6)
        assert title == "Route Hill: unhealthy"
        assert body == "2 of 5 packets followed it in the last 6 h."
        assert i18n["params"] == {"name": "Hill", "count": "2", "threshold": "5", "hours": "6"}

        lost = event.model_copy(update={"state": "no_coverage", "detail": {"missing": "BB22"}})
        title, body, i18n = push_text(lost, "Hill", "fired", 6)
        assert i18n["body"] == "push_route_watch_no_coverage_body"
        assert body == "Not heard as a hop in the last 6 h: BB22."

        back = event.model_copy(update={"cleared_at": NOW, "clear_matched": 7})
        title, body, i18n = push_text(back, "Hill", "cleared", 6)
        assert title == "Route Hill is healthy again"
        assert i18n["params"]["count"] == "7"


# --- API ---------------------------------------------------------------------------


class TestApi:
    async def test_create_names_from_contacts_and_lists(self, test_db):
        await _relay(A, "Alpha")
        await _relay(B, "Bravo")
        await _store(test_db, ["aa11", "bb22"], NOW - 100, "01")
        with _now():
            created = await router.create_route(
                RouteWatchInput(nodes=[A.upper(), "BB22"], threshold=1, clear_threshold=1)
            )
            assert created.name == "Alpha > Bravo"
            assert created.nodes == [A, "bb22"]
            assert created.status is not None
            assert created.status.matched == 1
            assert created.status.state == "healthy"
            assert [n.name for n in created.status.nodes] == ["Alpha", "Bravo"]
            assert created.status.nodes[1].public_key == B
            assert created.status.recent[0].hops == ["aa11", "bb22"]
            # The radio has not listened for the window in this test.
            assert created.status.window_complete is False
            listed = await router.list_routes()
        assert [r.id for r in listed] == [created.id]

    async def test_validation(self, test_db):
        with pytest.raises(HTTPException) as err:
            await router.create_route(RouteWatchInput(nodes=["aa", "bb22"]))
        assert err.value.status_code == 422  # shorter than the 2-byte match width
        with pytest.raises(HTTPException):
            await router.create_route(RouteWatchInput(nodes=["xx11", "bb22"]))
        with pytest.raises(HTTPException):
            await router.create_route(RouteWatchInput(nodes=["aa11", "aa11"]))
        with pytest.raises(HTTPException):
            await router.create_route(
                RouteWatchInput(nodes=["aa11", "bb22", "cc33"], max_hop_span=1)
            )
        with pytest.raises(HTTPException):
            await router.create_route(
                RouteWatchInput(nodes=["aa11", "bb22"], threshold=5, clear_threshold=4)
            )
        # One-byte prefixes are allowed with a one-byte match width.
        with _now():
            created = await router.create_route(RouteWatchInput(nodes=["aa", "bb"], match_width=1))
        assert created.match_width == 1

    async def test_preview_saves_nothing(self, test_db):
        await _store(test_db, ["aa11", "cc33", "bb22"], NOW - 100, "01")
        with _now():
            preview = await router.preview_route(RouteWatchInput(nodes=["aa11", "bb22"]))
        assert preview.status.matched == 1
        assert preview.status.state == "no_coverage" or preview.status.state == "unhealthy"
        assert [d.matched for d in preview.days] == [1]
        assert await RouteWatchRepository.list_routes() == []

    async def test_update_resets_judgement_only_when_the_route_changes(self, test_db):
        route_id = await _route()
        await RouteWatchRepository.set_judged(
            route_id, state="healthy", quality="clear", matched=9, judged_at=NOW
        )
        await RouteWatchRepository.record_day(route_id, utc_day(NOW), matched=9, state="healthy")
        with _now():
            renamed = await router.update_route(
                route_id,
                RouteWatchInput(
                    name="Renamed", nodes=["aa11", "bb22"], threshold=2, clear_threshold=4
                ),
            )
            assert renamed.judged_state == "healthy"
            assert len(renamed.days) == 1
            changed = await router.update_route(
                route_id,
                RouteWatchInput(
                    name="Renamed", nodes=["aa11", "cc33"], threshold=2, clear_threshold=4
                ),
            )
        assert changed.judged_state is None
        assert changed.days == []

    async def test_disable_closes_open_alert(self, test_db):
        route_id = await _route()
        await RouteWatchRepository.fire(
            route_id=route_id, state="unhealthy", matched=0, detail={}, notified=True, fired_at=NOW
        )
        with _now():
            disabled = await router.update_route(
                route_id,
                RouteWatchInput(
                    name="A to B",
                    nodes=["aa11", "bb22"],
                    threshold=2,
                    clear_threshold=4,
                    enabled=False,
                ),
            )
        assert disabled.status is None
        assert disabled.open_event is None
        events = await router.list_events(route_id=route_id, limit=10)
        assert events[0].cleared_at is not None

    async def test_delete_removes_days_and_events(self, test_db):
        route_id = await _route()
        await RouteWatchRepository.record_day(route_id, utc_day(NOW), matched=1)
        await RouteWatchRepository.fire(
            route_id=route_id, state="unhealthy", matched=0, detail={}, notified=True, fired_at=NOW
        )
        assert await router.delete_route(route_id) == {"deleted": True}
        assert await RouteWatchRepository.days([route_id], since_day="2000-01-01") == {}
        assert await RouteWatchRepository.list_events() == []
        with pytest.raises(HTTPException) as err:
            await router.delete_route(route_id)
        assert err.value.status_code == 404

    async def test_settings_round_trip(self, test_db):
        assert (await router.get_settings()).push is True
        await router.put_settings(RouteWatchSettingsModel(push=False))
        assert (await router.get_settings()).push is False
