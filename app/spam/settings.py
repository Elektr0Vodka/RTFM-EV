"""Spam Guard settings (pure, no I/O).

``SpamTunables`` holds every detection tunable with its bounds; the defaults
are the ``balanced`` preset. ``SpamConfig`` is the stored document: mode,
sensitivity, the user's overrides on top of the preset, the protected channels
and the exception lists. ``effective()`` layers them: defaults, then preset,
then overrides.

Names, defaults and bounds follow openhop-spamguard so its documentation and
tuning advice carry over.
"""

from __future__ import annotations

import logging
import re
from hashlib import sha256
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.channel_constants import PUBLIC_CHANNEL_KEY
from app.pattern_guard import slow_pattern_reason

logger = logging.getLogger(__name__)

Sensitivity = Literal["relaxed", "balanced", "strict"]
Mode = Literal["monitor", "protect"]
# ``starts_at`` (first hop equals the repeater) only exists on the host
# repeater; OpenHop has no field for it.
HopMatch = Literal["contains_known", "exact_paths", "contains", "starts_at"]
HoldLinks = Literal["campaign", "always", "off"]
# Whose repeats duplicate suppression holds back: copies under other names (the
# first sender may re-send), the same name repeating itself, everyone, or
# everyone except known people and trusted names.
DedupeScope = Literal["others", "same", "everyone", "except_known"]

# "Stays until removed".
PERMANENT_SECONDS = 10 * 365 * 86400
MAX_NAME_PATTERNS = 16
MAX_NAME_PATTERN_LENGTH = 128
MAX_EXCEPTIONS = 500
# Duplicate suppression: the shortest message it looks at, and the shortest
# piece of a message one of its rules matches.
MIN_DUPLICATE_CHARS = 5
# Ceiling on the rules Spam Guard writes at once. Many more can overload an
# OpenHop node: a tester saw its database lock up after a wave of identical
# spam on several channels. Settings stored before this cap was lowered are
# brought down to it by ``clamp_overrides``.
MAX_RULES = 500
# Spam texts are remembered at most a week (spam, not opinions). It was 60 days.
MAX_SPAM_TEXT_HOURS = 7 * 24

PRESETS: dict[str, dict[str, int]] = {
    "relaxed": {
        "rotate_first_hops": 4,
        "hop_random_senders": 5,
        "hop_new_senders": 10,
        "hop_campaign_senders": 5,
        "hop_random_senders_long": 8,
        "text_distinct_senders": 4,
        "similarity": 80,
        "dedupe_seconds": 600,
        "dedupe_min_chars": 40,
        "name_score_threshold": 4,
    },
    "balanced": {
        "rotate_first_hops": 3,
        "hop_random_senders": 3,
        "hop_new_senders": 6,
        "hop_campaign_senders": 3,
        "hop_random_senders_long": 5,
        "text_distinct_senders": 3,
        "similarity": 65,
        "dedupe_seconds": 900,
        "dedupe_min_chars": 30,
        "name_score_threshold": 3,
    },
    "strict": {
        "rotate_first_hops": 2,
        "hop_random_senders": 2,
        "hop_new_senders": 4,
        "hop_campaign_senders": 2,
        "hop_random_senders_long": 3,
        "text_distinct_senders": 2,
        "similarity": 55,
        "dedupe_seconds": 1800,
        "dedupe_min_chars": 24,
        "name_score_threshold": 2,
    },
}

_HOP = re.compile(r"(?:[0-9A-F]{2}){1,3}")
_CHANNEL_KEY = re.compile(r"[0-9A-F]{32}|[0-9A-F]{64}")


def normalise_hop(value: str) -> str:
    """Upper-case hop hash of 1 to 3 bytes; raises ValueError otherwise."""
    hop = value.strip().upper()
    if hop.startswith("0X"):
        hop = hop[2:]
    if not _HOP.fullmatch(hop):
        raise ValueError("a repeater hash is 2, 4 or 6 hex characters, e.g. 27")
    return hop


