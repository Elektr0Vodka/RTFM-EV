"""MCOtxt and MCMP: decoders, and messages that arrive in them."""

import json
import random
import time
from pathlib import Path
from unittest.mock import patch

import pytest

from app import mcmp, mcotxt
from app.mcoimg_v3 import base91_encode
from app.mcotxt_models import MODELS
from app.message_codec import decode_message_body, parse_mco_datagram
from app.repository import ChannelRepository, ContactRepository, MessageRepository

FIXTURES = Path(__file__).parent / "fixtures"
MCOTXT = json.loads((FIXTURES / "mcotxt_js_reference_v1.json").read_text("utf-8"))
MCMP_V2 = json.loads((FIXTURES / "mcmp_v2_samples.json").read_text("utf-8"))
CHANNEL_KEY_HEX = "7ABA109EDCF304A84433CB71D0F3AB73"
NOW = 1_700_000_000

# docs/MCMP_V3_PROTOCOL.md "Fixed compressor vectors", timestamp 0x01020304.
MCMP_V3 = [
    ("", "0004030201", "mcmp3:XLZt$A"),
    ("ok", "00040302016f6b", "mcmp3:XLZt$APgD"),
    ("hello hello hello hello", "0004030201007d6a9f41a17e7be0", "mcmp3:XLZt$A1[?<Nuc]$VVB"),
    (
        "hello hello hello hello \U00010348 hello hello hello hello",
        "0004030201017d7bfcf35d5311aecd94a7868487438f55afd500",
        "mcmp3:XLZt$A2[=K0[`SEDWTc`fvNVp/P8~fNA",
    ),
    ("Привет, как дела?", "000403020100bfc4ad0b", "mcmp3:XLZt$AT|.nTIA"),
    ("ok 👍", "00040302010082b597", "mcmp3:XLZt$A5Fr^l"),
]


def _mcmp_body(
    text: str,
    timestamp: int = NOW,
    *,
    sender: str | None = None,
    signature: bytes | None = None,
    reply: tuple[str, int] | None = None,
) -> bytes:
    def name(value: str) -> bytes:
        raw = value.encode()
        return bytes([len(raw)]) + raw

    flags = (1 if reply else 0) | (2 if signature else 0) | (4 if sender else 0)
    body = bytes([flags]) + timestamp.to_bytes(4, "little")
    body += name(sender) if sender else b""
    body += signature or b""
    body += name(reply[0]) + reply[1].to_bytes(4, "little") if reply else b""
    return body + mcmp.compress(text)


def _envelope(name: str, payload: bytes) -> bytes:
    raw = name.encode()
    return bytes([len(raw)]) + raw + payload


class TestMcoTxt:
    def test_tables_match_the_frozen_upstream_hashes(self):
        assert {lang: model["hash"] for lang, model in MODELS.items()} == MCOTXT["models"]
        from scripts.build_mco_text_models import wire_hash

        for lang, model in MODELS.items():
            uppers, lowers = model["upper"]
            raw = {
                "primary": [ord(c) for c in model["primary"]],
                "extension": [ord(c) for c in model["extension"]],
                "start": list(model["start"]),
                "punct_start": list(model["punct_start"]),
                "top4": list(model["top4"]),
                "upper": {ord(u): ord(low) for u, low in zip(uppers, lowers, strict=True)},
            }
            assert wire_hash(lang, model["id"], raw) == model["hash"], lang

    @pytest.mark.parametrize("case", MCOTXT["cases"], ids=lambda c: c["id"])
    def test_reference_cases(self, case):
        want = case["expected"]
        stream = bytes.fromhex(want["streamHex"])
        assert mcotxt.decode_stream(stream, want["bitLength"]) == want["text"]
        for got in (
            mcotxt.decode_container(bytes.fromhex(want["bodyHex"])),
            mcotxt.decode_text(want["mct"]),
        ):
            assert got.text == want["text"]
            assert got.sender_name == want["senderName"]
            assert got.reply_author == want["replyAuthorName"]
            assert got.reply_timestamp == want["replyTimestamp"]
            if case["input"]["includeTimestamp"]:
                assert got.timestamp == want["timestamp"]
            else:
                assert got.timestamp is None

    def test_rejected(self):
        for stream, bits in (
            (b"\x40\x70", 12),  # codec version 2
            (b"\x24\x70", 12),  # model generation 1
            (b"\x20", 8),  # ends inside the header
            (b"\x20\xff\xf0", 20),  # extended control cut short
        ):
            with pytest.raises(mcotxt.McoTxtError):
                mcotxt.decode_stream(stream, bits)
        with pytest.raises(mcotxt.McoTxtError):
            mcotxt.decode_container(b"\x08")  # reserved flag
        with pytest.raises(mcotxt.McoTxtError):
            mcotxt.decode_container(b"\x04\x01\x01A!")  # trailing byte

    def test_random_containers_never_raise_anything_else(self):
        rng = random.Random(1)
        for _ in range(4000):
            try:
                mcotxt.decode_container(rng.randbytes(rng.randint(0, 60)))
            except mcotxt.McoTxtError:
                pass


