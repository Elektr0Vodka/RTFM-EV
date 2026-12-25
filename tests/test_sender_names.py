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


def test_advert_name_loses_invisible_characters():
    advert = parse_advertisement(_advert(INVISIBLE))
    assert advert is not None
    assert advert.name == "Alice"


def test_advert_name_of_only_invisible_characters_is_no_name():
    advert = parse_advertisement(_advert("\u200b\u202e"))
    assert advert is not None
    assert advert.name is None


@pytest.mark.asyncio
async def test_sender_name_is_stored_as_it_reads(test_db, alice):
    msg_id = await _channel_message(INVISIBLE)

    message = await MessageRepository.get_by_id(msg_id)
    assert message.sender_name == "Alice"
    # The text keeps what was sent: a repeat of this packet has to find this row.
    assert message.text == f"{INVISIBLE}: hello"
    assert await _channel_message(INVISIBLE, path="bb") is None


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
    assert message.sender_name == "Alice"
    assert message.sender_key == ALICE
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
