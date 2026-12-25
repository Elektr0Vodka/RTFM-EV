"""Names as they arrive over the mesh, made safe to show and to compare.

A node name or a channel sender name is whatever its sender typed. Some
characters in it cannot be seen, or change the order in which the text around
them is drawn: two names can then look the same and still differ, and a name
can look like something it is not. ``clean_mesh_name`` takes those out, so the
name that is stored, shown and compared with the user's lists is the name a
person reads.

It does not make two different letters that look alike (Latin "a" and Cyrillic
"а") the same: that needs a judgement per script, which this does not make.
"""

import unicodedata

_ZWJ = "\u200d"  # joins emoji such as families; dropped anywhere else
# Letters and symbols that draw nothing: Hangul fillers and the blank braille cell.
_BLANK = frozenset("\u115f\u1160\u3164\uffa0\u2800")


def _joins_emoji(kept: list[str]) -> bool:
    """Whether a joiner here follows something that is not plain text."""
    return bool(kept) and not kept[-1].isascii() and not kept[-1].isalnum()


def clean_mesh_name(name: str | None) -> str:
    """``name`` without invisible and direction characters, spaces made plain.

    Dropped: control and format characters (zero-width spaces, direction marks
    and overrides, the byte order mark, soft hyphens, tag characters), line and
    paragraph separators, private-use and unassigned code points, and letters
    that draw nothing. A zero-width joiner stays between the parts of an emoji.
    Every kind of space becomes one ordinary space; ends are trimmed.
    """
    if not name:
        return ""
    kept: list[str] = []
    for ch in name:
        if ch == _ZWJ:
            if _joins_emoji(kept):
                kept.append(ch)
            continue
        if ch in _BLANK:
            continue
        category = unicodedata.category(ch)
        if category[0] == "C" or category in ("Zl", "Zp"):
            continue
        if category == "Zs":
            if kept and kept[-1] != " ":
                kept.append(" ")
            continue
        kept.append(ch)
    return "".join(kept).strip(" " + _ZWJ)
