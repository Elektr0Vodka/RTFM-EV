"""Canonical normalizer for channel-finder wordlists.

``normalize_word`` conforms an entry to the plain hashtag-room charset most
apps offer: lowercase ``[a-z0-9-]``, no leading/trailing/double hyphens, max 30
characters. It is used for user uploads (server-side) and to pre-normalize the
bundled lists.

The channel key is the first 16 bytes of ``SHA256("#" + name)`` over the name
exactly as typed, and some apps let people type capitals, spaces and symbols.
``name_as_written`` keeps such a name as it is.
"""

import re

MAX_ROOM_NAME_LEN = 30
# The radio's channel name field holds 32 UTF-8 bytes, the "#" included.
MAX_NAME_BYTES = 31

_INVALID = re.compile(r"[^a-z0-9-]")
_MULTI_HYPHEN = re.compile(r"-{2,}")


def normalize_word(raw: str) -> str | None:
    """Normalize a single candidate. Returns None if it cannot be a valid name."""
    word = raw.strip().lower()
    word = _INVALID.sub("", word)
    word = _MULTI_HYPHEN.sub("-", word)
    word = word.strip("-")
    if not word or len(word) > MAX_ROOM_NAME_LEN:
        return None
    return word


def name_as_written(raw: str) -> str | None:
    """A candidate name exactly as written, without its ``#`` and outer space.

    None when it is no channel name: longer than the radio's name field, not
    printable, or without a single letter or digit.
    """
    name = raw.strip().removeprefix("#").strip()
    if (
        not name.isprintable()
        or not any(ch.isalnum() for ch in name)
        or len(name.encode("utf-8")) > MAX_NAME_BYTES
    ):
        return None
    return name


def normalize_wordlist_text(raw: str) -> list[str]:
    """Normalize a whole file's text into a deduplicated, ordered word list."""
    out: list[str] = []
    seen: set[str] = set()
    for line in raw.splitlines():
        word = normalize_word(line)
        if word is None or word in seen:
            continue
        seen.add(word)
        out.append(word)
    return out
