"""MCOimg v4 decoder and SVG renderer (receive only).

MCOimg v4 is MCO Advanced's vector picture format: GRP_DATA ``data_type 0x0120``
with ``subtypeVersion 0x14``, or channel text ``im4:<Base91(body)>``. Written
from ``docs/mcoimg_v4_reference.md``, ``lib/helpers/mcoimg_v4_codec.dart`` and
``lib/widgets/mco_image_v4_view.dart`` of HDDen/meshcore-open at commit c38c1650
(MIT License, Copyright (c) 2025 zjs81, full text in ``app/mcoimg_v3.py``).

Fails closed like the reference: a damaged drawing raises ``McoImgError`` and a
format this build does not know raises ``McoImgUnsupportedError``. The output
limits (``_MAX_*``) are ours: a 165-byte packet can describe repeats of repeats
that grow without end.
"""

from __future__ import annotations

import base64
import hashlib
import math
from dataclasses import dataclass, replace
from xml.sax.saxutils import escape

from app import mcoimg_palettes as pal
from app import mcoimg_v3 as v3
from app.mcoimg_v3 import McoImgError
from app.mcotxt import McoTxtError, McoTxtUnsupportedError, decode_stream

SUBTYPE_VERSION = 0x14
TEXT_PREFIX = "im4:"

_DELTA_WIDTHS = (3, 4, 5, 6)
_FIXED_BLACK = {
    v3.MONO: 1,
    v3.MASTER4: 3,
    v3.MASTER8: 2,
    v3.MASTER16: 2,
    v3.MASTER32: 3,
    v3.MASTER64: 7,
    v3.GRAYSCALE16: 15,
    v3.GRAYSCALE32: 31,
    v3.GRAYSCALE8: 7,
}

_MAX_POINTS = 6_000
_MAX_RASTER_PIXELS = 4 * 256 * 256

Point = tuple[int, int]


class McoImgUnsupportedError(McoImgError):
    """A valid picture that needs a newer decoder."""


@dataclass(frozen=True)
class Style:
    fill: int | None  # profile colour id (global512 index for dynamic profiles)
    stroke: int | None
    width: int = 1


@dataclass(frozen=True)
class Figure:
    style: Style

    def moved(self, dx: int, dy: int) -> Figure:
        raise NotImplementedError

    def restyled(self, style: Style) -> Figure:
        return replace(self, style=style)

    def points(self) -> tuple[Point, ...]:
        raise NotImplementedError

    @property
    def weight(self) -> int:
        return max(1, len(self.points()))


def _shift(point: Point, dx: int, dy: int) -> Point:
    return (point[0] + dx, point[1] + dy)


@dataclass(frozen=True)
class Dot(Figure):
    at: Point

    def moved(self, dx: int, dy: int) -> Dot:
        return replace(self, at=_shift(self.at, dx, dy))

    def points(self) -> tuple[Point, ...]:
        return (self.at,)


@dataclass(frozen=True)
class Line(Figure):
    start: Point
    end: Point

    def moved(self, dx: int, dy: int) -> Line:
        return replace(self, start=_shift(self.start, dx, dy), end=_shift(self.end, dx, dy))

    def points(self) -> tuple[Point, ...]:
        return (self.start, self.end)


@dataclass(frozen=True)
class Area(Figure):
    """A rectangle or ellipse given by three control points."""

    ellipse: bool
    first: Point
    second: Point
    third: Point

    def moved(self, dx: int, dy: int) -> Area:
        return replace(
            self,
            first=_shift(self.first, dx, dy),
            second=_shift(self.second, dx, dy),
            third=_shift(self.third, dx, dy),
        )

    def points(self) -> tuple[Point, ...]:
        return (self.first, self.second, self.third)


@dataclass(frozen=True)
class Path(Figure):
    nodes: tuple[Point, ...]
    closed: bool

    def moved(self, dx: int, dy: int) -> Path:
        return replace(self, nodes=tuple(_shift(p, dx, dy) for p in self.nodes))

    def points(self) -> tuple[Point, ...]:
        return self.nodes


@dataclass(frozen=True)
class Wave(Figure):
    start: Point
    end: Point
    depth: int
    closed: bool

    def moved(self, dx: int, dy: int) -> Wave:
        return replace(self, start=_shift(self.start, dx, dy), end=_shift(self.end, dx, dy))

    def points(self) -> tuple[Point, ...]:
        return (self.start, self.end)


