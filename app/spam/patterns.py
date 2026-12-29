"""Patterns on the message text: spam that has no fixed text to block (issue #709).

A pattern is a regular expression searched anywhere in a channel message,
ignoring case. It runs on every received message, in the detector and again on
the forwarding backend, so what is saved has to be quick: ``pattern_guard`` with
a lower limit than for names, which are much shorter than messages.
"""

from __future__ import annotations

import re
from functools import lru_cache

from app.pattern_guard import slow_pattern_reason

# Put in front of every pattern, here and in the rules, so that the detector and
# both engines read the same expression. The host policy takes 128 characters.
IGNORE_CASE = "(?i)"
MAX_PATTERN_LENGTH = 120
# Three open-ended repeats cost about 0.3 s on a 160 character text on a fast
# PC, two about 7 ms. The slowest odd pattern found that still passes: 0.13 s.
MAX_OPEN_REPEATS = 2


def rule_pattern(pattern: str) -> str:
    """The expression a forwarding rule carries for this pattern."""
    return f"{IGNORE_CASE}{pattern}"


def clean_text_pattern(raw: object) -> str:
    """The pattern without surrounding spaces; ValueError says why it is refused."""
    pattern = raw.strip() if isinstance(raw, str) else ""
    if not pattern:
        raise ValueError("Enter a pattern")
    if len(pattern) > MAX_PATTERN_LENGTH:
        raise ValueError(f"A pattern is at most {MAX_PATTERN_LENGTH} characters long")
    full = rule_pattern(pattern)
    try:
        re.compile(pattern)  # as typed first, so an error names the right position
        compiled = re.compile(full)
    except (re.error, OverflowError, RecursionError) as exc:
        raise ValueError(f"Invalid pattern: {exc}") from exc
    if reason := slow_pattern_reason(full, open_repeats=MAX_OPEN_REPEATS):
        raise ValueError(f"This pattern could take very long to check: {reason}")
    if compiled.search("") is not None:
        raise ValueError("This pattern also matches an empty text, so it would match every message")
    return pattern


@lru_cache(maxsize=256)
def _compiled(pattern: str) -> re.Pattern[str]:
    return re.compile(rule_pattern(pattern))


def pattern_matches(pattern: str, text: str) -> bool:
    """Whether a pattern that ``clean_text_pattern`` accepted is found in ``text``."""
    return _compiled(pattern).search(text) is not None
