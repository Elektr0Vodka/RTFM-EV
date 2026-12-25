"""Which contacts the two automatic tiers put on the radio first."""

import time

import pytest

from app.radio_sync import RESIDENCY_RECENT_ADVERT, RESIDENCY_RECENT_DM, get_radio_residency
from app.repository import AppSettingsRepository, ContactRepository, MessageRepository

DAY = 86400


def _key(n: int) -> str:
    return f"{n:02x}" * 32


async def _contact(n: int, name: str, *, first_seen: int, last_advert: int | None) -> str:
    key = _key(n)
    await ContactRepository.upsert(
        {
            "public_key": key,
            "name": name,
            "type": 1,
            "first_seen": first_seen,
            "last_advert": last_advert,
            "last_seen": last_advert or first_seen,
        }
    )
    return key


async def _dm(key: str, *, at: int, outgoing: bool) -> None:
    await MessageRepository.create(
        msg_type="PRIV",
        text=f"hello {at}",
        conversation_key=key,
        sender_timestamp=at,
        received_at=at,
        outgoing=outgoing,
    )


async def _residency() -> list[tuple[str, str]]:
    return [(contact.name or "", reason) for contact, reason in await get_radio_residency()]


@pytest.fixture
async def small_radio(test_db):
    # Capacity 5: the automatic tiers fill up to four places.
    await AppSettingsRepository.update(max_radio_contacts=5)
    return int(time.time())


@pytest.mark.asyncio
async def test_contacts_known_for_a_while_go_before_fresh_adverts(small_radio):
    now = small_radio
    await _contact(1, "Old friend", first_seen=now - 30 * DAY, last_advert=now - 3600)
    for n in range(2, 8):
        await _contact(n, f"New {n}", first_seen=now - 60, last_advert=now - 10 + n)

    names = await _residency()

    assert names[0] == ("Old friend", RESIDENCY_RECENT_ADVERT)
    assert len(names) == 4
    assert all(reason == RESIDENCY_RECENT_ADVERT for _, reason in names)
    # The places that are left go to the newest adverts, as before.
    assert [name for name, _ in names[1:]] == ["New 7", "New 6", "New 5"]


@pytest.mark.asyncio
async def test_people_we_wrote_to_go_before_people_who_only_wrote_to_us(small_radio):
    now = small_radio
    pal = await _contact(1, "Pal", first_seen=now - 60 * DAY, last_advert=None)
    await _dm(pal, at=now - 10 * DAY, outgoing=True)
    known = await _contact(2, "Known", first_seen=now - 60 * DAY, last_advert=None)
    await _dm(known, at=now - 5 * DAY, outgoing=False)
    for n in range(3, 9):
        key = await _contact(n, f"Stranger {n}", first_seen=now - 60, last_advert=None)
        await _dm(key, at=now - 10 + n, outgoing=False)

    names = await _residency()

    assert [name for name, _ in names] == ["Pal", "Known", "Stranger 8", "Stranger 7"]
    assert all(reason == RESIDENCY_RECENT_DM for _, reason in names)


@pytest.mark.asyncio
async def test_order_within_a_group_is_still_by_recency(small_radio):
    now = small_radio
    for n, age in ((1, 5), (2, 3), (3, 9)):
        await _contact(n, f"Known {n}", first_seen=now - 30 * DAY, last_advert=now - age * 3600)

    assert [name for name, _ in await _residency()] == ["Known 2", "Known 1", "Known 3"]