class SpamTunables(BaseModel):
    """Every detection tunable. Defaults are the ``balanced`` preset."""

    model_config = ConfigDict(extra="forbid")

    # Blocking by source repeater
    enable_hop_rules: bool = True
    hop_match_mode: HopMatch = "contains_known"
    # A repeater block only stops forwards. On: what it catches is also flagged
    # as spam in chat, except from trusted names and with an allowed text.
    mark_hop_catches: bool = False
    hop_random_senders: int = Field(default=3, ge=1, le=100)
    hop_new_senders: int = Field(default=6, ge=2, le=200)
    hop_campaign_senders: int = Field(default=3, ge=2, le=100)
    hop_random_senders_long: int = Field(default=5, ge=2, le=500)
    enable_rotation_guard: bool = True
    # A short automatic lockdown when made-up names flood in through many
    # repeaters at once (``detector.AUTO_LOCKDOWN_*``).
    auto_lockdown: bool = True
    rotate_first_hops: int = Field(default=3, ge=2, le=50)
    route_memory_days: int = Field(default=7, ge=1, le=60)
    max_paths_per_hop: int = Field(default=50, ge=1, le=500)
    max_origins_per_route: int = Field(default=60, ge=1, le=500)
    # Blocking by message text
    enable_text_rules: bool = True
    text_distinct_senders: int = Field(default=3, ge=2, le=50)
    similarity: int = Field(default=65, ge=30, le=100)
    min_rule_chars: int = Field(default=14, ge=8, le=80)
    # Duplicate suppression
    dedupe_enabled: bool = True
    dedupe_scope: DedupeScope = "others"
    dedupe_seconds: int = Field(default=900, ge=30, le=86400)
    dedupe_min_chars: int = Field(default=30, ge=MIN_DUPLICATE_CHARS, le=150)
    text_rule_chars: int = Field(default=40, ge=MIN_DUPLICATE_CHARS, le=150)
    # Repeat guard: one name sending the same message over and over. After
    # ``repeat_max`` copies within the window, further copies from that name
    # are held back; anyone else may still quote it.
    repeat_guard: bool = True
    repeat_max: int = Field(default=3, ge=2, le=20)
    repeat_window_seconds: int = Field(default=600, ge=60, le=7200)
    repeat_block_seconds: int = Field(default=3600, ge=300, le=86400)
    # Known people
    # Off: Spam Guard stops adding and counting Known people; listed names stay.
    learn_known: bool = True
    known_min_msgs: int = Field(default=3, ge=1, le=20)
    known_days: int = Field(default=30, ge=1, le=365)
    hold_links: HoldLinks = "campaign"
    # Sender names
    name_score_threshold: int = Field(default=3, ge=1, le=6)
    random_name_patterns: list[str] = Field(
        default_factory=lambda: [r"(?=.*\d)(?=.*[a-z])[a-z0-9]{8}"],
        max_length=MAX_NAME_PATTERNS,
    )
    # A malformed message (``app/malformed.py``: random characters, or a clock
    # that was never set) counts as a made-up sender and is flagged as spam.
    malformed_signal: bool = False
    # Unreadable random text (``app/spam/text.py`` ``is_unreadable``) from a name
    # Spam Guard does not know counts as a made-up sender.
    detect_unreadable: bool = True
    # Timing
    window_seconds: int = Field(default=600, ge=60, le=86400)
    long_window_seconds: int = Field(default=7200, ge=600, le=86400)
    # ``PERMANENT_SECONDS`` in either: automatic blocks stay until removed.
    block_ttl_seconds: int = Field(default=6 * 3600, ge=300, le=PERMANENT_SECONDS)
    hop_block_ttl_seconds: int = Field(default=2 * 3600, ge=600, le=PERMANENT_SECONDS)
    # In hours, so half a day can be set; it was ``spam_text_days``
    # (``upgrade_overrides`` converts a stored value).
    spam_text_hours: int = Field(default=MAX_SPAM_TEXT_HOURS, ge=0, le=MAX_SPAM_TEXT_HOURS)
    max_total_rules: int = Field(default=300, ge=20, le=MAX_RULES)
    # Switch from Monitor to Protect by itself once it has watched long enough
    # (``detector.auto_protect_status``). Off unless the user turns it on.
    auto_protect: bool = False
    # Evidence log
    evidence_log: bool = False
    evidence_days: int = Field(default=7, ge=1, le=30)

    @field_validator("random_name_patterns")
    @classmethod
    def _check_patterns(cls, value: list[str]) -> list[str]:
        for pattern in value:
            if not 1 <= len(pattern) <= MAX_NAME_PATTERN_LENGTH:
                raise ValueError(
                    f"a name pattern is 1 to {MAX_NAME_PATTERN_LENGTH} characters long"
                )
            try:
                re.compile(pattern)
            except re.error as exc:
                raise ValueError(f"invalid name pattern '{pattern}': {exc}") from exc
            if reason := slow_pattern_reason(pattern):
                raise ValueError(
                    f"name pattern '{pattern}' could take very long to check: {reason}"
                )
        return value


