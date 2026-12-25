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


async def _dm(key: str, *, at: int, outgoing: bool, acked: bool | None = None) -> None:
    """A direct message; one of ours is acknowledged unless ``acked`` is False."""
    msg_id = await MessageRepository.create(
        msg_type="PRIV",
        text=f"hello {at}",
        conversation_key=key,
        sender_timestamp=at,
        received_at=at,
        outgoing=outgoing,
    )
    if outgoing and acked is not False:
        await MessageRepository.increment_ack_count(msg_id)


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


@pytest.fixture
async def radio_of_100(test_db):
    # Capacity 100: the automatic tiers fill up to 80 places.
    await AppSettingsRepository.update(max_radio_contacts=100)
    return int(time.time())


def _names(residency: list[tuple[str, str]]) -> set[str]:
    return {name for name, _ in residency}


@pytest.mark.asyncio
async def test_new_keys_with_a_message_do_not_take_every_place(radio_of_100):
    now = radio_of_100
    for n in range(50):
        await _contact(n, f"Known {n}", first_seen=now - 90 * DAY, last_advert=now - 3600 - n)
    for n in range(50, 150):
        key = await _contact(n, f"Fresh {n}", first_seen=now - 60, last_advert=None)
        await _dm(key, at=now - 200 + n, outgoing=False)

    residency = await _residency()

    assert len(residency) == 80
    known = {f"Known {n}" for n in range(50)}
    assert known <= _names(residency)
    # What is left over still goes to the newest of the others.
    assert len(_names(residency) - known) == 30


@pytest.mark.asyncio
async def test_keys_a_day_old_do_not_push_out_long_known_people(radio_of_100):
    now = radio_of_100
    for n in range(50):
        key = await _contact(n, f"Old {n}", first_seen=now - 90 * DAY, last_advert=now - 5 * DAY)
        await _dm(key, at=now - 5 * DAY - n, outgoing=False)
    for n in range(50, 150):
        key = await _contact(n, f"Day-old {n}", first_seen=now - 25 * 3600, last_advert=None)
        await _dm(key, at=now - 200 + n, outgoing=False)

    residency = await _residency()

    assert len(residency) == 80
    assert {f"Old {n}" for n in range(50)} <= _names(residency)


@pytest.mark.asyncio
async def test_a_contact_from_the_radio_that_was_never_heard_counts_as_known(radio_of_100):
    now = radio_of_100
    # Read from the radio's own list: no first_seen yet.
    await ContactRepository.upsert(
        {"public_key": _key(200), "name": "From radio", "type": 1, "last_advert": now - 7200}
    )
    for n in range(100):
        await _contact(n, f"Fresh {n}", first_seen=now - 60, last_advert=now - 100 + n)

    assert "From radio" in _names(await _residency())


@pytest.mark.asyncio
async def test_places_are_not_left_empty_by_the_shares(radio_of_100):
    now = radio_of_100
    for n in range(100):
        await _contact(n, f"Fresh {n}", first_seen=now - 60, last_advert=now - 100 + n)

    assert len(await _residency()) == 80


@pytest.mark.asyncio
async def test_contacts_the_radio_added_itself_do_not_push_out_known_people(radio_of_100):
    now = radio_of_100
    for n in range(50):
        await _contact(n, f"Known {n}", first_seen=now - 90 * DAY, last_advert=now - 3600 - n)
    for n in range(50, 150):
        # As read from the radio's own list: never heard by the app, no first_seen.
        await ContactRepository.upsert(
            {"public_key": _key(n), "name": f"Radio {n}", "type": 1, "last_advert": now - n}
        )

    residency = await _residency()

    assert {f"Known {n}" for n in range(50)} <= _names(residency)
    # They share the places of new contacts: a quarter of 80.
    assert len([name for name in _names(residency) if name.startswith("Radio")]) == 30


@pytest.mark.asyncio
async def test_long_silent_contacts_do_not_block_active_ones(radio_of_100):
    now = radio_of_100
    for n in range(80):
        await _contact(n, f"Silent {n}", first_seen=now - 400 * DAY, last_advert=now - 300 * DAY)
    for n in range(80, 110):
        await _contact(n, f"Active {n}", first_seen=now - 20 * DAY, last_advert=now - 60)

    assert {f"Active {n}" for n in range(80, 110)} <= _names(await _residency())


@pytest.mark.asyncio
async def test_a_sent_row_nobody_acknowledged_is_not_a_contact_we_wrote_to(radio_of_100):
    now = radio_of_100
    for n in range(80):
        await _contact(n, f"Known {n}", first_seen=now - 90 * DAY, last_advert=now - 3600 - n)
    for n in range(80, 240):
        key = await _contact(n, f"Fresh {n}", first_seen=now - 60, last_advert=None)
        await _dm(key, at=now - 500 + n, outgoing=True, acked=False)

    residency = await _residency()

    assert len([name for name in _names(residency) if name.startswith("Known")]) == 60
    assert len([name for name in _names(residency) if name.startswith("Fresh")]) == 20
