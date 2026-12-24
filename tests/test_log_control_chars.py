"""Log lines carry control characters from received text only as escapes."""

import io
import logging

import pytest

from app.config import (
    _escape_controls,
    clear_recent_log_lines,
    get_recent_log_lines,
    setup_logging,
)

NASTY = "a\x1b[2Jb\x1b]0;title\x07c\r\nd\u202ee\x00f\x9b"


@pytest.fixture
def stream():
    """What the console handler writes, with the app's logging set up."""
    setup_logging()
    clear_recent_log_lines()
    handler = next(h for h in logging.getLogger().handlers if type(h) is logging.StreamHandler)
    buffer = io.StringIO()
    previous = handler.setStream(buffer)
    yield buffer
    handler.setStream(previous)


def _assert_clean(text: str) -> None:
    for char in ("\x1b", "\x07", "\r", "\u202e", "\x00", "\x9b"):
        assert char not in text


def test_message_argument_is_escaped_on_console_and_in_the_app_buffer(stream):
    logging.getLogger("app.test").warning("Channel message: %s", NASTY)

    for out in (stream.getvalue(), get_recent_log_lines()[-1]):
        _assert_clean(out)
        assert r"a\x1b[2Jb\x1b]0;title\x07c\r\nd\u202ee\x00f\x9b" in out
    assert stream.getvalue().count("\n") == 1


def test_formatted_message_is_escaped(stream):
    logging.getLogger("app.test").warning(f"Name {NASTY}")

    _assert_clean(stream.getvalue())
    assert stream.getvalue().count("\n") == 1


def test_traceback_keeps_its_lines_and_escapes_the_rest(stream):
    try:
        raise ValueError("bad \x1b[2J name")
    except ValueError:
        logging.getLogger("app.test").exception("Failed")

    out = stream.getvalue()
    _assert_clean(out)
    assert r"ValueError: bad \x1b[2J name" in out
    assert "\nTraceback (most recent call last):\n" in out


def test_plain_text_is_left_alone(stream):
    logging.getLogger("app.test").warning("Zoë\t👨‍👩‍👧 said %d", 5)

    assert "Zoë\t👨‍👩‍👧 said 5" in stream.getvalue()


def test_access_line_keeps_its_shape(stream):
    logging.getLogger("uvicorn.access").info(
        '%s - "%s %s HTTP/%s" %d', "127.0.0.1:5000", "GET", "/api/\x1b[2J", "1.1", 200
    )

    assert stream.getvalue() == ""  # access lines go to their own handler
    line = get_recent_log_lines()[-1]
    _assert_clean(line)
    assert r"/api/\x1b[2J" in line


# The first and last code point of every escaped range, and its neighbours.
ESCAPED = [0x00, 0x08, 0x0B, 0x1F, 0x7F, 0x9F, 0x061C, 0x200E, 0x200F]
ESCAPED += [0x2028, 0x202E, 0x2066, 0x2069, 0xD800, 0xDFFF]
KEPT = [0x09, 0x20, 0x7E, 0xA0, 0x061B, 0x061D, 0x200D, 0x2010, 0x2027, 0x202F]
KEPT += [0x2065, 0x206A, 0xD7FF, 0xE000, 0x1F600]


@pytest.mark.parametrize("code", ESCAPED)
def test_every_range_is_escaped_at_its_ends(code):
    escape = f"\\x{code:02x}" if code < 0x100 else f"\\u{code:04x}"

    assert _escape_controls(f"a{chr(code)}b", keep_newlines=False) == f"a{escape}b"


@pytest.mark.parametrize("code", KEPT)
def test_the_neighbours_of_the_ranges_are_kept(code):
    assert _escape_controls(f"a{chr(code)}b", keep_newlines=False) == f"a{chr(code)}b"


def test_line_ends_are_named():
    assert _escape_controls("a\r\nb", keep_newlines=False) == "a\\r\\nb"
    assert _escape_controls("a\r\nb", keep_newlines=True) == "a\\r\nb"