class ProtectedChannel(BaseModel):
    """A channel the detector reads: its key (hex) and display name."""

    model_config = ConfigDict(extra="forbid")

    key: str
    name: str = Field(default="", max_length=64)
    # The user agreed that this channel's key is copied into an OpenHop node's
    # policy file. OpenHop needs the key inside a rule to read sender and text.
    # Only asked for a private channel: Public and hashtag keys are no secret.
    share_key: bool = False
    # A bot list with Block forwards on gets a drop rule on this channel. Off
    # leaves listed bots alone here, so a channel can be protected without one
    # more rule per channel on the backend.
    drop_bots: bool = True
    # Spam detection reads this channel's messages. Off makes a bots-only
    # channel: no duplicate, flood or other automatic blocks and no spam flag
    # in chat, while ``drop_bots`` still gives it the bot list rule.
    detect: bool = True

    @field_validator("key")
    @classmethod
    def _check_key(cls, value: str) -> str:
        key = value.strip().upper()
        if not _CHANNEL_KEY.fullmatch(key):
            raise ValueError("a channel key is 32 or 64 hex characters")
        return key

    @property
    def key_is_public(self) -> bool:
        """The key is public knowledge: the Public channel, or derived from a #name."""
        if self.key == PUBLIC_CHANNEL_KEY:
            return True
        if not self.name.startswith("#"):
            return False
        return sha256(self.name.encode("utf-8")).digest()[:16].hex().upper() == self.key


