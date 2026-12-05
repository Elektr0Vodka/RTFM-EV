"""Exact reply anchors (plan 42 phase 2): MCMP v3 reply author + timestamp
kept through ingest and resolved to ``messages.reply_to_id``."""

from unittest.mock import patch

import pytest

from app.mcoimg_v3 import base91_encode
from app.message_codec import decode_message, parse_mco_datagram
from app.repository import ChannelRepository, MessageRepository, RawPacketRepository
from app.services.messages import create_message_from_decrypted
from tests.test_mco_text import _envelope, _mcmp_body

CHANNEL = "7ABA109EDCF304A84433CB71D0F3AB73"
OTHER_CHANNEL = "11223344556677889900AABBCCDDEEFF"
NOW = 1_700_000_000


def _reply_body(text: str, author: str, timestamp: int) -> str:
    return "mcmp3:" + base91_encode(_mcmp_body(text, NOW, reply=(author, timestamp)))


async def _store(text: str, sender: str, ts: int, *, channel=CHANNEL, outgoing=False) -> int:
    msg_id = await MessageRepository.create(
        msg_type="CHAN",
        text=f"{sender}: {text}",
        conversation_key=channel,
        sender_timestamp=ts,
        received_at=ts,
        sender_name=sender,
        outgoing=outgoing,
    )
    assert msg_id is not None
    return msg_id


async def _ingest(broadcast, wire_text: str, sender: str = "Alice", seq: int = 0) -> int:
    packet_id, _ = await RawPacketRepository.create(f"reply-{seq}".encode(), NOW + seq)
    msg_id = await create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=CHANNEL,
        sender=sender,
        message_text=wire_text,
        timestamp=NOW + seq,
        received_at=NOW + seq,
        broadcast_fn=broadcast,
    )
    assert msg_id is not None
    return msg_id


class TestCodec:
    @pytest.mark.asyncio
    async def test_mcmp_reply_keeps_author_and_timestamp(self):
        got = await decode_message(_reply_body("hoi", "Bob", 1_699_999_000))
        assert got.text == "@[Bob] hoi"
        assert (got.reply_author, got.reply_timestamp) == ("Bob", 1_699_999_000)
        assert got.smaz is False

    @pytest.mark.asyncio
    async def test_plain_and_unanchored_bodies_carry_no_anchor(self):
        for text in ("hello", "mcmp3:" + base91_encode(_mcmp_body("hoi"))):
            got = await decode_message(text)
            assert (got.reply_author, got.reply_timestamp) == (None, None)

    @pytest.mark.asyncio
    async def test_datagram_keeps_the_anchor(self):
        blob = _envelope("Al", b"\x20" + _mcmp_body("hoi", reply=("Bob", 7)))
        gram = await parse_mco_datagram(0x0120, blob)
        assert gram and gram.text == "@[Bob] hoi"
        assert (gram.reply_author, gram.reply_timestamp) == ("Bob", 7)


