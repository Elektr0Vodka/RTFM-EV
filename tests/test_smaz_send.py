"""Outgoing SMAZ: what goes on air, what is stored, and that echoes, ACKs and resends match."""

import json
import time
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from meshcore import EventType

from app import message_codec, smaz
from app.decoder import DecryptedDirectMessage
from app.models import SendChannelMessageRequest, SendDirectMessageRequest
from app.radio import radio_manager
from app.repository import (
    ChannelRepository,
    ContactRepository,
    MessageRepository,
    RawPacketRepository,
)
from app.routers.messages import (
    resend_channel_message,
    resend_direct_message,
    send_channel_message,
    send_direct_message,
)
from app.services import dm_ack_tracker, message_send

VECTORS = json.loads(
    (Path(__file__).parent / "fixtures" / "smaz_send_vectors.json").read_text(encoding="utf-8")
)
PLAIN = "@[TestUser] meet at the station with the others at the hill"
WIRE = "s:/wJAW1Q2A/5VXwz+XXvrI4cBPsiNKVYNogHdGa8TZpg="
# 175 bytes of text, 114 on air.
LONG = VECTORS["encode"][14]["text"]
CHAN = "AB" * 16
PUB = "c1" * 32
OUR_PUB = "face" * 16


def _result(payload=None, type_=EventType.MSG_SENT):
    return MagicMock(type=type_, payload=payload or {})


def _make_mc(name="MyNode"):
    mc = MagicMock()
    mc.self_info = {"name": name}
    mc.commands = MagicMock()
    for command in ("set_flood_scope", "send", "add_contact", "set_channel", "send_chan_msg"):
        setattr(mc.commands, command, AsyncMock(return_value=_result()))
    mc.commands.reset_path = AsyncMock(return_value=_result(type_=EventType.OK))
    mc.commands.send_msg = AsyncMock(return_value=_result())
    mc.get_contact_by_key_prefix = MagicMock(return_value=None)
    return mc


@pytest.fixture
def mc(monkeypatch):
    mock = _make_mc()
    monkeypatch.setattr(radio_manager, "_meshcore", mock)
    monkeypatch.setattr(radio_manager, "_operation_lock", None)
    monkeypatch.setattr(
        radio_manager, "_channel_slot_by_key", type(radio_manager._channel_slot_by_key)()
    )
    monkeypatch.setattr(radio_manager, "_channel_key_by_slot", {})
    monkeypatch.setattr(message_send, "DM_SEND_MAX_ATTEMPTS", 1)
    dm_ack_tracker._pending_acks.clear()
    dm_ack_tracker._buffered_acks.clear()
    with (
        patch("app.routers.messages.radio_manager.require_connected", return_value=mock),
        patch("app.routers.messages.broadcast_event") as broadcast,
    ):
        mock.broadcast = broadcast
        yield mock
    dm_ack_tracker._pending_acks.clear()
    dm_ack_tracker._buffered_acks.clear()


async def _channel():
    await ChannelRepository.upsert(key=CHAN, name="#general")


async def _contact(type_=1, public_key=PUB):
    await ContactRepository.upsert({"public_key": public_key, "name": "Alice", "type": type_})


async def _send_channel(text=PLAIN, smaz_on=True):
    return await send_channel_message(
        SendChannelMessageRequest(channel_key=CHAN, text=text, smaz=smaz_on)
    )


async def _send_dm(text=PLAIN, smaz_on=True, destination=PUB):
    return await send_direct_message(
        SendDirectMessageRequest(destination=destination, text=text, smaz=smaz_on)
    )


async def _rows(msg_type, key):
    return await MessageRepository.get_all(msg_type=msg_type, conversation_key=key, limit=20)


class TestEncoder:
    def test_codebook_matches_the_shared_vectors(self):
        assert list(smaz.CODEBOOK) == VECTORS["codebook"]

    @pytest.mark.parametrize("case", VECTORS["encode"], ids=lambda c: c["text"][:20])
    def test_vectors(self, case):
        assert smaz.encode_if_smaller(case["text"]) == case["wire"]
        if case["wire"] != case["text"]:
            assert len(case["wire"]) < len(case["text"].encode())
            # Our decoder undoes it, and a second run gives the same bytes: the
            # wire form can be rebuilt from the stored text.
            assert smaz.try_decode_prefixed(case["wire"]) == case["text"]
            assert smaz.encode_if_smaller(smaz.try_decode_prefixed(case["wire"])) == case["wire"]

    @pytest.mark.parametrize("body", VECTORS["never_compressed"])
    def test_own_formats_stay_plain(self, body):
        assert message_codec.compress_outgoing(body) == body

    @pytest.mark.parametrize("name", VECTORS["channel_names"]["ok"])
    def test_channel_name_receivers_can_split(self, name):
        assert message_codec.compress_outgoing(PLAIN, channel_sender_name=name) == WIRE

    @pytest.mark.parametrize("name", VECTORS["channel_names"]["plain"])
    def test_channel_name_receivers_cannot_split_means_plain(self, name):
        assert message_codec.compress_outgoing(PLAIN, channel_sender_name=name) == PLAIN


