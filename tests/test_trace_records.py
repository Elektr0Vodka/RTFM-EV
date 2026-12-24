"""Trace records: scoring per board, storage, the API, and what the trace endpoints store.

Traces here are fixtures. Nothing talks to a radio.
"""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.models import RadioTraceHopRequest, RadioTraceRequest
from app.repository.completed_traces import CompletedTraceRepository
from app.routers.contacts import request_trace
from app.routers.radio import trace_path
from app.services.advert_links import haversine_km
from app.services.radio_runtime import radio_runtime as radio_manager
from app.trace_scores import CompletedTrace, TraceHop, TraceLeg, score_traces, trace_legs

RADIO = "ff" * 32
A, B, C, D = ("aa" * 32, "bb" * 32, "cc" * 32, "dd" * 32)
HOME = (52.0, 5.0)
# Around home: A 0.1 degree north, B north-east, C east, D far north.
SPOTS = {A: (52.1, 5.0), B: (52.1, 5.2), C: (52.0, 5.2), D: (52.5, 5.0)}


def _hop(key: str, snr: float | None = 5.0, placed: bool = True) -> TraceHop:
    lat, lon = SPOTS[key] if placed else (None, None)
    return TraceHop(public_key=key, hash=key[:8], name=key[:2], snr=snr, lat=lat, lon=lon)


def _trace(trace_id: int, *hops: TraceHop | str, home_snr: float | None = 5.0, home=HOME, at=None):
    return CompletedTrace(
        id=trace_id,
        completed_at=1_000 + trace_id if at is None else at,
        source="path",
        radio_public_key=RADIO,
        radio_name="Base",
        radio_lat=home[0] if home else None,
        radio_lon=home[1] if home else None,
        hop_hash_bytes=4,
        hops=[_hop(hop) if isinstance(hop, str) else hop for hop in hops],
        home_snr=home_snr,
    )


def _record(traces, board):
    return next((r for r in score_traces(traces).records if r.board == board), None)


def _km(*points) -> float:
    return sum(haversine_km(*a, *b) for a, b in zip(points, points[1:], strict=False))


class TestBoards:
    def test_no_traces(self):
        result = score_traces([])
        assert (result.trace_count, result.records) == (0, [])

    def test_longest_distance_counts_both_radio_legs(self):
        record = _record([_trace(1, A), _trace(2, A, B, C), _trace(3, A, B)], "longest_distance")
        assert record.trace.id == 2
        assert record.value == pytest.approx(
            _km(HOME, SPOTS[A], SPOTS[B], SPOTS[C], HOME), abs=0.001
        )

    def test_farthest_node(self):
        record = _record([_trace(1, A, B, C), _trace(2, A, D, A)], "farthest_node")
        assert (record.trace.id, record.hop) == (2, 1)
        assert record.value == pytest.approx(_km(HOME, SPOTS[D]), abs=0.001)

    def test_longest_leg(self):
        record = _record([_trace(1, A, B, C), _trace(2, A, D)], "longest_leg")
        # D straight home (leg 2) is longer than A to D (leg 1).
        assert (record.trace.id, record.leg) == (2, 2)
        assert record.value == pytest.approx(_km(SPOTS[D], HOME), abs=0.001)

    def test_most_hops(self):
        record = _record([_trace(1, A, B), _trace(2, A, B, C, B, A), _trace(3, A)], "most_hops")
        assert (record.trace.id, record.value) == (2, 5)

    def test_weakest_link(self):
        traces = [
            _trace(1, _hop(A, 3.0), _hop(B, -11.5), _hop(C, -2.0)),
            _trace(2, _hop(A, -4.0), home_snr=None),
        ]
        record = _record(traces, "weakest_link")
        assert (record.trace.id, record.value, record.leg) == (1, -11.5, 1)

    def test_weakest_link_counts_the_leg_home(self):
        record = _record([_trace(1, _hop(A, 3.0), _hop(B, None), home_snr=-8.0)], "weakest_link")
        assert (record.value, record.leg) == (-8.0, 2)

    def test_largest_loop(self):
        # Home, A, B, C is a box of about 11.12 by 13.7 km.
        record = _record([_trace(1, A, B), _trace(2, A, B, C)], "largest_loop")
        assert record.trace.id == 2
        width = (haversine_km(*HOME, *SPOTS[C]) + haversine_km(*SPOTS[A], *SPOTS[B])) / 2
        assert record.value == pytest.approx(width * haversine_km(*HOME, *SPOTS[A]), rel=0.001)

    def test_loop_reached_by_an_out_and_back_leg_counts_only_the_loop(self):
        loop = _record([_trace(1, A, B, C, A)], "largest_loop").value
        triangle = _record([_trace(1, B, C, home=SPOTS[A])], "largest_loop").value
        assert loop == pytest.approx(triangle, rel=0.001)

    def test_out_and_back_encloses_nothing(self):
        assert _record([_trace(1, A, B, A)], "largest_loop") is None
        assert _record([_trace(1, A)], "largest_loop") is None

    def test_loop_across_the_date_line(self):
        def ring(lon0: float):
            points = [(0.1, lon0), (0.1, lon0 + 0.2), (0.0, lon0 + 0.2)]
            hops = [
                TraceHop(key, key[:8], None, 1.0, lat, (lon + 180) % 360 - 180)
                for key, (lat, lon) in zip((A, B, C), points, strict=True)
            ]
            return _record([_trace(1, *hops, home=(0.01, lon0))], "largest_loop").value

        assert ring(179.9) == pytest.approx(ring(10.0), rel=0.001)


