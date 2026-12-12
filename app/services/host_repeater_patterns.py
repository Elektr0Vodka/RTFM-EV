"""Sender and text patterns of the DMC packet filter.

A byte for byte port of the pattern half of DMC ``examples/simple_repeater/SenderRules.h``
(``dmc-dev`` 0ecf6d4c). It is not mapped onto Python's ``re``: the syntax, the step
budget and what counts as broken syntax have to agree with the firmware.

A pattern is one or more alternatives separated by ``|``. Within an alternative:

- ``[abc]``, ``[a-z]``, ``[^0-9]``: one byte from (or not from) the set
- ``x{n}``, ``x{n,}``, ``x{n,m}``: the previous item, counted (at most 64)
- ``.{n,m}``: any byte, counted (a ``.`` is literal unless ``{`` follows)
- ``\\s``: one whitespace byte, also inside a set
- ``\\c``: ``c`` literally; a trailing ``\\`` is literal

A sender alternative is matched whole unless it ends in ``*`` (prefix). A text
alternative is a substring unless it starts with ``^`` (prefix), and has to end the text
when it ends in ``$``. A pattern without ``[ { | \\ $`` is compared as plain bytes.
Matching is case-sensitive and bounded by ``MATCH_STEPS``: a pattern that runs out of
steps does not match.
"""

from __future__ import annotations

from dataclasses import dataclass

MATCH_STEPS = 4096
COUNT_MAX = 64

_LBRACKET, _RBRACKET, _LBRACE, _RBRACE = b"[]{}"
_BACKSLASH, _CARET, _DASH, _DOLLAR, _DOT, _PIPE, _STAR, _COMMA = b"\\^-$.|*,"
_SMALL_S = ord("s")


def is_extended(pattern: bytes) -> bool:
    """``isExtended``: the pattern uses any of the extended syntax."""
    return any(c in b"[{|\\$" for c in pattern)


@dataclass(slots=True)
class _Atom:
    cls: tuple[int, int] | None = None  # bounds of the set body in the pattern
    neg: bool = False
    any: bool = False
    ws: bool = False
    lit: int = 0
    min: int = 1
    max: int = 1


def _parse_number(p: bytes, i: int, end: int) -> tuple[int, int | None] | None:
    """Up to two digits at ``i``: (next index, value or None without digits)."""
    start = i
    while i < end and 0x30 <= p[i] <= 0x39:
        i += 1
        if i - start > 2:
            return None
    return i, int(p[start:i]) if i > start else None


def _parse_count(p: bytes, i: int, end: int, atom: _Atom) -> int | None:
    """``parseCount``: ``{n}``, ``{n,}`` or ``{n,m}`` at ``i``; None when malformed."""
    first = _parse_number(p, i + 1, end)
    if first is None or first[1] is None:
        return None
    i, low = first[0], first[1]
    high = low
    if i < end and p[i] == _COMMA:
        second = _parse_number(p, i + 1, end)
        if second is None:
            return None
        i = second[0]
        high = COUNT_MAX if second[1] is None else second[1]
    if i >= end or p[i] != _RBRACE:
        return None
    if low > COUNT_MAX or high > COUNT_MAX or high < low or high == 0:
        return None
    atom.min, atom.max = low, high
    return i + 1


def _parse_atom(p: bytes, i: int, end: int, atom: _Atom) -> int | None:
    """``parseAtom``: one item with its optional count; None when the syntax is broken."""
    if i >= end:
        return None
    if p[i] == _LBRACKET:
        i += 1
        if i < end and p[i] == _CARET:
            atom.neg = True
            i += 1
        start = i
        first = True
        while i < end and (p[i] != _RBRACKET or first):  # a ']' right after '[' is a member
            if p[i] == _BACKSLASH:
                i += 1
                if i >= end:
                    return None
            i += 1
            first = False
        if i >= end:
            return None  # unclosed set
        atom.cls = (start, i)
        i += 1
    elif p[i] == _BACKSLASH:
        if i + 1 >= end:  # nothing to escape: literal
            atom.lit = _BACKSLASH
            i += 1
        elif p[i + 1] == _SMALL_S:
            atom.ws = True
            i += 2
        else:
            atom.lit = p[i + 1]
            i += 2
    elif p[i] == _DOT and i + 1 < end and p[i + 1] == _LBRACE:
        atom.any = True
        i += 1
    elif p[i] == _LBRACE:
        return None  # a count with nothing to count
    else:
        atom.lit = p[i]
        i += 1
    if i < end and p[i] == _LBRACE:
        return _parse_count(p, i, end, atom)
    return i


def _is_space(c: int) -> bool:
    return c == 0x20 or 0x09 <= c <= 0x0D


def _class_has(p: bytes, atom: _Atom, c: int) -> bool:
    assert atom.cls is not None
    i, end = atom.cls
    found = False
    while i < end and not found:
        if p[i] == _BACKSLASH and i + 1 < end and p[i + 1] == _SMALL_S:
            i += 2  # \s member; it never starts a range
            found = _is_space(c)
            continue
        if p[i] == _BACKSLASH and i + 1 < end:
            low = p[i + 1]
            i += 2
        else:
            low = p[i]
            i += 1
        high = low
        if i + 1 < end and p[i] == _DASH:  # a range, unless the '-' ends the set
            i += 1
            if p[i] == _BACKSLASH and i + 1 < end:
                high = p[i + 1]
                i += 2
            else:
                high = p[i]
                i += 1
        found = low <= c <= high
    return found != atom.neg


