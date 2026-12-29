"""Malformed channel message detection.

Flags channel spam that is generated rather than typed: random code points
from mixed Unicode blocks, sent by a node whose clock still runs from the
firmware default. A message stamped further ahead of its receive time than the
operator's limit (``app_settings.malformed_clock_ahead_minutes``, migration
_169) is flagged too: a sender clock running fast. The flag is stored on the message (``messages.malformed``,
migration _129) at ingest; the chat 'Hide malformed messages' filter
(``app_settings.hide_malformed``) hides flagged messages and keeps them out of
unread counts, mentions and Web Push. Nothing is dropped.

``app_settings.malformed_strict_text`` (migration _218, off by default) adds a
check for short random text, which the normal rule often lets through.
"""

import re
import unicodedata
from typing import NamedTuple

# MeshCore's VolatileRTCClock starts here (15 May 2024) until the clock is set
# (src/helpers/ArduinoHelpers.h, ``base_time = 1715770351``).
MESHCORE_DEFAULT_RTC_EPOCH = 1715770351
# How long after the default epoch a sender timestamp still counts as "never
# set": a node that has been up this long without a clock sync.
DEFAULT_CLOCK_WINDOW_SECONDS = 30 * 86400
# A message genuinely sent in that window and received back then is fine; the
# signature is a default-epoch timestamp on a message that arrives much later.
_DEFAULT_CLOCK_MIN_SKEW_SECONDS = 7 * 86400

# A sender stamp more than this many minutes ahead of the receive time is a
# clock running fast (operator setting, 0 = off). Default and upper bound.
DEFAULT_CLOCK_AHEAD_MINUTES = 60
MAX_CLOCK_AHEAD_MINUTES = 10080

# Script family of a letter, keyed by the first word of its Unicode name.
# Kana, Han and Hangul share one family because real East Asian text mixes
# them. Letters of scripts not listed here are ignored.
_SCRIPT_FAMILIES = {
    "LATIN": "latin",
    "GREEK": "greek",
    "CYRILLIC": "cyrillic",
    "HEBREW": "hebrew",
    "ARABIC": "arabic",
    "ARMENIAN": "armenian",
    "GEORGIAN": "georgian",
    "THAI": "thai",
    "DEVANAGARI": "devanagari",
    "HIRAGANA": "east_asian",
    "KATAKANA": "east_asian",
    "KATAKANA-HIRAGANA": "east_asian",
    "CJK": "east_asian",
    "HANGUL": "east_asian",
}


def _is_invalid_code_point(code: int) -> bool:
    """Noncharacters, and planes 4-16 other than the tag/variation selector block.

    Purely numeric on purpose: checking the "unassigned" category instead would
    flag every emoji newer than the bundled Unicode tables.
    """
    if (code & 0xFFFE) == 0xFFFE or 0xFDD0 <= code <= 0xFDEF:
        return True
    return code >= 0x40000 and not (0xE0000 <= code <= 0xE01EF)


def is_gibberish_text(body: str) -> bool:
    """Whether a message body looks like random code points rather than text.

    True when the body has no ASCII letter or digit and either contains an
    invalid code point, mixes letters of two or more script families, or mixes
    letters with box-drawing characters. Emoji, punctuation and single-script
    text are left alone.
    """
    if any(ch.isascii() and ch.isalnum() for ch in body):
        return False

    families: set[str] = set()
    has_box_drawing = False
    for ch in body:
        code = ord(ch)
        if code < 0x80:
            continue
        if _is_invalid_code_point(code):
            return True
        if 0x2500 <= code <= 0x257F:
            has_box_drawing = True
            continue
        if not unicodedata.category(ch).startswith("L"):
            continue
        family = _SCRIPT_FAMILIES.get(unicodedata.name(ch, "").split(" ", 1)[0])
        if family:
            families.add(family)

    return len(families) >= 2 or (bool(families) and has_box_drawing)


# Short random text (``is_short_random_text``): this many characters that show.
_SHORT_TEXT = range(3, 13)
# So a stored row this much longer than its sender name can never be one: the
# ": " and, per character, a joiner or variation selector.
SHORT_TEXT_ROW_EXTRA = 2 + 3 * _SHORT_TEXT.stop
# Letters of one script in a row that make it a word rather than random.
_WORD_LETTERS = 5
_KANA_HAN_HANGUL = frozenset(name for name, f in _SCRIPT_FAMILIES.items() if f == "east_asian")
# Signs people do put in a short message, and what holds an emoji together.
_COMMON_SIGNS = frozenset("♪♫♬★☆♡♥→←↑↓°™€£")
_COMMON_PUNCTUATION = frozenset("–—―‘’“”„•…‹›‼⁇⁈⁉")
_JOINERS = frozenset("\u200d\ufe0e\ufe0f")
# Symbols below the emoji planes that people type as emoji.
_TYPED_EMOJI = re.compile(
    "[\u203c\u2049\u2139\u2194-\u21aa\u231a-\u23fa\u24c2\u25aa-\u25fe\u2600-\u2604"
    "\u260e\u2611\u2614-\u2618\u261d\u2620-\u262f\u2638-\u263a\u2640\u2642"
    "\u2648-\u2653\u265f\u2660-\u2668\u267b-\u267f\u2692-\u26a7\u26aa-\u26b1"
    "\u26bd-\u26c8\u26ce-\u26d4\u26ea\u26f0-\u26f5\u26f7-\u26fa\u26fd\u2702-\u27bf\u2934\u2935\u2b05-\u2b55]"
)


