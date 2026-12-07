"""Sending MCOimg v3 pictures to a channel (datagram) or a DM (im3: text).

The radio is mocked throughout: nothing here transmits.
"""

import base64
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from meshcore import EventType

from app import mcoimg_v3
from app.models import SendPictureRequest
from app.radio import radio_manager
from app.repository import ChannelRepository, ContactRepository, MessageRepository
from app.routers.messages import send_picture
from app.services import mcoimg_send

CHAN_KEY = "C3" * 16
DM_KEY = "ab" * 32

CASES = {
    c["name"]: base64.b64decode(c["appPayloadBase64"])
    for c in json.loads(
        (Path(__file__).parent / "fixtures" / "mcoimg_v3_send_bodies.json").read_text(
            encoding="utf-8"
        )
    )["cases"]
}
SMALL_BODY = CASES["pattern16_master8"][1:]  # 61 bytes
MID_BODY = CASES["pattern21_master8"][1:]  # 128 bytes: fits a channel, not a DM
BIG_BODY = CASES["pattern23_master8"][1:]  # 147 bytes


def _b64(body: bytes) -> str:
    return base64.b64encode(body).decode()


def _ok(event_type=EventType.OK):
    result = MagicMock()
    result.type = event_type
    result.payload = {}
    return result


def _mc(name: str = "Mike"):
    mc = MagicMock()
    mc.self_info = {"name": name, "public_key": "cd" * 32}
    mc.commands = MagicMock()
    mc.commands.send = AsyncMock(return_value=_ok())
    mc.commands.set_channel = AsyncMock(return_value=_ok())
    mc.commands.set_flood_scope = AsyncMock(return_value=_ok())
    return mc


@pytest.fixture(autouse=True)
def _restore_radio():
    prev = radio_manager._meshcore
    prev_slots = radio_manager._channel_slot_by_key.copy()
    prev_keys = radio_manager._channel_key_by_slot.copy()
    yield
    radio_manager._meshcore = prev
    radio_manager._channel_slot_by_key = prev_slots
    radio_manager._channel_key_by_slot = prev_keys


# --- budgets and builders ------------------------------------------------------


def test_channel_budget_uses_the_sender_name_length():
    assert mcoimg_send.channel_body_budget("") == 165 - 1 - 0 - 1
    assert mcoimg_send.channel_body_budget("Mike") == 165 - 1 - 4 - 1
    name40 = "x" * 40
    assert mcoimg_send.channel_body_budget(name40) == 165 - 1 - 40 - 1
    # Multi-byte UTF-8 counts in bytes, and a 128+ byte name needs a 2-byte length.
    assert mcoimg_send.channel_body_budget("é" * 3) == 165 - 1 - 6 - 1
    assert mcoimg_send.channel_body_budget("y" * 130) == 165 - 2 - 130 - 1


def test_dm_budget_always_fits_the_radio_text_limit():
    budget = mcoimg_send.dm_body_budget()
    assert budget == 125
    for fill in (b"\x00", b"\xff", b"x", bytes(range(256))):
        body = (fill * 200)[:budget]
        assert len(mcoimg_send.build_dm_text(body).encode()) <= 160


def test_channel_payload_is_the_mco_envelope():
    payload = mcoimg_send.build_channel_payload("Mike", SMALL_BODY)
    envelope = mcoimg_v3.parse_app_envelope(payload)
    assert envelope is not None
    assert envelope.sender_name == "Mike"
    assert envelope.subtype_version == 0x13
    assert envelope.body == SMALL_BODY


def test_dm_text_round_trips_through_the_decoder():
    text = mcoimg_send.build_dm_text(SMALL_BODY)
    assert text.startswith("im3:")
    assert mcoimg_v3.app_payload_from_text(text) == bytes([0x13]) + SMALL_BODY
    assert mcoimg_v3.describe_for_message(text, None)["ok"] is True


def test_refresh_nonce_changes_only_the_first_byte():
    refreshed = mcoimg_send.refresh_nonce(SMALL_BODY)
    assert refreshed[0] != SMALL_BODY[0]
    assert refreshed[1:] == SMALL_BODY[1:]
    mcoimg_v3.decode_body(refreshed)


# --- endpoint -----------------------------------------------------------------


async def _send_channel(body: bytes, name: str = "Mike"):
    await ChannelRepository.upsert(key=CHAN_KEY, name="#pics")
    mc = _mc(name)
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        patch.object(radio_manager, "_meshcore", mc),
        patch("app.services.mcoimg_send.broadcast_event"),
    ):
        message = await send_picture(
            SendPictureRequest(target="channel", key=CHAN_KEY, body_b64=_b64(body))
        )
    return mc, message


