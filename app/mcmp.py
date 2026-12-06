"""MCMP v2/v3 decoder (receive only), MCO Advanced's arithmetic text codec.

MCMP v3 travels as text ``mcmp3:<Base91(body)>`` and as a GRP_DATA datagram
(``data_type 0x0120``, ``subtypeVersion 0x20``). MCMP v2 is the older form
without a container: text ``mcmp2:`` and GRP_DATA ``data_type 0xFFF1``.

Written from ``docs/MCMP_V3_PROTOCOL.md`` and ``lib/helpers/mesh_compressor.dart``
of HDDen/meshcore-open at commit c38c1650 (MIT License, Copyright (c) 2025
zjs81, full text in ``app/mcoimg_v3.py``). The language model is part of the format; it is loaded on first use.
The CDF arithmetic follows the reference step by step on IEEE-754 doubles: any
reordering can move an interval by one and garble the rest of the message.
An MCMP v3 Ed25519 signature is kept with the decoded message and verified in
``app/signed_posts.py``.
"""

from __future__ import annotations

import math
import threading
import zlib
from bisect import bisect_right
from collections import OrderedDict
from functools import lru_cache
from itertools import accumulate
from pathlib import Path

from app.mcoimg_v3 import McoImgError, base91_decode
from app.mcotxt import ByteReader, McoTextMessage

SUBTYPE_VERSION = 0x20
V2_DATA_TYPE = 0xFFF1
TEXT_PREFIX_V3 = "mcmp3:"
TEXT_PREFIX_V2 = "mcmp2:"

_MODEL_PATH = Path(__file__).with_name("mcmp_model_en_ru.bin")
_BOS = "\x02"
_EOF = "\x03"
_ESC = "\x04"
_SCALE = 1 << 20
_SCRIPT_BOOST = 8
_ESC_FREQ = 500
# The reference stops at 4096 symbols. No frame on the air holds more than 184
# bytes, so a lower bound only cuts streams that never end.
_MAX_SYMBOLS = 1024
_CDF_CACHE = 2048

_FLAG_REPLY = 0x01
_FLAG_SIGNED = 0x02
_FLAG_SENDER = 0x04
_SIGNATURE_LEN = 64

_UNICODE_BLOCKS = (
    (0x0400, 256),
    (0x0100, 336),
    (0x2000, 112),
    (0x2190, 112),
    (0x2600, 448),
    (0x1F300, 768),
    (0x1F600, 80),
    (0x1F900, 256),
    (0xFE00, 16),
    (0x1FA70, 144),
)

_FULL = 1 << 32
_HALF = 1 << 31
_QUARTER = 1 << 30
_THREE_QUARTER = 3 << 30
_MASK = _FULL - 1


class McmpError(ValueError):
    """Not a valid MCMP payload."""


def _script(char: str) -> str:
    cp = ord(char)
    if cp < 0x41:
        return "Common"
    if cp <= 0x024F or 0x1E00 <= cp <= 0x1EFF:
        return "Latin"
    if 0x0400 <= cp <= 0x052F:
        return "Cyrillic"
    return "Common" if cp > 0xFFFF else "Other"


def _unpack_varints(blob: bytes) -> list[int]:
    out: list[int] = []
    value = shift = 0
    for byte in blob:
        value |= (byte & 0x7F) << shift
        if byte & 0x80:
            shift += 7
        else:
            out.append(value)
            value = shift = 0
    return out


