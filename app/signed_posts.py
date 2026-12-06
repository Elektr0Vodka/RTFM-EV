"""Verified senders: MCMP v3 Ed25519 signature verification (receive only).

Written from ``docs/MCMP_V3_PROTOCOL.md`` ("Signatures and verification") and
``lib/helpers/mcmp_signature_verifier.dart`` of HDDen/meshcore-open at commit
612357dc (MIT License, Copyright (c) 2025 zjs81, full text in
``app/mcoimg_v3.py``). Pure functions: the caller looks up the candidate
contacts and the channel key.

Only the channel context is verified here. A signature proves which key signed
the message, not who owns a name: ``valid`` means "a known contact with this
exact name holds the key that signed it", nothing more.
"""

from __future__ import annotations

import hashlib
import hmac
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Literal

from nacl.exceptions import BadSignatureError, CryptoError
from nacl.signing import VerifyKey

from app.mcotxt import McoTextMessage

SignatureStatus = Literal["unsigned", "valid", "invalid", "unverifiable"]

SIGNING_DOMAIN = b"MCOAPP:MCMP:SIGNED:v3"
BINDING_DOMAIN = b"MCOAPP:MCMP:BIND:v3"
CONTEXT_CHANNEL = 0x01
_FLAG_REPLY = 0x01
_KEY_HEX_LEN = 64


@dataclass(frozen=True)
class Verification:
    """Outcome for one message. ``signer_key`` (lowercase hex) only for ``valid``."""

    status: SignatureStatus
    signer_key: str | None = None


def channel_binding(psk: bytes) -> bytes:
    """``HMAC-SHA256(key = channel PSK, "MCOAPP:MCMP:BIND:v3")``, all 32 bytes."""
    return hmac.new(psk, BINDING_DOMAIN, hashlib.sha256).digest()


def _varuint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def canonical_bytes(
    *,
    context: int,
    binding: bytes,
    sender_name: str,
    timestamp: int,
    flags: int,
    text: str,
    reply_author: str | None = None,
    reply_timestamp: int | None = None,
) -> bytes:
    """The exact byte string an MCMP v3 signature covers."""
    if len(binding) != 32:
        raise ValueError("binding must be 32 bytes")
    if (reply_author is None) != (reply_timestamp is None):
        raise ValueError("reply author and timestamp go together")
    if bool(flags & _FLAG_REPLY) != (reply_author is not None):
        raise ValueError("reply flag does not match the reply fields")
    name = sender_name.encode("utf-8")
    out = bytearray(SIGNING_DOMAIN)
    out.append(context)
    out += binding
    out += _varuint(len(name)) + name
    out += (timestamp & 0xFFFFFFFF).to_bytes(4, "little")
    out.append(flags)
    if reply_author is not None and reply_timestamp is not None:
        author = reply_author.encode("utf-8")
        out += _varuint(len(author)) + author
        out += (reply_timestamp & 0xFFFFFFFF).to_bytes(4, "little")
    out += text.encode("utf-8")
    return bytes(out)


def _verifies(public_key_hex: str, message: bytes, signature: bytes) -> bool:
    try:
        VerifyKey(bytes.fromhex(public_key_hex)).verify(message, signature)
    except (BadSignatureError, CryptoError, ValueError, TypeError):
        return False
    return True


def verify_channel(
    message: McoTextMessage,
    sender_name: str | None,
    channel_psk: bytes,
    contacts: Iterable[tuple[str | None, str]],
) -> Verification | None:
    """Signature status of a decoded channel message.

    ``sender_name``: the displayed sender, from the outer ``Name: text`` or the
    datagram envelope. ``contacts``: ``(name, public_key_hex)`` pairs; only
    those whose trimmed name equals the trimmed sender (case-sensitive) and
    that hold a full 32-byte key are tried. None when the message is not MCMP
    v3 (the spec's ``none``).
    """
    if message.flags is None or message.timestamp is None:
        return None
    signature = message.signature
    if signature is None:
        return Verification("unsigned")
    outer = (sender_name or "").strip()
    # The body must not sign one identity while the row shows another.
    if message.sender_name is not None and message.sender_name.strip() != outer:
        return Verification("invalid")
    keys = [
        key.lower()
        for name, key in contacts
        if outer
        and (name or "").strip() == outer
        and len(key) == _KEY_HEX_LEN
        and all(c in "0123456789abcdefABCDEF" for c in key)
    ]
    if not keys:
        return Verification("unverifiable")
    try:
        canonical = canonical_bytes(
            context=CONTEXT_CHANNEL,
            binding=channel_binding(channel_psk),
            sender_name=sender_name or "",
            timestamp=message.timestamp,
            flags=message.flags,
            text=message.text,
            reply_author=message.reply_author,
            reply_timestamp=message.reply_timestamp,
        )
    except ValueError:
        return Verification("invalid")
    for key in dict.fromkeys(keys):
        if _verifies(key, canonical, signature):
            return Verification("valid", key)
    return Verification("invalid")
