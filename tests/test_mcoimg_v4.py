"""MCOimg v4 decoder and SVG renderer.

The streams are assembled by a bit writer that knows nothing of the decoder.
Case list and expected figures follow HDDen/meshcore-open
``test/helpers/mcoimg_v4_codec_test.dart`` at c38c1650 (MIT).
"""

import base64
import json
import random
import time
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from app import mcoimg, mcoimg_v3
from app import mcoimg_v4 as v4
from app.mcoimg_v3 import McoImgError

FIXTURES = Path(__file__).parent / "fixtures"
MASTER8 = mcoimg_v3.MASTER8
BLACK, COLOR_A, COLOR_B, COLOR_C = 2, 3, 4, 5


class Bits:
    def __init__(self) -> None:
        self.bits: list[int] = []

    def write(self, value: int, count: int) -> "Bits":
        self.bits += [(value >> i) & 1 for i in range(count)]
        return self

    def bit(self, value: bool) -> "Bits":
        return self.write(int(value), 1)

    def zz(self, *values: int, bits: int = 3) -> "Bits":
        for value in values:
            self.write(value << 1 if value >= 0 else ((-value) << 1) - 1, bits)
        return self

    def varuint(self, value: int) -> "Bits":
        while True:
            byte, value = value & 0x7F, value >> 7
            self.write(byte | (0x80 if value else 0), 8)
            if not value:
                return self

    def compact(self, value: int) -> "Bits":
        if value <= 3:
            return self.write(0, 1).write(value, 2)
        if value <= 19:
            return self.write(1, 1).write(0, 1).write(value - 4, 4)
        if value <= 275:
            return self.write(1, 1).write(1, 1).write(0, 1).write(value - 20, 8)
        return self.write(7, 3).varuint(value)

    def raw(self, data: bytes) -> "Bits":
        for byte in data:
            self.write(byte, 8)
        return self

    def mcotxt(self, data: bytes, bit_length: int) -> "Bits":
        for i in range(bit_length):
            self.write((data[i >> 3] >> (7 - (i & 7))) & 1, 1)
        return self

    def body(self, tail: bytes = b"", end: bool = True) -> bytes:
        bits = self.bits + ([0, 0, 0, 0] if end else [])
        bits = bits + [0] * (-len(bits) % 8)
        packed = bytes(
            sum(bit << i for i, bit in enumerate(bits[n : n + 8])) for n in range(0, len(bits), 8)
        )
        return b"\x00" + packed + tail