def _atom_has(p: bytes, atom: _Atom, c: int) -> bool:
    if atom.any:
        return True
    if atom.ws:
        return _is_space(c)
    if atom.cls is not None:
        return _class_has(p, atom, c)
    return c == atom.lit


class _Matcher:
    """One ``matchPattern`` call: the step budget is shared by all its alternatives."""

    def __init__(self, pattern: bytes, data: bytes) -> None:
        self.p = pattern
        self.s = data
        self.steps = MATCH_STEPS

    def seq(self, p: int, end: int, i: int, anchor_end: bool) -> bool:
        self.steps -= 1
        if self.steps < 0:
            return False
        n = len(self.s)
        if p >= end:
            return not anchor_end or i == n
        atom = _Atom()
        following = _parse_atom(self.p, p, end, atom)
        if following is None:
            return False
        # Greedy: take as many as allowed, then give back one at a time.
        k = 0
        while k < atom.max and i + k < n:
            self.steps -= 1
            if self.steps < 0:
                return False
            if not _atom_has(self.p, atom, self.s[i + k]):
                break
            k += 1
        for count in range(k, atom.min - 1, -1):
            if self.seq(following, end, i + count, anchor_end):
                return True
            if self.steps < 0:
                return False
        return False

    def alternative(self, p: int, end: int, name: bool) -> bool:
        begin = p
        anchor_start = anchor_end = name
        last = self.p[end - 1] if end > p else None
        if name:
            if last == _STAR and not _escaped(self.p, begin, end - 1):
                end -= 1
                anchor_end = False
            elif last == _DOLLAR and not _escaped(self.p, begin, end - 1):
                end -= 1
            if p == end:
                return not anchor_end  # a lone '*' matches every sender
        else:
            if p < end and self.p[p] == _CARET:
                p += 1
                anchor_start = True
            if end > p and last == _DOLLAR and not _escaped(self.p, p, end - 1):
                end -= 1
                anchor_end = True
            if p == end:
                return False
        if anchor_start:
            return self.seq(p, end, 0, anchor_end)
        for i in range(len(self.s)):
            if self.seq(p, end, i, anchor_end):
                return True
            if self.steps < 0:
                return False
        return False

    def run(self, name: bool) -> bool:
        p = 0
        while True:
            end = _alt_end(self.p, p)
            if self.alternative(p, end, name):
                return True
            if self.steps < 0 or end >= len(self.p):
                return False
            p = end + 1


def _escaped(p: bytes, begin: int, at: int) -> bool:
    """An odd number of backslashes right before ``at``."""
    count = 0
    while at > begin and p[at - 1] == _BACKSLASH:
        at -= 1
        count += 1
    return count % 2 == 1


def _alt_end(p: bytes, i: int) -> int:
    """``altEnd``: the next ``|`` outside a set and not escaped, or the end."""
    in_class = False
    class_start = -1
    while i < len(p):
        if p[i] == _BACKSLASH and i + 1 < len(p):
            i += 2
            continue
        if in_class:
            if p[i] == _RBRACKET and i != class_start:
                in_class = False
        elif p[i] == _LBRACKET:
            in_class = True
            class_start = i + 2 if p[i + 1 : i + 2] == b"^" else i + 1
        elif p[i] == _PIPE:
            break
        i += 1
    return i


def valid_pattern(pattern: str) -> bool:
    """``validPattern``: every alternative is non-empty and well-formed."""
    p = pattern.encode("utf-8")
    if not p:
        return False
    if not is_extended(p):
        return True
    i = 0
    while True:
        end = _alt_end(p, i)
        if end == i:
            return False  # empty alternative
        q = i + 1 if p[i] == _CARET else i
        stop = end
        if stop > q and p[stop - 1] in (_DOLLAR, _STAR) and not _escaped(p, q, stop - 1):
            stop -= 1
        while q < stop:
            following = _parse_atom(p, q, stop, _Atom())
            if following is None:
                return False
            q = following
        if end >= len(p):
            return True
        i = end + 1


def match_name(pattern: str, sender: bytes) -> bool:
    """``matchName``: exact, or prefix with a trailing ``*``, plus the extended syntax."""
    p = pattern.encode("utf-8")
    if not p:
        return False
    if is_extended(p):
        return _Matcher(p, sender).run(name=True)
    if p.endswith(b"*"):
        return sender.startswith(p[:-1])
    return sender == p


def match_text(pattern: str, text: bytes) -> bool:
    """``matchText``: substring, or prefix with a leading ``^``, plus the extended syntax."""
    p = pattern.encode("utf-8")
    if not p:
        return False
    if is_extended(p):
        return _Matcher(p, text).run(name=False)
    if p.startswith(b"^"):
        return len(p) > 1 and text.startswith(p[1:])
    return p in text
