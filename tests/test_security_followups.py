"""Small follow-ups: who counts as written to, the clock vote, trail shares, name caps."""

import time
from unittest.mock import patch

import pytest

from app.models import TrackerPosition
from app.radio_sync import get_radio_residency
from app.repository import (
    AppSettingsRepository,
    ChannelRepository,
    ContactRepository,
    MessageRepository,
)
from app.repository.chat_words import ChatWordsRepository
from app.repository.trackers import TrackerRepository
from app.routers import trackers as trackers_router
from app.services import chat_words
from app.services.chat_words import chat_word_learner
from app.services.ingest_guard import IngestGuard

DAY = 86400
KEY_OPS = "AB" * 16


def _key(n: int) -> str:
    return f"{n:02x}" * 32


async def _dm(key: str, *, outgoing: bool, sent_here: bool = False, at: int = 100) -> None:
    await MessageRepository.create(
        msg_type="PRIV",
        text=f"hi {outgoing} {at}",
        conversation_key=key,
        sender_timestamp=at,
        received_at=at,
        outgoing=outgoing,
        sent_here=sent_here,
    )


@pytest.mark.asyncio
async def test_a_relationship_needs_a_message_this_app_sent(test_db):
    for n, name in ((1, "Written to"), (2, "Heard on air")):
        await ContactRepository.upsert({"public_key": _key(n), "name": name, "type": 1})
        await _dm(_key(n), outgoing=False, at=50)
    await _dm(_key(1), outgoing=True, sent_here=True)
    await _dm(_key(2), outgoing=True, sent_here=False)

    related = [name for name, _ in await ContactRepository.related_client_names()]

    assert related == ["Written to"]


def test_new_nodes_do_not_turn_the_clock_vote():
    guard = IngestGuard()
    now = 1_800_000_000
    for n in range(20):
        guard.note_advert_clock(_key(n), now, now, known=True)
    for n in range(20, 60):
        guard.note_advert_clock(_key(n), now + 7 * DAY, now, known=False)

    assert guard.clock_agrees_with_mesh(300) is True


def test_the_clock_vote_waits_for_known_nodes():
    guard = IngestGuard()
    now = 1_800_000_000
    for n in range(40):
        guard.note_advert_clock(_key(n), now, now, known=False)

    assert guard.clock_agrees_with_mesh(300) is False


@pytest.mark.asyncio
async def test_keyless_fixes_do_not_take_the_trail_of_keyed_trackers(test_db, monkeypatch):
    monkeypatch.setattr(trackers_router, "POSITION_LIMIT", 10)
    monkeypatch.setattr(trackers_router, "KEYLESS_POSITION_LIMIT", 4)
    await AppSettingsRepository.update(keyless_tracker_reports=True)
    now = int(time.time())
    for n in range(8):  # older keyed fixes
        await TrackerRepository.add_position(
            TrackerPosition(
                source="meshcoreng",
                identity="keyed",
                lat=1,
                lon=1,
                received_at=now - 1000 + n,
                channel_key="AA",
            )
        )
    for n in range(30):  # newer fixes without a key
        await TrackerRepository.add_position(
            TrackerPosition(
                source="meshcoreng",
                identity=f"k{n}",
                lat=1,
                lon=1,
                received_at=now - 100 + n,
                channel_key=None,
            )
        )

    shown = await trackers_router.list_trackers(
        since=None, until=None, latest_per_identity=False, source=None, identity=None
    )

    keyed = [p for p in shown.positions if p.channel_key is not None]
    # Ten places, four of them for fixes without a key: six stay for the keyed trail.
    assert len(keyed) == 6
    assert len(shown.positions) - len(keyed) == 4
    assert shown.truncated is True
    assert [p.received_at for p in shown.positions] == sorted(
        (p.received_at for p in shown.positions), reverse=True
    )


async def _chat(test_db, text: str, at: int) -> None:
    await test_db.conn.execute(
        "INSERT INTO messages (type, conversation_key, text, received_at, outgoing, sender_name) "
        "VALUES ('CHAN', ?, ?, ?, 0, 'Alice')",
        (KEY_OPS, f"Alice: {text}", at),
    )
    await test_db.conn.commit()


@pytest.fixture
async def learner(test_db, tmp_path, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "database_path", str(tmp_path / "meshcore.db"))
    await ChannelRepository.upsert(key=KEY_OPS, name="#ops")
    chat_word_learner.reset()
    yield chat_word_learner
    chat_word_learner.reset()


@pytest.mark.asyncio
async def test_channel_names_have_a_total_cap(test_db, learner, monkeypatch):
    monkeypatch.setattr(chat_words, "MAX_MENTION_NAMES", 5)
    now = int(time.time())
    for n in range(9):
        await _chat(test_db, f"kom naar #naam{n:02d}", now - 7200 - n * 3600)

    await learner.learn_once()
    names = await ChatWordsRepository.mention_names()
    assert len(names) == 5

    # A name that is already counted still counts on.
    await _chat(test_db, f"weer #{names[0]}", now - 7000)
    await _chat(test_db, "en #nieuwenaam", now - 7000)
    await learner.learn_once()
    assert len(await ChatWordsRepository.mention_names()) == 5


@pytest.mark.asyncio
async def test_a_name_used_again_in_a_later_hour_is_taken_then(test_db, learner, monkeypatch):
    monkeypatch.setattr(chat_words, "NEW_MENTIONS_PER_HOUR", 3)
    monkeypatch.setattr(learner, "_mention_budget", chat_words.ArrivalBudget(3))
    now = int(time.time())
    busy_hour = now - 10 * 3600
    for n in range(3):
        await _chat(test_db, f"#druk{n} #druk{n}", busy_hour + n)
    await _chat(test_db, "kom naar #echt", busy_hour + 10)
    await _chat(test_db, "kom ook naar #echt", busy_hour + 4000)  # the next hour

    await learner.learn_once()

    assert "echt" in await ChatWordsRepository.mention_names()


@pytest.mark.asyncio
async def test_the_radio_fill_reads_the_direct_messages_once(test_db):
    await AppSettingsRepository.update(max_radio_contacts=20)
    now = int(time.time())
    for n in range(1, 7):
        await ContactRepository.upsert(
            {
                "public_key": _key(n),
                "name": f"C{n}",
                "type": 1,
                "first_seen": now - 40 * DAY,
                "last_seen": now - 60,
                "last_advert": now - 60,
            }
        )
        await _dm(_key(n), outgoing=False, at=now - n)
    await _dm(_key(1), outgoing=True, sent_here=True, at=now)

    real = ContactRepository.get_dm_active_non_repeater_groups
    calls = []

    async def counted(*args, **kwargs):
        calls.append(1)
        return await real(*args, **kwargs)

    with patch.object(ContactRepository, "get_dm_active_non_repeater_groups", counted):
        residency = await get_radio_residency()

    assert len(calls) == 1
    names = [contact.name for contact, _ in residency]
    assert names[0] == "C1" and set(names) == {f"C{n}" for n in range(1, 7)}
