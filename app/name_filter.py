"""Sender name patterns of the chat 'Hide by name pattern' filter.

Some senders change their name for every message (``Adriaan257``, ``Adriaan502``),
so a list of exact names cannot catch them. The operator lists regular
expressions instead (``app_settings.name_filter_patterns``). A pattern has to
match the whole name and ignores case. The result is stored on the message
(``messages.name_filtered``, migration _167) like the malformed flag; the chat
filter (``app_settings.hide_name_filtered``) hides flagged messages and keeps
them out of unread counts, mentions and Web Push.
"""

import logging
import re
from collections.abc import Iterable, Sequence
from functools import lru_cache

from app.mesh_names import name_key, pattern_key, shown_name
from app.pattern_guard import slow_pattern_reason
from app.reaction_payloads import channel_sender

logger = logging.getLogger(__name__)

MAX_PATTERNS = 16
MAX_PATTERN_LENGTH = 128


def clean_patterns(patterns: Iterable[str]) -> list[str]:
    """Trimmed patterns without blanks or repeats; ValueError names a bad one."""
    cleaned: list[str] = []
    for raw in patterns:
        pattern = raw.strip()
        if not pattern or pattern in cleaned:
            continue
        if len(pattern) > MAX_PATTERN_LENGTH:
            raise ValueError(f"A name pattern is at most {MAX_PATTERN_LENGTH} characters long")
        try:
            re.compile(pattern)
        except re.error as exc:
            raise ValueError(f"Invalid name pattern '{pattern}': {exc}") from exc
        if reason := slow_pattern_reason(pattern):
            raise ValueError(f"Name pattern '{pattern}' could take very long to check: {reason}")
        cleaned.append(pattern)
    if len(cleaned) > MAX_PATTERNS:
        raise ValueError(f"At most {MAX_PATTERNS} name patterns")
    return cleaned


@lru_cache(maxsize=8)
def _compiled(patterns: tuple[str, ...]) -> tuple[re.Pattern[str], ...]:
    compiled: list[re.Pattern[str]] = []
    for pattern in patterns:
        try:
            compiled.append(re.compile(pattern, re.IGNORECASE))
        except re.error:
            # Saved patterns are checked, so this is a hand-edited database.
            logger.warning("Skipping invalid name pattern %r", pattern)
    return tuple(compiled)


@lru_cache(maxsize=8)
def _as_names(patterns: tuple[str, ...]) -> tuple[re.Pattern[str], ...]:
    """The patterns that have a form written like a name, compiled in that form."""
    return _compiled(tuple(key for key in map(pattern_key, patterns) if key is not None))


def name_matches(name: str, patterns: Sequence[str]) -> bool:
    """Whether a pattern matches the whole name, ignoring case.

    The name as it was sent, as it reads (``name_key``) and as it is shown
    (``shown_name``, with emoji whole) are all tried, and the name as it
    reads also against the pattern written the same way, where that cannot
    change what the pattern means (``pattern_key``): a pattern written for
    what is seen also catches a name with characters that are not, a pattern
    with an emoji in it fits, and a pattern saved earlier keeps matching.
    """
    forms = {name, name_key(name), shown_name(name)} - {""}
    if any(pattern.fullmatch(form) for pattern in _compiled(tuple(patterns)) for form in forms):
        return True
    # The pattern written like a name is written: an emoji with or without
    # its selector, an accent apart or not, another kind of space.
    key = name_key(name)
    return bool(key) and any(pattern.fullmatch(key) for pattern in _as_names(tuple(patterns)))


def shown_sender(sender_name: str | None, text: str) -> str | None:
    """The name chat shows for a channel row.

    A row can be stored without a sender (the decoder rejects a name with
    brackets) while chat still shows the "Sender: " prefix of its text.
    """
    return sender_name or channel_sender(text)
