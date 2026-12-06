"""Verified senders (plan 38 phase 1): MCMP v3 Ed25519 signature verification.

Vector source: HDDen/meshcore-open at commit 612357dc (read-only via the GitHub
API, 2026-12-06):
- ``docs/MCMP_V3_PROTOCOL.md`` "Canonical signing bytes", "Destination
  bindings", "Channel verification", "Verification statuses", and "Fixed
  compressor vectors" 2 (``ok``) for an unsigned body;
- ``test/helpers/mcmp_signature_verifier_test.dart``: the three channel cases
  (PSK ``00..0f``, timestamp 1_700_000_000, text ``signed message``, names
  ``Alice`` / ``Mallory``). Upstream signs with a random key per run, so it
  publishes no fixed signature bytes; these tests sign the same inputs with a
  fixed seed instead.
"""

import hashlib
import hmac

import pytest
from nacl.signing import SigningKey

from app import mcmp
from app.mcoimg_v3 import base91_encode
from app.mcotxt import McoTextMessage
from app.message_codec import decode_message, parse_mco_datagram
from app.repository import ContactRepository, MessageRepository, RawPacketRepository
from app.services.messages import create_group_data_message, create_message_from_decrypted
from app.signed_posts import (
    CONTEXT_CHANNEL,
    canonical_bytes,
    channel_binding,
    verify_channel,
)

PSK = bytes(range(16))
CHANNEL = PSK.hex().upper()
TS = 1_700_000_000
TEXT = "signed message"
KEY = SigningKey(bytes(range(32)))
PUB = KEY.verify_key.encode().hex()
OTHER = SigningKey(bytes(range(1, 33)))


def _sign(
    *,
    sender: str,
    flags: int,
    text: str = TEXT,
    ts: int = TS,
    reply: tuple[str, int] | None = None,
    key: SigningKey = KEY,
    psk: bytes = PSK,
) -> bytes:
    canonical = canonical_bytes(
        context=CONTEXT_CHANNEL,
        binding=channel_binding(psk),
        sender_name=sender,
        timestamp=ts,
        flags=flags,
        text=text,
        reply_author=reply[0] if reply else None,
        reply_timestamp=reply[1] if reply else None,
    )
    return key.sign(canonical).signature


def _body(
    text: str = TEXT,
    ts: int = TS,
    *,
    embedded: str | None = None,
    signature: bytes | None = None,
    reply: tuple[str, int] | None = None,
) -> bytes:
    def name(value: str) -> bytes:
        raw = value.encode()
        return bytes([len(raw)]) + raw

    flags = (1 if reply else 0) | (2 if signature else 0) | (4 if embedded else 0)
    body = bytes([flags]) + ts.to_bytes(4, "little")
    body += name(embedded) if embedded else b""
    body += signature or b""
    body += name(reply[0]) + reply[1].to_bytes(4, "little") if reply else b""
    return body + mcmp.compress(text)


def _signed_body(sender: str = "Alice", **kwargs) -> bytes:
    embedded = kwargs.pop("embedded", None)
    reply = kwargs.get("reply")
    flags = 0x02 | (0x04 if embedded else 0) | (0x01 if reply else 0)
    sig = _sign(sender=embedded or sender, flags=flags, **kwargs)
    return _body(
        kwargs.get("text", TEXT),
        kwargs.get("ts", TS),
        embedded=embedded,
        signature=sig,
        reply=reply,
    )


def _status(body: bytes, sender: str | None, contacts, psk: bytes = PSK):
    return verify_channel(mcmp.decode_body(body), sender, psk, contacts)


class TestCanonicalBytes:
    def test_layout_follows_the_spec_table(self):
        binding = bytes(range(32))
        got = canonical_bytes(
            context=CONTEXT_CHANNEL,
            binding=binding,
            sender_name="Al",
            timestamp=0x01020304,
            flags=0x03,
            text="hi",
            reply_author="Bo",
            reply_timestamp=0x0A0B0C0D,
        )
        want = (
            b"MCOAPP:MCMP:SIGNED:v3"
            + b"\x01"
            + binding
            + b"\x02Al"
            + bytes([4, 3, 2, 1])
            + b"\x03"
            + b"\x02Bo"
            + bytes([0x0D, 0x0C, 0x0B, 0x0A])
            + b"hi"
        )
        assert got == want

    def test_long_name_uses_a_multi_byte_varuint(self):
        name = "x" * 200
        got = canonical_bytes(
            context=CONTEXT_CHANNEL,
            binding=bytes(32),
            sender_name=name,
            timestamp=0,
            flags=0x02,
            text="",
        )
        start = len(b"MCOAPP:MCMP:SIGNED:v3") + 1 + 32
        assert got[start : start + 2] == bytes([0xC8, 0x01])

    def test_channel_binding_is_hmac_sha256_of_the_bind_domain(self):
        want = hmac.new(PSK, b"MCOAPP:MCMP:BIND:v3", hashlib.sha256).digest()
        assert channel_binding(PSK) == want
        assert len(want) == 32

    def test_reply_flag_must_match_the_reply_fields(self):
        with pytest.raises(ValueError):
            canonical_bytes(
                context=CONTEXT_CHANNEL,
                binding=bytes(32),
                sender_name="A",
                timestamp=0,
                flags=0x03,
                text="",
            )


