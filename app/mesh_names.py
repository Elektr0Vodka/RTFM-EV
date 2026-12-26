"""Names as they arrive over the mesh, in the forms a person reads.

A node name or a channel sender name is whatever its sender typed. Some
characters in it cannot be seen, or change the order in which the text around
them is drawn: two names can then look the same and still differ.

Names are stored as they were sent. Two forms are made from a stored name:

* ``name_key``: what the user's lists are compared with. Both sides of a
  comparison go through it, so a name on a block list, in a name pattern or on
  a bot list matches every way of writing the same visible name, and entries
  saved before this existed keep working. Nothing that cannot be seen is left
  in it, also not the parts that only shape an emoji.
* ``shown_name``: what chat shows. The same, but the parts of an emoji stay,
  so a heart is still drawn in colour.

Neither makes two different letters that look alike the same.

``frontend/src/utils/meshNames.ts`` is the same rule for the browser; the two
are held together by the shared cases in ``tests/data/mesh_name_cases.json``.
"""

import unicodedata
from collections.abc import Callable, Iterable
from functools import lru_cache

_ZWJ = 0x200D  # joins emoji such as families
_KEYCAP = 0x20E3
_BLACK_FLAG = 0x1F3F4  # followed by tag characters in the flags of regions
_EMOJI_SELECTORS = (0xFE0E, 0xFE0F)

# Default_Ignorable_Code_Point of the Unicode Character Database, as fixed
# ranges, so the result does not depend on the Python version; with them a few
# more that draw nothing: the blank braille cell, the interlinear annotation
# marks, two musical and one script filler.
_INVISIBLE: tuple[tuple[int, int], ...] = (
    (0x00AD, 0x00AD),
    (0x034F, 0x034F),
    (0x061C, 0x061C),
    (0x115F, 0x1160),
    (0x17B4, 0x17B5),
    (0x180B, 0x180F),
    (0x200B, 0x200F),
    (0x202A, 0x202E),
    (0x2060, 0x206F),
    (0x2800, 0x2800),
    (0x3164, 0x3164),
    (0xFE00, 0xFE0F),
    (0xFEFF, 0xFEFF),
    (0xFFA0, 0xFFA0),
    (0xFFF0, 0xFFFB),
    (0x16FE4, 0x16FE4),
    (0x1BCA0, 0x1BCA3),
    (0x1D159, 0x1D159),
    (0x1D173, 0x1D17A),
    (0xE0000, 0xE0FFF),
)
_TAGS = (0xE0020, 0xE007F)
# Spaces of every width (category Zs), and the line and paragraph separators.
_SPACES = frozenset(
    {0x20, 0xA0, 0x1680, 0x202F, 0x205F, 0x3000, 0x2028, 0x2029, *range(0x2000, 0x200B)}
)


def _in(code: int, ranges: Iterable[tuple[int, int]]) -> bool:
    return any(low <= code <= high for low, high in ranges)


def _is_pictograph(ch: str) -> bool:
    """A symbol outside ASCII: what a joiner may stand between."""
    return ord(ch) > 0x7F and unicodedata.category(ch) in ("So", "Sk")


# Characters that are no symbol by category and still have an emoji form.
_EMOJI_CAPABLE = frozenset({0x2139, 0x203C, 0x2049, 0x3030, 0x303D})


def _takes_selector(ch: str) -> bool:
    """Whether an emoji selector after ``ch`` changes how it is drawn."""
    code = ord(ch)
    return code in _EMOJI_CAPABLE or (
        code > 0x7F and unicodedata.category(ch) in ("So", "Sk", "Sm")
    )


def _last_visible(kept: list[str]) -> str:
    """The last thing kept that is not an emoji selector, or ''."""
    for ch in reversed(kept):
        if ord(ch) not in _EMOJI_SELECTORS:
            return ch
    return ""


def _is_plain(name: str) -> bool:
    """Printable ASCII with single spaces and none at an end: already its own key."""
    return (
        name.isascii()
        and name.isprintable()
        and "  " not in name
        and not name.startswith(" ")
        and not name.endswith(" ")
    )


def _clean(name: str, keep_emoji_parts: bool) -> str:
    text = unicodedata.normalize("NFC", name)
    kept: list[str] = []
    in_flag = False
    for index, ch in enumerate(text):
        code = ord(ch)
        following = ord(text[index + 1]) if index + 1 < len(text) else 0
        if code in _SPACES:
            in_flag = False
            if kept and kept[-1] != " ":
                kept.append(" ")
            continue
        if code < 0x20 or 0x7F <= code <= 0x9F:
            continue
        if not _in(code, _INVISIBLE):
            in_flag = code == _BLACK_FLAG
            kept.append(ch)
            continue
        if not keep_emoji_parts:
            continue
        if _TAGS[0] <= code <= _TAGS[1]:
            if in_flag:
                kept.append(ch)
            continue
        if code == _ZWJ:
            last = _last_visible(kept)
            if last and _is_pictograph(last) and following and _is_pictograph(chr(following)):
                kept.append(ch)
            continue
        if code in _EMOJI_SELECTORS:
            # After a symbol it changes, and on the digit or sign of a keycap.
            # After a letter it does nothing and is left out.
            last = kept[-1] if kept else ""
            if last and (_takes_selector(last) or (following == _KEYCAP and last != " ")):
                kept.append(ch)
            continue
    # Taking something out can leave a letter next to its accent: compose again.
    return unicodedata.normalize("NFC", "".join(kept).strip(" "))