class TestMcmp:
    @pytest.mark.parametrize("text,body,token", MCMP_V3)
    def test_v3_vectors(self, text, body, token):
        raw = bytes.fromhex(body)
        assert mcmp.decode_body(raw) == mcotxt.McoTextMessage(text, 0x01020304, flags=0)
        assert mcmp.decode_text(token).text == text
        assert mcmp.compress(text) == raw[5:]

    @pytest.mark.parametrize("sample", MCMP_V2)
    def test_v2_samples(self, sample):
        assert mcmp.decode_text(sample["encoded"]).text == sample["text"]

    def test_model_is_the_shipped_one(self):
        model = mcmp._model()
        assert (model.order, len(model.vocab)) == (11, 672)
        # assets/models/model-en-ru.json at c38c1650
        assert model.source_sha256 == (
            "0c296d5208b4c4016fb2e4ea6d4cdfd01dfe0cefd2d8069d0eecdc8adfb3c96c"
        )

    def test_container_fields(self):
        body = _mcmp_body("hoi", sender="Zoë", signature=b"s" * 64, reply=("Bob", 7))
        got = mcmp.decode_body(body)
        assert got == mcotxt.McoTextMessage(
            "hoi", NOW, "Zoë", "Bob", 7, True, flags=0x07, signature=b"s" * 64
        )

    def test_rejected(self):
        for body in (b"", b"\x08" + bytes(4), b"\x00\x01", b"\x02" + bytes(20)):
            with pytest.raises(mcmp.McmpError):
                mcmp.decode_body(body)
        good = mcmp.compress("hello hello hello hello")
        with pytest.raises(mcmp.McmpError):
            mcmp.decompress(good + b"\x00")  # not what the encoder writes

    def test_hostile_streams_end_quickly(self):
        rng = random.Random(2)
        started = time.monotonic()
        for data in (bytes(160), *(b"\x01" + rng.randbytes(160) for _ in range(5))):
            with pytest.raises(mcmp.McmpError):
                mcmp.decompress(data)
        assert time.monotonic() - started < 20


class TestBodies:
    @pytest.mark.asyncio
    async def test_text_bodies(self):
        case = next(c for c in MCOTXT["cases"] if c["expected"]["text"])
        assert await decode_message_body(case["expected"]["mct"]) == (
            case["expected"]["text"],
            False,
        )
        assert await decode_message_body(MCMP_V3[4][2]) == ("Привет, как дела?", False)

    @pytest.mark.asyncio
    async def test_anything_else_is_untouched(self):
        for text in ("hello", "mct:", "mct:hello there", "mcmp3:~~~~", "see mct:AAAA", "mcmp:x"):
            assert await decode_message_body(text) == (text, False)

    @pytest.mark.asyncio
    async def test_reply_anchor_becomes_a_mention_once(self):
        for text in ("hoi", "@[Bob] hoi"):
            body = _mcmp_body(text, reply=("Bob", 7))
            got = await decode_message_body("mcmp3:" + base91_encode(body))
            assert got == ("@[Bob] hoi", False)

    @pytest.mark.asyncio
    async def test_datagrams(self):
        mcmp_gram = await parse_mco_datagram(0x0120, _envelope("Al", b"\x20" + _mcmp_body("hoi")))
        assert mcmp_gram and (mcmp_gram.sender_name, mcmp_gram.text) == ("Al", "hoi")
        assert mcmp_gram.timestamp == NOW
        v2 = await parse_mco_datagram(0xFFF1, _envelope("Al", mcmp.compress("hello hello hello")))
        assert v2 and (v2.sender_name, v2.text) == ("Al", "hello hello hello")
        case = next(c for c in MCOTXT["cases"] if c["expected"]["senderName"])
        gram = await parse_mco_datagram(
            0x0120, b"\x00\x31" + bytes.fromhex(case["expected"]["bodyHex"])
        )
        assert gram and gram.sender_name == case["expected"]["senderName"]
        future = await parse_mco_datagram(0x0120, _envelope("Al", b"\x15abc"))
        assert future and (future.sender_name, future.text) == ("Al", None)
        assert future.app_payload == b"\x15abc"
        legacy = await parse_mco_datagram(0xFFF0, _envelope("Al", b"\x40\x20\x01\x01"))
        assert legacy and (legacy.sender_name, legacy.text) == ("Al", None)
        assert await parse_mco_datagram(0x0120, b"\x7fshort") is None
        assert await parse_mco_datagram(0x1234, b"\x01A\x20") is None


def _packet(blob: bytes, data_type: int = 0x0120) -> bytes:
    from tests.test_decoder import build_group_data_packet

    return build_group_data_packet(bytes.fromhex(CHANNEL_KEY_HEX), data_type, blob)


