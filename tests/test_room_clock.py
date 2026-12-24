"""Detecting a room server whose clock went back behind its own posts."""

import pytest

from app.repository import ContactRepository, MessageRepository
from app.repository.advert_events import AdvertEventRepository
from app.services import room_clock
from app.services.room_clock import ROOM_CLOCK_MARGIN_SECONDS, room_clock_status

ROOM = "ab" * 32
POST_TS = 1_800_000_000


@pytest.fixture(autouse=True)
def _forget_resyncs():
    room_clock.reset_for_tests()
    yield
    room_clock.reset_for_tests()


async def _post(sender_timestamp: int, received_at: int, *, txt_type: int = 2, outgoing=False):
    await MessageRepository.create(
        msg_type="PRIV",
        text=f"post {sender_timestamp}",
        conversation_key=ROOM,
        sender_timestamp=sender_timestamp,
        received_at=received_at,
        txt_type=txt_type,
        outgoing=outgoing,
    )


async def _advert(sender_timestamp: int, heard_at: int):
    await AdvertEventRepository.record(
        transmission_id=heard_at,
        public_key=ROOM,
        timestamp=heard_at,
        path_len=0,
        path_hex="",
        sender_timestamp=sender_timestamp,
    )


@pytest.mark.asyncio
async def test_no_data_is_not_behind(test_db):
    status = await room_clock_status(ROOM)

    assert status.behind is False
    assert status.newest_post_timestamp is None
    assert status.advert_timestamp is None


@pytest.mark.asyncio
async def test_flags_a_clock_behind_its_own_post(test_db):
    await _post(POST_TS, 1000)
    await _advert(POST_TS - 86400, 2000)

    status = await room_clock_status(ROOM)

    assert status.behind is True
    assert status.newest_post_timestamp == POST_TS
    assert status.advert_timestamp == POST_TS - 86400
    assert status.advert_heard_at == 2000


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("lag", "behind"),
    [(ROOM_CLOCK_MARGIN_SECONDS, False), (ROOM_CLOCK_MARGIN_SECONDS + 1, True)],
)
async def test_margin_edge(test_db, lag, behind):
    await _post(POST_TS, 1000)
    await _advert(POST_TS - lag, 2000)

    assert (await room_clock_status(ROOM)).behind is behind


@pytest.mark.asyncio
async def test_advert_heard_before_the_post_says_nothing(test_db):
    await _advert(POST_TS - 86400, 500)
    await _post(POST_TS, 1000)

    assert (await room_clock_status(ROOM)).behind is False


@pytest.mark.asyncio
async def test_clears_once_the_clock_is_past_the_post(test_db):
    await _post(POST_TS, 1000)
    await _advert(POST_TS - 86400, 2000)
    await _advert(POST_TS + 60, 3000)

    assert (await room_clock_status(ROOM)).behind is False


@pytest.mark.asyncio
async def test_own_posts_and_non_posts_are_ignored(test_db):
    await _post(POST_TS - 90000, 900)
    await _post(POST_TS, 1000, outgoing=True)
    await _post(POST_TS + 1, 1001, txt_type=0)
    await _advert(POST_TS - 86400, 2000)

    assert (await room_clock_status(ROOM)).behind is False


@pytest.mark.asyncio
async def test_clears_after_a_resync(test_db):
    await _post(POST_TS, 1000)
    await _advert(POST_TS - 86400, 2000)

    room_clock.mark_resynced(ROOM, at=2500)

    assert (await room_clock_status(ROOM)).behind is False


@pytest.mark.asyncio
async def test_flags_again_when_the_clock_goes_back_after_a_resync(test_db):
    await _post(POST_TS, 1000)
    room_clock.mark_resynced(ROOM, at=2500)
    await _post(POST_TS - 80000, 2600)
    await _advert(POST_TS - 86400, 3000)

    status = await room_clock_status(ROOM)

    assert status.behind is True
    assert status.newest_post_timestamp == POST_TS - 80000


@pytest.mark.asyncio
async def test_a_later_post_with_an_older_time_clears_it(test_db):
    """Such a post can only arrive once the radio's cursor was reset."""
    await _post(POST_TS, 1000)
    await _post(POST_TS - 86400, 2000)
    await _advert(POST_TS - 86000, 3000)

    assert (await room_clock_status(ROOM)).behind is False


@pytest.mark.asyncio
async def test_route_reports_status_without_a_radio(test_db, client):
    await ContactRepository.upsert({"public_key": ROOM, "name": "Room", "type": 3})
    await _post(POST_TS, 1000)
    await _advert(POST_TS - 86400, 2000)

    response = await client.get(f"/api/contacts/{ROOM}/room/clock")

    assert response.status_code == 200
    assert response.json() == {
        "behind": True,
        "newest_post_timestamp": POST_TS,
        "advert_timestamp": POST_TS - 86400,
        "advert_heard_at": 2000,
    }


@pytest.mark.asyncio
async def test_route_rejects_a_non_room(test_db, client):
    await ContactRepository.upsert({"public_key": ROOM, "name": "Node", "type": 1})

    response = await client.get(f"/api/contacts/{ROOM}/room/clock")

    assert response.status_code == 400
