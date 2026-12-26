"""Who a channel message is tied to, and which copies of our own message count as heard."""

import pytest

from app.decoder import parse_advertisement
from app.repository import ChannelRepository, ContactRepository, MessageRepository
from app.services import messages as messages_service
from app.services.messages import (
    create_fallback_channel_message,
    create_message_from_decrypted,
    create_outgoing_channel_message,
)

CHAN = "AB" * 16
ALICE = "1a2b" + "c3" * 30
NOW = 1_800_000_000
INVISIBLE = "Al\u200bice\u202e"  # zero-width space, right-to-left override


def _noop(*_args, **_kwargs) -> None:
    return None


@pytest.fixture
async def alice(test_db):
    await ChannelRepository.upsert(key=CHAN, name="Team")
    await ContactRepository.upsert({"public_key": ALICE, "name": "Alice", "type": 1})


@pytest.fixture
def sightings(monkeypatch):
    seen: list[str] = []

    async def record(public_key, _seen_at):
        seen.append(public_key)

    import app.services.radio_sightings as radio_sightings

    monkeypatch.setattr(radio_sightings, "record_contact_sighting", record)
    monkeypatch.setattr(messages_service, "record_contact_sighting", record, raising=False)
    return seen


def _advert(name: str) -> bytes:
    # public key, timestamp, signature, flags (has name, chat node), name
    return bytes(32) + bytes(4) + bytes(64) + bytes([0x81]) + name.encode()


async def _channel_message(sender: str | None, text: str = "hello", **extra) -> int | None:
    args = {
        "packet_id": 1,
        "channel_key": CHAN,
        "sender": sender,
        "message_text": text,
        "timestamp": NOW,
        "received_at": NOW,
        "path": "aa",
        "path_len": 1,
        "broadcast_fn": _noop,
    }
    args.update(extra)
    return await create_message_from_decrypted(**args)


def test_advert_name_is_kept_as_it_was_sent():
    advert = parse_advertisement(_advert("Al\u200bice"))
    assert advert is not None
    assert advert.name == "Al\u200bice"


@pytest.mark.asyncio
async def test_sender_name_is_stored_as_it_was_sent(test_db, alice):
    msg_id = await _channel_message(INVISIBLE)

    message = await MessageRepository.get_by_id(msg_id)
    # The stored name is the prefix of the text, as everywhere else in the app.
    assert message.sender_name == INVISIBLE
    assert message.text == f"{INVISIBLE}: hello"
    assert await _channel_message(INVISIBLE, path="bb") is None


async def _shown(blocked_names: list[str]) -> list[str]:
    rows = await MessageRepository.get_all(
        msg_type="CHAN", conversation_key=CHAN, blocked_names=blocked_names
    )
    return sorted(row.text for row in rows)


@pytest.mark.parametrize(
    ("sent", "blocked"),
    [
        ("Spam\u200bmer", "Spam\u200bmer"),  # an entry saved as it was sent
        ("Spam\u200bmer", "Spammer"),  # an entry typed as it reads
        ("Spammer", "Spam\u200bmer"),
        ("Bot  1", "Bot  1"),
        ("Bot  1", "Bot 1"),
        ("Bot\u00a01", "Bot  1"),
        ("Al\u034fice", "Alice"),  # an invisible combining mark
        ("A\ufe0flice", "Alice"),  # a variation selector on a letter
        ("Al\u17b4ice", "Alice"),
        ("A\U000e0100lice", "Alice"),
    ],
)
@pytest.mark.asyncio
async def test_a_blocked_name_hides_every_way_of_writing_it(test_db, alice, sent, blocked):
    await _channel_message(sent)
    await _channel_message("Carol", packet_id=2)

    assert await _shown([blocked]) == ["Carol: hello"]
    assert len(await _shown([])) == 2


