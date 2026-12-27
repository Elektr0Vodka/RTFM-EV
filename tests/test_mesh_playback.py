"""Playback of the stored flood copies: /api/links/playback and /api/links/playback/floods."""

from unittest.mock import patch

import pytest

from app.decoder import parse_packet
from app.models import ContactUpsert, PlaybackGap
from app.repository import ContactRepository, RawPacketRepository
from app.services import link_edges, mesh_playback
from app.services.link_edges import record_packet_edges
from app.services.mesh_playback import gaps_between, links_on_path, playback_span
from app.services.relay_reception import record_packet_reception
from app.services.traffic_links import KnownNode

FLOOD_GROUP_TEXT = 0x15
FLOOD_ADVERT = 0x11


def pk(prefix: str) -> str:
    return prefix + "0" * (64 - len(prefix))


A, B, C, X, ME = pk("aa"), pk("bb"), pk("cc"), pk("dd"), pk("ff")


@pytest.fixture(autouse=True)
def me():
    link_edges.reset_context()
    node = KnownNode(ME, None, None)
    with (
        patch.object(mesh_playback, "current_self_node", return_value=node),
        patch.object(link_edges, "current_self_node", return_value=node),
    ):
        yield
    link_edges.reset_context()


@pytest.fixture
async def known(test_db):
    for key in (A, B, X):
        await ContactRepository.upsert(ContactUpsert(public_key=key, name=key[:2]))
    return test_db


async def hear(ts: int, header: int, path: str, payload: bytes, *, logged: bool = True) -> int:
    """Store one copy the way the packet processor does."""
    hops = bytes.fromhex(path)
    packet_id, _ = await RawPacketRepository.create(bytes([header, 0]) + payload, ts)
    raw = bytes([header, len(hops)]) + hops + payload
    info = parse_packet(raw)
    await record_packet_edges(packet_id, ts, info if logged else None, 5.0, -90)
    await record_packet_reception(packet_id, ts, info, 5.0, -90, raw)
    return packet_id


async def sample(dbi, *timestamps: int) -> None:
    async with dbi.tx() as conn:
        await conn.executemany(
            "INSERT INTO noise_floor_samples (timestamp, noise_floor_dbm) VALUES (?, -100)",
            [(ts,) for ts in timestamps],
        )


async def floods(client, start: int, end: int, limit: int = 1000) -> dict:
    answer = await client.get(f"/api/links/playback/floods?start={start}&end={end}&limit={limit}")
    assert answer.status_code == 200
    return answer.json()


def named(answer: dict) -> list[tuple[int, list[tuple[str, str]]]]:
    keys = [key[:2] for key in answer["nodes"]]
    return [
        (flood["at"], [(keys[a], keys[b]) for a, b in flood["links"]]) for flood in answer["floods"]
    ]


@pytest.mark.asyncio
async def test_copies_with_their_links_in_travel_order(known, client):
    await hear(1000, FLOOD_GROUP_TEXT, "aabb", b"\x11" * 10)
    await hear(1003, FLOOD_GROUP_TEXT, "bb", b"\x11" * 10)
    answer = await floods(client, 1000, 2000)
    assert named(answer) == [(1000, [("aa", "bb"), ("bb", "ff")]), (1003, [("bb", "ff")])]
    assert answer["floods"][0]["packet"] == answer["floods"][1]["packet"]
    assert answer["floods"][0]["type"] == "GROUP_TEXT"
    assert answer["next"] is None


@pytest.mark.asyncio
async def test_an_advert_starts_at_its_sender(known, client):
    await hear(1000, FLOOD_ADVERT, "aa", bytes.fromhex(X) + b"\x01" * 80)
    assert named(await floods(client, 1000, 2000)) == [(1000, [("dd", "aa"), ("aa", "ff")])]


@pytest.mark.asyncio
async def test_no_link_over_an_unknown_repeater(known, client):
    await hear(1000, FLOOD_GROUP_TEXT, "aaccbb", b"\x11" * 10)
    assert named(await floods(client, 1000, 2000)) == [(1000, [("bb", "ff")])]