class TestTies:
    @pytest.mark.parametrize(
        "board",
        [
            "longest_distance",
            "farthest_node",
            "longest_leg",
            "most_hops",
            "weakest_link",
            "largest_loop",
        ],
    )
    def test_the_oldest_trace_keeps_the_record(self, board):
        # Listed newest first, so the order they arrive in cannot decide it.
        traces = [_trace(3, A, B, C), _trace(2, A, B, C), _trace(1, A, B, C)]
        assert _record(traces, board).trace.id == 1

    def test_a_loop_walked_the_other_way_is_a_tie(self):
        for board in ("longest_distance", "largest_loop"):
            assert _record([_trace(1, A, B, C), _trace(2, C, B, A)], board).trace.id == 1

    def test_same_second_falls_back_to_the_stored_order(self):
        assert _record([_trace(2, A, at=5), _trace(1, A, at=5)], "most_hops").trace.id == 1


class TestMissingPositions:
    DISTANCE_BOARDS = {"longest_distance", "farthest_node", "longest_leg", "largest_loop"}

    @pytest.mark.parametrize(
        "trace",
        [
            _trace(1, A, _hop(B, placed=False), D),
            _trace(1, A, B, D, home=None),
            _trace(1, A, B, D, home=(0.0, 0.0)),
        ],
        ids=["hop", "radio", "radio-unset-gps"],
    )
    def test_left_out_of_the_distance_boards_only(self, trace):
        result = score_traces([trace])
        assert {r.board for r in result.records} == {"most_hops", "weakest_link"}
        assert result.unplaced_count == 1

    def test_a_shorter_placed_trace_wins(self):
        traces = [_trace(1, D, _hop(B, placed=False)), _trace(2, A)]
        for board in self.DISTANCE_BOARDS - {"largest_loop"}:
            assert _record(traces, board).trace.id == 2

    def test_missing_snr_on_every_leg(self):
        result = score_traces([_trace(1, _hop(A, None), home_snr=None)])
        assert "weakest_link" not in {r.board for r in result.records}


class TestRepeatedLinks:
    def test_same_direction_twice_is_no_walk_record(self):
        # A to B twice.
        result = score_traces([_trace(1, A, B, A, B, A), _trace(2, A)])
        by_board = {r.board: r.trace.id for r in result.records}
        assert by_board["most_hops"] == 2
        assert by_board["longest_distance"] == 2
        assert "largest_loop" not in by_board
        # It still says how far one leg reached.
        assert by_board["farthest_node"] == 1
        assert result.repeated_link_count == 1

    def test_back_over_the_same_links_is_fine(self):
        assert score_traces([_trace(1, A, B, A)]).repeated_link_count == 0

    def test_a_custom_prefix_is_the_repeater_it_fits(self):
        custom = TraceHop(public_key=None, hash=B[:4], name=None, snr=1.0)
        assert score_traces([_trace(1, A, B, A, custom, A)]).repeated_link_count == 1


def test_trace_legs_are_directed_links():
    assert trace_legs(_trace(1, _hop(A, 1.0), _hop(B, 2.0), home_snr=3.0)) == [
        TraceLeg(RADIO, A, 1.0),
        TraceLeg(A, B, 2.0),
        TraceLeg(B, RADIO, 3.0),
    ]


async def _contact(db, key: str, lat=None, lon=None, manual=(None, None), kind: int = 2) -> None:
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO contacts (public_key, name, type, lat, lon, manual_lat, manual_lon) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (key, f"Node {key[:2]}", kind, lat, lon, *manual),
        )


async def _store(*hops: TraceHop, at: int = 1_000) -> None:
    await CompletedTraceRepository.add(
        completed_at=at,
        source="path",
        radio_public_key=RADIO,
        radio_name="Base",
        radio_lat=HOME[0],
        radio_lon=HOME[1],
        hop_hash_bytes=4,
        hops=list(hops),
        home_snr=1.0,
    )


