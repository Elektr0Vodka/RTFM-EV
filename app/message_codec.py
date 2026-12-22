"""Compressed and packaged message bodies, decoded once at ingest.

Also decides which outgoing bodies may go out as SMAZ (``compress_outgoing``).

Text bodies: ``s:`` (SMAZ), ``mct:`` (MCOtxt), ``mcmp3:`` / ``mcmp2:`` (MCMP).
GRP_DATA datagrams: the MCO Advanced envelope (``data_type 0x0120`` and the
older ``0xFFF0`` / ``0xFFF1``), see ``docs/CHANNEL_APP_DATA.md`` upstream.
"""

from __future__ import annotations

import asyncio
import logging
import re
from dataclasses import dataclass

from app import atak_payloads, mcmp, mcoimg_v3, mcoimg_v4, mcotxt, smaz, team_payloads
from app.mcoimg_v3 import APP_DATA_TYPE, parse_app_envelope
from app.mcotxt import ByteReader, McoTextMessage
from app.reaction_payloads import is_reaction_text

logger = logging.getLogger(__name__)

LEGACY_IMAGE_DATA_TYPE = 0xFFF0


def _with_reply(message: McoTextMessage) -> str:
    """The text with its reply anchor as the ``@[Name]`` lead the chat shows."""
    author = (message.reply_author or "").strip()
    if not author or message.text.lstrip().startswith(f"@[{author}]"):
        return message.text
    return f"@[{author}] {message.text}"


def _decode_mco_text(text: str) -> McoTextMessage | None:
    body = text.lstrip()
    try:
        if body.startswith(mcotxt.TEXT_PREFIX):
            return mcotxt.decode_text(body)
        if body.startswith((mcmp.TEXT_PREFIX_V3, mcmp.TEXT_PREFIX_V2)):
            return mcmp.decode_text(body)
    except ValueError as exc:
        logger.debug("MCO Advanced text did not decode: %s", exc)
    return None


@dataclass(frozen=True)
class DecodedBody:
    """A message body with any compression undone.

    ``reply_author`` / ``reply_timestamp``: the MCMP v3 (or MCOtxt) reply anchor,
    the replied message's author and ``sender_timestamp``; both None when the
    body carries none. ``mcmp_v3``: the decoded MCMP v3 message, kept for
    signature verification (``app/signed_posts.py``); None for other bodies.
    """

    text: str
    smaz: bool = False
    reply_author: str | None = None
    reply_timestamp: int | None = None
    mcmp_v3: McoTextMessage | None = None


def _mcmp_v3(message: McoTextMessage) -> McoTextMessage | None:
    return message if message.flags is not None else None


def _reply_anchor(message: McoTextMessage) -> tuple[str | None, int | None]:
    author = (message.reply_author or "").strip()
    if not author or message.reply_timestamp is None:
        return None, None
    return author, message.reply_timestamp


async def decode_message(text: str) -> DecodedBody:
    """The body with any compression undone; other text is unchanged.

    MCMP runs in a worker thread: its model is large and a crafted body can take
    a noticeable fraction of a second to reject.
    """
    if text.lstrip().startswith(("mct:", "mcmp2:", "mcmp3:")):
        message = await asyncio.to_thread(_decode_mco_text, text)
        if message is not None and message.text:
            author, reply_timestamp = _reply_anchor(message)
            return DecodedBody(
                _with_reply(message), False, author, reply_timestamp, _mcmp_v3(message)
            )
        return DecodedBody(text)
    decoded, was_smaz = smaz.decode_message_body(text)
    return DecodedBody(decoded, was_smaz)


async def decode_message_body(text: str) -> tuple[str, bool]:
    """``(text, was_smaz)`` with any compression undone; other text is unchanged."""
    decoded = await decode_message(text)
    return decoded.text, decoded.smaz


async def decode_message_text(text: str) -> str:
    return (await decode_message_body(text))[0]


# Bodies another program parses: they go on air as written, never compressed.
# Mirrored in ``frontend/src/utils/smaz.ts``.
_WIRE_FORMAT_PREFIXES = (
    "s:",  # already SMAZ
    "g:",  # meshcore-open GIF
    "m:",  # meshcore-open location marker
    "r:",  # meshcore-open reaction
    "V1|",  # meshcore-open structured DM
    "S:",  # MeshCore SAR marker
    "S2:",
    "MECP/",  # distress alerts must stay readable for everyone
    "!SOS",
    "meshcore://",
    mcoimg_v3.TEXT_PREFIX,
    mcoimg_v4.TEXT_PREFIX,
    mcotxt.TEXT_PREFIX,
    mcmp.TEXT_PREFIX_V2,
    mcmp.TEXT_PREFIX_V3,
    atak_payloads.ENVELOPE_PREFIX,
    *team_payloads.MAP_PREFIXES,
    team_payloads.CAPABILITY_PREFIX,
)
_REPLY_LEAD = re.compile(r"^@\[[^\]]+\]\s+")