@pytest.mark.asyncio
async def test_a_packet_without_links_in_the_log_is_not_played(known, client):
    """An advert with a wrong signature proves no link; its copy is stored all the same."""
    await hear(1000, FLOOD_GROUP_TEXT, "aabb", b"\x11" * 10, logged=False)
    assert named(await floods(client, 1000, 2000)) == []


@pytest.mark.asyncio
async def test_a_contact_added_later_does_not_change_whose_the_code_was(known, client):
    await hear(1000, FLOOD_GROUP_TEXT, "aa", b"\x11" * 10)
    await ContactRepository.upsert(ContactUpsert(public_key=pk("aa1"), name="Later"))
    link_edges.reset_context()
    answer = await floods(client, 1000, 2000)
    assert answer["nodes"] == [A, ME]


@pytest.mark.asyncio
async def test_parts_join_without_loss_or_repeat(known, client):
    for i in range(7):
        # Two copies in the third second.
        await hear(1000 + i - (i > 2), FLOOD_GROUP_TEXT, "aa", bytes([i]) * 10)
    seen, start, parts = [], 1000, 0
    while start is not None:
        answer = await floods(client, start, 2000, limit=3)
        seen += [flood["packet"] for flood in answer["floods"]]
        start, parts = answer["next"], parts + 1
    assert len(seen) == len(set(seen)) == 7
    assert parts > 2


@pytest.mark.asyncio
async def test_the_end_is_not_included(known, client):
    await hear(1000, FLOOD_GROUP_TEXT, "aa", b"\x11" * 10)
    assert named(await floods(client, 900, 1000)) == []


def test_a_step_back_uses_the_node_that_was_found():
    # Two nodes with code aa: the one that has a link with bb is meant.
    other = pk("aa1")
    logged = [(other, ME), (A, B), (B, ME)]
    assert links_on_path(["aa", "bb"], None, ME, logged) == [(A, B), (B, ME)]


def test_without_an_own_key_the_rest_of_the_path_still_counts():
    assert links_on_path(["aa", "bb"], None, None, [(A, B)]) == [(A, B)]


def test_gaps():
    minute = 60
    assert gaps_between({0, 1, 2, 4, 7, 12}, 0, 13 * minute) == [
        PlaybackGap(start=8 * minute, end=12 * minute)
    ]
    # Also at both ends, never outside the range.
    assert gaps_between({10}, 30, 20 * minute + 5) == [
        PlaybackGap(start=30, end=10 * minute),
        PlaybackGap(start=11 * minute, end=20 * minute + 5),
    ]
    assert gaps_between(set(range(11)), 0, 11 * minute) == []


@pytest.mark.asyncio
async def test_the_span_starts_where_the_data_starts(known):
    now = 1_000_000
    await hear(now - 1800, FLOOD_GROUP_TEXT, "aa", b"\x11" * 10)
    await sample(known, *range(now - 1800, now - 900, 60), *range(now - 300, now + 1, 60))
    span = await playback_span(3, now)
    assert (span.start, span.end, span.oldest) == (now - 1800, now + 1, now - 1800)
    assert span.sampled is True
    [gap] = span.gaps
    assert gap.start == pytest.approx(now - 900, abs=60)
    assert gap.end == pytest.approx(now - 300, abs=60)


@pytest.mark.asyncio
async def test_the_span_goes_back_no_further_than_asked(known):
    now = 1_000_000
    await hear(now - 90_000, FLOOD_GROUP_TEXT, "aa", b"\x11" * 10)
    span = await playback_span(1, now)
    assert span.start == now + 1 - 3600
    assert span.oldest == now - 90_000
    # No statistics: silence and absence cannot be told apart, and it says so.
    assert span.sampled is False
    assert [(gap.start, gap.end) for gap in span.gaps] == [(span.start, span.end)]


@pytest.mark.asyncio
async def test_nothing_stored(test_db, client):
    answer = (await client.get("/api/links/playback")).json()
    assert answer["oldest"] is None
    assert answer["start"] == answer["end"]
    assert answer["gaps"] == []


@pytest.mark.asyncio
async def test_limits(test_db, client):
    for path in ("?hours=49", "?hours=0", "/floods?start=0&end=1&limit=1001", "/floods?start=0"):
        assert (await client.get(f"/api/links/playback{path}")).status_code == 422