class TestDecoderKeepsTheSignature:
    def test_signature_and_flags_survive_decoding(self):
        sig = bytes(range(64))
        message = mcmp.decode_body(_body(signature=sig, embedded="Al"))
        assert message.signature == sig
        assert message.flags == 0x06
        assert message.signed is True
        assert message.text == TEXT

    def test_upstream_fixed_vector_2_is_unsigned(self):
        message = mcmp.decode_text("mcmp3:XLZt$APgD")
        assert (message.text, message.timestamp, message.flags) == ("ok", 0x01020304, 0)
        assert message.signature is None
        assert verify_channel(message, "Alice", PSK, [("Alice", PUB)]).status == "unsigned"

    def test_mcmp_v2_and_plain_messages_get_no_status(self):
        assert verify_channel(McoTextMessage("hi"), "Alice", PSK, [("Alice", PUB)]) is None
        assert verify_channel(mcmp.decode_text("mcmp2:hello"), "Alice", PSK, []) is None


class TestUpstreamChannelCases:
    """The three cases of ``mcmp_signature_verifier_test.dart``."""

    def test_signed_embedded_name_that_differs_from_the_transport_is_invalid(self):
        body = _signed_body(embedded="Mallory")
        result = _status(body, "Alice", [("Mallory", PUB)])
        assert (result.status, result.signer_key) == ("invalid", None)

    def test_matching_embedded_and_transport_names_are_valid(self):
        body = _signed_body(embedded="Mallory")
        result = _status(body, "Mallory", [("Mallory", PUB)])
        assert (result.status, result.signer_key) == ("valid", PUB)

    def test_invalid_signature_does_not_expose_the_sole_candidate_key(self):
        sig = _sign(sender="Mallory", flags=0x06)
        body = _body(ts=TS + 1, embedded="Mallory", signature=sig)
        result = _status(body, "Mallory", [("Mallory", PUB)])
        assert (result.status, result.signer_key) == ("invalid", None)


class TestChannelVerification:
    def test_outer_name_only_is_valid(self):
        result = _status(_signed_body("Alice"), "Alice", [("Alice", PUB)])
        assert (result.status, result.signer_key) == ("valid", PUB)

    def test_no_contact_with_that_name_is_unverifiable(self):
        assert _status(_signed_body("Alice"), "Alice", [("Bob", PUB)]).status == "unverifiable"
        assert _status(_signed_body("Alice"), None, [("Alice", PUB)]).status == "unverifiable"

    def test_prefix_only_key_is_not_a_candidate(self):
        result = _status(_signed_body("Alice"), "Alice", [("Alice", PUB[:12])])
        assert result.status == "unverifiable"

    def test_names_match_trimmed_and_case_sensitive(self):
        assert _status(_signed_body("Alice"), "Alice", [("  Alice ", PUB)]).status == "valid"
        assert _status(_signed_body("Alice"), "Alice", [("alice", PUB)]).status == "unverifiable"

    def test_name_collision_still_finds_the_signing_key(self):
        contacts = [("Alice", OTHER.verify_key.encode().hex()), ("Alice", PUB.upper())]
        result = _status(_signed_body("Alice"), "Alice", contacts)
        assert (result.status, result.signer_key) == ("valid", PUB)

    def test_other_key_with_the_name_is_invalid(self):
        result = _status(_signed_body("Alice", key=OTHER), "Alice", [("Alice", PUB)])
        assert (result.status, result.signer_key) == ("invalid", None)

    def test_signature_is_bound_to_the_channel(self):
        result = _status(_signed_body("Alice"), "Alice", [("Alice", PUB)], psk=bytes(16))
        assert result.status == "invalid"

    def test_signature_covers_the_sender_name(self):
        assert _status(_signed_body("Alice"), "Alice2", [("Alice2", PUB)]).status == "invalid"

    def test_signature_covers_the_text(self):
        sig = _sign(sender="Alice", flags=0x02)
        body = _body("signed massage", signature=sig)
        assert _status(body, "Alice", [("Alice", PUB)]).status == "invalid"

    def test_signature_covers_the_flags_byte(self):
        # Signed as if the body carried no embedded name; the body says it does.
        sig = _sign(sender="Alice", flags=0x02)
        body = _body(embedded="Alice", signature=sig)
        assert _status(body, "Alice", [("Alice", PUB)]).status == "invalid"

    def test_reply_anchor_is_signed(self):
        body = _signed_body("Alice", reply=("Bob", TS - 60))
        assert _status(body, "Alice", [("Alice", PUB)]).status == "valid"
        sig = _sign(sender="Alice", flags=0x03, reply=("Bob", TS - 60))
        tampered = _body(signature=sig, reply=("Bob", TS - 61))
        assert _status(tampered, "Alice", [("Alice", PUB)]).status == "invalid"

    def test_reply_text_is_the_original_without_the_mention_lead(self):
        body = _signed_body("Alice", text="hoi", reply=("Bob", 7))
        message = mcmp.decode_body(body)
        assert message.text == "hoi"
        assert verify_channel(message, "Alice", PSK, [("Alice", PUB)]).status == "valid"

    def test_unicode_text_and_name(self):
        body = _signed_body("Zoë 📡", text="Привет, как дела?")
        assert _status(body, "Zoë 📡", [("Zoë 📡", PUB)]).status == "valid"