class TestStoreAndApi:
    async def test_empty(self, test_db, client):
        body = (await client.get("/api/trace-records")).json()
        assert body == {
            "trace_count": 0,
            "unplaced_count": 0,
            "repeated_link_count": 0,
            "records": [],
        }

    async def test_records_carry_their_trace_and_deleting_hands_them_on(self, test_db, client):
        await _store(_hop(A), at=1_000)
        await _store(_hop(A), _hop(D), at=2_000)
        body = (await client.get("/api/trace-records")).json()
        assert body["trace_count"] == 2
        farthest = next(r for r in body["records"] if r["board"] == "farthest_node")
        assert farthest["trace"]["hops"][farthest["hop"]]["public_key"] == D
        trace_id = farthest["trace"]["id"]
        assert (await client.get(f"/api/trace-records/{trace_id}")).json() == farthest["trace"]

        assert (await client.delete(f"/api/trace-records/{trace_id}")).json() == {"deleted": True}
        assert (await client.get(f"/api/trace-records/{trace_id}")).status_code == 404
        assert (await client.delete(f"/api/trace-records/{trace_id}")).status_code == 404
        body = (await client.get("/api/trace-records")).json()
        farthest = next(r for r in body["records"] if r["board"] == "farthest_node")
        assert farthest["trace"]["hops"][0]["public_key"] == A

    async def test_list_since(self, test_db):
        await _store(_hop(B), at=2_000)
        await _store(_hop(A), at=1_000)
        assert [t.completed_at for t in await CompletedTraceRepository.list_since()] == [
            1_000,
            2_000,
        ]
        assert [t.completed_at for t in await CompletedTraceRepository.list_since(1_001)] == [2_000]

    @pytest.mark.parametrize("manual_first", [False, True])
    async def test_positions_follow_the_hand_set_rule(self, test_db, client, manual_first):
        await _contact(test_db, A, *SPOTS[A], manual=SPOTS[D])
        async with test_db.tx() as conn:
            await conn.execute("UPDATE app_settings SET manual_location_first = ?", (manual_first,))
        await _store(_hop(A, placed=False))
        body = (await client.get("/api/trace-records")).json()
        farthest = next(r for r in body["records"] if r["board"] == "farthest_node")
        spot = SPOTS[D] if manual_first else SPOTS[A]
        assert farthest["value"] == pytest.approx(_km(HOME, spot), abs=0.001)

    async def test_a_deleted_contact_keeps_the_position_the_trace_had(self, test_db, client):
        await _store(_hop(A))  # no contact row for A
        body = (await client.get("/api/trace-records")).json()
        assert body["unplaced_count"] == 0


def _radio(path: list[dict], path_len: int) -> MagicMock:
    mc = MagicMock()
    mc.self_info = {"public_key": RADIO, "name": "Base", "adv_lat": HOME[0], "adv_lon": HOME[1]}
    mc.get_contact_by_key_prefix = MagicMock(return_value=MagicMock())
    mc.commands.add_contact = AsyncMock(return_value=MagicMock(type="ok"))
    mc.commands.send_trace = AsyncMock(
        return_value=MagicMock(type="ok", payload={"suggested_timeout": 4000})
    )
    mc.wait_for_event = AsyncMock(
        return_value=MagicMock(payload={"path_len": path_len, "path": path})
    )
    return mc


def _connected(module: str, mc: MagicMock):
    return (
        patch(f"app.routers.{module}.radio_manager.require_connected", return_value=mc),
        patch.object(radio_manager.manager, "_meshcore", mc),
    )


class TestCapture:
    async def test_path_trace_is_stored(self, test_db):
        await _contact(test_db, A, *SPOTS[A])
        mc = _radio(
            [{"hash": A[:8], "snr": 7.5}, {"hash": "12345678", "snr": 3.0}, {"snr": 2.0}], 2
        )
        connected, meshcore = _connected("radio", mc)
        with connected, meshcore:
            await trace_path(
                RadioTraceRequest(
                    hop_hash_bytes=4,
                    hops=[
                        RadioTraceHopRequest(public_key=A),
                        RadioTraceHopRequest(hop_hex="12345678"),
                    ],
                )
            )
        [trace] = await CompletedTraceRepository.list_since()
        assert (trace.source, trace.radio_public_key, trace.home_snr) == ("path", RADIO, 2.0)
        assert (trace.radio_lat, trace.radio_lon) == HOME
        assert trace.hops == [
            TraceHop(A, A[:8], "Node aa", 7.5, *SPOTS[A]),
            TraceHop(None, "12345678", None, 3.0),
        ]

    async def test_direct_trace_is_stored(self, test_db):
        await _contact(test_db, A, *SPOTS[A])
        mc = _radio([{"hash": A[:8], "snr": -3.0}, {"snr": 4.0}], 1)
        connected, meshcore = _connected("contacts", mc)
        with connected, meshcore:
            response = await request_trace(A)
        assert (response.remote_snr, response.local_snr) == (-3.0, 4.0)
        [trace] = await CompletedTraceRepository.list_since()
        assert (trace.source, trace.home_snr) == ("direct", 4.0)
        assert trace.hops == [TraceHop(A, A[:8], "Node aa", -3.0, *SPOTS[A])]

    async def test_a_storage_failure_does_not_fail_the_trace(self, test_db):
        await _contact(test_db, A)
        mc = _radio([{"hash": A[:8], "snr": -3.0}, {"snr": 4.0}], 1)
        connected, meshcore = _connected("contacts", mc)
        broken = patch.object(
            CompletedTraceRepository, "add", AsyncMock(side_effect=OSError("full"))
        )
        with connected, meshcore, broken:
            assert (await request_trace(A)).path_len == 1
        assert await CompletedTraceRepository.list_since() == []