class TestChannelSend:
    @pytest.mark.asyncio
    async def test_compressed_on_air_readable_in_the_row(self, test_db, mc):
        await _channel()
        message = await _send_channel()

        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == WIRE
        assert (message.text, message.smaz) == (f"MyNode: {PLAIN}", True)
        [row] = await _rows("CHAN", CHAN)
        assert (row.text, row.smaz, row.outgoing) == (f"MyNode: {PLAIN}", True, True)
        [event] = [c.args[1] for c in mc.broadcast.call_args_list if c.args[0] == "message"]
        assert event["smaz"] is True and event["text"] == f"MyNode: {PLAIN}"

    @pytest.mark.asyncio
    @pytest.mark.parametrize("text,on", [(PLAIN, False), ("Hello world!", True)])
    async def test_plain_when_off_or_not_smaller(self, test_db, mc, text, on):
        await _channel()
        message = await _send_channel(text, on)
        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == text
        assert message.smaz is False

    @pytest.mark.asyncio
    async def test_limit_counts_the_bytes_on_air(self, test_db, mc):
        await _channel()
        with pytest.raises(HTTPException) as excinfo:
            await _send_channel(LONG, smaz_on=False)
        assert excinfo.value.status_code == 422
        mc.commands.send_chan_msg.assert_not_awaited()

        message = await _send_channel(LONG)
        assert message.text == f"MyNode: {LONG}"

        with pytest.raises(HTTPException) as excinfo:
            await _send_channel(LONG + " " + LONG)
        assert "too long" in excinfo.value.detail
        assert mc.commands.send_chan_msg.await_count == 1

    @pytest.mark.asyncio
    async def test_own_echo_counts_on_the_same_row(self, test_db, mc, captured_broadcasts):
        from app.packet_processor import create_message_from_decrypted

        await _channel()
        message = await _send_channel()
        for i, path in enumerate(("aa", "bb", "bb")):
            packet_id, _ = await RawPacketRepository.create(b"echo%d" % i, int(time.time()))
            with patch("app.packet_processor.broadcast_event", captured_broadcasts[1]):
                assert (
                    await create_message_from_decrypted(
                        packet_id=packet_id,
                        channel_key=CHAN,
                        sender="MyNode",
                        message_text=mc.commands.send_chan_msg.await_args.kwargs["msg"],
                        timestamp=message.sender_timestamp,
                        path=path,
                        path_len=1,
                    )
                    is None
                )
        [row] = await _rows("CHAN", CHAN)
        assert row.id == message.id
        assert row.acked == 2  # two routes; the repeat of a route is not counted

    @pytest.mark.asyncio
    @pytest.mark.parametrize("on", [True, False])
    async def test_typed_wire_form_is_stored_readable_and_matches_its_echo(self, test_db, mc, on):
        from app.packet_processor import create_message_from_decrypted

        await _channel()
        message = await _send_channel(WIRE, on)
        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == WIRE
        packet_id, _ = await RawPacketRepository.create(b"typed echo", int(time.time()))
        await create_message_from_decrypted(
            packet_id=packet_id,
            channel_key=CHAN,
            sender="MyNode",
            message_text=WIRE,
            timestamp=message.sender_timestamp,
            path="aa",
            path_len=1,
        )
        [row] = await _rows("CHAN", CHAN)
        assert row.text == f"MyNode: {PLAIN}"
        assert row.smaz is True
        assert row.acked == 1

    @pytest.mark.asyncio
    async def test_typed_wire_form_stays_as_typed_when_receivers_cannot_split(self, test_db, mc):
        mc.self_info["name"] = "My: Node"
        await _channel()
        message = await _send_channel(WIRE)
        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == WIRE
        assert message.text == f"My: Node: {WIRE}"

    @pytest.mark.asyncio
    async def test_byte_perfect_resend_repeats_the_bytes(self, test_db, mc):
        await _channel()
        message = await _send_channel()
        await resend_channel_message(message.id, new_timestamp=False)
        first, second = [c.kwargs for c in mc.commands.send_chan_msg.await_args_list]
        assert first["msg"] == second["msg"] == WIRE
        assert first["timestamp"] == second["timestamp"]

    @pytest.mark.asyncio
    async def test_byte_perfect_resend_after_a_rename(self, test_db, mc):
        await _channel()
        message = await _send_channel()
        mc.self_info["name"] = "Renamed"
        await resend_channel_message(message.id, new_timestamp=False)
        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == WIRE

    @pytest.mark.asyncio
    async def test_new_timestamp_resend_stays_compressed(self, test_db, mc):
        await _channel()
        message = await _send_channel()
        resent = (await resend_channel_message(message.id, new_timestamp=True)).message
        assert mc.commands.send_chan_msg.await_args.kwargs["msg"] == WIRE
        assert resent.id != message.id
        assert (resent.text, resent.smaz) == (message.text, True)
        assert [r.smaz for r in await _rows("CHAN", CHAN)] == [True, True]

    @pytest.mark.asyncio
    async def test_auto_resend_repeats_the_bytes(self, test_db, mc, monkeypatch):
        monkeypatch.setattr(message_send, "ECHO_WATCHDOG_DELAY_SECONDS", 0)
        await _channel()
        message = await _send_channel()
        await message_send._channel_echo_watchdog(
            message_id=message.id,
            radio_manager=radio_manager,
            broadcast_fn=MagicMock(),
            error_broadcast_fn=MagicMock(),
        )
        first, second = [c.kwargs for c in mc.commands.send_chan_msg.await_args_list]
        assert first["msg"] == second["msg"] == WIRE
        assert first["timestamp"] == second["timestamp"]

    @pytest.mark.asyncio
    async def test_same_text_same_second_gets_its_own_timestamp(self, test_db, mc):
        await _channel()
        with patch("app.routers.messages.time") as clock:
            clock.time.return_value = 1700000000
            sent = [await _send_channel(), await _send_channel(smaz_on=False)]
        assert [m.sender_timestamp for m in sent] == [1700000000, 1700000001]

    @pytest.mark.asyncio
    async def test_unknown_outcome_keeps_the_flag(self, test_db, mc):
        await _channel()
        mc.commands.send_chan_msg.return_value = None
        with pytest.raises(HTTPException):
            await _send_channel()
        [row] = await _rows("CHAN", CHAN)
        assert (row.send_status, row.smaz) == ("unknown", True)


