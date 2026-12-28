"""GET /api/messages/days: messages of one conversation per local day (chat jump rail)."""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from app.repository import AppSettingsRepository, MessageRepository, messages

KEY = "ABC123DEF456ABC123DEF456ABC12345"
OTHER = "FFF123DEF456ABC123DEF456ABC12345"
DM = "aa" * 32
AMSTERDAM = "Europe/Amsterdam"


def at(zone: str, *parts: int) -> int:
    return int(datetime(*parts, tzinfo=ZoneInfo(zone)).timestamp())


async def store(received_at: int, key: str = KEY, msg_type: str = "CHAN", **columns) -> int:
    message_id = await MessageRepository.create(
        msg_type=msg_type,
        text=f"Alice: {received_at} {columns}",
        conversation_key=key,
        sender_timestamp=received_at,
        received_at=received_at,
        outgoing=bool(columns.pop("outgoing", False)),
        sender_name=columns.pop("sender_name", "Alice"),
    )
    assert message_id is not None
    for column, value in columns.items():
        async with messages.db.tx() as conn:
            await conn.execute(
                f"UPDATE messages SET {column} = ? WHERE id = ?", (value, message_id)
            )
    return message_id


async def days(client, key: str = KEY, msg_type: str = "CHAN", tz: str | None = AMSTERDAM):
    params = {"type": msg_type, "conversation_key": key} | ({"tz": tz} if tz else {})
    response = await client.get("/api/messages/days", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def brief(body) -> list[tuple[int, int]]:
    return [(day["first_id"], day["count"]) for day in body["days"]]


@pytest.mark.asyncio
async def test_counts_per_local_day_oldest_first(test_db, client):
    late = await store(at(AMSTERDAM, 2026, 12, 1, 23, 50))
    after_midnight = await store(at(AMSTERDAM, 2026, 12, 2, 0, 5))
    await store(at(AMSTERDAM, 2026, 12, 2, 18, 0))
    # Stored later, received earlier: the first message of the day is by time.
    earlier = await store(at(AMSTERDAM, 2026, 12, 2, 0, 1))
    last = await store(at(AMSTERDAM, 2026, 12, 9, 12, 0))
    elsewhere = await store(at(AMSTERDAM, 2026, 12, 9, 12, 0), key=OTHER)
    body = await days(client)
    assert brief(body) == [(late, 1), (earlier, 3), (last, 1)]
    assert body["days"][1]["first_at"] == at(AMSTERDAM, 2026, 12, 2, 0, 1)
    assert after_midnight != earlier
    assert body["last_id"] == elsewhere


@pytest.mark.asyncio
async def test_days_follow_the_zone(test_db, client):
    """22:30 and 23:30 UTC are one day in UTC and two in Amsterdam and in Kolkata (+5:30)."""
    first = await store(at("UTC", 2026, 12, 1, 18, 10))
    await store(at("UTC", 2026, 12, 1, 18, 25))
    third = await store(at("UTC", 2026, 12, 1, 18, 40))
    fourth = await store(at("UTC", 2026, 12, 1, 23, 30))
    assert brief(await days(client, tz=None)) == [(first, 4)]
    assert brief(await days(client, tz="No/Such_Zone")) == [(first, 4)]
    assert brief(await days(client)) == [(first, 3), (fourth, 1)]
    assert brief(await days(client, tz="Asia/Kolkata")) == [(first, 2), (third, 2)]


@pytest.mark.asyncio
async def test_day_of_25_hours_stays_one_day(test_db, client):
    midnight = at(AMSTERDAM, 2026, 10, 25, 0, 0)
    first = await store(midnight)
    await store(midnight + 24 * 3600 + 1800)  # 23:30, after the clock went back
    monday = await store(midnight + 25 * 3600)
    assert brief(await days(client)) == [(first, 2), (monday, 1)]


@pytest.mark.asyncio
async def test_leaves_out_what_the_chat_hides(test_db, client):
    noon = at(AMSTERDAM, 2026, 12, 1, 12, 0)
    await store(noon, sender_name="Blocked")
    await store(noon + 1, spam=1)
    await store(noon + 2, duplicate=1)
    await store(noon + 3, malformed=1)
    shown = await store(noon + 4)
    own = await store(noon + 5, outgoing=True, spam=1)
    assert brief(await days(client))[0][1] == 6
    await AppSettingsRepository.update(
        blocked_names=["Blocked"], hide_spam=True, hide_duplicates=True, hide_malformed=True
    )
    assert brief(await days(client)) == [(shown, 2)]
    assert own > shown


@pytest.mark.asyncio
async def test_direct_messages_and_empty_chats(test_db, client):
    own = await store(at(AMSTERDAM, 2026, 12, 1, 12, 0), key=DM, msg_type="PRIV", outgoing=True)
    assert brief(await days(client, DM.upper(), "PRIV")) == [(own, 1)]
    assert await days(client, OTHER) == {"days": [], "last_id": 0}
    bad = await client.get("/api/messages/days", params={"type": "X", "conversation_key": KEY})
    assert bad.status_code == 422