def _random_kind(ch: str) -> str | None:
    """What a character says about random text: the script of a letter, or
    ``symbol``, ``raised``, ``odd`` punctuation or ``unseen``. None for emoji and
    for signs and punctuation that ordinary messages hold."""
    if ch in _COMMON_SIGNS or ch in _JOINERS or ch.isspace() and ch not in "\u2028\u2029":
        return None
    category = unicodedata.category(ch)
    if category.startswith("L"):
        script = unicodedata.name(ch, "").split(" ", 1)[0]
        return "EAST ASIAN" if script in _KANA_HAN_HANGUL else script or None
    if category in ("Cc", "Cf", "Zl", "Zp") or (category == "Cn" and ord(ch) < 0x1F000):
        return "unseen"
    if ord(ch) >= 0x1F000 or _TYPED_EMOJI.match(ch):
        return None
    if category in ("So", "Sm"):
        return "symbol"
    if category == "No":
        return "raised"
    if category == "Po" and 0x2010 <= ord(ch) <= 0x205E and ch not in _COMMON_PUNCTUATION:
        return "odd"
    return None


def is_short_random_text(body: str) -> bool:
    """Whether a short message body is a handful of random characters.

    3 to 12 characters, none of them on an ordinary keyboard, of at least two
    kinds (``_random_kind``), and no word in it. Emoji, emoji faces, greetings
    in any one script and anything with an ASCII character are left alone.
    """
    if any(ch.isascii() and not ch.isspace() for ch in body):
        return False
    seen = [ch for ch in body if ch not in _JOINERS and ch not in " \t\r\n"]
    if len(seen) not in _SHORT_TEXT:
        return False
    kinds = [_random_kind(ch) for ch in seen]
    run, last = 0, None
    for ch, kind in zip(seen, kinds, strict=True):
        run = run + 1 if kind == last and ch.isalpha() else 1
        last = kind
        if run >= _WORD_LETTERS:
            return False
    return len({kind for kind in kinds if kind}) >= 2


class MalformedRule(NamedTuple):
    """The operator's settings of the malformed flag."""

    clock_ahead_minutes: int = DEFAULT_CLOCK_AHEAD_MINUTES
    strict_text: bool = False


def _bad_text(body: str, strict_text: bool) -> bool:
    return is_gibberish_text(body) or (strict_text and is_short_random_text(body))


def has_default_clock(sender_timestamp: int | None, received_at: int) -> bool:
    """Whether the sender's clock still runs from the firmware default epoch."""
    if sender_timestamp is None:
        return False
    since_default = sender_timestamp - MESHCORE_DEFAULT_RTC_EPOCH
    if not 0 <= since_default < DEFAULT_CLOCK_WINDOW_SECONDS:
        return False
    return received_at - sender_timestamp > _DEFAULT_CLOCK_MIN_SKEW_SECONDS


def has_clock_ahead(
    sender_timestamp: int | None, received_at: int, clock_ahead_minutes: int
) -> bool:
    """Whether the sender stamp is more than *clock_ahead_minutes* ahead (0 = off)."""
    if sender_timestamp is None or clock_ahead_minutes <= 0:
        return False
    return sender_timestamp - received_at > clock_ahead_minutes * 60


def _bad_clock(sender_timestamp: int | None, received_at: int, clock_ahead_minutes: int) -> bool:
    return has_default_clock(sender_timestamp, received_at) or has_clock_ahead(
        sender_timestamp, received_at, clock_ahead_minutes
    )


def is_malformed_channel_message(
    body: str,
    sender_timestamp: int | None,
    received_at: int,
    clock_ahead_minutes: int = 0,
    *,
    strict_text: bool = False,
) -> bool:
    """Whether an incoming channel text message should be flagged as malformed.

    *body* is the message text without the ``sender: `` prefix. The clock-ahead
    check is off unless *clock_ahead_minutes* is given, and the stricter text
    check unless *strict_text* is, so the older migrations that call this keep
    the rule they shipped with.
    """
    return _bad_text(body, strict_text) or _bad_clock(
        sender_timestamp, received_at, clock_ahead_minutes
    )


def malformed_reason(
    body: str,
    sender_timestamp: int | None,
    received_at: int,
    clock_ahead_minutes: int = 0,
    *,
    strict_text: bool = False,
) -> str | None:
    """Why a channel message is malformed: ``text``, ``clock``, ``both`` or None.

    Not None exactly when ``is_malformed_channel_message`` is true. Stored on
    the message (``messages.malformed_reason``, migration _148) for statistics.
    A clock that is ahead counts as ``clock``, like one never set.
    """
    text = _bad_text(body, strict_text)
    clock = _bad_clock(sender_timestamp, received_at, clock_ahead_minutes)
    if text and clock:
        return "both"
    if text:
        return "text"
    return "clock" if clock else None
