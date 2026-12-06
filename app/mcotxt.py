"""MCOtxt v1 decoder (receive only), MCO Advanced's table-based text codec.

Travels as channel/DM text ``mct:<Base91(0x31 | container)>`` and as a GRP_DATA
datagram (``data_type 0x0120``, ``subtypeVersion 0x31``); MCOimg v4 text figures
embed the bare stream. Written from ``docs/MCOTXT_V1_PROTOCOL.md`` and
``lib/MCOtxt/mcotxt_codec.dart`` of HDDen/meshcore-open at commit c38c1650
(MIT License, Copyright (c) 2025 zjs81, full text in ``app/mcoimg_v3.py``). Fails closed: anything unexpected
raises ``McoTxtError``.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import cache

from app.mcoimg_v3 import McoImgError, base91_decode
from app.mcotxt_models import MODELS

SUBTYPE_VERSION = 0x31
TEXT_PREFIX = "mct:"

_PUNCTUATION = " .,!?:;-—_'\"«»“”„‘’()[]/\\@#%&+=\n"
_LANGUAGES = ("en", "ru", "fr", "de", "it", "uk", "be")
_NO_LANGUAGE = 255

# Container flags.
_FLAG_REPLY = 0x01
_FLAG_SENDER = 0x02
_FLAG_TIMESTAMP_INHERITED = 0x04

# Prediction contexts.
_START = -1
_AFTER_PUNCT = -2


class McoTxtError(ValueError):
    """Not a valid MCOtxt v1 payload."""


class McoTxtUnsupportedError(McoTxtError):
    """A newer codec version, model generation or language than we carry."""


@dataclass(frozen=True)
class _Model:
    primary: str
    extension: str
    start: tuple[int, ...]
    punct_start: tuple[int, ...]
    top4: tuple[int, ...]
    to_upper: dict[str, str]
    index: dict[str, int]

    @property
    def symbols(self) -> str:
        return self.primary + self.extension


@cache
def _model(language: int) -> _Model:
    raw = MODELS[_LANGUAGES[language]]
    uppers, lowers = raw["upper"]
    to_upper: dict[str, str] = {}
    for up, low in zip(uppers, lowers, strict=True):
        to_upper.setdefault(low, up)
    symbols = raw["primary"] + raw["extension"]
    return _Model(
        primary=raw["primary"],
        extension=raw["extension"],
        start=raw["start"],
        punct_start=raw["punct_start"],
        top4=raw["top4"],
        to_upper=to_upper,
        index={sym: i for i, sym in enumerate(symbols)},
    )


class _Bits:
    """MSB-first bit reader over an exact bit count."""

    def __init__(self, data: bytes, bit_length: int) -> None:
        if bit_length < 0 or bit_length > len(data) * 8:
            raise McoTxtError("bit length exceeds the stream")
        self._value = int.from_bytes(data, "big")
        self._total = len(data) * 8
        self._pos = 0
        self._end = bit_length

    @property
    def remaining(self) -> int:
        return self._end - self._pos

    def read(self, count: int) -> int:
        if count > self.remaining:
            raise McoTxtError("unexpected end of stream")
        self._pos += count
        return (self._value >> (self._total - self._pos)) & ((1 << count) - 1)

    def read_bytes(self, count: int) -> bytes:
        return bytes(self.read(8) for _ in range(count))


def _header_field(bits: _Bits) -> int:
    value = bits.read(3)
    return value if value != 7 else 7 + bits.read(8)


def _utf8(data: bytes) -> str:
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise McoTxtError("invalid UTF-8") from exc


def _available(language: int) -> int:
    if not 0 <= language < len(_LANGUAGES):
        raise McoTxtUnsupportedError("unknown language")
    return language


def decode_stream(data: bytes, bit_length: int) -> str:
    """Decode one MCOtxt v1 bit stream of exactly ``bit_length`` bits."""
    bits = _Bits(data, bit_length)
    if _header_field(bits) != 1:
        raise McoTxtUnsupportedError("unknown codec version")
    generation = _header_field(bits)
    lang_a = bits.read(3)
    lang_b_or_format = bits.read(3)
    lang_b: int | None
    if lang_a == 7:
        if lang_b_or_format == 1:  # RAW_UTF8: no tables, any generation
            if bits.read(4) != 0 or bits.remaining % 8:
                raise McoTxtError("bad RAW_UTF8 header")
            return _utf8(bits.read_bytes(bits.remaining // 8))
        if lang_b_or_format != 0:
            raise McoTxtUnsupportedError("reserved extended header")
        lang_a = bits.read(8)
        raw_b = bits.read(8)
        lang_b = None if raw_b == _NO_LANGUAGE else raw_b
    else:
        lang_b = None if lang_b_or_format == 7 else lang_b_or_format
    if generation != 0:
        raise McoTxtUnsupportedError("unknown model generation")
    _available(lang_a)
    if lang_b is not None:
        _available(lang_b)

    current = lang_a
    model = _model(current)
    context = _START  # or _AFTER_PUNCT, or the index of the previous symbol
    shift = False
    caps = False
    out: list[str] = []

    def symbol(char: str) -> None:
        nonlocal context, shift
        upper = model.to_upper.get(char)
        if shift and upper is None:
            raise McoTxtError("SHIFT on a symbol without case")
        out.append(upper if upper is not None and caps != shift else char)
        context = model.index[char]
        shift = False

    def no_shift() -> None:
        if shift:
            raise McoTxtError("SHIFT before a control token")

    while bits.remaining > 0:
        if bits.read(1) == 0:  # TOP4
            if bits.read(1) == 0:
                rank = 0
            elif bits.read(1) == 0:
                rank = 1
            else:
                rank = 2 + bits.read(1)
            if context == _START:
                row = model.start[rank]
            elif context == _AFTER_PUNCT:
                row = model.punct_start[rank]
            else:
                row = model.top4[context * 4 + rank]
            symbol(model.symbols[row])
        elif bits.read(1) == 0:  # PRIMARY
            ident = bits.read(5)
            if ident >= len(model.primary):
                raise McoTxtError("bad primary id")
            symbol(model.primary[ident])
        elif bits.read(1) == 0:  # PUNCTUATION
            no_shift()
            char = _PUNCTUATION[bits.read(5)]
            out.append(char)
            if char == " ":
                context = context if context >= 0 else _START
            else:
                context = _START if char == "\n" else _AFTER_PUNCT
        elif bits.read(1) == 0:  # EXTENSION
            ident = bits.read(5)
            if ident >= len(model.extension):
                raise McoTxtError("bad extension id")
            symbol(model.extension[ident])
        elif bits.read(1) == 0:  # SHIFT
            no_shift()
            shift = True
        elif bits.read(1) == 0:  # TOGGLE_LANGUAGE
            no_shift()
            if lang_b is None or current not in (lang_a, lang_b):
                raise McoTxtError("TOGGLE_LANGUAGE outside the language pair")
            current = lang_b if current == lang_a else lang_a
            model = _model(current)
            context = _START
        else:
            no_shift()
            sub = bits.read(3)
            if sub == 0:  # SWITCH_OTHER_LANGUAGE
                current = _available(bits.read(8))
                model = _model(current)
                context = _START
            elif sub == 1:  # RESET_CONTEXT
                context = _START
            elif sub == 2:  # UTF8_RUN
                out.append(_utf8(bits.read_bytes(bits.read(5) + 1)))
                context = _START
            elif sub == 3:  # TOGGLE_CASE_MODE
                caps = not caps
            else:
                raise McoTxtUnsupportedError("reserved control token")
    if shift:
        raise McoTxtError("stream ends after SHIFT")
    return "".join(out)


@dataclass(frozen=True)
class McoTextMessage:
    """Decoded MCOtxt or MCMP message."""

    text: str
    timestamp: int | None = None  # None: inherited from the carrying packet
    sender_name: str | None = None
    reply_author: str | None = None
    reply_timestamp: int | None = None
    signed: bool = False
    # MCMP v3 only (None for MCOtxt and MCMP v2): the exact container flags byte
    # and the 64-byte Ed25519 signature, kept so app/signed_posts.py can verify.
    flags: int | None = None
    signature: bytes | None = None


class ByteReader:
    """Fields shared by the MCOtxt and MCMP containers."""

    def __init__(self, data: bytes, error: type[ValueError] = McoTxtError) -> None:
        self._data = data
        self._pos = 0
        self._error = error

    @property
    def remaining(self) -> int:
        return len(self._data) - self._pos

    def take(self, count: int) -> bytes:
        if count > self.remaining:
            raise self._error("truncated field")
        self._pos += count
        return self._data[self._pos - count : self._pos]

    def u8(self) -> int:
        return self.take(1)[0]

    def u32(self) -> int:
        return int.from_bytes(self.take(4), "little")

    def varuint(self) -> int:
        value = 0
        for shift in range(0, 35, 7):
            byte = self.u8()
            value |= (byte & 0x7F) << shift
            if not byte & 0x80:
                return value
        raise self._error("varuint too long")

    def utf8(self) -> str:
        try:
            return self.take(self.varuint()).decode("utf-8")
        except UnicodeDecodeError as exc:
            raise self._error("invalid UTF-8") from exc


def _read_string(reader: ByteReader) -> str:
    mode = reader.u8()
    if mode == 0:
        bit_length = reader.varuint()
        return decode_stream(reader.take((bit_length + 7) >> 3), bit_length)
    if mode == 1:
        return reader.utf8()
    raise McoTxtError("unknown string mode")


def decode_container(body: bytes) -> McoTextMessage:
    """Decode the application container (everything after ``subtypeVersion``)."""
    reader = ByteReader(body)
    flags = reader.u8()
    if flags & ~(_FLAG_REPLY | _FLAG_SENDER | _FLAG_TIMESTAMP_INHERITED):
        raise McoTxtUnsupportedError("unknown container flags")
    timestamp = None if flags & _FLAG_TIMESTAMP_INHERITED else reader.u32()
    sender = _read_string(reader) if flags & _FLAG_SENDER else None
    reply_author = reply_timestamp = None
    if flags & _FLAG_REPLY:
        reply_author = _read_string(reader)
        reply_timestamp = reader.u32()
    text = _read_string(reader)
    if reader.remaining:
        raise McoTxtError("trailing bytes")
    return McoTextMessage(text, timestamp, sender, reply_author, reply_timestamp)


def decode_text(text: str) -> McoTextMessage:
    """Decode a ``mct:<Base91>`` body."""
    body = text.lstrip()
    if not body.startswith(TEXT_PREFIX) or len(body) == len(TEXT_PREFIX):
        raise McoTxtError("not an MCOtxt text")
    try:
        payload = base91_decode(body[len(TEXT_PREFIX) :].rstrip())
    except McoImgError as exc:
        raise McoTxtError(str(exc)) from exc
    if not payload or payload[0] != SUBTYPE_VERSION:
        raise McoTxtUnsupportedError("unknown MCOtxt revision")
    return decode_container(payload[1:])