class TestDirectSend:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("type_", [0, 1, 3])
    async def test_compressed_on_air_readable_in_the_row(self, test_db, mc, type_):
        await _contact(type_)
        message = await _send_dm()
        assert mc.commands.send_msg.await_args.kwargs["msg"] == WIRE
        assert (message.text, message.smaz) == (PLAIN, True)
        [row] = await _rows("PRIV", PUB)
        assert (row.text, row.smaz) == (PLAIN, True)

    @pytest.mark.asyncio
    @pytest.mark.parametrize("type_", [2, 4])
    async def test_repeaters_and_sensors_get_plain_text(self, test_db, mc, type_):
        await _contact(type_)
        message = await _send_dm()
        assert mc.commands.send_msg.await_args.kwargs["msg"] == PLAIN
        assert message.smaz is False

    @pytest.mark.asyncio
    async def test_meshcomod_command_contact_gets_plain_text(self, test_db, mc):
        from app.meshcomod_contact import MESHCOMOD_COMMAND_CONTACT_KEY as KEY

        await _contact(1, KEY)
        message = await _send_dm(destination=KEY)
        assert mc.commands.send_msg.await_args.kwargs["msg"] == PLAIN
        assert message.smaz is False

    @pytest.mark.asyncio
    async def test_limit_counts_the_bytes_on_air(self, test_db, mc):
        await _contact()
        with pytest.raises(HTTPException):
            await _send_dm(LONG, smaz_on=False)
        mc.commands.send_msg.assert_not_awaited()
        assert (await _send_dm(LONG)).text == LONG

    @pytest.mark.asyncio
    async def test_retries_resend_the_wire_text_and_the_ack_matches(self, test_db, mc, monkeypatch):
        """The radio hashes what it is given, so every attempt must carry the same bytes."""
        monkeypatch.setattr(message_send, "DM_SEND_MAX_ATTEMPTS", 3)
        await _contact()
        mc.commands.send_msg.side_effect = [
            _result({"expected_ack": bytes([n] * 4), "suggested_timeout": 1}) for n in (1, 2, 3)
        ]
        retries = []
        message = await message_send.send_direct_message_to_contact(
            contact=await ContactRepository.get_by_key(PUB),
            text=PLAIN,
            smaz=True,
            radio_manager=radio_manager,
            broadcast_fn=MagicMock(),
            track_pending_ack_fn=dm_ack_tracker.track_pending_ack,
            now_fn=time.time,
            retry_task_scheduler=retries.append,
            retry_sleep_fn=AsyncMock(),
        )
        [retry] = retries
        await retry
        calls = [c.kwargs for c in mc.commands.send_msg.await_args_list]
        assert [c["msg"] for c in calls] == [WIRE] * 3
        assert {c["timestamp"] for c in calls} == {message.sender_timestamp}

        from app.services.dm_ack_apply import apply_dm_ack_code

        assert await apply_dm_ack_code("02020202", broadcast_fn=MagicMock())
        [row] = await _rows("PRIV", PUB)
        assert row.acked == 1

    @pytest.mark.asyncio
    async def test_retry_of_a_failed_dm_stays_compressed(self, test_db, mc):
        await _contact()
        message = await _send_dm()
        await MessageRepository.mark_failed(message.id, int(time.time()))
        resent = (await resend_direct_message(message.id)).message
        assert [c.kwargs["msg"] for c in mc.commands.send_msg.await_args_list] == [WIRE, WIRE]
        assert (resent.text, resent.smaz) == (PLAIN, True)
        assert [r.id for r in await _rows("PRIV", PUB)] == [resent.id]


