"""Tests for plan 37 phase 1: the Loop finder (pure analysis + endpoints)."""

import pytest

from app.models import ContactUpsert
from app.repository import ContactRepository
from app.repository.packet_receptions import PacketReceptionRepository, PacketReceptionRow
from app.routers import analysis
from app.services.loop_finder import (
    NodeIndex,
    classify_repeat,
    find_loops,
    find_repeats,
    kind_for_node,
    split_path,
)

# Places used for the distance check (km between them, roughly):
# Amsterdam-Utrecht 35, Amsterdam-Groningen 145, Utrecht-Groningen 155.
AMSTERDAM = (52.37, 4.90)
UTRECHT = (52.09, 5.12)
GRONINGEN = (53.22, 6.57)


def _key(prefix: str, fill: str = "00") -> str:
    return prefix + fill * ((64 - len(prefix)) // 2)


def _row(
    path_hex: str,
    hash_size: int = 2,
    *,
    observed_at: int = 1000,
    payload_hash: bytes = b"\x01" * 32,
    payload_type: str = "GROUP_TEXT",
    row_id: int | None = None,
) -> PacketReceptionRow:
    hops = len(path_hex) // (hash_size * 2)
    return PacketReceptionRow(
        id=row_id if row_id is not None else observed_at,
        raw_packet_id=None,
        payload_hash=payload_hash,
        observed_at=observed_at,
        snr=None,
        rssi=None,
        payload_type=payload_type,
        route_type="Flood",
        hop_count=hops,
        hash_size=hash_size,
        last_hop_hex=None,
        path_hex=path_hex,
    )


class TestSplitAndRepeats:
    def test_split_by_hash_size(self):
        assert split_path("aabbccdd", 2) == ["aabb", "ccdd"]
        assert split_path("AABBCC", 1) == ["aa", "bb", "cc"]
        assert split_path("aabbcc", 3) == ["aabbcc"]

    def test_split_rejects_uneven_or_empty(self):
        assert split_path("aabbc", 2) == []
        assert split_path("", 2) == []
        assert split_path(None, 2) == []
        assert split_path("aabb", 0) == []

    def test_find_repeats_positions_in_first_appearance_order(self):
        hops = ["aa01", "bb02", "aa01", "cc03", "bb02", "aa01"]
        assert find_repeats(hops) == [("aa01", (0, 2, 5)), ("bb02", (1, 4))]

    def test_no_repeat(self):
        assert find_repeats(["aa01", "bb02", "cc03"]) == []


class TestClassify:
    def test_one_known_node_is_a_loop(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        hops = ["ab12", "cd34", "ab12"]
        verdict = classify_repeat(hops, "ab12", (0, 2), 2, index)
        assert verdict.kind == "loop"
        assert verdict.public_key == _key("ab12")
        assert verdict.name == "Mast"
        assert verdict.candidates == 1

    def test_distance_check_leaves_one_candidate_probable(self):
        index = NodeIndex(
            [
                (_key("ab12", "01"), "Near", *UTRECHT),
                (_key("ab12", "02"), "Far", *GRONINGEN),
                (_key("cd34"), "Anchor", *AMSTERDAM),
            ]
        )
        hops = ["ab12", "cd34", "ab12"]
        verdict = classify_repeat(hops, "ab12", (0, 2), 2, index, max_hop_km=80)
        assert verdict.kind == "probable"
        assert verdict.public_key == _key("ab12", "01")
        assert verdict.candidates == 2
        assert verdict.plausible == 1

    def test_longer_hop_setting_keeps_both_candidates_possible(self):
        index = NodeIndex(
            [
                (_key("ab12", "01"), "Near", *UTRECHT),
                (_key("ab12", "02"), "Far", *GRONINGEN),
                (_key("cd34"), "Anchor", *AMSTERDAM),
            ]
        )
        verdict = classify_repeat(
            ["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index, max_hop_km=200
        )
        assert verdict.kind == "possible"
        assert verdict.public_key is None
        assert verdict.plausible == 2

    def test_two_near_candidates_stay_possible(self):
        index = NodeIndex(
            [
                (_key("ab12", "01"), "A", *UTRECHT),
                (_key("ab12", "02"), "B", *UTRECHT),
                (_key("cd34"), "Anchor", *AMSTERDAM),
            ]
        )
        verdict = classify_repeat(["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index)
        assert verdict.kind == "possible"
        assert verdict.candidates == 2
        assert verdict.plausible == 2

    def test_unknown_id_is_possible(self):
        index = NodeIndex([(_key("cd34"), "Other", None, None)])
        verdict = classify_repeat(["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index)
        assert verdict.kind == "possible"
        assert verdict.candidates == 0

    def test_one_byte_id_is_always_possible(self):
        index = NodeIndex([(_key("ab"), "Only", None, None)])
        verdict = classify_repeat(["ab", "cd", "ab"], "ab", (0, 2), 1, index)
        assert verdict.kind == "possible"
        assert verdict.public_key is None
        assert verdict.candidates == 1
        assert verdict.plausible == 1

    def test_no_resolvable_neighbour_removes_nobody(self):
        # Neighbour cd34 matches two nodes, so it is no anchor.
        index = NodeIndex(
            [
                (_key("ab12", "01"), "Near", *UTRECHT),
                (_key("ab12", "02"), "Far", *GRONINGEN),
                (_key("cd34", "01"), "C1", *AMSTERDAM),
                (_key("cd34", "02"), "C2", *AMSTERDAM),
            ]
        )
        verdict = classify_repeat(["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index)
        assert verdict.kind == "possible"
        assert verdict.plausible == 2

    def test_unlocated_candidate_is_never_ruled_out(self):
        index = NodeIndex(
            [
                (_key("ab12", "01"), "No position", None, None),
                (_key("ab12", "02"), "Far", *GRONINGEN),
                (_key("cd34"), "Anchor", *AMSTERDAM),
            ]
        )
        verdict = classify_repeat(["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index)
        assert verdict.kind == "probable"
        assert verdict.public_key == _key("ab12", "01")

    def test_null_island_counts_as_no_position(self):
        index = NodeIndex(
            [
                (_key("ab12", "01"), "Zero", 0.0, 0.0),
                (_key("ab12", "02"), "Near", *UTRECHT),
                (_key("cd34"), "Anchor", *AMSTERDAM),
            ]
        )
        verdict = classify_repeat(["ab12", "cd34", "ab12"], "ab12", (0, 2), 2, index)
        # Neither is ruled out: (0, 0) is "no position", not "far away".
        assert verdict.kind == "possible"
        assert verdict.plausible == 2

    def test_candidate_must_fit_every_place_the_id_appears(self):
        # "Mid" is near the Amsterdam anchor at position 0 but far from the
        # Groningen anchor around position 4, so it cannot be both copies.
        index = NodeIndex(
            [
                (_key("ab12", "01"), "Mid", *UTRECHT),
                (_key("ab12", "02"), "North", 53.20, 6.50),
                (_key("cd34"), "Anchor A", *AMSTERDAM),
                (_key("ef56"), "Anchor G", *GRONINGEN),
            ]
        )
        hops = ["ab12", "cd34", "1111", "ef56", "ab12"]
        verdict = classify_repeat(hops, "ab12", (0, 4), 2, index, max_hop_km=80)
        # North is far from Amsterdam at position 0, Mid far from Groningen at 4.
        assert verdict.kind == "possible"
        assert verdict.plausible == 0


class TestFindLoops:
    def test_skips_short_hashes_trace_and_clean_paths(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None), (_key("ab"), "One", None, None)])
        rows = [
            _row("abcdab", 1, observed_at=1, payload_hash=b"\x01" * 32),
            _row("ab12cd34ab12", 2, observed_at=2, payload_hash=b"\x02" * 32, payload_type="TRACE"),
            _row("ab12cd34", 2, observed_at=3, payload_hash=b"\x03" * 32),
        ]
        report = find_loops(rows, index, min_hash=2)
        assert report.packets == []
        assert report.scanned_copies == 1
        assert report.scanned_packets == 1
        assert report.looped_copies == 0

    def test_one_byte_scanned_when_min_hash_is_one(self):
        index = NodeIndex([(_key("ab"), "One", None, None)])
        report = find_loops([_row("abcdab", 1)], index, min_hash=1)
        assert [p.kind for p in report.packets] == ["possible"]
        assert report.nodes[0].public_key is None
        assert report.nodes[0].hop == "ab"
        assert report.nodes[0].possible == 1

    def test_packet_groups_copies_and_takes_strongest_kind(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        h = b"\x07" * 32
        rows = [
            # newest first, as the repository returns them
            _row("ab12cd34ab12", observed_at=1005, payload_hash=h),
            _row("ffffeeeeffff", observed_at=1003, payload_hash=h),
            _row("ab12cd34", observed_at=1001, payload_hash=h),
        ]
        report = find_loops(rows, index)
        assert len(report.packets) == 1
        packet = report.packets[0]
        assert packet.kind == "loop"
        assert packet.looped_copies == 2
        assert packet.first_seen == 1003
        assert packet.last_seen == 1005
        assert packet.path_hex == "ab12cd34ab12"
        assert packet.hop_count == 3
        assert report.scanned_copies == 3
        assert report.scanned_packets == 1
        assert report.kind_counts() == {"loop": 1, "probable": 0, "possible": 0}

    def test_node_counts_one_per_packet_and_sorted(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        rows = [
            _row("ab12cd34ab12", observed_at=1010, payload_hash=b"\x01" * 32),
            _row("ab12ab12", observed_at=1009, payload_hash=b"\x01" * 32),
            _row("ab12ef56ab12", observed_at=1008, payload_hash=b"\x02" * 32),
            _row("9999cd349999", observed_at=1007, payload_hash=b"\x03" * 32),
        ]
        report = find_loops(rows, index)
        assert [p.payload_hash for p in report.packets] == [
            b"\x01" * 32,
            b"\x02" * 32,
            b"\x03" * 32,
        ]
        mast, unknown = report.nodes
        assert (mast.public_key, mast.name, mast.loop, mast.possible) == (
            _key("ab12"),
            "Mast",
            2,
            0,
        )
        assert mast.last_seen == 1010
        assert (unknown.public_key, unknown.hop, unknown.possible) == (None, "9999", 1)

    def test_kind_for_node(self):
        index = NodeIndex([(_key("ab12"), "Mast", None, None)])
        report = find_loops(
            [
                _row("ab12cd34ab12", observed_at=2, payload_hash=b"\x01" * 32),
                _row("9999cd349999", observed_at=1, payload_hash=b"\x02" * 32),
            ],
            index,
        )
        resolved, unresolved = report.packets
        assert kind_for_node(resolved, _key("ab12")) == "loop"
        assert kind_for_node(resolved, _key("9999")) is None
        # A node that is not known yet still fits the bare id of a possible loop.
        assert kind_for_node(unresolved, _key("9999", "ab")) == "possible"
        assert kind_for_node(unresolved, _key("ab12")) is None


@pytest.fixture(autouse=True)
def _fresh_cache():
    analysis._clear_cache()
    yield
    analysis._clear_cache()


async def _insert(path_hex: str, hash_size: int, observed_at: int, payload_hash: bytes) -> None:
    await PacketReceptionRepository.insert(
        raw_packet_id=None,
        payload_hash=payload_hash,
        observed_at=observed_at,
        snr=4.0,
        rssi=-90,
        payload_type="GROUP_TEXT",
        route_type="Flood",
        hop_count=len(path_hex) // (hash_size * 2),
        hash_size=hash_size,
        last_hop_hex=path_hex[-hash_size * 2 :],
        path_hex=path_hex,
    )


async def _seed() -> None:
    await ContactRepository.upsert(
        ContactUpsert(
            public_key=_key("ab12"), name="Mast", type=2, lat=AMSTERDAM[0], lon=AMSTERDAM[1]
        )
    )
    await _insert("ab12cd34ab12", 2, 1000, b"\x01" * 32)  # loop on Mast
    await _insert("9999cd349999", 2, 1001, b"\x02" * 32)  # possible, unknown id
    await _insert("ab12cd34", 2, 1002, b"\x03" * 32)  # no repeat
    await _insert("abcdab", 1, 1003, b"\x04" * 32)  # 1-byte, skipped by default


class TestEndpoints:
    @pytest.mark.asyncio
    async def test_loops_window(self, test_db, client):
        await _seed()
        resp = await client.get("/api/analysis/loops?start_ts=900&end_ts=2000")
        assert resp.status_code == 200
        data = resp.json()
        assert data["min_hash"] == 2
        assert data["max_hop_km"] == 80
        assert data["scanned_copies"] == 3
        assert data["looped_copies"] == 2
        assert data["kinds"] == {"loop": 1, "probable": 0, "possible": 1}
        assert data["packet_total"] == 2
        assert data["raw_since"] == 1000
        first, second = data["packets"]
        assert first["kind"] == "possible"
        assert first["repeats"][0]["hop"] == "9999"
        assert first["repeats"][0]["positions"] == [0, 2]
        assert second["kind"] == "loop"
        assert second["repeats"][0]["public_key"] == _key("ab12")
        assert second["repeats"][0]["name"] == "Mast"
        assert [n["hop"] for n in data["nodes"]] == ["ab12", "9999"]

    @pytest.mark.asyncio
    async def test_kind_filter_paging_and_min_hash(self, test_db, client):
        await _seed()
        resp = await client.get("/api/analysis/loops?start_ts=900&end_ts=2000&kind=loop")
        data = resp.json()
        assert data["packet_total"] == 1
        assert data["packets"][0]["kind"] == "loop"
        # Totals still cover the whole window.
        assert data["kinds"]["possible"] == 1

        resp = await client.get("/api/analysis/loops?start_ts=900&end_ts=2000&limit=1&offset=1")
        data = resp.json()
        assert data["packet_offset"] == 1
        assert [p["kind"] for p in data["packets"]] == ["loop"]

        resp = await client.get("/api/analysis/loops?start_ts=900&end_ts=2000&min_hash=1")
        data = resp.json()
        assert data["scanned_copies"] == 4
        assert data["kinds"] == {"loop": 1, "probable": 0, "possible": 2}

    @pytest.mark.asyncio
    async def test_node_endpoint(self, test_db, client):
        await _seed()
        resp = await client.get(f"/api/analysis/loops/node/{_key('ab12')}?start_ts=900&end_ts=2000")
        assert resp.status_code == 200
        data = resp.json()
        assert data["kinds"] == {"loop": 1, "probable": 0, "possible": 0}
        assert data["last_seen"] == 1000
        assert [p["path_hex"] for p in data["packets"]] == ["ab12cd34ab12"]

        resp = await client.get(f"/api/analysis/loops/node/{_key('cd34')}?start_ts=900&end_ts=2000")
        data = resp.json()
        assert data["kinds"] == {"loop": 0, "probable": 0, "possible": 0}
        assert data["last_seen"] is None
        assert data["packets"] == []

    @pytest.mark.asyncio
    async def test_rejects_bad_input(self, test_db, client):
        resp = await client.get("/api/analysis/loops?start_ts=10&end_ts=5")
        assert resp.status_code == 400
        resp = await client.get("/api/analysis/loops?min_hash=4")
        assert resp.status_code == 422
        resp = await client.get("/api/analysis/loops/node/abcd")
        assert resp.status_code == 400
