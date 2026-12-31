"""Learn from chat: candidate hashtag-channel names from words in channel chat.

A hashtag channel's key comes from its name, so the channel finder tries
names from wordlists. This module turns one stored channel message into the
words that could be such a name: the MeshCore hashtag-room charset
(lowercase ``a-z``, ``0-9`` and ``-``, at most 30 characters, see
``app.wordlist_normalize``).

Pure functions only; the background learner is ``app.services.chat_words``.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable

from app.wordlist_normalize import name_as_written

MIN_WORD_LENGTH = 2
MAX_WORD_LENGTH = 30

DEFAULT_EXCLUDE_CHANNELS: tuple[str, ...] = ("#coredrive", "#wardrive")

# Letters that Unicode does not split into a base letter plus a mark.
_SPECIAL_LETTERS = str.maketrans(
    {
        "ß": "ss",
        "æ": "ae",
        "œ": "oe",
        "ø": "o",
        "ł": "l",
        "đ": "d",
        "ð": "d",
        "þ": "th",
        "ı": "i",
    }
)

# Encoded bodies another client could not decode (pictures, MCMP, MCOtxt).
# Their text is base91 noise, not words.
_ENCODED_PREFIXES = ("im3:", "im4:", "mcmp2:", "mcmp3:", "mct:")

_SPLIT_RE = re.compile(r"[^\w-]+|_")
_VALID_RE = re.compile(r"^[a-z0-9-]+$")


def fold_diacritics(text: str) -> str:
    """Lowercase and convert accented letters to plain ones: ``Café`` -> ``cafe``."""
    lowered = text.lower().translate(_SPECIAL_LETTERS)
    decomposed = unicodedata.normalize("NFKD", lowered)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def message_body(text: str | None, sender_name: str | None) -> str:
    """The message without the ``"<sender>: "`` prefix channel rows are stored with."""
    body = text or ""
    if sender_name:
        prefix = f"{sender_name}: "
        if body.startswith(prefix):
            body = body[len(prefix) :]
    if body.lstrip().startswith(_ENCODED_PREFIXES):
        return ""
    return body


def extract_words(body: str | None) -> list[str]:
    """Unique words from a message body that can be a hashtag-channel name, in order.

    Splits on anything but letters, digits and ``-`` (``_`` splits too), trims
    ``-`` at both ends and keeps a word of 2 to 30 characters from
    ``a-z0-9-`` with no ``--`` that is not only digits. Accented letters are
    converted first, so ``Zürich`` gives ``zurich``; a word in another script
    is dropped.
    """
    words: list[str] = []
    seen: set[str] = set()
    for token in _SPLIT_RE.split(fold_diacritics(body or "")):
        word = token.strip("-")
        if (
            len(word) < MIN_WORD_LENGTH
            or len(word) > MAX_WORD_LENGTH
            or word in seen
            or "--" in word
            or word.isdigit()
            or not _VALID_RE.match(word)
        ):
            continue
        seen.add(word)
        words.append(word)
    return words


# Not the prefix of a MeshCore TEAM message (app/team_payloads.py), such as "#TEL:".
_MENTION_RE = re.compile(r"(?<![\w-])#(?!(?:TEL|T|WAY|WRC|CAP):)([^\W_][^\s#]*)")
_PLAIN_START_RE = re.compile(r"[\w-]+")
# What closes a sentence, a bracket or a quote is not part of the name before it.
_CLOSING = ".,;:!?/\\|*~_`'\"()[]{}<>«»‘’“”…"


def extract_channel_mentions(body: str | None) -> list[str]:
    """Unique ``#channel`` names mentioned in a message body, as typed, without ``#``.

    A hashtag channel's key follows from the name exactly as typed, so
    ``#Test`` and ``#test`` are two names here. A name ends at a space (where
    a name with spaces ends in chat cannot be known). One with symbols in it
    gives the whole name and its start up to the first symbol: ``#R&D`` gives
    ``R&D`` and ``R``. ``#Public`` counts: only the bare name is the built-in
    channel with a fixed key.
    """
    names: dict[str, None] = {}
    for match in _MENTION_RE.finditer(body or ""):
        whole = match.group(1).rstrip(_CLOSING)
        plain = _PLAIN_START_RE.match(whole)
        for typed in (whole, plain.group(0) if plain else ""):
            name = name_as_written(typed)
            if name and not name.endswith("-") and "--" not in name:
                names.setdefault(name)
    return list(names)


def mention_candidates(names: Iterable[str]) -> list[str]:
    """What the channel finder tries for these mentioned names: each as typed
    and in plain lowercase, accents converted (``Zürich`` and ``zurich``)."""
    out: dict[str, None] = {}
    for name in names:
        out.setdefault(name)
        out.setdefault(fold_diacritics(name))
    return list(out)


def channel_match_key(name: str | None) -> str:
    """Compare channel names without case or a leading ``#``."""
    return (name or "").strip().lower().lstrip("#")


def normalize_exclude_channels(names: Iterable[str]) -> list[str]:
    """Trim, drop blanks and duplicates; keep the names as the user typed them."""
    out: list[str] = []
    seen: set[str] = set()
    for raw in names:
        name = str(raw).strip()
        key = channel_match_key(name)
        if not key or key in seen:
            continue
        seen.add(key)
        out.append(name)
    return out