@pytest.mark.asyncio
async def test_channel_send_floods_the_envelope_and_stores_the_picture(test_db):
    mc, message = await _send_channel(MID_BODY)

    frame = mc.commands.send.await_args.args[0]
    assert frame[0] == 0x3E
    assert frame[3:5] == (0x0120).to_bytes(2, "little")
    envelope = mcoimg_v3.parse_app_envelope(frame[5:])
    assert envelope is not None
    assert envelope.sender_name == "Mike"
    assert envelope.subtype_version == 0x13
    assert envelope.body[1:] == MID_BODY[1:]
    assert envelope.body[0] != MID_BODY[0]  # fresh nonce

    assert message.outgoing is True
    assert message.conversation_key == CHAN_KEY
    stored = await MessageRepository.get_by_id(message.id)
    assert stored is not None
    assert stored.app_payload == bytes([0x13]) + envelope.body
    assert mcoimg_v3.describe_for_message(stored.text, stored.app_payload)["ok"] is True


@pytest.mark.asyncio
async def test_two_sends_of_the_same_picture_are_two_rows(test_db):
    # Each send draws a random nonce that only has to differ from the body's
    # own, so two sends of one body pick the same nonce about 1 time in 255
    # and the second is then stored as the first. Fix the draws.
    with patch.object(mcoimg_send.secrets, "randbelow", side_effect=[0, 1]):
        _, first = await _send_channel(SMALL_BODY)
        _, second = await _send_channel(SMALL_BODY)
    assert first.id != second.id
    assert first.app_payload != second.app_payload


@pytest.mark.asyncio
async def test_channel_budget_counts_a_long_sender_name(test_db):
    long_name = "n" * 40  # leaves 165 - 1 - 40 - 1 = 123 body bytes
    await ChannelRepository.upsert(key=CHAN_KEY, name="#pics")
    mc = _mc(long_name)
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        patch.object(radio_manager, "_meshcore", mc),
        pytest.raises(HTTPException) as exc_info,
    ):
        await send_picture(
            SendPictureRequest(target="channel", key=CHAN_KEY, body_b64=_b64(MID_BODY))
        )
    assert exc_info.value.status_code == 422
    mc.commands.send.assert_not_awaited()


@pytest.mark.asyncio
async def test_undecodable_body_is_refused(test_db):
    await ChannelRepository.upsert(key=CHAN_KEY, name="#pics")
    mc = _mc()
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        patch.object(radio_manager, "_meshcore", mc),
        pytest.raises(HTTPException) as exc_info,
    ):
        await send_picture(
            SendPictureRequest(
                target="channel", key=CHAN_KEY, body_b64=_b64(SMALL_BODY + b"\x00" * 4)
            )
        )
    assert exc_info.value.status_code == 422
    mc.commands.send.assert_not_awaited()


@pytest.mark.asyncio
async def test_bad_base64_is_refused(test_db):
    mc = _mc()
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        pytest.raises(HTTPException) as exc_info,
    ):
        await send_picture(SendPictureRequest(target="dm", key=DM_KEY, body_b64="***"))
    assert exc_info.value.status_code == 422


@pytest.mark.asyncio
async def test_dm_send_uses_im3_text(test_db):
    await ContactRepository.upsert({"public_key": DM_KEY, "name": "Bob", "type": 1})
    mc = _mc()
    sent = MagicMock(name="message")
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        patch(
            "app.services.mcoimg_send.send_direct_message_to_contact",
            AsyncMock(return_value=sent),
        ) as mock_send,
    ):
        result = await send_picture(
            SendPictureRequest(target="dm", key=DM_KEY, body_b64=_b64(SMALL_BODY))
        )

    assert result is sent
    text = mock_send.await_args.kwargs["text"]
    assert text.startswith("im3:")
    payload = mcoimg_v3.app_payload_from_text(text)
    assert payload[0] == 0x13
    assert payload[2:] == SMALL_BODY[1:]
    assert mock_send.await_args.kwargs["contact"].public_key == DM_KEY


@pytest.mark.asyncio
async def test_channel_sized_picture_is_refused_for_a_dm(test_db):
    await ContactRepository.upsert({"public_key": DM_KEY, "name": "Bob", "type": 1})
    mc = _mc()
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mc),
        patch("app.services.mcoimg_send.send_direct_message_to_contact", AsyncMock()) as mock_send,
        pytest.raises(HTTPException) as exc_info,
    ):
        await send_picture(SendPictureRequest(target="dm", key=DM_KEY, body_b64=_b64(MID_BODY)))
    assert exc_info.value.status_code == 422
    mock_send.assert_not_awaited()


@pytest.mark.asyncio
async def test_unknown_targets_are_404(test_db):
    mc = _mc()
    with patch("app.routers.messages.radio_manager.require_connected", return_value=mc):
        for target, key in (("channel", "AB" * 16), ("dm", "ef" * 32)):
            with pytest.raises(HTTPException) as exc_info:
                await send_picture(
                    SendPictureRequest(target=target, key=key, body_b64=_b64(SMALL_BODY))
                )
            assert exc_info.value.status_code == 404