@pytest.mark.parametrize(
    ("sent", "blocked"),
    [("[NL] B\u200bob", "[NL] Bob"), ("[NL] Bob", "[NL] Bob"), ("[NL] Bob", "[NL] B\u200bob")],
)
@pytest.mark.asyncio
async def test_a_blocked_name_with_brackets_is_hidden_too(test_db, alice, sent, blocked):
    # The decoder gives such a name no sender; chat shows the prefix of the text.
    await create_fallback_channel_message(
        conversation_key=CHAN,
        message_text=f"{sent}: hello",
        sender_timestamp=NOW,
        received_at=NOW,
        path=None,
        path_len=None,
        txt_type=0,
        sender_name=None,
        channel_name="Team",
        broadcast_fn=_noop,
    )

    assert await _shown([blocked]) == []
    assert len(await _shown(["Somebody else"])) == 1


@pytest.mark.asyncio
async def test_a_name_pattern_sees_the_name_as_it_reads_and_as_it_was_sent(test_db, alice):
    from app.name_filter import name_matches

    assert name_matches("Bot\u200b257", [r"Bot\d+"])
    assert name_matches("Bot  1", [r"Bot  1"])  # a pattern saved for the name as sent
    assert name_matches("Bot  1", [r"Bot 1"])
    assert not name_matches("Robot 1", [r"Bot 1"])


@pytest.mark.asyncio
async def test_a_listed_bot_is_found_however_its_name_is_written(test_db, alice, monkeypatch):
    from app.services.bot_lists import bot_lists

    monkeypatch.setattr(bot_lists, "_names", frozenset({"Weather Bot"}))
    monkeypatch.setattr(bot_lists, "_name_keys", frozenset({"Weather Bot"}))

    assert bot_lists.is_bot("Weather\u00a0Bot", None)
    assert bot_lists.is_bot("Weather Bot", None)
    assert not bot_lists.is_bot("Weather Bot 2", None)


@pytest.mark.asyncio
async def test_push_is_held_back_for_a_blocked_name_however_written(test_db):
    from app.push.manager import _is_blocked

    message = {"type": "CHAN", "sender_name": "Spam\u200bmer", "text": "Spam\u200bmer: hi"}
    assert _is_blocked(message, None, ["Spammer"])
    assert not _is_blocked(message, None, ["Somebody"])


@pytest.mark.asyncio
async def test_fanout_text_still_has_its_prefix_taken_off_once(test_db, alice):
    from app.fanout.base import get_fanout_message_text

    msg_id = await _channel_message("Bob  1")
    message = await MessageRepository.get_by_id(msg_id)

    assert get_fanout_message_text(message.model_dump()) == "hello"


@pytest.mark.asyncio
async def test_a_name_match_is_no_sighting_of_the_contact(test_db, alice, sightings):
    msg_id = await _channel_message("Alice")

    message = await MessageRepository.get_by_id(msg_id)
    assert message.sender_key == ALICE  # still tied to the contact of that name
    assert sightings == []


@pytest.mark.asyncio
async def test_a_message_with_a_valid_signature_is_a_sighting(
    test_db, alice, sightings, monkeypatch
):
    from types import SimpleNamespace

    async def valid(*_args, **_kwargs):
        return SimpleNamespace(status="valid", signer_key=ALICE)

    monkeypatch.setattr(messages_service, "verify_channel_signature", valid)

    assert await _channel_message("Alice") is not None
    assert sightings == [ALICE]


@pytest.mark.asyncio
async def test_fallback_message_is_no_sighting_either(test_db, alice, sightings):
    message = await create_fallback_channel_message(
        conversation_key=CHAN,
        message_text="hello",
        sender_timestamp=NOW,
        received_at=NOW,
        path=None,
        path_len=None,
        txt_type=0,
        sender_name=INVISIBLE,
        channel_name="Team",
        broadcast_fn=_noop,
    )

    assert message is not None
    assert sightings == []


