"""Channel keys, contact names and message text in the debug snapshot's log lines."""

import logging
import time
from unittest.mock import MagicMock

import pytest

from app.config import clear_recent_log_lines, setup_logging
from app.decoder import DecryptedDirectMessage
from app.diagnostics_mask import Masker, anonymize_log_lines
from app.repository import ChannelRepository, ContactRepository, RawPacketRepository
from app.services.dm_ingest import ingest_decrypted_direct_message
from app.services.messages import create_message_from_decrypted

CHANNEL_KEY = "1F" * 8 + "A7" * 8
CONTACT_KEY = "ce" * 32
CHANNEL_TEXT = "meet at the old mill"
DM_TEXT = "the gate code is under the mat"


def _line(message: str, logger: str = "app.x", level: str = "INFO") -> str:
    return f"2026-12-24 10:00:00 - {logger} - {level} - {message}"


def test_contact_and_channel_names_are_masked():
    masker = Masker(contact_names=["CarolContact", "Dave from dock", "#harbour-talk"])

    text = masker.text("sent to carolcontact and Dave from dock on #harbour-talk")

    assert text == "sent to c**********t and D************k on #***********k"


def test_short_and_common_names_leave_ordinary_text_alone():
    masker = Masker(contact_names=["al", "Radio", "Public", "test", "Home"])

    line = "al radio Public test home"

    assert masker.text(line) == line


def test_name_inside_a_longer_word_is_kept():
    assert Masker(contact_names=["Ann"]).text("Announcing Ann") == "Announcing A*n"


def test_channel_key_and_its_prefix_are_blanked():
    masker = Masker(channel_keys=[CHANNEL_KEY])

    text = masker.text(
        f"slot 1 {CHANNEL_KEY[:8]} got {CHANNEL_KEY.lower()} ({CHANNEL_KEY[:12]}...)"
    )

    assert CHANNEL_KEY[:8].lower() not in text.lower()


@pytest.mark.parametrize("length", [32, 64, 200])
def test_long_bare_hex_is_blanked(length):
    value = "9b" * (length // 2)

    assert Masker().text(f"packet {value}.") == "packet ***."


def test_short_hex_and_the_own_key_mask_survive():
    own = "0d" + "ab" * 30 + "b8"
    masker = Masker(public_keys=[own])

    assert masker.text(f"contact cecececececc, me {own}") == (
        "contact cecececececc, me 0d••••••••b8"
    )


def test_key_material_written_as_bytes_is_blanked():
    text = Masker().text("payload {'channel_secret': b'\\x01abc\\'d', 'n': 1}")

    assert "abc" not in text
    assert "'n': 1" in text


def test_query_strings_and_validation_input_are_blanked():
    masker = Masker()

    access = masker.text('"GET /api/messages?q=old+mill&limit=5 HTTP/1.1" 200')
    error = masker.text(
        "Field required [type=missing, input_value={'text': 'old mill'}, input_type=dict]"
    )

    assert access == '"GET /api/messages?*** HTTP/1.1" 200'
    assert error == "Field required [type=missing, input_value=***, input_type=dict]"


def test_third_party_debug_lines_are_left_out():
    lines = [
        "-----",
        _line(f"> TEXT '{CHANNEL_TEXT}'", "uvicorn.error", "DEBUG"),
        _line("kept", "app.radio", "DEBUG"),
        _line("connection open", "uvicorn.error", "INFO"),
    ]

    result = anonymize_log_lines(lines, Masker())

    assert result == [
        "-----",
        _line("kept", "app.radio", "DEBUG"),
        _line("connection open", "uvicorn.error", "INFO"),
        "1 debug lines from third-party libraries left out: they can quote message content",
    ]


def test_masking_many_names_stays_fast():
    names = [f"Node {i:04d} Utrecht" for i in range(1300)]
    masker = Masker(contact_names=names)
    lines = [
        _line(f"Contact sync loaded {names[i]} with path abcd on slot {i}") for i in range(1000)
    ]

    started = time.perf_counter()
    result = [masker.text(line) for line in lines]

    assert time.perf_counter() - started < 5
    assert not any("Utrecht with" in line for line in result)


@pytest.fixture
async def logs(test_db):
    setup_logging()
    app_logger = logging.getLogger("app")
    level = app_logger.level
    app_logger.setLevel(logging.DEBUG)
    clear_recent_log_lines()
    yield
    app_logger.setLevel(level)
    clear_recent_log_lines()


@pytest.mark.asyncio
async def test_snapshot_holds_no_channel_key_name_or_message_text(logs, client):
    created = await client.post("/api/channels", json={"name": "Harbour Talk", "key": CHANNEL_KEY})
    assert created.status_code == 200
    await ContactRepository.upsert({"public_key": CONTACT_KEY, "name": "CarolContact", "type": 1})
    await ContactRepository.set_annotations(CONTACT_KEY, {"nickname": "Dave from dock"})
    packet_id, _ = await RawPacketRepository.create(b"\x01\x02\x03", 1_757_500_000)

    await create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=CHANNEL_KEY,
        sender="CarolContact",
        message_text=CHANNEL_TEXT,
        timestamp=1_757_500_000,
        channel_name="Harbour Talk",
        broadcast_fn=MagicMock(),
    )
    await ingest_decrypted_direct_message(
        packet_id=packet_id,
        decrypted=DecryptedDirectMessage(
            timestamp=1_757_500_001, flags=0, message=DM_TEXT, dest_hash="0d", src_hash="ce"
        ),
        their_public_key=CONTACT_KEY,
        broadcast_fn=MagicMock(),
    )

    # Before the snapshot: the statements themselves must not carry these.
    from app.config import get_recent_log_lines

    raw = "\n".join(get_recent_log_lines())
    assert CHANNEL_TEXT not in raw
    assert DM_TEXT not in raw
    assert CHANNEL_KEY not in raw.upper()

    log = logging.getLogger("app.test_masking")
    log.warning("slot %s for %s / %s", CHANNEL_KEY, "CarolContact", "Dave from dock")
    log.warning("channel Harbour Talk prefix %s", CHANNEL_KEY[:8])
    assert await ChannelRepository.get_by_key(CHANNEL_KEY) is not None

    payload = (await client.get("/api/debug")).json()
    text = "\n".join(payload["logs"])

    assert "Stored channel message" in text
    for value in (CHANNEL_TEXT, DM_TEXT, "CarolContact", "Dave from dock", "Harbour Talk"):
        assert value not in text
    assert CHANNEL_KEY[:8] not in text.upper()


def test_unterminated_bytes_literal_does_not_backtrack():
    started = time.perf_counter()

    Masker().text('psk:b"' + "\\a" * 40)

    assert time.perf_counter() - started < 1