async def _receive(broadcast, *blobs: tuple[bytes, int], start: int = NOW):
    from app.packet_processor import process_raw_packet

    await ChannelRepository.upsert(key=CHANNEL_KEY_HEX, name="#six77", is_hashtag=True)
    results = []
    with patch("app.packet_processor.broadcast_event", broadcast):
        for i, (blob, data_type) in enumerate(blobs):
            results.append(
                await process_raw_packet(_packet(blob, data_type), timestamp=start + i * 5)
            )
    return results


async def _messages():
    return await MessageRepository.get_all(
        msg_type="CHAN", conversation_key=CHANNEL_KEY_HEX, limit=20
    )


class TestIngest:
    @pytest.mark.asyncio
    async def test_mcmp_datagram_is_a_normal_message(self, test_db, captured_broadcasts):
        pubkey = "ab" * 32
        await ContactRepository.upsert({"public_key": pubkey, "name": "Alice", "type": 1})
        broadcasts, broadcast = captured_broadcasts
        blob = _envelope("Alice", b"\x20" + _mcmp_body("Привет, как дела?"))
        first, repeat = await _receive(broadcast, (blob, 0x0120), (blob, 0x0120))
        (msg,) = await _messages()
        assert msg.text == "Alice: Привет, как дела?"
        assert (msg.txt_type, msg.sender_name, msg.sender_key) == (0, "Alice", pubkey)
        assert msg.sender_timestamp == NOW
        assert first["message_id"] == msg.id and repeat["message_id"] is None
        assert first["sender"] == "Alice"
        assert len([b for b in broadcasts if b["type"] == "message"]) == 1

    @pytest.mark.asyncio
    async def test_mcotxt_datagram_takes_the_name_from_inside(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        case = next(
            c
            for c in MCOTXT["cases"]
            if c["expected"]["senderName"]
            and c["expected"]["text"]
            and not c["input"]["replyAuthorName"]
        )
        want = case["expected"]
        await _receive(broadcast, (b"\x00\x31" + bytes.fromhex(want["bodyHex"]), 0x0120))
        (msg,) = await _messages()
        assert msg.text == f"{want['senderName']}: {want['text']}"
        assert msg.sender_name == want["senderName"]

    @pytest.mark.asyncio
    async def test_mcmp_v2_datagram_repeats_collapse_without_a_timestamp(
        self, test_db, captured_broadcasts
    ):
        _, broadcast = captured_broadcasts
        blob = _envelope("Bob", mcmp.compress("hello hello hello"))
        _, repeat = await _receive(broadcast, (blob, 0xFFF1), (blob, 0xFFF1))
        (msg,) = await _messages()
        assert (msg.text, msg.sender_timestamp) == ("Bob: hello hello hello", NOW)
        assert repeat["message_id"] is None
        assert msg.paths and len(msg.paths) >= 1

    @pytest.mark.asyncio
    async def test_unreadable_subtype_keeps_sender_and_payload(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _receive(broadcast, (_envelope("Bob", b"\x41future"), 0x0120))
        (msg,) = await _messages()
        assert msg.text.startswith("Bob: [data] type=0x0120 sub=0x41 len=")
        assert msg.sender_name == "Bob"
        assert msg.mcoimg is None

    @pytest.mark.asyncio
    async def test_old_image_type_keeps_its_sender(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _receive(broadcast, (_envelope("Bob", b"\x40\x20\x01\x01"), 0xFFF0))
        (msg,) = await _messages()
        assert msg.text.startswith("Bob: [data] type=0xFFF0 len=")
        assert msg.sender_name == "Bob"

    @pytest.mark.asyncio
    async def test_v4_datagram_is_a_picture(self, test_db, captured_broadcasts):
        from tests.test_mcoimg_v4 import SMALL, dot

        _, broadcast = captured_broadcasts
        body = dot(SMALL.start(), 3, 4).body()
        await _receive(broadcast, (_envelope("Bob", b"\x14" + body), 0x0120))
        (msg,) = await _messages()
        assert msg.text.startswith("Bob: [image] MCOimg v4 sha=")
        assert msg.sender_name == "Bob"
        assert msg.mcoimg and msg.mcoimg.ok and msg.mcoimg.format == "mcoimg_v4"
        assert msg.mcoimg.svg_base64

    @pytest.mark.asyncio
    async def test_mcmp_datagram_without_a_raw_packet(self, test_db, captured_broadcasts):
        from app.decoder import DecryptedGroupData
        from app.services.messages import create_group_data_message

        _, broadcast = captured_broadcasts
        await ChannelRepository.upsert(key=CHANNEL_KEY_HEX, name="#six77", is_hashtag=True)
        msg_id, text, sender = await create_group_data_message(
            packet_id=None,
            channel_key=CHANNEL_KEY_HEX,
            decrypted=DecryptedGroupData(
                0x0120, _envelope("Al", b"\x20" + _mcmp_body("hoi")), channel_hash=""
            ),
            received_at=NOW,
            broadcast_fn=broadcast,
        )
        assert msg_id is not None and (text, sender) == ("hoi", "Al")
        (msg,) = await _messages()
        assert msg.text == "Al: hoi"