@dataclass(frozen=True)
class Text(Figure):
    origin: Point
    area_width: int | None
    align: int  # 0 left, 1 center, 2 right
    font_size: int
    text: str

    def moved(self, dx: int, dy: int) -> Text:
        return replace(self, origin=_shift(self.origin, dx, dy))

    def points(self) -> tuple[Point, ...]:
        return (self.origin,)

    @property
    def weight(self) -> int:
        return 1 + len(self.text)


@dataclass(frozen=True)
class Group(Figure):
    children: tuple[Figure, ...]

    def moved(self, dx: int, dy: int) -> Group:
        return replace(self, children=tuple(child.moved(dx, dy) for child in self.children))

    def restyled(self, style: Style) -> Group:
        if style == self.style:
            return self
        return Group(style, tuple(child.restyled(style) for child in self.children))

    def points(self) -> tuple[Point, ...]:
        return ()

    @property
    def weight(self) -> int:
        return 1 + sum(child.weight for child in self.children)


@dataclass(frozen=True)
class Raster(Figure):
    at: Point
    image: v3.McoImage

    def points(self) -> tuple[Point, ...]:
        return (self.at,)


@dataclass(frozen=True)
class Document:
    width: int
    height: int
    profile: int
    mixed: bool
    background: int | None
    figures: tuple[Figure, ...]

    @property
    def colors(self) -> tuple[int, ...]:
        return pal.GLOBAL512 if v3._is_dynamic(self.profile) else v3._FIXED_COLORS[self.profile]


@dataclass(frozen=True)
class DecodedV4:
    document: Document
    canonical: bytes
    target_name: str | None = None
    reply_timestamp: int | None = None

    @property
    def image_id(self) -> str:
        data = bytes([SUBTYPE_VERSION, 0]) + self.canonical
        return hashlib.md5(data, usedforsecurity=False).hexdigest()


class _Bits:
    """LSB-first bit reader with the v4 integer primitives."""

    def __init__(self, data: bytes) -> None:
        self._value = int.from_bytes(data, "little")
        self._end = len(data) * 8
        self.pos = 0

    @property
    def remaining(self) -> int:
        return self._end - self.pos

    def read(self, bits: int) -> int:
        if bits > self.remaining:
            raise McoImgError("Unexpected end of v4 bits")
        value = (self._value >> self.pos) & ((1 << bits) - 1)
        self.pos += bits
        return value

    def flag(self) -> bool:
        return self.read(1) == 1

    def zigzag(self, bits: int) -> int:
        value = self.read(bits)
        return -((value + 1) >> 1) if value & 1 else value >> 1

    def compact(self) -> int:
        if not self.flag():
            return self.read(2)
        if not self.flag():
            return self.read(4) + 4
        if not self.flag():
            return self.read(8) + 20
        value = 0
        for i in range(5):
            byte = self.read(8)
            value |= (byte & 0x7F) << (7 * i)
            if not byte & 0x80:
                if (i and not byte & 0x7F) or value <= 275:
                    raise McoImgError("Non-canonical v4 compact uint")
                return value
        raise McoImgError("V4 bit varuint is too long")

    def raw_bytes(self, length: int) -> bytes:
        if length > self.remaining // 8:
            raise McoImgError("Unexpected end of v4 bits")
        return self.read(length * 8).to_bytes(length, "little")


def _bit_length(value: int) -> int:
    return max(1, value.bit_length())


