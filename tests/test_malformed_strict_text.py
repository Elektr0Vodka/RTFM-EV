"""Optional stricter malformed check for short random text (migration _218).

The normal text rule needs two scripts or an invalid character, so a handful of
random characters often passes on the text and was only flagged by its clock.
"""

import aiosqlite
import pytest

from app.malformed import is_malformed_channel_message, is_short_random_text, malformed_reason
from app.migrations._218_add_malformed_strict_text import migrate
from app.repository import AppSettingsRepository, ChannelRepository, MessageRepository
from app.routers.settings import AppSettingsUpdate, update_settings
from app.services.messages import create_fallback_channel_message

KEY = "EE" * 16
NOW = 1793800000

# Seen on air in October 2026, flagged only because the clock was never set.
RANDOM = [
    "©⁙·",
    "⛮Ď☎",
    "\u2065ќ⛭‡",
    "ョ🏾\U0002b623ヱ²⚡",
    "ψ®☣",
    "Π⁷ο",
    "ま\U0001e020®⛭",
    "う\u2028ホ",
    "⛥ż\u2029",
    "©⁐⁰ヮる",
    "😟♆Ĺ",
    "\u038d☥γ‘",
    "😙ū♰ª¡ÅœÇų",
    "😳⁻Â\u2069⛖",
    "ц©®",
]
# Stored on the same node with a good clock, plus ordinary short text.
GENUINE = [
    "....",
    "✅✅✅",
    "☕️☕️☕️",
    "🕰🧃🦜✅️",
    "(ʘ‿ʘ)",
    "(づ｡◕‿‿◕｡)づ",
    "ต^>⩊<^ ต",
    "≽^•⩊•^≼",
    "🙂‍↕️",
    "Доброго дня",
    "Привет ❤️",
    "Да ☀️",
    "Да…",
    "ﻕﻗﺑﻎ",
    "日本語。",
    "はい♪",
    "ツ",
    "ʕ•ᴥ•ʔ",
    "73 ©®ψ",
    "ok ⛮Ď☎",
    "é",
    "ça ☎ ü",
    "",
]


@pytest.mark.parametrize("text", RANDOM)
def test_short_random_text_is_seen(text):
    assert is_short_random_text(text)
    assert is_malformed_channel_message(text, NOW, NOW, strict_text=True)
    assert malformed_reason(text, NOW, NOW, strict_text=True) == "text"


@pytest.mark.parametrize("text", RANDOM)
def test_only_with_the_option_on(text):
    assert not is_malformed_channel_message(text, NOW, NOW)


@pytest.mark.parametrize("text", GENUINE)
def test_ordinary_short_text_is_left_alone(text):
    assert not is_short_random_text(text)


async def ingest(sender, body):
    return await create_fallback_channel_message(
        conversation_key=KEY,
        message_text=body,
        sender_timestamp=NOW,
        received_at=NOW,
        path=None,
        path_len=None,
        txt_type=0,
        sender_name=sender,
        channel_name="#public",
        broadcast_fn=lambda *args, **kwargs: None,
    )


async def flags():
    return {
        m.text: m.malformed for m in await MessageRepository.get_all(conversation_key=KEY, limit=50)
    }


@pytest.mark.asyncio
async def test_off_by_default_and_used_at_ingest(test_db):
    await ChannelRepository.upsert(key=KEY, name="#public")
    assert (await AppSettingsRepository.get()).malformed_strict_text is False
    assert (await ingest("A", RANDOM[0])).malformed is False
    await AppSettingsRepository.update(malformed_strict_text=True)
    assert (await ingest("B", RANDOM[1])).malformed is True


@pytest.mark.asyncio
async def test_switching_it_checks_stored_messages_again(test_db):
    await ChannelRepository.upsert(key=KEY, name="#public")
    await ingest("A", RANDOM[0])
    await ingest("B", "Доброго дня")
    await ingest("C", "ヂχРıкけ")  # malformed with or without the option
    assert await flags() == {
        f"A: {RANDOM[0]}": False,
        "B: Доброго дня": False,
        "C: ヂχРıкけ": True,
    }
    result = await update_settings(AppSettingsUpdate(malformed_strict_text=True))
    assert result.malformed_strict_text is True
    assert (await flags())[f"A: {RANDOM[0]}"] is True
    await update_settings(AppSettingsUpdate(malformed_strict_text=False))
    assert await flags() == {
        f"A: {RANDOM[0]}": False,
        "B: Доброго дня": False,
        "C: ヂχРıкけ": True,
    }


@pytest.mark.asyncio
async def test_migration_adds_the_setting_once():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)  # no table yet
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
        await migrate(conn)
        await migrate(conn)
        cursor = await conn.execute("SELECT malformed_strict_text FROM app_settings")
        assert (await cursor.fetchone())[0] == 0
