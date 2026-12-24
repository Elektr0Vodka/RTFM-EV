"""Room servers whose clock went back behind their own posts.

A room server stamps each post with its own clock and only sends a client the
posts newer than the client's cursor. When that clock jumps back (often a reboot
without a clock sync), new posts are older than the cursor and never arrive.

Read from stored data only, nothing is sent: the newest advert's timestamp is
the room's clock, and it is compared with the last post stored from the room. An
advert heard before that post arrived says nothing about a later jump. An advert
that was left out because its time was older than the last one taken counts
here too: its time is kept on the contact.
"""

from __future__ import annotations

from app.models import RoomClockStatus
from app.repository import MessageRepository
from app.repository.advert_events import AdvertEventRepository
from app.repository.contacts import ContactRepository

# How far behind its own post the room's clock must be. Both times come from the
# same clock, so this only has to absorb small corrections of that clock.
ROOM_CLOCK_MARGIN_SECONDS = 300

# When each room's history was last resynced. Posts stored before that no longer
# hold the radio's cursor up. Kept in memory: after a restart an old post counts
# again until the room sends a new one.
_resynced_at: dict[str, int] = {}


def mark_resynced(public_key: str, *, at: int) -> None:
    _resynced_at[public_key.lower()] = at


def reset_for_tests() -> None:
    _resynced_at.clear()


async def room_clock_status(public_key: str) -> RoomClockStatus:
    key = public_key.lower()
    # The last one stored, not the highest timestamp: a later post with an older
    # time can only arrive once the radio's cursor was reset.
    post = await MessageRepository.get_last_room_post(key, since=_resynced_at.get(key, 0))
    advert = await AdvertEventRepository.latest_clock_reading(key)
    # An advert with an older time than the newest one taken is not stored as an
    # advert event; the contact row keeps its time (migration _198). That is the
    # advert a room sends after its clock went back.
    contact = await ContactRepository.get_by_key(key)
    if (
        contact is not None
        and contact.advert_stale_at is not None
        and contact.advert_stale_timestamp is not None
        and (advert is None or contact.advert_stale_at > advert[1])
    ):
        advert = (contact.advert_stale_timestamp, contact.advert_stale_at)
    post_timestamp, received_at = post if post else (None, None)
    advert_timestamp, heard_at = advert if advert else (None, None)
    behind = (
        post is not None
        and advert is not None
        and advert[1] > post[1]
        and post[0] - advert[0] > ROOM_CLOCK_MARGIN_SECONDS
    )
    return RoomClockStatus(
        behind=behind,
        newest_post_timestamp=post_timestamp,
        advert_timestamp=advert_timestamp,
        advert_heard_at=heard_at,
    )