def _margin(size: int) -> int:
    return min(16, max(1, (size + 7) // 8))


def _read_dimensions(bits: _Bits) -> tuple[int, int]:
    mode = bits.read(2)
    if mode == 0:
        width = height = bits.read(6) + 1
        canonical = True
    elif mode == 1:
        width, height = bits.read(5) + 1, bits.read(5) + 1
        canonical = width != height
    elif mode == 2:
        width, height = bits.read(6) + 1, bits.read(6) + 1
        canonical = width != height and max(width, height) > 32
    elif not bits.flag():
        width = height = bits.read(8) + 1
        canonical = width > 64
    else:
        width, height = bits.read(8) + 1, bits.read(8) + 1
        canonical = width != height and max(width, height) > 64
    if not canonical:
        raise McoImgError("Non-canonical v4 dimensions")
    return width, height


@dataclass
class _State:
    """What a command stream (the document, or one group) carries along."""

    style: Style
    align: int
    font_size: int
    history: list[Figure]


class _Reader:
    def __init__(self, bits: _Bits) -> None:
        self.bits = bits
        mode = bits.read(2)
        if mode > 1:
            raise McoImgUnsupportedError("Unsupported MCOimg v4 mode")
        self.mixed = mode == 1
        self.profile = bits.read(4)
        self.width, self.height = _read_dimensions(bits)
        self.color_count = v3._palette_size(self.profile)
        self.color_bits = _bit_length(self.color_count - 1)
        self.x_bits = _bit_length(self.width + 2 * _margin(self.width) - 1)
        self.y_bits = _bit_length(self.height + 2 * _margin(self.height) - 1)
        self.scalar_limit = max(self.width, self.height)
        self.scalar_bits = _bit_length(self.scalar_limit - 1)
        self.budget = _MAX_POINTS
        self.raster_budget = _MAX_RASTER_PIXELS

    # --- fields ---

    def color_ref(self) -> int:
        ref = self.bits.read(self.color_bits)
        if ref >= self.color_count:
            raise McoImgError("V4 color reference out of range")
        return v3._global_index(self.profile, ref)

    def color(self) -> int | None:
        return self.color_ref() if self.bits.flag() else None

    def scalar(self) -> int:
        return self.bits.read(self.scalar_bits) + 1

    def check(self, point: Point) -> Point:
        for value, size in ((point[0], self.width), (point[1], self.height)):
            if not -_margin(size) <= value < size + _margin(size):
                raise McoImgError("V4 point is outside the coordinate range")
        return point

    def coord_x(self) -> int:
        x = self.bits.read(self.x_bits) - _margin(self.width)
        self.check((x, 0))
        return x

    def coord_y(self) -> int:
        y = self.bits.read(self.y_bits) - _margin(self.height)
        self.check((0, y))
        return y

    def point(self) -> Point:
        x = self.coord_x()
        return (x, self.coord_y())

    def delta(self) -> int:
        return _DELTA_WIDTHS[self.bits.read(2)]

    def step(self, previous: Point, width: int) -> Point:
        dx = self.bits.zigzag(width)
        return self.check(_shift(previous, dx, self.bits.zigzag(width)))

    def delta_points(self, count: int) -> list[Point]:
        width = self.delta()
        points = [self.point()]
        while len(points) < count:
            points.append(self.step(points[-1], width))
        return points

    def offset(self, short: bool) -> Point:
        if short:
            width = self.delta()
            dx = self.bits.zigzag(width)
            return (dx, self.bits.zigzag(width))
        dx = self.bits.zigzag(self.x_bits + 1)
        return (dx, self.bits.zigzag(self.y_bits + 1))

    def count(self, minimum: int) -> int:
        """A point or figure count; every item costs at least one bit."""
        value = self.bits.compact() + minimum
        if value > self.bits.remaining + minimum:
            raise McoImgError("V4 count exceeds payload")
        return value

    # --- figures ---

    def validate(self, figure: Figure) -> None:
        if figure.style.width > self.scalar_limit:
            raise McoImgError("Invalid v4 stroke width")
        for point in figure.points():
            self.check(point)
        if isinstance(figure, Dot) and figure.style.stroke is None:
            raise McoImgError("V4 dot requires a stroke color")
        if isinstance(figure, Area) and len({figure.first, figure.second, figure.third}) < 3:
            raise McoImgError("V4 area figure has duplicate control points")
        if isinstance(figure, Wave) and abs(figure.depth) > self.scalar_limit:
            raise McoImgError("Invalid v4 wave depth")
        if isinstance(figure, Text):
            if figure.area_width is not None and figure.area_width > self.width:
                raise McoImgError("Invalid v4 text area width")
            if figure.font_size > self.scalar_limit:
                raise McoImgError("Invalid v4 text font size")
        if isinstance(figure, Group):
            for child in figure.children:
                self.validate(child)

    def spend(self, figure: Figure) -> Figure:
        self.budget -= figure.weight
        if self.budget < 0:
            raise McoImgUnsupportedError("V4 drawing is too large")
        return figure

    def path(self, opcode: str, style: Style) -> Path:
        bits = self.bits
        closed = bits.flag()
        width = 0 if opcode in ("absolute", "bounds") else self.delta()
        count = self.count(3 if closed else 2)
        if opcode in ("bounds", "bounds_delta"):
            origin = self.point()
            bw = bits.read(self.x_bits) + 1
            bh = bits.read(self.y_bits) + 1
            self.check((origin[0] + bw - 1, origin[1] + bh - 1))
            local: list[Point] = []
            while len(local) < count:
                if local and opcode == "bounds_delta":
                    dx = bits.zigzag(width)
                    node = _shift(local[-1], dx, bits.zigzag(width))
                else:
                    x = bits.read(_bit_length(bw - 1))
                    node = (x, bits.read(_bit_length(bh - 1)))
                if not (0 <= node[0] < bw and 0 <= node[1] < bh):
                    raise McoImgError("V4 path point is outside its bounds")
                local.append(node)
            return Path(style, tuple(_shift(p, *origin) for p in local), closed)
        nodes = [self.point()]
        while len(nodes) < count:
            px, py = nodes[-1]
            if opcode == "absolute":
                nodes.append(self.point())
            elif opcode == "orthogonal":
                vertical = bits.flag()
                step = bits.zigzag(width)
                nodes.append(self.check((px, py + step) if vertical else (px + step, py)))
            else:
                x = self.coord_x() if bits.flag() else px + bits.zigzag(width)
                self.check((x, 0))
                y = self.coord_y() if bits.flag() else py + bits.zigzag(width)
                nodes.append(self.check((x, y)))
        return Path(style, tuple(nodes), closed)

    def depth(self) -> int:
        negative = self.bits.flag()
        magnitude = self.scalar()
        return -magnitude if negative else magnitude

    def ellipse_third(self, first: Point, second: Point, depth: int) -> Point:
        dx, dy = second[0] - first[0], second[1] - first[1]
        length = math.isqrt(dx * dx + dy * dy)
        if length == 0 or length * length != dx * dx + dy * dy:
            raise McoImgError("Invalid v4 ellipse depth")
        x, rx = divmod((first[0] + second[0]) * length - 2 * dy * depth, 2 * length)
        y, ry = divmod((first[1] + second[1]) * length + 2 * dx * depth, 2 * length)
        if rx or ry:
            raise McoImgError("Invalid v4 ellipse depth")
        return (x, y)

    def text(self, state: _State) -> Text:
        bits = self.bits
        origin = self.point()
        mask = bits.read(3)
        area_width = bits.read(self.x_bits) + 1 if mask & 1 else None
        if mask & 2:
            state.align = bits.read(2)
            if state.align == 3:
                raise McoImgError("Invalid v4 text alignment")
        if mask & 4:
            state.font_size = self.scalar()
        length = bits.compact()
        if length > bits.remaining:
            raise McoImgError("Unexpected end of v4 bits")
        # MCOtxt packs MSB first, this stream LSB first: bit for bit.
        packed = bytearray((length + 7) >> 3)
        raw = bits.read(length)
        for i in range(length):
            if (raw >> i) & 1:
                packed[i >> 3] |= 0x80 >> (i & 7)
        try:
            text = decode_stream(bytes(packed), length)
        except McoTxtUnsupportedError as exc:
            raise McoImgUnsupportedError(f"MCOtxt: {exc}") from exc
        except McoTxtError as exc:
            raise McoImgError(f"MCOtxt: {exc}") from exc
        return Text(state.style, origin, area_width, state.align, state.font_size, text)

    def raster(self, style: Style) -> Raster:
        at = self.point()
        header = (self.bits.read(4) << 4) | self.profile
        length = self.bits.compact()
        if length < 2:
            raise McoImgError("V4 raster layer payload too short")
        payload = self.bits.raw_bytes(length)
        image = v3.decode_body(bytes([0, header]) + payload)  # 0: the dropped packet nonce
        self.raster_budget -= image.width * image.height
        if self.raster_budget < 0:
            raise McoImgUnsupportedError("V4 drawing is too large")
        return Raster(style, at, image)

    def group(self, outer: _State, depth: int) -> Group:
        if depth > 32:
            raise McoImgUnsupportedError("V4 groups nest too deep")
        count = self.bits.compact() + 1
        state = _State(outer.style, outer.align, outer.font_size, [])
        children: list[Figure] = []
        while len(children) < count:
            opcode = self.bits.read(4)
            if opcode == 0:
                raise McoImgError("Unexpected v4 END inside a group")
            children.extend(self.command(opcode, state, depth + 1))
            if len(children) > count:
                raise McoImgError("V4 group contains too many figures")
        return Group(outer.style, tuple(children))

    def command(self, opcode: int, state: _State, depth: int = 0) -> list[Figure]:
        """One command: updates ``state``, returns the figures it produced."""
        figures = self._command(opcode, state, depth)
        for figure in figures:
            self.validate(figure)
            if isinstance(figure, Raster):
                continue
            state.history.append(figure)
        return figures

    def _repeat(self, state: _State, distance: int, delta: Point, style: Style) -> Figure:
        if distance > len(state.history):
            raise McoImgError("V4 repeat has no matching figure")
        source = state.history[-distance]
        self.spend(source)
        return source.moved(*delta).restyled(style)

    def _command(self, opcode: int, state: _State, depth: int) -> list[Figure]:
        bits = self.bits
        style = state.style
        if opcode == 1:
            state.style = replace(style, fill=self.color())
            return []
        if opcode == 2:
            state.style = replace(style, stroke=self.color())
            return []
        if opcode == 3:
            state.style = replace(style, width=self.scalar())
            return []
        if opcode == 12:
            return [self._repeat(state, 1, self.offset(False), style)]
        if opcode == 14:
            return [self._repeat(state, 1, self.offset(True), style)]
        if opcode == 15:
            return self._extended(state, depth)
        figure: Figure
        if opcode == 4:
            figure = Dot(style, self.point())
        elif opcode == 5:
            start = self.point()
            figure = Line(style, start, self.point())
        elif opcode in (6, 7):
            first, second = self.point(), self.point()
            figure = Area(style, opcode == 7, first, second, self.point())
        elif opcode in (8, 13):
            swapped = bits.flag()
            first, second = self.point(), self.point()
            third = (second[0], first[1]) if swapped else (first[0], second[1])
            figure = Area(style, opcode == 13, first, second, third)
        elif opcode == 9:
            figure = self.path("absolute", style)
        elif opcode == 10:
            figure = self.path("delta", style)
        else:  # 11, WAVE
            closed = bits.flag()
            start, end = self.point(), self.point()
            figure = Wave(style, start, end, self.depth(), closed)
        return [self.spend(figure)]

    def _extended(self, state: _State, depth: int) -> list[Figure]:
        bits = self.bits
        style = state.style
        sub = bits.read(4)
        figure: Figure
        if sub == 0:  # LINE_DELTA
            start, end = self.delta_points(2)
            figure = Line(style, start, end)
        elif sub == 1:  # LINE_AXIS_DELTA
            vertical = bits.flag()
            width = self.delta()
            x, y = self.point()
            step = bits.zigzag(width)
            figure = Line(style, (x, y), (x, y + step) if vertical else (x + step, y))
        elif sub == 2:  # AREA_DELTA
            ellipse = bits.flag()
            figure = Area(style, ellipse, *self.delta_points(3))
        elif sub == 3:  # WAVE_DELTA
            closed = bits.flag()
            bend = self.depth()
            start, end = self.delta_points(2)
            figure = Wave(style, start, end, bend, closed)
        elif sub == 4:
            figure = self.path("orthogonal", style)
        elif sub == 5:
            figure = self.path("bounds", style)
        elif sub == 6:
            figure = self.path("bounds_delta", style)
        elif sub == 7:  # LINE_AXIS_ABSOLUTE
            if bits.flag():
                x = self.coord_x()
                y0 = self.coord_y()
                figure = Line(style, (x, y0), (x, self.coord_y()))
            else:
                y = self.coord_y()
                x0 = self.coord_x()
                figure = Line(style, (x0, y), (self.coord_x(), y))
        elif sub == 8:  # ELLIPSE_DEPTH
            first, second = self.point(), self.point()
            third = self.ellipse_third(first, second, self.depth())
            figure = Area(style, True, first, second, third)
        elif sub == 9:  # REPEAT_BACK
            distance = bits.read(3) + 1
            if distance < 2:
                raise McoImgError("V4 repeat back distance is too small")
            return [self._repeat(state, distance, self.offset(bits.flag()), style)]
        elif sub == 10:  # DOT_RUN
            delta = bits.flag()
            width = self.delta() if delta else 0
            count = self.count(2)
            points = [self.point()]
            while len(points) < count:
                points.append(self.step(points[-1], width) if delta else self.point())
            return [self.spend(Dot(style, point)) for point in points]
        elif sub == 11:  # SET_STYLE
            mask = bits.read(3)
            if not mask:
                raise McoImgError("Empty v4 style change")
            if mask & 1:
                style = replace(style, fill=self.color())
            if mask & 2:
                style = replace(style, stroke=self.color())
            if mask & 4:
                style = replace(style, width=self.scalar())
            state.style = style
            return []
        elif sub == 12:
            return self._repeat_color_run(state)
        elif sub == 13:
            return [self.group(state, depth)]
        elif sub == 14:
            if not self.mixed or depth:
                raise McoImgError("V4 raster layer is not allowed here")
            figure = self.raster(style)
        else:
            extended = bits.read(4)
            if extended:
                raise McoImgUnsupportedError("Unknown MCOimg v4 extended command")
            figure = self.text(state)
        return [self.spend(figure)]

    def _repeat_color_run(self, state: _State) -> list[Figure]:
        bits = self.bits
        if not state.history:
            raise McoImgError("V4 repeat has no matching figure")
        stroke_run = bits.flag()
        delta = self.offset(bits.flag())
        count = bits.compact() + 2
        changes = bits.flag()
        base = state.style
        style = base
        previous = state.history[-1]
        out: list[Figure] = []
        for index in range(count):
            if index and changes:
                color = self.color()
                style = replace(base, stroke=color) if stroke_run else replace(base, fill=color)
            self.spend(previous)
            previous = previous.moved(*delta).restyled(style)
            self.validate(previous)  # a run soon leaves the canvas: stop there
            out.append(previous)
        state.style = style
        return out

    def document(self) -> Document:
        bits = self.bits
        background: int | None = v3._global_index(self.profile, 0)
        if bits.flag():
            background = self.color()
        black = (
            _dynamic_black(self.profile)
            if v3._is_dynamic(self.profile)
            else _FIXED_BLACK[self.profile]
        )
        state = _State(Style(None, black), 0, max(1, self.width * 12 // 100), [])
        figures: list[Figure] = []
        while (opcode := bits.read(4)) != 0:
            figures.extend(self.command(opcode, state))
        if self.mixed and not any(isinstance(figure, Raster) for figure in figures):
            raise McoImgError("V4 mixed document has no raster layers")
        padding = -bits.pos % 8
        if padding and bits.read(padding):
            raise McoImgError("Non-zero MCOimg v4 padding")
        return Document(
            self.width, self.height, self.profile, self.mixed, background, tuple(figures)
        )


def _dynamic_black(profile: int) -> int:
    for index in v3._DYNAMIC_INDICES[profile]:
        if pal.GLOBAL512[index] & 0xFFFFFF == 0:
            return index
    raise McoImgError("Dynamic profile without black")


def decode_body(body: bytes) -> DecodedV4:
    """Decode ``nonce | canonicalDocument | transportTail``."""
    if not body:
        raise McoImgError("MCOimg v4 payload too short")
    bits = _Bits(body[1:])
    document = _Reader(bits).document()
    end = 1 + bits.pos // 8
    tail = body[end:]
    target: str | None = None
    reply_timestamp: int | None = None
    if tail:
        flags, rest = tail[0], tail[1:]
        if flags & ~0x03:
            raise McoImgError("Unknown v4 transport flags")
        if flags & 0x01:
            length = shift = used = 0
            while True:
                if used >= min(len(rest), 5):
                    raise McoImgError("Bad v4 target name length")
                byte = rest[used]
                used += 1
                length |= (byte & 0x7F) << shift
                shift += 7
                if not byte & 0x80:
                    break
            if not length or (used > 1 and not byte & 0x7F) or used + length > len(rest):
                raise McoImgError("Bad v4 target name")
            try:
                target = rest[used : used + length].decode("utf-8")
            except UnicodeDecodeError as exc:
                raise McoImgError("Bad v4 target name") from exc
            rest = rest[used + length :]
        if flags & 0x02:
            if len(rest) < 4:
                raise McoImgError("Unexpected end of v4 bytes")
            reply_timestamp = int.from_bytes(rest[:4], "little")
            rest = rest[4:]
        if rest:
            raise McoImgError("Trailing v4 transport bytes")
    return DecodedV4(document, body[1:end], target, reply_timestamp)


# --- SVG ---------------------------------------------------------------------

# Advance widths of the Inter typeface in 1/1000 em (the reference lays text out
# in Inter). No font travels with the picture, so this only fixes where lines
# break and how wide a line is drawn.
# fmt: off
_WIDTHS: dict[int, tuple[int, ...]] = {
    0x20: (
        281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407,
        610, 618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730,
        722, 601, 590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744,
        690, 985, 682, 679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613,
        591, 242, 242, 549, 242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562,
        552, 426, 333, 426, 662,
    ),
    0xC0: (
        690, 690, 690, 690, 690, 690, 994, 730, 601, 601, 601, 601, 269, 269, 269, 269, 735, 753,
        765, 765, 765, 765, 765, 662, 765, 744, 744, 744, 744, 679, 636, 616, 562, 562, 562, 562,
        562, 562, 917, 571, 583, 583, 583, 583, 242, 242, 242, 242, 583, 591, 600, 600, 600, 600,
        600, 662, 600, 591, 591, 591, 591, 562, 612, 562,
    ),
    0x400: (
        601, 601, 841, 579, 730, 642, 269, 269, 571, 1113, 1125, 884, 672, 753, 628, 722, 690, 646,
        654, 579, 819, 601, 960, 618, 753, 753, 672, 748, 903, 743, 765, 743, 639, 730, 646, 628,
        828, 682, 721, 700, 958, 972, 816, 883, 649, 730, 1015, 644, 562, 594, 565, 436, 613, 583,
        810, 494, 591, 591, 542, 575, 770, 588, 600, 588, 612, 571, 466, 562, 687, 546, 597, 578,
        822, 837, 644, 736, 559, 571, 843, 554, 583, 583, 591, 436, 571, 528, 242, 242, 242, 924,
        896, 591, 542, 591, 562, 588,
    ),
    0x2010: (
        358, 358, 648, 500, 1000, 1000, 479, 453, 261, 261, 241, 261, 440, 440, 421, 440, 491, 491,
        562, 562, 288, 576, 864,
    ),
}
# fmt: on
_CAP_HEIGHT = 0.727
_DESCENT = 0.241


def _char_width(char: str) -> float:
    cp = ord(char)
    for start, widths in _WIDTHS.items():
        if start <= cp < start + len(widths):
            return widths[cp - start] / 1000
    return 1.0 if cp >= 0x2E80 else 0.6


def _text_width(text: str, font_size: int) -> float:
    return sum(map(_char_width, text)) * font_size


def _wrap(text: str, font_size: int, width: float) -> list[str]:
    lines: list[str] = []
    for paragraph in text.split("\n"):
        line = ""
        for word in paragraph.split(" "):
            candidate = f"{line} {word}" if line else word
            if not line or _text_width(candidate, font_size) <= width:
                line = candidate
            else:
                lines.append(line)
                line = word
            while len(line) > 1 and _text_width(line, font_size) > width:
                cut = len(line) - 1
                while cut > 1 and _text_width(line[:cut], font_size) > width:
                    cut -= 1
                lines.append(line[:cut])
                line = line[cut:]
        lines.append(line)
    return lines


def _num(value: float) -> str:
    return f"{value:.3f}".rstrip("0").rstrip(".") or "0"


def _at(point: Point) -> str:
    return f"{_num(point[0] + 0.5)} {_num(point[1] + 0.5)}"


class _Svg:
    def __init__(self, document: Document) -> None:
        self.doc = document

    def color(self, index: int) -> str:
        return f"#{self.doc.colors[index] & 0xFFFFFF:06x}"

    def paint(self, style: Style, fill: bool = True) -> str:
        fill_color = self.color(style.fill) if fill and style.fill is not None else "none"
        if style.stroke is None:
            return f'fill="{fill_color}"'
        return (
            f'fill="{fill_color}" stroke="{self.color(style.stroke)}" stroke-width="{style.width}"'
        )

    def shape(self, path: str, style: Style, closed: bool) -> str:
        # An open figure is closed for its fill only, which is what SVG does.
        return f'<path d="{path}{" Z" if closed else ""}" {self.paint(style)}/>'

    def figure(self, figure: Figure) -> str:
        style = figure.style
        if isinstance(figure, Dot):
            x, y = figure.at
            return (
                f'<circle cx="{_num(x + 0.5)}" cy="{_num(y + 0.5)}" r="{_num(style.width / 2)}" '
                f'fill="{self.color(style.stroke or 0)}"/>'
            )
        if isinstance(figure, Line):
            if style.stroke is None:
                return ""
            path = f"M{_at(figure.start)} L{_at(figure.end)}"
            return f'<path d="{path}" {self.paint(style, fill=False)}/>'
        if isinstance(figure, Area):
            return self.ellipse(figure) if figure.ellipse else self.rect(figure)
        if isinstance(figure, Path):
            path = "M" + " L".join(_at(node) for node in figure.nodes)
            return self.shape(path, style, figure.closed)
        if isinstance(figure, Wave):
            return self.wave(figure)
        if isinstance(figure, Text):
            return self.text(figure)
        if isinstance(figure, Group):
            return "".join(self.figure(child) for child in figure.children)
        assert isinstance(figure, Raster)
        x, y = figure.at
        png = base64.b64encode(v3.render_png(figure.image)).decode("ascii")
        return (
            f'<image x="{x}" y="{y}" width="{figure.image.width}" height="{figure.image.height}" '
            'preserveAspectRatio="none" style="image-rendering:pixelated" '
            f'href="data:image/png;base64,{png}"/>'
        )

    def rect(self, area: Area) -> str:
        (ax, ay), (bx, by), (cx, cy) = area.first, area.third, area.second
        corners = ((ax, ay), (bx, by), (cx, cy), (ax + cx - bx, ay + cy - by))
        return self.shape("M" + " L".join(map(_at, corners)), area.style, True)

    def ellipse(self, area: Area) -> str:
        (ax, ay), (bx, by), (tx, ty) = area.first, area.second, area.third
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        cx, cy = (ax + bx) / 2, (ay + by) / 2
        minor = abs((tx - cx) * -dy + (ty - cy) * dx) / length
        if minor < 0.5:
            return self.shape(f"M{_at(area.first)} L{_at(area.second)}", area.style, False)
        angle = math.degrees(math.atan2(dy, dx))
        return (
            f'<ellipse rx="{_num(length / 2)}" ry="{_num(minor)}" transform="'
            f'translate({_num(cx + 0.5)} {_num(cy + 0.5)}) rotate({_num(angle)})" '
            f"{self.paint(area.style)}/>"
        )

    def wave(self, wave: Wave) -> str:
        (ax, ay), (bx, by) = wave.start, wave.end
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        if not length:
            return ""
        x = (ax + bx) / 2 + 0.5 - dy / length * wave.depth * 2
        y = (ay + by) / 2 + 0.5 + dx / length * wave.depth * 2
        path = f"M{_at(wave.start)} Q{_num(x)} {_num(y)} {_at(wave.end)}"
        return self.shape(path, wave.style, wave.closed)

    def text(self, figure: Text) -> str:
        x, y = figure.origin[0] + 0.5, figure.origin[1] + 0.5
        width = figure.area_width
        if width is None:
            width = max(1, min(self.doc.width, self.doc.width - figure.origin[0]))
        size = figure.font_size
        box = math.ceil(size * (_CAP_HEIGHT + 2 * _DESCENT))
        lines = _wrap(figure.text, size, width)
        out: list[str] = []
        if figure.style.fill is not None:
            out.append(
                f'<rect x="{_num(x)}" y="{_num(y)}" width="{width}" height="{box * len(lines)}" '
                f'fill="{self.color(figure.style.fill)}"/>'
            )
        if figure.style.stroke is None:
            return "".join(out)
        for i, line in enumerate(lines):
            content = "".join(ch for ch in line if ch >= " " and ch not in "￾￿")
            if not content.strip():
                continue
            drawn = _text_width(content.rstrip(), size)
            left = x + (width - drawn) * (0, 0.5, 1)[figure.align]
            baseline = y + i * box + (box + _CAP_HEIGHT * size) / 2
            out.append(
                f'<text x="{_num(left)}" y="{_num(baseline)}" font-size="{size}" '
                f'textLength="{_num(drawn)}" lengthAdjust="spacingAndGlyphs" '
                f'fill="{self.color(figure.style.stroke)}">{escape(content.rstrip())}</text>'
            )
        return "".join(out)

    def render(self) -> str:
        width, height = self.doc.width, self.doc.height
        out = [
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
            f'viewBox="0 0 {width} {height}" stroke-linecap="square" stroke-linejoin="miter" '
            'font-family="Inter,Arial,Helvetica,sans-serif" xml:space="preserve">'
        ]
        if self.doc.background is not None:
            out.append(
                f'<rect width="{width}" height="{height}" fill="{self.color(self.doc.background)}"/>'
            )
        out += [self.figure(figure) for figure in self.doc.figures]
        out.append("</svg>")
        return "".join(out)


def render_svg(document: Document) -> str:
    """A self-contained SVG. Text is escaped; it holds no script and no links."""
    return _Svg(document).render()