class _Model:
    def __init__(self, blob: bytes) -> None:
        self.source_sha256 = blob[:32].hex()
        reader = ByteReader(blob[32:], McmpError)
        self.order = reader.varuint()
        self.vocab = reader.utf8()
        self.index = {sym: i for i, sym in enumerate(self.vocab)}
        # context -> packed (symbol index, count) varints, one table per order
        self.tables: list[dict[str, bytes]] = []
        for _ in range(self.order + 1):
            table: dict[str, bytes] = {}
            for _ in range(reader.varuint()):
                context = reader.utf8()
                table[context] = reader.take(reader.varuint())
            self.tables.append(table)
        self.eof = self.index[_EOF]
        self.esc = self.index[_ESC]
        self._scripts = [_script(sym) for sym in self.vocab]
        self._cache: OrderedDict[tuple[bool, str], list[int]] = OrderedDict()
        self._lock = threading.Lock()

    @lru_cache(maxsize=64)  # noqa: B019 - the model is a process-wide singleton
    def _epsilon(
        self, script: str | None, boost: int, has_escapes: bool
    ) -> tuple[tuple[int, ...], int]:
        compatible = script is not None and script != "Common"
        freqs: list[int] = []
        for i, own in enumerate(self._scripts):
            if i == self.esc:
                freqs.append(_ESC_FREQ if has_escapes else 0)
            elif compatible and own in (script, "Common"):
                freqs.append(boost)
            elif own == "Common":
                freqs.append(max(1, boost // 3))
            else:
                freqs.append(1)
        total = sum(freqs)
        if total > _SCALE // 2:
            factor = (_SCALE // 2) / total
            freqs = [max(1, int(freq * factor)) for freq in freqs]
            total = sum(freqs)
        return tuple(freqs), total

    def cumulative(self, context: str, has_escapes: bool) -> list[int]:
        """Upper bound of every symbol's interval, in vocabulary order."""
        key = (has_escapes, context)
        with self._lock:
            cached = self._cache.get(key)
            if cached is not None:
                self._cache.move_to_end(key)
                return cached
        result = self._compute(context, has_escapes)
        with self._lock:
            self._cache[key] = result
            if len(self._cache) > _CDF_CACHE:
                self._cache.popitem(last=False)
        return result

    def _compute(self, context: str, has_escapes: bool) -> list[int]:
        active: list[tuple[list[int], int, float]] = []
        total_weight = 0.0
        max_order = -1
        for n in range(self.order, -1, -1):
            packed = self.tables[n].get(context[-n:] if n else "")
            if not packed:
                continue
            pairs = _unpack_varints(packed)
            total = sum(pairs[1::2])
            if total <= 0:
                continue
            confidence = total / (total + 1.5)
            weight = float((n + 1) ** 3) * math.log(total + 1) * confidence
            active.append((pairs, total, weight))
            total_weight += weight
            max_order = max(max_order, n)

        script: str | None = None
        for char in reversed(context):
            if char == _BOS:
                continue
            script = _script(char)
            if script != "Common":
                break
        boost = _SCRIPT_BOOST * 4 if max_order <= 2 else _SCRIPT_BOOST
        base, epsilon_total = self._epsilon(script, boost, has_escapes)
        freqs = list(base)
        if total_weight > 0:
            scale = _SCALE - epsilon_total
            for pairs, total, weight in active:
                factor = (weight / total_weight) * scale / total
                for i in range(0, len(pairs), 2):
                    freqs[pairs[i]] += int(pairs[i + 1] * factor)

        diff = _SCALE - sum(freqs)
        if diff > 0:
            freqs[freqs.index(max(freqs))] += diff
        elif diff < 0:
            remaining = -diff
            for i in sorted(range(len(freqs)), key=lambda j: -freqs[j]):
                if remaining <= 0:
                    break
                remove = min(freqs[i] - 1, remaining)
                freqs[i] -= remove
                remaining -= remove
        return list(accumulate(freqs))


_model_lock = threading.Lock()
_model_instance: _Model | None = None


def _model() -> _Model:
    global _model_instance
    with _model_lock:
        if _model_instance is None:
            _model_instance = _Model(zlib.decompress(_MODEL_PATH.read_bytes()))
        return _model_instance


class _Decoder:
    def __init__(self, data: bytes) -> None:
        self._data = data
        self._bits = len(data) * 8
        self._pos = 0
        self.low = 0
        self.high = _MASK
        self.value = 0
        for _ in range(32):
            self.value = (self.value << 1) | self._bit()

    @property
    def exhausted(self) -> bool:
        """Past the end of the input by far more than the zeros an encoder drops."""
        return self._pos > self._bits + 256

    def _bit(self) -> int:
        pos = self._pos
        self._pos += 1
        if pos >= self._bits:
            return 0
        return (self._data[pos >> 3] >> (7 - (pos & 7))) & 1

    def _narrow(self, low_count: int, high_count: int, total: int) -> None:
        span = self.high - self.low + 1
        self.high = self.low + span * high_count // total - 1
        self.low = self.low + span * low_count // total
        while True:
            if self.high < _HALF:
                offset = 0
            elif self.low >= _HALF:
                offset = _HALF
            elif self.low >= _QUARTER and self.high < _THREE_QUARTER:
                offset = _QUARTER
            else:
                return
            self.low = (self.low - offset) << 1
            self.high = ((self.high - offset) << 1) | 1
            self.value = ((self.value - offset) << 1) | self._bit()

    def _scaled(self, total: int) -> int:
        return ((self.value - self.low + 1) * total - 1) // (self.high - self.low + 1)

    def symbol(self, cumulative: list[int]) -> int:
        index = min(bisect_right(cumulative, self._scaled(_SCALE)), len(cumulative) - 1)
        self._narrow(cumulative[index - 1] if index else 0, cumulative[index], _SCALE)
        return index

    def uniform(self, total: int) -> int:
        index = min(self._scaled(total), total - 1)
        self._narrow(index, index + 1, total)
        return index

    def codepoint(self) -> int:
        block = self.uniform(len(_UNICODE_BLOCKS) + 1)
        if block < len(_UNICODE_BLOCKS):
            start, size = _UNICODE_BLOCKS[block]
            return start + self.uniform(size)
        value = self.uniform(128)
        value |= self.uniform(128) << 7
        return value | self.uniform(128) << 14


class _Encoder:
    """Used only to check that a stream is what the reference would have sent."""

    def __init__(self) -> None:
        self.low = 0
        self.high = _MASK
        self.pending = 0
        self.bits: list[int] = []

    def _emit(self, bit: int) -> None:
        self.bits.append(bit)
        self.bits.extend([1 - bit] * self.pending)
        self.pending = 0

    def encode(self, low_count: int, high_count: int, total: int) -> None:
        span = self.high - self.low + 1
        self.high = self.low + span * high_count // total - 1
        self.low = self.low + span * low_count // total
        while True:
            if self.high < _HALF:
                self._emit(0)
                offset = 0
            elif self.low >= _HALF:
                self._emit(1)
                offset = _HALF
            elif self.low >= _QUARTER and self.high < _THREE_QUARTER:
                self.pending += 1
                offset = _QUARTER
            else:
                return
            self.low = (self.low - offset) << 1
            self.high = ((self.high - offset) << 1) | 1

    def codepoint(self, cp: int) -> None:
        blocks = len(_UNICODE_BLOCKS) + 1
        for ident, (start, size) in enumerate(_UNICODE_BLOCKS):
            if start <= cp < start + size:
                self.encode(ident, ident + 1, blocks)
                self.encode(cp - start, cp - start + 1, size)
                return
        self.encode(blocks - 1, blocks, blocks)
        for shift in (0, 7, 14):
            part = (cp >> shift) & 0x7F
            self.encode(part, part + 1, 128)

    def finish(self) -> bytes:
        self.pending += 1
        self._emit(0 if self.low < _QUARTER else 1)
        bits = self.bits + [0] * (-len(self.bits) % 8)
        value = int("".join(map(str, bits)), 2)
        return value.to_bytes(len(bits) // 8, "big")


def _decode_arithmetic(data: bytes, has_escapes: bool) -> str:
    model = _model()
    decoder = _Decoder(data)
    context = _BOS * model.order
    out: list[str] = []
    for _ in range(_MAX_SYMBOLS):
        index = decoder.symbol(model.cumulative(context, has_escapes))
        if index == model.eof:
            return "".join(out)
        if index == model.esc and has_escapes:
            cp = decoder.codepoint()
            if cp > 0x10FFFF or 0xD800 <= cp <= 0xDFFF:
                raise McmpError("invalid escaped code point")
            char = chr(cp)
        else:
            char = model.vocab[index]
        if decoder.exhausted:
            break
        out.append(char)
        context = (context + char)[-model.order :]
    raise McmpError("stream does not end")


def compress(text: str) -> bytes:
    """The reference byte encoder; used to verify received streams."""
    raw = text.encode("utf-8")
    if not raw:
        return b""
    model = _model()
    has_escapes = any(char not in model.index for char in text)
    encoder = _Encoder()
    context = _BOS * model.order
    for char in text:
        cumulative = model.cumulative(context, has_escapes)
        index = model.index.get(char, model.esc)
        encoder.encode(cumulative[index - 1] if index else 0, cumulative[index], _SCALE)
        if char not in model.index:
            encoder.codepoint(ord(char))
        context = (context + char)[-model.order :]
    cumulative = model.cumulative(context, has_escapes)
    encoder.encode(cumulative[model.eof - 1], cumulative[model.eof], _SCALE)
    packed = bytes([1 if has_escapes else 0]) + encoder.finish()
    return raw if len(packed) > len(raw) and raw[0] >= 0x02 else packed


def decompress(data: bytes) -> str:
    """Decode the byte form (MCMP v3 ``compressedText``, MCMP v2 datagram body)."""
    if not data:
        return ""
    if data[0] > 0x01:
        try:
            return data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise McmpError("invalid UTF-8") from exc
    text = _decode_arithmetic(data[1:], data[0] == 1) if len(data) > 1 else ""
    if compress(text) != data:
        raise McmpError("not a canonical MCMP stream")
    return text


def _base91(text: str) -> bytes:
    try:
        return base91_decode(text)
    except McoImgError as exc:
        raise McmpError(str(exc)) from exc


def decode_body(body: bytes) -> McoTextMessage:
    """Decode an MCMP v3 container."""
    reader = ByteReader(body, McmpError)
    flags = reader.u8()
    if flags & ~(_FLAG_REPLY | _FLAG_SIGNED | _FLAG_SENDER):
        raise McmpError("unknown container flags")
    timestamp = reader.u32()
    sender = reader.utf8() if flags & _FLAG_SENDER else None
    signature = reader.take(_SIGNATURE_LEN) if flags & _FLAG_SIGNED else None
    reply_author = reply_timestamp = None
    if flags & _FLAG_REPLY:
        reply_author = reader.utf8()
        reply_timestamp = reader.u32()
    text = decompress(reader.take(reader.remaining))
    return McoTextMessage(
        text,
        timestamp,
        sender,
        reply_author,
        reply_timestamp,
        signature is not None,
        flags=flags,
        signature=signature,
    )


def decode_text(text: str) -> McoTextMessage:
    """Decode an ``mcmp3:`` or ``mcmp2:`` body."""
    body = text.lstrip()
    if body.startswith(TEXT_PREFIX_V3) and len(body) > len(TEXT_PREFIX_V3):
        return decode_body(_base91(body[len(TEXT_PREFIX_V3) :].rstrip()))
    if body.startswith(TEXT_PREFIX_V2) and len(body) > len(TEXT_PREFIX_V2):
        rest = body[len(TEXT_PREFIX_V2) :]
        if rest[0] == "!":
            return McoTextMessage("")
        if rest[0] in '"#':
            return McoTextMessage(_decode_arithmetic(_base91(rest[1:].rstrip()), rest[0] == "#"))
        return McoTextMessage(rest)
    raise McmpError("not an MCMP text")