class TestCodecCarriesIt:
    @pytest.mark.asyncio
    async def test_text_transport(self):
        decoded = await decode_message("mcmp3:" + base91_encode(_signed_body("Alice")))
        assert decoded.text == TEXT
        assert decoded.mcmp_v3 is not None and decoded.mcmp_v3.signature is not None

    @pytest.mark.asyncio
    async def test_plain_text_carries_none(self):
        assert (await decode_message("hello")).mcmp_v3 is None

    @pytest.mark.asyncio
    async def test_datagram_transport(self):
        blob = b"\x05Alice" + b"\x20" + _signed_body("Alice")
        gram = await parse_mco_datagram(0x0120, blob)
        assert gram is not None and gram.mcmp_v3 is not None
        assert verify_channel(gram.mcmp_v3, gram.sender_name, PSK, [("Alice", PUB)]).status == (
            "valid"
        )


async def _contact(public_key: str, name: str) -> None:
    await ContactRepository.upsert(
        {
            "public_key": public_key,
            "name": name,
            "type": 1,
            "flags": 0,
            "direct_path": None,
            "direct_path_len": -1,
            "direct_path_hash_mode": -1,
            "last_advert": None,
            "lat": None,
            "lon": None,
            "last_seen": None,
            "on_radio": False,
            "last_contacted": None,
        }
    )


async def _ingest_text(broadcast, wire_text: str, sender: str, seq: int = 0) -> int:
    packet_id, _ = await RawPacketRepository.create(f"signed-{seq}".encode(), TS + seq)
    msg_id = await create_message_from_decrypted(
        packet_id=packet_id,
        channel_key=CHANNEL,
        sender=sender,
        message_text=wire_text,
        timestamp=TS + seq,
        received_at=TS + seq,
        broadcast_fn=broadcast,
    )
    assert msg_id is not None
    return msg_id


class TestIngest:
    @pytest.mark.asyncio
    async def test_valid_is_stored_broadcast_and_read_back(self, test_db, captured_broadcasts):
        broadcasts, broadcast = captured_broadcasts
        await _contact(PUB, "Alice")
        wire = "mcmp3:" + base91_encode(_signed_body("Alice"))
        msg_id = await _ingest_text(broadcast, wire, "Alice")

        stored = await MessageRepository.get_by_id(msg_id)
        assert stored is not None
        assert stored.text == f"Alice: {TEXT}"
        assert (stored.signature_status, stored.signer_key) == ("valid", PUB)
        (payload,) = [b["data"] for b in broadcasts if b["type"] == "message"]
        assert (payload["signature_status"], payload["signer_key"]) == ("valid", PUB)

    @pytest.mark.asyncio
    async def test_statuses_per_message(self, test_db, captured_broadcasts):
        _, broadcast = captured_broadcasts
        await _contact(PUB, "Alice")
        cases = {
            "unsigned": ("mcmp3:" + base91_encode(_body("plain one")), "Alice"),
            "invalid": ("mcmp3:" + base91_encode(_signed_body("Alice", key=OTHER)), "Alice"),
            "unverifiable": ("mcmp3:" + base91_encode(_signed_body("Carol")), "Carol"),
            None: ("just text", "Alice"),
        }
        for seq, (want, (wire, sender)) in enumerate(cases.items(), start=1):
            stored = await MessageRepository.get_by_id(
                await _ingest_text(broadcast, wire, sender, seq)
            )
            assert stored is not None
            assert (stored.signature_status, stored.signer_key) == (want, None), want

    @pytest.mark.asyncio
    async def test_datagram_is_verified_against_the_envelope_name(
        self, test_db, captured_broadcasts
    ):
        from app.decoder import DecryptedGroupData

        _, broadcast = captured_broadcasts
        await _contact(PUB, "Alice")
        blob = b"\x05Alice" + b"\x20" + _signed_body("Alice")
        packet_id, _ = await RawPacketRepository.create(b"signed-gram", TS)
        decrypted = DecryptedGroupData(data_type=0x0120, data=blob, channel_hash="00")
        msg_id, _, _ = await create_group_data_message(
            packet_id=packet_id,
            channel_key=CHANNEL,
            decrypted=decrypted,
            received_at=TS,
            broadcast_fn=broadcast,
        )
        assert msg_id is not None
        stored = await MessageRepository.get_by_id(msg_id)
        assert stored is not None
        assert (stored.signature_status, stored.signer_key) == ("valid", PUB)