# The same few thousand names come by again and again (every stored row of a
# list query, every incoming message).
@lru_cache(maxsize=65536)
def _name_key(name: str) -> str:
    if _is_plain(name):
        return name
    key = _clean(name, keep_emoji_parts=False)
    # Until nothing changes: composing can bring a new character into reach.
    return key if _is_plain(key) or _clean(key, keep_emoji_parts=False) == key else _name_key(key)


@lru_cache(maxsize=16384)
def _shown_name(name: str) -> str:
    if _is_plain(name):
        return name
    shown = _clean(name, keep_emoji_parts=True)
    return shown if _clean(shown, keep_emoji_parts=True) == shown else _shown_name(shown)


def name_key(name: str | None) -> str:
    """``name`` as it is compared: nothing in it that cannot be seen.

    Composed (NFC), without control characters, without everything Unicode
    lists as ignorable by default (zero-width spaces and joiners, direction
    marks and overrides, the byte order mark, soft hyphens, invisible combining
    marks, variation selectors, tag characters, Hangul fillers) and a few more
    that draw nothing, every kind of space one ordinary space, ends trimmed,
    and composed again. Characters Unicode has not assigned are left alone.
    """
    return _name_key(name) if name else ""


def shown_name(name: str | None) -> str:
    """``name`` as chat shows it: like ``name_key``, with emoji left whole.

    Kept where they belong to an emoji: the emoji selector after a character
    outside ASCII or on a keycap, a joiner between two pictographs, and the
    tag characters of a flag. ``name_key(shown_name(x)) == name_key(x)``.
    """
    return _shown_name(name) if name else ""


_QUANTIFIERS = frozenset("?*+{")


@lru_cache(maxsize=1024)
def pattern_key(pattern: str) -> str | None:
    """A name pattern written the way ``name_key`` writes a name, or None.

    Only what cannot change what the pattern means is rewritten:

    * an emoji selector or joiner right after a literal symbol is dropped;
    * a letter and its accent are composed.

    None when the pattern needs none of that, and None when it holds anything
    else that ``name_key`` would touch: an invisible character or a space of
    another kind, on its own or in a class, or a selector, joiner or accent
    with a repeat mark after it. Such a pattern says something about those very characters, and
    is tried as written only.
    """
    out: list[str] = []
    in_class = False
    index = 0
    size = len(pattern)
    while index < size:
        ch = pattern[index]
        code = ord(ch)
        following = pattern[index + 1] if index + 1 < size else ""
        if ch == "\\" and following:
            out.append(ch + following)
            index += 2
            continue
        touched = code in _SPACES and code != 0x20 or (code > 0x7F and _in(code, _INVISIBLE))
        if in_class:
            if touched or unicodedata.combining(ch):
                return None
            in_class = ch != "]"
            out.append(ch)
        elif ch == "[":
            in_class = True
            out.append(ch)
        elif code in _EMOJI_SELECTORS or code == _ZWJ:
            last = out[-1] if out else ""
            if len(last) != 1 or not _takes_selector(last) or following in _QUANTIFIERS:
                return None
        elif (
            touched
            or unicodedata.combining(ch)
            and (following in _QUANTIFIERS or not out or len(out[-1]) != 1 or not out[-1].isalpha())
        ):
            return None
        else:
            out.append(ch)
        index += 1
    key = unicodedata.normalize("NFC", "".join(out))
    return key if key != pattern else None


def name_keys(names: Iterable[str] | None) -> frozenset[str]:
    """The keys of a list of names, without the ones that read as nothing."""
    return frozenset(key for key in map(name_key, names or ()) if key)


def name_listed(name: str | None, names: Iterable[str] | None) -> bool:
    """Whether ``name`` reads like one of ``names``."""
    if not name or not names:
        return False
    listed = names if isinstance(names, (list, tuple, set, frozenset)) else list(names)
    # Exactly as saved first: that also holds for a name nothing of which is seen.
    if name in listed:
        return True
    key = name_key(name)
    return bool(key) and key in name_keys(listed)


def name_matcher(names: Iterable[str] | None) -> Callable[[str | None], bool]:
    """``name_listed`` for many names against one list: the list is read once.

    Exactly as saved first, then as it reads, so a name of which nothing is
    seen matches only its own entry.
    """
    saved = frozenset(names or ())
    keys = name_keys(saved)

    def listed(name: str | None) -> bool:
        if not name:
            return False
        if name in saved:
            return True
        key = name_key(name)
        return bool(key) and key in keys

    return listed


def sql_name_key(value: object) -> str | None:
    """``name_key`` as an SQLite function: NULL stays NULL."""
    return name_key(value) if isinstance(value, str) else None


def sql_name_key_expr(expr: str) -> str:
    """SQL for the key of ``expr``, calling the function only where it can differ.

    A name of printable ASCII with single spaces and none at an end is its own
    key (``_is_plain``); SQLite decides that itself, so the scan of a large
    table does not call back into Python for nearly every row. The length
    test catches a text with a NUL in it, at which SQLite's own text functions
    stop reading.
    """
    return (
        f"(CASE WHEN {expr} GLOB '*[^ -~]*' OR instr({expr}, '  ') > 0"
        f" OR substr({expr}, 1, 1) = ' ' OR substr({expr}, -1) = ' '"
        f" OR length(CAST({expr} AS BLOB)) != length({expr})"
        f" THEN mesh_name_key({expr}) ELSE {expr} END)"
    )