class TestIngestResolves:
    @pytest.mark.asyncio
    async def test_match_is_stored_broadcast_and_read_back(self, test_db, captured_broadcasts):
        broadcasts, broadcast = captured_broadcasts
        target = await _store("Ik ben er om 8 uur", "Bob", NOW - 600)
        await _store("something else", "Bob", NOW - 500)
        reply = await _ingest(broadcast, _reply_body("Prima", "Bob", NOW - 600))

        stored = await MessageRepository.get_by_id(reply)
        assert stored is not None
        assert stored.text == "Alice: @[Bob] Prima"
        assert stored.reply_to_id == target
        assert stored.reply_to_text == "Bob: Ik ben er om 8 uur"
        (payload,) = [b["data"] for b in broadcasts if b["type"] == "message"]
        assert payload["reply_to_id"] == target
        assert payload["reply_to_text"] == "Bob: Ik ben er om 8 uur"

    @pytest.mark.asyncio
    async def test_no_match_leaves_it_empty(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _store("hello", "Bob", NOW - 600)
        wrong_time = await _ingest(broadcast, _reply_body("a", "Bob", NOW - 601), seq=1)
        wrong_author = await _ingest(broadcast, _reply_body("b", "Carol", NOW - 600), seq=2)
        for msg_id in (wrong_time, wrong_author):
            stored = await MessageRepository.get_by_id(msg_id)
            assert stored is not None
            assert (stored.reply_to_id, stored.reply_to_text) == (None, None)

    @pytest.mark.asyncio
    async def test_other_channel_is_not_matched(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _store("hello", "Bob", NOW - 600, channel=OTHER_CHANNEL)
        stored = await MessageRepository.get_by_id(
            await _ingest(broadcast, _reply_body("a", "Bob", NOW - 600))
        )
        assert stored is not None and stored.reply_to_id is None

    @pytest.mark.asyncio
    async def test_two_candidates(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        # Same second, different authors: the author picks the one.
        bob = await _store("from bob", "Bob", NOW - 600)
        await _store("from carol", "Carol", NOW - 600)
        by_author = await MessageRepository.get_by_id(
            await _ingest(broadcast, _reply_body("a", "Bob", NOW - 600), seq=1)
        )
        assert by_author is not None and by_author.reply_to_id == bob
        # Same author and second twice: not exact, so nothing is stored.
        await _store("first", "Dave", NOW - 300)
        await _store("second", "Dave", NOW - 300)
        ambiguous = await MessageRepository.get_by_id(
            await _ingest(broadcast, _reply_body("b", "Dave", NOW - 300), seq=2)
        )
        assert ambiguous is not None and ambiguous.reply_to_id is None

    @pytest.mark.asyncio
    async def test_reply_to_our_own_message(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        ours = await _store("vanavond?", "MyRadio", NOW - 60, outgoing=True)
        stored = await MessageRepository.get_by_id(
            await _ingest(broadcast, _reply_body("ja", "MyRadio", NOW - 60))
        )
        assert stored is not None and stored.reply_to_id == ours

    @pytest.mark.asyncio
    async def test_deleted_target_leaves_a_harmless_id(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        target = await _store("gone soon", "Bob", NOW - 600)
        reply = await _ingest(broadcast, _reply_body("a", "Bob", NOW - 600))
        await MessageRepository.delete_by_id(target)
        stored = await MessageRepository.get_by_id(reply)
        assert stored is not None
        assert (stored.reply_to_id, stored.reply_to_text) == (target, None)
        page = await MessageRepository.get_all(msg_type="CHAN", conversation_key=CHANNEL)
        assert [m.reply_to_text for m in page if m.id == reply] == [None]

    @pytest.mark.asyncio
    async def test_fragment_reply_is_not_resolved_at_ingest(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _store("Ik ben er om 8 uur", "Bob", NOW - 600)
        stored = await MessageRepository.get_by_id(
            await _ingest(broadcast, "@[Bob] >Ik ben er...\nPrima")
        )
        assert stored is not None and stored.reply_to_id is None

    @pytest.mark.asyncio
    async def test_mcmp_datagram_reply_resolves(self, test_db, captured_broadcasts):
        from app.packet_processor import process_raw_packet
        from tests.test_mco_text import _packet

        broadcasts, broadcast = captured_broadcasts
        await ChannelRepository.upsert(key=CHANNEL, name="#six77", is_hashtag=True)
        target = await _store("hello", "Bob", NOW - 600)
        blob = _envelope("Alice", b"\x20" + _mcmp_body("hoi", reply=("Bob", NOW - 600)))
        with patch("app.packet_processor.broadcast_event", broadcast):
            result = await process_raw_packet(_packet(blob), timestamp=NOW)
        stored = await MessageRepository.get_by_id(result["message_id"])
        assert stored is not None
        assert stored.text == "Alice: @[Bob] hoi"
        assert stored.reply_to_id == target