async def _own_message() -> int:
    message = await create_outgoing_channel_message(
        conversation_key=CHAN,
        text="Me: on my way",
        sender_timestamp=NOW,
        received_at=NOW,
        sender_name="Me",
        sender_key=None,
        channel_name="Team",
        broadcast_fn=_noop,
        broadcast=False,
    )
    assert message is not None
    return message.id


async def _acked(message_id: int) -> int:
    message = await MessageRepository.get_by_id(message_id)
    return message.acked


@pytest.mark.asyncio
async def test_copy_of_our_message_without_a_repeater_is_no_echo(test_db, alice):
    message_id = await _own_message()

    assert await _channel_message("Me", "on my way", path="", path_len=0) is None

    assert await _acked(message_id) == 0


@pytest.mark.asyncio
async def test_copy_through_a_repeater_is_an_echo(test_db, alice):
    message_id = await _own_message()

    assert await _channel_message("Me", "on my way", path="aa", path_len=1) is None
    assert await _channel_message("Me", "on my way", path="aa", path_len=1) is None  # same route
    assert await _channel_message("Me", "on my way", path="bb", path_len=1) is None

    assert await _acked(message_id) == 2


@pytest.mark.asyncio
async def test_a_reply_still_finds_a_message_from_a_name_with_two_spaces(test_db, alice):
    from app.services.messages import resolve_reply_anchor

    msg_id = await _channel_message("Bob  1", timestamp=NOW - 60)

    anchor = await resolve_reply_anchor(CHAN, "Bob  1", NOW - 60)

    assert anchor is not None and anchor[0] == msg_id


# --- second review round ----------------------------------------------------


@pytest.mark.parametrize(
    ("sent", "blocked"),
    [
        ("Cafe\u200b\u0301", "Caf\u00e9"),  # an accent behind something invisible
        ("\U0001f600\ufe0f Bot", "\U0001f600 Bot"),  # a selector on an emoji
        ("\u2764 Bob", "\u2764\ufe0f Bob"),
        ("Bot~\ufe0f1", "Bot~1"),
        ("\U0001f3f4\U000e0067\U000e0062 Bob", "\U0001f3f4 Bob"),  # tags after a flag
        ("\U0001f600\u200d\U0001f600", "\U0001f600\U0001f600"),  # a joiner between symbols
        ("Bo\ufff9b", "Bob"),
    ],
)
@pytest.mark.asyncio
async def test_more_ways_of_writing_a_blocked_name(test_db, alice, sent, blocked):
    await _channel_message(sent)

    assert await _shown([blocked]) == []


@pytest.mark.asyncio
async def test_unblocking_a_name_lifts_the_block_however_it_was_saved(test_db):
    from app.repository import AppSettingsRepository

    await AppSettingsRepository.update(blocked_names=["Spammer", "Other"])

    settings = await AppSettingsRepository.toggle_blocked_name("Spam\u200bmer")
    assert settings.blocked_names == ["Other"]

    settings = await AppSettingsRepository.toggle_blocked_name("Spam\u200bmer")
    assert settings.blocked_names == ["Other", "Spam\u200bmer"]


@pytest.mark.asyncio
async def test_never_a_bot_holds_however_the_list_writes_the_name(test_db, monkeypatch):
    from app.repository.bot_lists import BotListRepository
    from app.services.bot_lists import bot_lists

    async def exceptions():
        return ["Weather Bot"]

    async def entries():
        return [("Weather  Bot", None), ("Other Bot", None)]

    async def forward():
        return ["Weather\u00a0Bot", "Other Bot"]

    monkeypatch.setattr(BotListRepository, "exceptions", exceptions)
    monkeypatch.setattr(BotListRepository, "enabled_entries", entries)
    monkeypatch.setattr(BotListRepository, "forward_names", forward)
    monkeypatch.setattr(bot_lists, "_hand_over", lambda: None)
    await bot_lists.refresh()

    assert not bot_lists.is_bot("Weather Bot", None)
    assert not bot_lists.is_bot("Weather  Bot", None)
    assert bot_lists.is_bot("Other Bot", None)
    assert bot_lists.forward_names() == ["Other Bot"]
    bot_lists.reset()