def _heard(text, timestamp):
    return DecryptedDirectMessage(
        timestamp=timestamp, flags=0, message=text, dest_hash=PUB[:2], src_hash=OUR_PUB[:2]
    )


async def _echo(text, timestamp, data=b"dm echo"):
    from app.packet_processor import create_dm_message_from_decrypted

    packet_id, _ = await RawPacketRepository.create(data, timestamp)
    with patch("app.packet_processor.broadcast_event"):
        return await create_dm_message_from_decrypted(
            packet_id=packet_id,
            decrypted=_heard(text, timestamp),
            their_public_key=PUB,
            our_public_key=OUR_PUB,
            received_at=timestamp,
            path="aa",
            path_len=1,
            outgoing=True,
        )


class TestDirectEcho:
    @pytest.mark.asyncio
    async def test_own_dm_heard_back_joins_its_row(self, test_db, mc):
        await _contact()
        message = await _send_dm()
        assert await _echo(WIRE, message.sender_timestamp) is None
        [row] = await _rows("PRIV", PUB)
        assert row.id == message.id
        assert [p.path for p in row.paths or []] == ["aa"]

    @pytest.mark.asyncio
    async def test_text_stored_as_typed_joins_its_row(self, test_db, mc):
        """An ``s:`` body typed or relayed by an app is stored as it is."""
        await _contact()
        message = await _send_dm(WIRE, smaz_on=False)
        assert message.text == WIRE
        assert await _echo(WIRE, message.sender_timestamp) is None
        [row] = await _rows("PRIV", PUB)
        assert (row.id, row.text) == (message.id, WIRE)

    @pytest.mark.asyncio
    async def test_echo_is_recognised_when_the_first_key_bytes_match(self, test_db, mc):
        """Both nodes share a first byte: only the stored row tells sent from received."""
        from app.packet_processor import _process_direct_message

        ours = "c1" + "22" * 31
        await _contact()
        message = await _send_dm()
        heard = DecryptedDirectMessage(
            timestamp=message.sender_timestamp,
            flags=0,
            message=WIRE,
            dest_hash="c1",
            src_hash="c1",
        )
        packet_id, _ = await RawPacketRepository.create(b"same first byte", int(time.time()))
        with (
            patch("app.packet_processor.has_private_key", return_value=True),
            patch("app.packet_processor.get_private_key", return_value=b"\x01" * 64),
            patch("app.packet_processor.get_public_key", return_value=bytes.fromhex(ours)),
            patch("app.packet_processor.try_decrypt_dm", return_value=heard),
            patch("app.packet_processor.broadcast_event"),
        ):
            result = await _process_direct_message(
                b"",
                packet_id,
                int(time.time()),
                MagicMock(payload=b"\xc1\xc1" + b"\0" * 20, path=b"\xaa", path_length=1),
            )
        assert result is not None and result["message_id"] is None
        [row] = await _rows("PRIV", PUB)
        assert row.outgoing is True