def has_wire_format(body: str) -> bool:
    """Whether a body, or what follows its ``@[Name] `` reply lead, has its own format."""
    trimmed = body.strip()
    return trimmed.startswith(_WIRE_FORMAT_PREFIXES) or (
        _REPLY_LEAD.sub("", trimmed, count=1).startswith(_WIRE_FORMAT_PREFIXES)
        or is_reaction_text(trimmed)
    )


def _receivers_can_split(channel_sender_name: str) -> bool:
    """Whether receivers find the body behind the ``<name>: `` the radio adds."""
    return 0 < len(channel_sender_name) < 50 and not any(
        c in channel_sender_name for c in ":[]\x00"
    )


def typed_channel_text(body: str, channel_sender_name: str) -> tuple[str, bool]:
    """``(text, smaz)`` for a channel body someone typed in its ``s:`` form.

    Ingest stores our own echo decoded, so the sent row must hold the same text
    or the echo becomes a second message. Any other body is unchanged.
    """
    if not _receivers_can_split(channel_sender_name):
        return body, False
    return smaz.decode_message_body(body)


def compress_outgoing(body: str, *, channel_sender_name: str | None = None) -> str:
    """The body to put on air: its ``s:`` form when that is allowed and smaller.

    ``channel_sender_name``: our radio name for a channel message. Receivers look
    for ``s:`` behind the ``<name>: `` the radio adds, so a name they cannot split
    off (``:``, ``[`` or ``]``, or 50 characters and up) means plain text.
    """
    if channel_sender_name is not None and not _receivers_can_split(channel_sender_name):
        return body
    return body if has_wire_format(body) else smaz.encode_if_smaller(body)


@dataclass(frozen=True)
class McoDatagram:
    """An MCO Advanced channel datagram."""

    sender_name: str | None
    subtype_version: int | None  # None for the two older data types
    app_payload: bytes | None = None  # subtypeVersion | body, kept with the row
    text: str | None = None  # set when the datagram is a readable text message
    timestamp: int | None = None
    reply_author: str | None = None  # reply anchor, see DecodedBody
    reply_timestamp: int | None = None
    mcmp_v3: McoTextMessage | None = None  # see DecodedBody


def _parse_mco_datagram(data_type: int, data: bytes) -> McoDatagram | None:
    if data_type in (LEGACY_IMAGE_DATA_TYPE, mcmp.V2_DATA_TYPE):
        reader = ByteReader(data)
        try:
            name = reader.utf8() or None
            body = reader.take(reader.remaining)
            text = mcmp.decompress(body) if data_type == mcmp.V2_DATA_TYPE else None
        except ValueError:
            return None
        return McoDatagram(name, None, text=text)
    if data_type != APP_DATA_TYPE or (envelope := parse_app_envelope(data)) is None:
        return None
    name = envelope.sender_name or None
    message: McoTextMessage | None = None
    try:
        if envelope.subtype_version == mcotxt.SUBTYPE_VERSION:
            message = mcotxt.decode_container(envelope.body)
        elif envelope.subtype_version == mcmp.SUBTYPE_VERSION:
            message = mcmp.decode_body(envelope.body)
    except ValueError as exc:
        logger.debug("MCO Advanced datagram did not decode: %s", exc)
    if message is None:
        return McoDatagram(name, envelope.subtype_version, envelope.app_payload)
    if envelope.subtype_version == mcotxt.SUBTYPE_VERSION:
        name = message.sender_name or name  # MCOtxt carries the name inside
    else:
        name = name or message.sender_name
    reply_author, reply_timestamp = _reply_anchor(message)
    return McoDatagram(
        name,
        envelope.subtype_version,
        envelope.app_payload,
        text=_with_reply(message),
        timestamp=message.timestamp,
        reply_author=reply_author,
        reply_timestamp=reply_timestamp,
        mcmp_v3=_mcmp_v3(message),
    )


async def parse_mco_datagram(data_type: int, data: bytes) -> McoDatagram | None:
    """Read an MCO Advanced datagram; None when it is not one or is malformed."""
    if data_type not in (APP_DATA_TYPE, LEGACY_IMAGE_DATA_TYPE, mcmp.V2_DATA_TYPE):
        return None
    return await asyncio.to_thread(_parse_mco_datagram, data_type, data)