def test_a_blocked_sender_raises_no_alarm_however_the_name_is_written():
    from app.services.distress import is_blocked_sender

    message = {"type": "CHAN", "sender_name": "Mal\u200blory", "text": "Mal\u200blory: SOS"}
    assert is_blocked_sender(message, [], ["Mallory"])
    bracketed = {"type": "CHAN", "sender_name": None, "text": "[NL] B\u200bob: SOS"}
    assert is_blocked_sender(bracketed, [], ["[NL] Bob"])
    assert not is_blocked_sender(message, [], ["Alice"])


# --- third review round -----------------------------------------------------


@pytest.mark.parametrize("blank", ["\u2800", "\u200b", "\u3164"])
def test_a_blocked_name_of_only_invisible_characters_still_blocks(blank):
    from app.mesh_names import name_listed
    from app.push.manager import _is_blocked
    from app.services.distress import is_blocked_sender

    message = {"type": "CHAN", "sender_name": blank, "text": f"{blank}: hi"}
    assert name_listed(blank, [blank])
    assert _is_blocked(message, None, [blank])
    assert is_blocked_sender(message, [], [blank])
    assert not _is_blocked(message, None, ["Alice"])


@pytest.mark.asyncio
async def test_a_long_block_list_still_reads_unread_counts(test_db, alice):
    await _channel_message("Spammer 4999")
    await _channel_message("Carol", packet_id=2)
    names = [f"Spammer {n}" for n in range(5000)]

    assert await _shown(names) == ["Carol: hello"]
    await MessageRepository.get_unread_counts(blocked_names=names)


@pytest.mark.asyncio
async def test_a_blocked_name_with_a_nul_in_it_is_hidden(test_db, alice):
    await _channel_message("Spam\x00mer")
    await _channel_message("Spam\x00\u200bmer", packet_id=2)
    await _channel_message("Carol", packet_id=3)

    assert await _shown(["Spammer"]) == ["Carol: hello"]


def test_a_pattern_written_with_an_emoji_matches_the_name_as_it_is_shown():
    from app.name_filter import name_matches

    assert name_matches("\u2764\ufe0f B\u200bot1", ["\u2764\ufe0f Bot.*"])
    assert name_matches("\u2764\ufe0f Bot1", ["\u2764 Bot.*"])
    assert not name_matches("\u2764\ufe0f Robot1", ["\u2764\ufe0f Bot.*"])


@pytest.mark.asyncio
async def test_never_a_bot_holds_in_the_statistics_however_the_list_writes_the_name(test_db):
    from app.repository.filter_stats import FilterStatsRepository

    await test_db.conn.execute(
        "INSERT INTO bot_lists (id, name, source, enabled, created_at) "
        "VALUES (1, 'L', 'local', 1, 1)"
    )
    await test_db.conn.executemany(
        "INSERT INTO bot_list_entries (list_id, name) VALUES (1, ?)",
        [("Bob\u200b",), ("Other Bot",), ("\u200b",)],
    )
    await test_db.conn.execute("INSERT INTO bot_exceptions (name) VALUES ('Bob')")
    await test_db.conn.commit()

    names, _keys = await FilterStatsRepository.bot_attribution()

    # "Bob" is excepted however the list writes it. The entry of which nothing
    # is seen is listed and not excepted, so it counts, as in chat.
    assert set(names) == {"Other Bot", "\u200b"}


# --- follow-ups -------------------------------------------------------------