class SpamConfig(BaseModel):
    """The stored Spam Guard document."""

    model_config = ConfigDict(extra="forbid")

    mode: Mode = "monitor"
    paused: bool = False
    sensitivity: Sensitivity = "balanced"
    # Tunables the user changed; everything else follows the sensitivity preset.
    overrides: dict[str, Any] = Field(default_factory=dict)
    channels: list[ProtectedChannel] = Field(default_factory=list)
    # Exceptions: repeaters never blocked automatically, trusted sender names,
    # and texts that never count as spam.
    allow_hops: list[str] = Field(default_factory=list, max_length=MAX_EXCEPTIONS)
    allow_senders: list[str] = Field(default_factory=list, max_length=MAX_EXCEPTIONS)
    allow_texts: list[str] = Field(default_factory=list, max_length=MAX_EXCEPTIONS)
    # Names that never count as known or trusted: never learnt, and not trusted
    # as a contact either. A name on both lists is not trusted.
    deny_senders: list[str] = Field(default_factory=list, max_length=MAX_EXCEPTIONS)
    # The names of the contacts the user has a relationship with (favourite,
    # pinned, direct messages both ways) count as trusted. Being heard by advert
    # is not enough. Names can be faked, so it can be switched off.
    trust_contacts: bool = True
    # The names on ``allow_senders`` count as trusted. Off keeps the list but
    # gives those names no exemption, against spam that echoes a trusted name.
    trust_allow_senders: bool = True

    @model_validator(mode="before")
    @classmethod
    def _upgrade(cls, data: Any) -> Any:
        if isinstance(data, dict) and isinstance(data.get("overrides"), dict):
            upgraded = upgrade_overrides(data["overrides"])
            if upgraded is not data["overrides"]:
                return {**data, "overrides": upgraded}
        return data

    @field_validator("allow_hops")
    @classmethod
    def _check_hops(cls, value: list[str]) -> list[str]:
        return [normalise_hop(hop) for hop in value]

    @field_validator("allow_texts")
    @classmethod
    def _check_texts(cls, value: list[str]) -> list[str]:
        texts = [text.strip() for text in value]
        if any(len(text) < 3 for text in texts):
            raise ValueError("an allowed text is at least 3 characters")
        return texts

    @model_validator(mode="after")
    def _check_overrides(self) -> SpamConfig:
        unknown = sorted(set(self.overrides) - set(SpamTunables.model_fields))
        if unknown:
            raise ValueError(f"unknown setting(s): {', '.join(unknown)}")
        effective(self)
        return self

    def private_unshared_channels(self) -> list[ProtectedChannel]:
        """Private channels whose key the user has not agreed to copy to an OpenHop node."""
        return [c for c in self.channels if not (c.key_is_public or c.share_key)]

    def shareable_channels(self) -> set[str]:
        """Keys of the channels that may appear in rules written to an OpenHop node."""
        return {c.key for c in self.channels if c.key_is_public or c.share_key}

    def detected_channels(self) -> set[str]:
        """Keys of the channels whose messages spam detection reads."""
        return {c.key for c in self.channels if c.detect}


def effective(config: SpamConfig) -> SpamTunables:
    """The tunables in force: defaults, then the preset, then the overrides."""
    return SpamTunables(**{**PRESETS[config.sensitivity], **config.overrides})


def upgrade_overrides(overrides: Any) -> Any:
    """Overrides stored under an older name, as they are read now:
    ``spam_text_days`` became ``spam_text_hours``. Anything else as given."""
    if not isinstance(overrides, dict) or "spam_text_days" not in overrides:
        return overrides
    out = dict(overrides)
    days = out.pop("spam_text_days")
    if "spam_text_hours" not in out:
        whole = isinstance(days, int) and not isinstance(days, bool)
        out["spam_text_hours"] = days * 24 if whole else days
    return out


def _quick_to_check(pattern: Any) -> bool:
    """False only for a pattern that compiles and could take very long."""
    if not isinstance(pattern, str):
        return True
    try:
        re.compile(pattern)
    except re.error:
        return True
    return slow_pattern_reason(pattern) is None


def clamp_overrides(overrides: Any) -> Any:
    """Stored overrides with values beyond a bound that has since been lowered
    brought down to it, and name patterns that are no longer accepted left out,
    so older settings still load. Anything else as given."""
    if not isinstance(overrides, dict):
        return overrides
    given = overrides
    overrides = upgrade_overrides(overrides)
    lowered = {"max_total_rules": MAX_RULES, "spam_text_hours": MAX_SPAM_TEXT_HOURS}
    out = dict(overrides)
    for key, bound in lowered.items():
        value = out.get(key)
        if isinstance(value, int) and not isinstance(value, bool) and value > bound:
            out[key] = bound
    patterns = out.get("random_name_patterns")
    if isinstance(patterns, list):
        kept = [p for p in patterns if _quick_to_check(p)]
        if len(kept) != len(patterns):
            logger.warning(
                "Left out %d stored Spam Guard name pattern(s) that could take very long to check",
                len(patterns) - len(kept),
            )
            out["random_name_patterns"] = kept
    return out if out != given else given
