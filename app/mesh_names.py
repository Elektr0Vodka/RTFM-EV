"""Names as they arrive over the mesh, in the form a person reads.

A node name or a channel sender name is whatever its sender typed. Some
characters in it cannot be seen, or change the order in which the text around
them is drawn: two names can then look the same and still differ.

Names are stored as they were sent. ``name_key`` gives the form that is shown
and that the user's lists are compared with: both sides of a comparison go
through it, so a name on a block list, in a name pattern or on a bot list
matches every way of writing the same visible name, and entries saved before
this existed keep working.

It does not make two different letters that look alike (Latin "a" and Cyrillic
"а") the same: that needs a judgement per script, which this does not make.

``frontend/src/utils/meshNames.ts`` is the same rule for the browser; the two
are held together by the shared cases in ``tests/data/mesh_name_cases.json``.
"""

import unicodedata
from collections.abc import Iterable
from functools import lru_cache

_ZWJ = 0x200D  # joins emoji such as families; dropped anywhere else
_KEYCAP = 0x20E3
_BLACK_FLAG = 0x1F3F4  # followed by tag characters in the flags of regions
# The blank braille cell draws nothing and is not on the list below.
_BLANK = frozenset({0x2800})

# Default_Ignorable_Code_Point of the Unicode Character Database, as fixed
# ranges, so the result does not depend on the Python version.
_IGNORABLE: tuple[tuple[int, int], ...] = (
    (0x00AD, 0x00AD),
    (0x034F, 0x034F),
    (0x061C, 0x061C),
    (0x115F, 0x1160),
    (0x17B4, 0x17B5),
    (0x180B, 0x180F),
    (0x200B, 0x200F),
    (0x202A, 0x202E),
    (0x2060, 0x206F),
    (0x3164, 0x3164),
    (0xFE00, 0xFE0F),
    (0xFEFF, 0xFEFF),
    (0xFFA0, 0xFFA0),
    (0xFFF0, 0xFFF8),
    (0x1BCA0, 0x1BCA3),
    (0x1D173, 0x1D17A),
    (0xE0000, 0xE0FFF),
)
_VARIATION = ((0xFE00, 0xFE0F), (0xE0100, 0xE01EF))
_TAGS = (0xE0020, 0xE007F)
# Spaces of every width (category Zs), and the line and paragraph separators.
_SPACES = frozenset(
    {0x20, 0xA0, 0x1680, 0x202F, 0x205F, 0x3000, 0x2028, 0x2029, *range(0x2000, 0x200B)}
)


def _in(code: int, ranges: Iterable[tuple[int, int]]) -> bool:
    return any(low <= code <= high for low, high in ranges)


def _is_symbol(ch: str) -> bool:
    """An emoji or other symbol: what a variation selector or a joiner may follow."""
    return unicodedata.category(ch) in ("So", "Sk", "Sm")


def _after_symbol(kept: list[str]) -> bool:
    """Whether the last thing kept is a symbol, with or without its variation selector."""
    for ch in reversed(kept):
        if not _in(ord(ch), _VARIATION):
            return _is_symbol(ch)
    return False


def name_key(name: str | None) -> str:
    """``name`` as a person reads it: the form that is shown and compared.

    Composed (NFC) first. Dropped: control characters, everything Unicode
    lists as ignorable by default (zero-width spaces and joiners, direction
    marks and overrides, the byte order mark, soft hyphens, invisible
    combining marks, Hangul fillers, tag characters), and the blank braille
    cell. Kept where they belong to an emoji: a variation selector after a
    symbol or before a keycap, a joiner between two symbols, and the tag
    characters of a flag. Every kind of space becomes one ordinary space; ends
    are trimmed. Characters Unicode has not assigned are left alone.
    """
    if not name:
        return ""
    return _name_key(name)


def _is_plain(name: str) -> bool:
    """Printable ASCII with single spaces and none at an end: already its own key."""
    return (
        name.isascii()
        and name.isprintable()
        and "  " not in name
        and not name.startswith(" ")
        and not name.endswith(" ")
    )


# The same few thousand names come by again and again (every stored row of a
# list query, every incoming message).
@lru_cache(maxsize=16384)
def _name_key(name: str) -> str:
    if _is_plain(name):
        return name
    text = unicodedata.normalize("NFC", name)
    kept: list[str] = []
    in_flag = False
    for index, ch in enumerate(text):
        code = ord(ch)
        following = ord(text[index + 1]) if index + 1 < len(text) else 0
        if _TAGS[0] <= code <= _TAGS[1]:
            if in_flag:
                kept.append(ch)
            continue
        in_flag = code == _BLACK_FLAG
        if code in _SPACES:
            if kept and kept[-1] != " ":
                kept.append(" ")
            continue
        if code == _ZWJ:
            if _after_symbol(kept) and following and _is_symbol(chr(following)):
                kept.append(ch)
            continue
        if _in(code, _VARIATION):
            if kept and (_is_symbol(kept[-1]) or following == _KEYCAP):
                kept.append(ch)
            continue
        if code in _BLANK or _in(code, _IGNORABLE) or code < 0x20 or 0x7F <= code <= 0x9F:
            continue
        kept.append(ch)
    return "".join(kept).strip(" ")


def name_keys(names: Iterable[str] | None) -> frozenset[str]:
    """The keys of a list of names, without the ones that read as nothing."""
    return frozenset(key for key in map(name_key, names or ()) if key)


def name_listed(name: str | None, names: Iterable[str] | None) -> bool:
    """Whether ``name`` reads like one of ``names``."""
    key = name_key(name)
    return bool(key) and key in name_keys(names)


def sql_name_key(value: object) -> str | None:
    """``name_key`` as an SQLite function: NULL stays NULL."""
    return name_key(value) if isinstance(value, str) else None


def sql_name_key_expr(expr: str) -> str:
    """SQL for the key of ``expr``, calling the function only where it can differ.

    A name of printable ASCII with single spaces and none at an end is its own
    key (``_is_plain``); SQLite decides that itself, so the scan of a large
    table does not call back into Python for nearly every row.
    """
    return (
        f"(CASE WHEN {expr} GLOB '*[^ -~]*' OR instr({expr}, '  ') > 0"
        f" OR substr({expr}, 1, 1) = ' ' OR substr({expr}, -1) = ' '"
        f" THEN mesh_name_key({expr}) ELSE {expr} END)"
    )