@pytest.mark.asyncio
async def test_never_a_bot_holds_for_a_name_with_nothing_visible_in_it(test_db, monkeypatch):
    from app.repository.bot_lists import BotListRepository
    from app.services.bot_lists import bot_lists

    async def exceptions():
        return ["\u200b"]

    async def entries():
        return [("\u200b", None), ("\u2800", None)]

    async def forward():
        return ["\u200b", "\u2800"]

    monkeypatch.setattr(BotListRepository, "exceptions", exceptions)
    monkeypatch.setattr(BotListRepository, "enabled_entries", entries)
    monkeypatch.setattr(BotListRepository, "forward_names", forward)
    monkeypatch.setattr(bot_lists, "_hand_over", lambda: None)
    await bot_lists.refresh()

    assert not bot_lists.is_bot("\u200b", None)
    assert bot_lists.is_bot("\u2800", None)
    assert bot_lists.forward_names() == ["\u2800"]
    bot_lists.reset()


@pytest.mark.parametrize(
    ("name", "pattern"),
    [
        ("\u2764 Bot1", "\u2764\ufe0f Bot.*"),  # the pattern has the colour selector
        ("\u2764\ufe0f Bot1", "\u2764 Bot.*"),
        ("Caf\u00e9 7", "Cafe\u0301 \\d"),  # the pattern writes the accent apart
        ("Bot\u00a012", "Bot \\d+"),  # another kind of space in the name
        ("Bo\u200bt 12", "Bot \\d+"),
    ],
)
def test_a_pattern_is_read_like_a_name(name, pattern):
    from app.name_filter import name_matches

    assert name_matches(name, [pattern])
    assert not name_matches("X" + name, [pattern])


@pytest.mark.parametrize(
    ("pattern", "name"),
    [
        (".*\u200b.*", "Alice"),  # a pattern for names that hold a zero-width space
        (".*\u2800.*", "Alice"),
        ("\u200b.*", "Alice"),
        (".*[\u200b-\u200f].*", "Jan-Piet"),  # a class of invisible characters
        (".*\u00a0.*", "Jan de Vries"),  # a pattern for a no-break space
        ("Bot ?\u2764\ufe0f?", "Bot"),  # the selector is what is optional
        ("Cafe\u0301?", "Caf"),  # the accent is what is optional
        ("Bot[ \u00a0]1", "Bot1"),
    ],
)
def test_a_pattern_keeps_its_meaning(pattern, name):
    from app.name_filter import name_matches

    assert not name_matches(name, [pattern])


def test_a_pattern_for_an_invisible_character_still_finds_it():
    from app.name_filter import name_matches

    assert name_matches("Al\u200bice", [".*\u200b.*"])
    assert name_matches("Jan\u00a0de Vries", [".*\u00a0.*"])
    assert name_matches("Bot \u2764\ufe0f", ["Bot ?\u2764\ufe0f?"])


def test_reading_patterns_like_names_is_remembered():
    from app import name_filter

    patterns = [f"Bot{n} \u2764\ufe0f.*" for n in range(16)]
    name_filter.name_matches("Somebody", patterns)
    before = name_filter._as_names.cache_info().misses
    for n in range(50):
        name_filter.name_matches(f"Somebody {n}", patterns)
    assert name_filter._as_names.cache_info().misses == before


@pytest.mark.asyncio
async def test_a_listed_name_with_nothing_visible_counts_the_same_everywhere(test_db):
    from app.repository.bot_lists import BotListRepository
    from app.repository.filter_stats import FilterStatsRepository

    await test_db.conn.execute(
        "INSERT INTO bot_lists (id, name, source, enabled, created_at) "
        "VALUES (1, 'L', 'local', 1, 1)"
    )
    await test_db.conn.executemany(
        "INSERT INTO bot_list_entries (list_id, name, forward_reviewed) VALUES (1, ?, 0)",
        [("\u200b",), ("\u2800",), ("Other Bot",)],
    )
    await test_db.conn.execute("INSERT INTO bot_exceptions (name) VALUES ('\u200b')")
    await test_db.conn.commit()

    names, _keys = await FilterStatsRepository.bot_attribution()
    # The one excepted blank name is left out, the other blank name is not.
    assert set(names) == {"\u2800", "Other Bot"}

    (row,) = await BotListRepository.list_all()
    assert row["review_count"] == 2