class Canvas:
    def __init__(self, width: int, height: int, profile: int = MASTER8) -> None:
        self.width, self.height, self.profile = width, height, profile
        self.x_bits, self.y_bits = self._coord_bits(width), self._coord_bits(height)
        self.scalar_bits = max(1, (max(width, height) - 1).bit_length())
        colors = (2, 4, 8, 16, 32, 64, 16, 32, 8, 8, 16, 32, 64, 128, 256, 512)[profile]
        self.color_bits = (colors - 1).bit_length()

    @staticmethod
    def _margin(size: int) -> int:
        return min(16, max(1, (size + 7) // 8))

    @classmethod
    def _coord_bits(cls, size: int) -> int:
        return max(1, (size + 2 * cls._margin(size) - 1).bit_length())

    def start(self, mode: int = 0, background: int | None = None, transparent: bool = False):
        b = Bits().write(mode, 2).write(self.profile, 4)
        w, h = self.width, self.height
        if w == h and w <= 64:
            b.write(0, 2).write(w - 1, 6)
        elif w <= 32 and h <= 32:
            b.write(1, 2).write(w - 1, 5).write(h - 1, 5)
        elif w <= 64 and h <= 64:
            b.write(2, 2).write(w - 1, 6).write(h - 1, 6)
        else:
            b.write(3, 2).bit(w != h).write(w - 1, 8)
            if w != h:
                b.write(h - 1, 8)
        override = background is not None or transparent
        b.bit(override)
        if override:
            self.color(b, background)
        return b

    def point(self, b: Bits, x: int, y: int) -> Bits:
        self.x(b, x)
        return self.y(b, y)

    def x(self, b: Bits, value: int) -> Bits:
        return b.write(value + self._margin(self.width), self.x_bits)

    def y(self, b: Bits, value: int) -> Bits:
        return b.write(value + self._margin(self.height), self.y_bits)

    def color(self, b: Bits, ref: int | None) -> Bits:
        b.bit(ref is not None)
        return b if ref is None else b.write(ref, self.color_bits)

    def scalar(self, b: Bits, value: int) -> Bits:
        return b.write(value - 1, self.scalar_bits)


SMALL = Canvas(16, 16)
LARGE = Canvas(128, 128)

SET_FILL, SET_STROKE, SET_WIDTH, DOT, LINE, RECT, ELLIPSE, RECT_AXIS = range(1, 9)
PATH_ABS, PATH_DELTA, WAVE, REPEAT_LAST, ELLIPSE_AXIS, REPEAT_SHORT, EXT = range(9, 16)


def ext(b: Bits, sub: int) -> Bits:
    return b.write(EXT, 4).write(sub, 4)


def dot(b: Bits, x: int, y: int, canvas: Canvas = SMALL) -> Bits:
    return canvas.point(b.write(DOT, 4), x, y)


def describe(figure: v4.Figure) -> str:
    def points(values) -> str:
        return " ".join(f"({x},{y})" for x, y in values)

    s = figure.style
    style = " ".join(
        f"{k}={'-' if v is None else v}"
        for k, v in (("fill", s.fill), ("stroke", s.stroke), ("width", s.width))
    )
    if isinstance(figure, v4.Group):
        return "group[" + "; ".join(map(describe, figure.children)) + "]"
    if isinstance(figure, v4.Area):
        return f"{'ellipse' if figure.ellipse else 'rect'} {points(figure.points())} {style}"
    if isinstance(figure, v4.Path):
        return f"path {'closed' if figure.closed else 'open'} {points(figure.nodes)} {style}"
    if isinstance(figure, v4.Wave):
        kind = "closed" if figure.closed else "open"
        return f"wave {kind} {points(figure.points())} depth={figure.depth} {style}"
    return f"{type(figure).__name__.lower()} {points(figure.points())} {style}"


def decode(b: Bits) -> v4.Document:
    return v4.decode_body(b.body()).document


def figures(b: Bits) -> list[str]:
    return [describe(figure) for figure in decode(b).figures]


def damaged(b: Bits) -> None:
    with pytest.raises(McoImgError) as info:
        decode(b)
    assert not isinstance(info.value, v4.McoImgUnsupportedError)


def unsupported(b: Bits) -> None:
    with pytest.raises(v4.McoImgUnsupportedError):
        decode(b)


INK = f"fill=- stroke={BLACK} width=1"


class TestHeader:
    @pytest.mark.parametrize(
        "size", [(16, 16), (20, 10), (40, 64), (33, 8), (100, 100), (100, 200), (256, 1)]
    )
    def test_dimensions(self, size):
        doc = decode(Canvas(*size).start())
        assert (doc.width, doc.height, doc.figures) == (*size, ())
        assert doc.background == 0

    @pytest.mark.parametrize(
        "fields",
        [
            [(1, 2), (9, 5), (9, 5)],
            [(2, 2), (39, 6), (39, 6)],
            [(2, 2), (19, 6), (9, 6)],
            [(3, 2), (0, 1), (63, 8)],
            [(3, 2), (1, 1), (99, 8), (99, 8)],
            [(3, 2), (1, 1), (39, 8), (63, 8)],
        ],
    )
    def test_non_canonical_dimensions(self, fields):
        b = Bits().write(0, 2).write(MASTER8, 4)
        for value, bits in fields:
            b.write(value, bits)
        damaged(b.bit(False))

    def test_background(self):
        assert decode(SMALL.start(background=COLOR_A)).background == COLOR_A
        assert decode(SMALL.start(transparent=True)).background is None

    @pytest.mark.parametrize("profile", range(16))
    def test_every_profile_starts_white_with_black_ink(self, profile):
        canvas = Canvas(16, 16, profile)
        doc = decode(dot(canvas.start(), 1, 1, canvas))
        assert doc.colors[doc.background] == 0xFFFFFFFF
        assert doc.colors[doc.figures[0].style.stroke] == 0xFF000000

    def test_modes(self):
        unsupported(SMALL.start(mode=2))
        unsupported(SMALL.start(mode=3))
        damaged(SMALL.start(mode=1))  # mixed without a raster layer


class TestStyle:
    def test_separate_commands(self):
        b = SMALL.start()
        SMALL.color(b.write(SET_FILL, 4), COLOR_A)
        SMALL.color(b.write(SET_STROKE, 4), COLOR_B)
        SMALL.scalar(b.write(SET_WIDTH, 4), 5)
        assert figures(dot(b, 3, 4)) == [f"dot (3,4) fill={COLOR_A} stroke={COLOR_B} width=5"]

    def test_set_style(self):
        b = ext(dot(SMALL.start(), 2, 2), 11).write(7, 3)
        SMALL.scalar(SMALL.color(SMALL.color(b, COLOR_A), COLOR_B), 2)
        assert figures(dot(b, 14, 13)) == [
            f"dot (2,2) {INK}",
            f"dot (14,13) fill={COLOR_A} stroke={COLOR_B} width=2",
        ]

    def test_cleared_stroke(self):
        b = SMALL.color(SMALL.start().write(SET_STROKE, 4), None)
        SMALL.point(SMALL.point(b.write(LINE, 4), 1, 1), 5, 6)
        assert figures(b) == ["line (1,1) (5,6) fill=- stroke=- width=1"]

    def test_rejected(self):
        damaged(ext(SMALL.start(), 11).write(0, 3))
        canvas = Canvas(20, 10)
        damaged(dot(canvas.scalar(canvas.start().write(SET_WIDTH, 4), 25), 1, 1, canvas))
        damaged(dot(SMALL.color(SMALL.start().write(SET_STROKE, 4), None), 2, 2))


class TestFigures:
    def test_line(self):
        b = SMALL.start().write(LINE, 4)
        assert figures(SMALL.point(SMALL.point(b, 1, 2), 7, 9)) == [f"line (1,2) (7,9) {INK}"]

    @pytest.mark.parametrize("op,name", [(RECT, "rect"), (ELLIPSE, "ellipse")])
    def test_area(self, op, name):
        b = SMALL.start().write(op, 4)
        for point in ((2, 2), (9, 7), (8, 3)):
            SMALL.point(b, *point)
        assert figures(b) == [f"{name} (2,2) (9,7) (8,3) {INK}"]

    @pytest.mark.parametrize("op,name", [(RECT_AXIS, "rect"), (ELLIPSE_AXIS, "ellipse")])
    @pytest.mark.parametrize("swapped,third", [(False, "(2,7)"), (True, "(9,2)")])
    def test_axis_area(self, op, name, swapped, third):
        b = SMALL.start().write(op, 4).bit(swapped)
        SMALL.point(SMALL.point(b, 2, 2), 9, 7)
        assert figures(b) == [f"{name} (2,2) (9,7) {third} {INK}"]

    @pytest.mark.parametrize("depth,closed", [(3, False), (-2, True)])
    def test_wave(self, depth, closed):
        b = SMALL.start().write(WAVE, 4).bit(closed)
        SMALL.point(SMALL.point(b, 2, 2), 10, 6)
        SMALL.scalar(b.bit(depth < 0), abs(depth))
        kind = "closed" if closed else "open"
        assert figures(b) == [f"wave {kind} (2,2) (10,6) depth={depth} {INK}"]

    def test_rejected(self):
        b = SMALL.start().write(RECT, 4)
        for point in ((2, 2), (2, 2), (5, 5)):
            SMALL.point(b, *point)
        damaged(b)
        canvas = Canvas(20, 10)
        b = canvas.start().write(WAVE, 4).bit(False)
        canvas.point(canvas.point(b, 1, 1), 9, 3)
        damaged(canvas.scalar(b.bit(False), 25))

    def test_line_delta(self):
        b = ext(SMALL.start(), 0).write(0, 2)
        assert figures(SMALL.point(b, 2, 2).zz(3, -2)) == [f"line (2,2) (5,0) {INK}"]

    def test_line_axis(self):
        b = ext(SMALL.start(), 7).bit(True)
        SMALL.y(SMALL.y(SMALL.x(b, 2), 1), 9)
        assert figures(b) == [f"line (2,1) (2,9) {INK}"]
        b = ext(SMALL.start(), 7).bit(False)
        SMALL.x(SMALL.x(SMALL.y(b, 3), 1), 9)
        assert figures(b) == [f"line (1,3) (9,3) {INK}"]
        b = ext(SMALL.start(), 1).bit(True).write(1, 2)
        assert figures(SMALL.point(b, 2, 1).zz(6, bits=4)) == [f"line (2,1) (2,7) {INK}"]

    @pytest.mark.parametrize("ellipse", [False, True])
    def test_area_delta(self, ellipse):
        b = ext(SMALL.start(), 2).bit(ellipse).write(0, 2)
        SMALL.point(b, 2, 2).zz(3, 0, 0, 3)
        name = "ellipse" if ellipse else "rect"
        assert figures(b) == [f"{name} (2,2) (5,2) (5,5) {INK}"]

    def test_wave_delta(self):
        b = ext(SMALL.start(), 3).bit(True).bit(True)
        SMALL.point(SMALL.scalar(b, 3).write(0, 2), 2, 2).zz(3, 1)
        assert figures(b) == [f"wave closed (2,2) (5,3) depth=-3 {INK}"]

    @pytest.mark.parametrize("negative,depth,third", [(False, 3, "(6,7)"), (True, 2, "(6,2)")])
    def test_ellipse_depth(self, negative, depth, third):
        b = ext(SMALL.start(), 8)
        SMALL.scalar(SMALL.point(SMALL.point(b, 2, 4), 10, 4).bit(negative), depth)
        assert figures(b) == [f"ellipse (2,4) (10,4) {third} {INK}"]

    def test_ellipse_depth_off_grid(self):
        b = ext(SMALL.start(), 8)
        damaged(SMALL.scalar(SMALL.point(SMALL.point(b, 0, 0), 3, 0).bit(False), 1))

    def test_dot_run(self):
        b = ext(SMALL.start(), 10).bit(True).write(0, 2).compact(1)
        SMALL.point(b, 2, 2).zz(1, 1, 1, 1)
        assert figures(b) == [f"dot ({i},{i}) {INK}" for i in (2, 3, 4)]
        b = ext(SMALL.start(), 10).bit(False).compact(2)
        wanted = [(2, 2), (12, 3), (3, 12), (13, 13)]
        for point in wanted:
            SMALL.point(b, *point)
        assert figures(b) == [f"dot ({x},{y}) {INK}" for x, y in wanted]

    def test_delta_leaves_range(self):
        damaged(SMALL.point(ext(SMALL.start(), 0).write(0, 2), 15, 15).zz(3, 0))


class TestPaths:
    def test_absolute(self):
        b = SMALL.start().write(PATH_ABS, 4).bit(True).compact(1)
        for point in ((1, 1), (6, 1), (6, 6), (1, 6)):
            SMALL.point(b, *point)
        assert figures(b) == [f"path closed (1,1) (6,1) (6,6) (1,6) {INK}"]

    def test_delta_with_escape(self):
        b = SMALL.start().write(PATH_DELTA, 4).bit(False).write(0, 2).compact(1)
        SMALL.point(b, 1, 1).bit(False).zz(1).bit(False).zz(1)
        SMALL.x(b.bit(True), 12).bit(False).zz(0)
        assert figures(b) == [f"path open (1,1) (2,2) (12,2) {INK}"]

    def test_orthogonal(self):
        b = ext(SMALL.start(), 4).bit(True).write(0, 2).compact(1)
        SMALL.point(b, 1, 1).bit(False).zz(3).bit(True).zz(3).bit(False).zz(-3)
        assert figures(b) == [f"path closed (1,1) (4,1) (4,4) (1,4) {INK}"]

    def test_bounds(self):
        b = ext(SMALL.start(), 5).bit(True).compact(1)
        SMALL.point(b, 3, 3).write(4, SMALL.x_bits).write(2, SMALL.y_bits)
        for x, y in ((0, 0), (4, 0), (4, 2), (0, 2)):
            b.write(x, 3).write(y, 2)
        assert figures(b) == [f"path closed (3,3) (7,3) (7,5) (3,5) {INK}"]

    def test_bounds_delta(self):
        b = ext(SMALL.start(), 6).bit(False).write(1, 2).compact(1)
        SMALL.point(b, 3, 3).write(4, SMALL.x_bits).write(2, SMALL.y_bits)
        b.write(0, 3).write(0, 2).zz(4, 0, 0, 2, bits=4)
        assert figures(b) == [f"path open (3,3) (7,3) (7,5) {INK}"]

    def test_bounds_rejected(self):
        b = ext(SMALL.start(), 5).bit(False).compact(0)
        SMALL.point(b, 14, 14).write(7, SMALL.x_bits).write(1, SMALL.y_bits)
        damaged(b.write(0, 3).write(0, 1).write(1, 3).write(1, 1))
        b = ext(SMALL.start(), 5).bit(False).compact(0)
        SMALL.point(b, 3, 3).write(4, SMALL.x_bits).write(0, SMALL.y_bits)
        damaged(b.write(0, 3).write(0, 1).write(5, 3).write(0, 1))

    @pytest.mark.parametrize("extra", [4, 20, 276])
    def test_compact_uint_forms(self, extra):
        b = SMALL.start().write(PATH_ABS, 4).bit(False).compact(extra)
        for i in range(extra + 2):
            SMALL.point(b, i % 16, (i // 16) % 16)
        (path,) = decode(b).figures
        assert len(path.points()) == extra + 2

    @pytest.mark.parametrize("tail", [b"\x93\x02", b"\x80\x00", b"\x80\x80\x80\x80\x80\x01"])
    def test_non_canonical_compact_uint(self, tail):
        damaged(SMALL.start().write(PATH_ABS, 4).bit(False).write(7, 3).raw(tail))

    def test_count_beyond_stream(self):
        b = SMALL.start().write(PATH_ABS, 4).bit(False).compact(300)
        damaged(SMALL.point(b, 1, 1))


class TestRepeats:
    def test_last_and_short(self):
        b = dot(SMALL.start(), 2, 2).write(REPEAT_LAST, 4)
        b.zz(3, bits=SMALL.x_bits + 1).zz(-1, bits=SMALL.y_bits + 1)
        SMALL.color(b.write(SET_STROKE, 4), COLOR_A)
        b.write(REPEAT_SHORT, 4).write(0, 2).zz(1, 1)
        assert figures(b) == [
            f"dot (2,2) {INK}",
            f"dot (5,1) {INK}",
            f"dot (6,2) fill=- stroke={COLOR_A} width=1",
        ]

    @pytest.mark.parametrize("short", [True, False])
    def test_back(self, short):
        b = ext(dot(dot(SMALL.start(), 2, 2), 9, 9), 9).write(1, 3).bit(short)
        if short:
            b.write(0, 2).zz(1, 1)
        else:
            b.zz(1, 1, bits=SMALL.x_bits + 1)
        assert figures(b)[-1] == f"dot (3,3) {INK}"

    def test_color_run(self):
        b = SMALL.start().write(LINE, 4)
        SMALL.point(SMALL.point(b, 1, 1), 6, 4)
        SMALL.color(b.write(SET_STROKE, 4), COLOR_A)
        ext(b, 12).bit(True).bit(True).write(0, 2).zz(1, 1).compact(1).bit(True)
        SMALL.color(SMALL.color(b, COLOR_B), COLOR_C)
        assert figures(b) == [
            f"line (1,1) (6,4) {INK}",
            f"line (2,2) (7,5) fill=- stroke={COLOR_A} width=1",
            f"line (3,3) (8,6) fill=- stroke={COLOR_B} width=1",
            f"line (4,4) (9,7) fill=- stroke={COLOR_C} width=1",
        ]

    def test_fill_run_leaves_its_last_color(self):
        b = SMALL.start().write(LINE, 4)
        SMALL.point(SMALL.point(b, 1, 1), 4, 1)
        ext(b, 12).bit(False).bit(False)
        b.zz(0, bits=SMALL.x_bits + 1).zz(2, bits=SMALL.y_bits + 1).compact(0).bit(True)
        assert figures(dot(SMALL.color(b, COLOR_C), 9, 9)) == [
            f"line (1,1) (4,1) {INK}",
            f"line (1,3) (4,3) {INK}",
            f"line (1,5) (4,5) fill={COLOR_C} stroke={BLACK} width=1",
            f"dot (9,9) fill={COLOR_C} stroke={BLACK} width=1",
        ]

    def test_rejected(self):
        damaged(SMALL.start().write(REPEAT_LAST, 4).zz(1, 1, bits=6))
        run = ext(SMALL.start(), 12).bit(True).bit(True).write(0, 2).zz(1, 1)
        damaged(run.compact(0).bit(False))
        for distance in (0, 2):  # 1 is REPEAT_LAST's job; 3 reaches past the history
            b = ext(dot(dot(SMALL.start(), 2, 2), 3, 2), 9).write(distance, 3).bit(True)
            damaged(b.write(0, 2).zz(1, 1))
        damaged(dot(SMALL.start(), 15, 15).write(REPEAT_SHORT, 4).write(0, 2).zz(3, 3))


class TestGroups:
    def test_style_is_discarded_after_the_group(self):
        b = ext(dot(SMALL.start(), 2, 2), 13).compact(0)
        dot(SMALL.color(b.write(SET_STROKE, 4), COLOR_A), 5, 5)
        assert figures(dot(b, 9, 9)) == [
            f"dot (2,2) {INK}",
            f"group[dot (5,5) fill=- stroke={COLOR_A} width=1]",
            f"dot (9,9) {INK}",
        ]

    def test_nested(self):
        b = ext(ext(SMALL.start(), 13).compact(0), 13).compact(1)
        assert figures(dot(dot(b, 2, 2), 9, 9)) == [
            f"group[group[dot (2,2) {INK}; dot (9,9) {INK}]]"
        ]

    def test_own_history(self):
        b = dot(ext(dot(SMALL.start(), 1, 1), 13).compact(1), 5, 5)
        b.write(REPEAT_SHORT, 4).write(0, 2).zz(1, 1)
        assert figures(b) == [f"dot (1,1) {INK}", f"group[dot (5,5) {INK}; dot (6,6) {INK}]"]

    def test_rejected(self):
        damaged(ext(SMALL.start(), 13).compact(0).write(0, 4))
        b = ext(ext(SMALL.start(), 13).compact(0), 10).bit(False).compact(0)
        damaged(SMALL.point(SMALL.point(b, 2, 2), 5, 5))


class TestRaster:
    FIXTURE = next(
        f
        for f in json.loads((FIXTURES / "mcoimg_v3_decoder_fixtures.json").read_text("utf-8"))[
            "fixtures"
        ]
        if f["name"] == "quadtree"
    )

    def layer(self, b: Bits) -> tuple[Bits, int]:
        body = base64.b64decode(self.FIXTURE["appPayloadBase64"])[2:]  # drop 0x13 and nonce
        ext(b, 14)
        SMALL.point(b, 1, 1).write(body[0] >> 4, 4).compact(len(body) - 1).raw(body[1:])
        return b, body[0] & 0x0F

    def canvas(self) -> Canvas:
        _, profile = self.layer(Bits())
        return Canvas(16, 16, profile)

    def test_layer(self):
        canvas = self.canvas()
        b, _ = self.layer(canvas.start(mode=1))
        doc = decode(dot(b, 10, 10, canvas))
        raster, point = doc.figures
        assert isinstance(raster, v4.Raster) and isinstance(point, v4.Dot)
        assert raster.at == (1, 1)
        assert (raster.image.width, raster.image.height) == (
            self.FIXTURE["width"],
            self.FIXTURE["height"],
        )
        assert "data:image/png;base64," in v4.render_svg(doc)

    def test_rejected(self):
        canvas = self.canvas()
        damaged(self.layer(canvas.start())[0])  # vector document
        damaged(self.layer(ext(canvas.start(mode=1), 13).compact(0))[0])  # inside a group
        b, _ = self.layer(canvas.start(mode=1))  # not part of the repeat history
        damaged(b.write(REPEAT_LAST, 4).zz(1, 1, bits=6))
        b = ext(canvas.start(mode=1), 14)
        damaged(SMALL.point(b, 1, 1).write(0, 4).compact(1).raw(b"\x00"))


class TestText:
    CASES = json.loads((FIXTURES / "mcotxt_js_reference_v1.json").read_text("utf-8"))["cases"]

    def stream(self, text: str) -> tuple[bytes, int]:
        case = next(c for c in self.CASES if c["expected"]["text"] == text)
        return bytes.fromhex(case["expected"]["streamHex"]), case["expected"]["bitLength"]

    def text(self, b: Bits, canvas: Canvas, mask: int = 0, fields=lambda b: b, text: str = ""):
        canvas.point(ext(b, 15).write(0, 4), 1, 1).write(mask, 3)
        fields(b)
        data, length = self.stream(text)
        return b.compact(length).mcotxt(data, length)

    def test_defaults_and_sticky_fields(self):
        text = max((c["expected"]["text"] for c in self.CASES[:8]), key=len)
        b = self.text(LARGE.start(), LARGE, text=text)
        self.text(b, LARGE, 6, lambda b: LARGE.scalar(b.write(1, 2), 9), text=text)
        self.text(b, LARGE, 1, lambda b: b.write(49, LARGE.x_bits), text=text)
        first, second, third = decode(b).figures
        assert (first.text, first.align, first.font_size, first.area_width) == (text, 0, 15, None)
        assert (second.align, second.font_size) == (1, 9)
        assert (third.align, third.font_size, third.area_width) == (1, 9, 50)

    def test_rejected(self):
        unsupported(ext(SMALL.start(), 15).write(1, 4))
        damaged(self.text(LARGE.start(), LARGE, 2, lambda b: b.write(3, 2)))
        canvas = Canvas(20, 10)
        damaged(self.text(canvas.start(), canvas, 1, lambda b: b.write(24, canvas.x_bits)))
        damaged(self.text(canvas.start(), canvas, 4, lambda b: canvas.scalar(b, 25)))

    def test_foreign_mcotxt_version_is_unsupported(self):
        b = LARGE.point(ext(LARGE.start(), 15).write(0, 4), 8, 8).write(0, 3)
        unsupported(b.compact(12).mcotxt(b"\x40\x70", 12))


class TestEnvelope:
    def test_spare_coordinate_code(self):
        damaged(SMALL.start().write(DOT, 4).write(25, 5).write(4, 5))

    def test_overscan(self):
        b = SMALL.start().write(LINE, 4)
        assert figures(SMALL.point(SMALL.point(b, -2, -2), 17, 17)) == [
            f"line (-2,-2) (17,17) {INK}"
        ]

    def test_padding_and_truncation(self):
        with pytest.raises(McoImgError):
            v4.decode_body(SMALL.start().write(0, 4).write(0x1F, 5).body(end=False))
        body = dot(SMALL.start(), 3, 4).body()
        for length in range(len(body)):
            with pytest.raises(McoImgError):
                v4.decode_body(body[:length])

    def test_tail(self):
        b = dot(SMALL.start(), 3, 4)
        decoded = v4.decode_body(b.body(b"\x03\x03Bob\x04\x03\x02\x01"))
        assert (decoded.target_name, decoded.reply_timestamp) == ("Bob", 0x01020304)
        assert v4.decode_body(b.body(b"\x01\x01A")).target_name == "A"
        assert v4.decode_body(b.body(b"\x02\x01\0\0\0")).reply_timestamp == 1
        for tail in (b"\x04", b"\x01\x00", b"\x02\x01\x00\x00\x00\x99", b"\x01\x05Bob"):
            with pytest.raises(McoImgError):
                v4.decode_body(b.body(tail))

    def test_identity_ignores_nonce_and_tail(self):
        b = dot(SMALL.start(), 3, 4)
        plain = v4.decode_body(b.body())
        tailed = v4.decode_body(b"\x09" + b.body(b"\x01\x03Bob")[1:])
        assert plain.image_id == tailed.image_id


class TestLimits:
    def test_endless_run_is_refused_quickly(self):
        # A run of 2^34 copies in place: 40 bits on the air.
        b = ext(dot(SMALL.start(), 3, 3), 12).bit(True).bit(True).write(0, 2).zz(0, 0)
        b.write(7, 3).varuint((1 << 34) - 1).bit(False)
        started = time.monotonic()
        unsupported(b)
        assert time.monotonic() - started < 2

    def test_random_bodies_never_raise_anything_else(self):
        rng = random.Random(4)
        for _ in range(3000):
            body = bytes([0]) + rng.randbytes(rng.randint(1, 160))
            try:
                v4.render_svg(v4.decode_body(body).document)
            except McoImgError:
                pass


class TestSvg:
    def test_every_figure_renders_as_wellformed_svg(self):
        b = LARGE.start(background=COLOR_A)
        dot(b, 2, 2, LARGE)
        for op, pts in (
            (LINE, [(1, 2), (7, 9)]),
            (RECT, [(20, 20), (40, 30), (38, 24)]),
            (ELLIPSE, [(50, 50), (80, 50), (65, 60)]),
        ):
            b.write(op, 4)
            for point in pts:
                LARGE.point(b, *point)
        b.write(WAVE, 4).bit(False)
        LARGE.scalar(LARGE.point(LARGE.point(b, 10, 100), 60, 100).bit(False), 7)
        svg = v4.render_svg(decode(b))
        root = ET.fromstring(svg)
        tags = [child.tag.split("}")[1] for child in root]
        assert tags == ["rect", "circle", "path", "path", "ellipse", "path"]
        ellipse = root[4]
        assert (ellipse.get("rx"), ellipse.get("ry")) == ("15", "10")
        assert ellipse.get("transform") == "translate(65.5 50.5) rotate(0)"
        # Control point twice the depth along the normal (0, 1) of the chord.
        assert root[5].get("d") == "M10.5 100.5 Q35.5 114.5 60.5 100.5"
        # Fourth corner is first + second - third.
        assert root[3].get("d") == "M20.5 20.5 L38.5 24.5 L40.5 30.5 L22.5 26.5 Z"

    def test_text_is_escaped(self):
        hostile = v4.Text(
            v4.Style(None, BLACK), (0, 0), None, 0, 6, "</text><script>alert(1)</script>&\x01"
        )
        svg = v4.render_svg(v4.Document(128, 32, MASTER8, False, 0, (hostile,)))
        assert "<script" not in svg and "\x01" not in svg
        ET.fromstring(svg)


class TestDescribe:
    def test_datagram_and_text_forms(self):
        body = dot(SMALL.start(), 3, 4).body(b"\x01\x03Bob")
        info = mcoimg.describe_for_message(None, b"\x14" + body)
        assert info and info["ok"] and info["format"] == "mcoimg_v4"
        assert (info["width"], info["height"], info["reply_to"]) == (16, 16, "Bob")
        assert base64.b64decode(info["svg_base64"]).startswith(b"<svg")
        token = "im4:" + mcoimg_v3.base91_encode(body)
        for text in (token, f"Alice: {token}"):
            got = mcoimg.describe_for_message(text, None)
            assert got and got["ok"] and got["source"] == "text"
            assert got["image_id"] == info["image_id"]

    def test_not_a_picture(self):
        assert mcoimg.describe_for_message("look at im4:abc please", None) is None
        assert mcoimg.describe_for_message("hello", None) is None
        assert mcoimg.describe_for_message("x", b"\x31abc") is None

    def test_broken_payload_is_marked_not_ok(self):
        info = mcoimg.describe_for_message(None, b"\x14" + b"\xff" * 30)
        assert info and info["ok"] is False and "svg_base64" not in info
