"""Plain text of a chat message that carries chat markup (MeshCore Open markup).

The frontend renders the markup (``frontend/src/utils/chatMarkup.ts``); places
that can only show plain text, such as web push notifications, use
``plain_chat_text`` to drop the markers. Same rules as the frontend parser:

- ``**bold**``, ``__italic__``, ``_underline_``, ``~~strike~~``, triple-backtick
  mono and colour tags ``[r]..[/r]`` (keys ``lb bk gr r g b y o p w``).
- A span opens only when its closer exists later; a closer must match the
  innermost open span; an unclosed span is put back as literal text.
- ``**``, ``__``, ``_`` and ``~~`` need text right inside the markers.
- ``_`` and ``__`` never open or close inside a word, a dotted name or before
  ``(`` (``snake_case``, ``obj.__init__()``, ``__init__.py`` stay as typed).
- Nothing is parsed inside mono; URLs and ``@[mentions]`` are never split.
- A quote reply ``@[Name] >fragment\\n<reply>`` (or the older
  ``@[Name]\\n>fragment..\\n<reply>``) is reduced to its reply text.
"""

import re

_URL = re.compile(
    r"https?://(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b"
    r"([-a-zA-Z0-9()@:%_+.~#?&//=]*)"
)
_MENTION = re.compile(r"@\[[^\]]+\]")
_QUOTE_REPLY = re.compile(r"^@\[([^\]\n]+)\][ \n]?>([^\n]*)\n([\s\S]*)$")
_COLOUR_OPEN = re.compile(r"\[(lb|bk|gr|r|g|b|y|o|p|w)\]")
_COLOUR_CLOSE = re.compile(r"\[/(lb|bk|gr|r|g|b|y|o|p|w)\]")
_DELIMITERS = ("**", "~~", "__", "_")
_MONO = "```"


def _is_word(ch: str | None) -> bool:
    return ch is not None and (ch.isalnum() or ch == "_")


def _is_space(ch: str | None) -> bool:
    return ch is None or ch.isspace()


def _protected_ranges(text: str) -> list[tuple[int, int]]:
    """URL and mention ranges, found line by line like the chat renders them."""
    ranges: list[tuple[int, int]] = []
    offset = 0
    for line in text.split("\n"):
        found = [(m.start(), m.end()) for m in _MENTION.finditer(line)]
        found += [(m.start(), m.end()) for m in _URL.finditer(line)]
        found.sort()
        cursor = 0
        for start, end in found:
            if start < cursor:
                continue
            ranges.append((offset + start, offset + end))
            cursor = end
        offset += len(line) + 1
    return ranges


def strip_chat_markup(text: str) -> str:
    """The text with chat markup markers removed (URLs and mentions untouched)."""
    n = len(text)
    masked = [False] * n
    range_end: dict[int, int] = {}
    for start, end in _protected_ranges(text):
        range_end[start] = end
        for p in range(start, end):
            masked[p] = True

    def char(pos: int) -> str | None:
        return text[pos] if 0 <= pos < n else None

    def free(pos: int, length: int) -> bool:
        return all(0 <= p < n and not masked[p] for p in range(pos, pos + length))

    def can_open(pos: int, marker: str) -> bool:
        prev, nxt = char(pos - 1), char(pos + len(marker))
        if _is_space(nxt) or nxt == marker[0] or prev == marker[0]:
            return False
        return not (
            marker[0] == "_" and (_is_word(prev) or (prev == "." and _is_word(char(pos - 2))))
        )

    def can_close(pos: int, marker: str) -> bool:
        prev, nxt = char(pos - 1), char(pos + len(marker))
        if _is_space(prev) or prev == marker[0] or nxt == marker[0]:
            return False
        if marker[0] == "_":
            if _is_word(nxt) or nxt == "(":
                return False
            if nxt == "." and _is_word(char(pos + len(marker) + 1)):
                return False
        return True

    def later(start: int, token: str, check_close: bool) -> bool:
        p = text.find(token, start)
        while p != -1:
            if free(p, len(token)) and (not check_close or can_close(p, token)):
                return True
            p = text.find(token, p + 1)
        return False

    # Each frame: [opener, closer, parts]
    root: list[str] = []
    stack: list[tuple[str, str, list[str]]] = []

    def out() -> list[str]:
        return stack[-1][2] if stack else root

    i = 0
    while i < n:
        if i in range_end:
            out().append(text[i : range_end[i]])
            i = range_end[i]
            continue

        if text.startswith(_MONO, i) and free(i, 3):
            p = text.find(_MONO, i + 3)
            while p != -1 and not (p > i + 3 and free(p, 3)):
                p = text.find(_MONO, p + 1)
            if p != -1:
                value = re.sub(r"\r?\n$", "", re.sub(r"^\r?\n", "", text[i + 3 : p]))
                out().append(value)
                i = p + 3
                continue

        top = stack[-1] if stack else None
        handled = False
        for marker in _DELIMITERS:
            if not text.startswith(marker, i) or not free(i, len(marker)):
                continue
            if top is not None and top[1] == marker and can_close(i, marker):
                _, _, parts = stack.pop()
                out().extend(parts)
                i += len(marker)
                handled = True
                break
            if can_open(i, marker) and later(i + len(marker) + 1, marker, True):
                stack.append((marker, marker, []))
                i += len(marker)
                handled = True
                break
        if handled:
            continue

        if text[i] == "[":
            close_tag = _COLOUR_CLOSE.match(text, i)
            if (
                close_tag
                and top is not None
                and top[1] == close_tag.group(0)
                and free(i, len(close_tag.group(0)))
            ):
                _, _, parts = stack.pop()
                out().extend(parts)
                i = close_tag.end()
                continue
            open_tag = _COLOUR_OPEN.match(text, i)
            if open_tag and free(i, len(open_tag.group(0))):
                closer = f"[/{open_tag.group(1)}]"
                if later(open_tag.end(), closer, False):
                    stack.append((open_tag.group(0), closer, []))
                    i = open_tag.end()
                    continue

        out().append(text[i])
        i += 1

    while stack:
        opener, _, parts = stack.pop()
        out().append(opener)
        out().extend(parts)
    return "".join(root)


def plain_chat_text(text: str) -> str:
    """Message body as plain text: quote reply reduced to its reply, markers removed."""
    quote = _QUOTE_REPLY.match(text)
    if quote and quote.group(2).strip() and quote.group(3).strip():
        text = quote.group(3)
    return strip_chat_markup(text)
