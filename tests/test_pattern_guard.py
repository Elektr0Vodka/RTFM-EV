"""Patterns that could take very long are refused when they are saved."""

import json
import re
import time
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.name_filter import clean_patterns
from app.pattern_guard import NESTED, OVERLAP, TOO_MANY, slow_pattern_reason
from app.services.host_repeater_settings import STORED_DOCUMENT, PolicyConfig
from app.spam.settings import SpamTunables, clamp_overrides

SLOW = [
    (r"(a+)+$", NESTED),
    (r"(a*)*b", NESTED),
    (r"^(\d+\s?)*$", NESTED),
    (r"(?:x(y+))*z", NESTED),
    (r"(a?){30}a{30}", NESTED),
    (r"(?=(a+)+$)x", NESTED),
    (r"(a|aa)+$", OVERLAP),
    (r"(\w|_x)+$", OVERLAP),
    (r".*.*.*.*x", TOO_MANY),
    (r"a*a*a*a*b", TOO_MANY),
    (r"a?" * 30 + "a" * 30, TOO_MANY),
    (r".*.*(a+)\1$x", TOO_MANY),
    # A lookaround runs again for every way the part before it splits the text.
    (r"a*a*a*(?=.*x)b", TOO_MANY),
    (r"a*a*(?=.*.*x)b", TOO_MANY),
    (r"a*a*(?=a*a*(?=a*a*x))b", TOO_MANY),
    (r"a*(?:a*(?=.*.*x))b", TOO_MANY),
    (r"a*(?:b?a*(?=.*.*x)){2}b", TOO_MANY),
    (r"(a)?(?(1)a*(?=.*.*.*x)|b)c", TOO_MANY),
    # Options that can match the same text, outside a repeat.
    (r"(a|a)" * 24 + "x", TOO_MANY),
    (r"(?:a|a){3}" * 8 + "x", TOO_MANY),
    # A fixed count runs again for every split too, and may consume nothing.
    (r".*.*.*(?:aa|b){60}x", TOO_MANY),
    (r"(?:(?:(?:(?:\b){99}){99}){99}){99}x", TOO_MANY),
]

FINE = [
    r"Adriaan\d+",
    r"(?=.*\d)(?=.*[a-z])[a-z0-9]{8}",
    r"^.*bot.*$",
    r"[A-Z][a-z]+-\d{2,4}",
    r"(?:\d{1,3}\.){3}\d{1,3}",
    r"(ab)+c?",
    r"(foo|bar)+",
    r"node[-_ ]?\d*",
    r"(bot|node|relay)\s*\d+$",
    r".*free.*(money|crypto).*",
    r".*.*(\w)\1\1",
    r"(.)\1{5,}",
    r"^(?!.*foo).*bar",
    r"^(?!.*foo)(?!.*bar).*x",
    r"(?=.*a)(?=.*b).*c.*",
    r"\bfree\b(?!.*meetup)",
    r".*free(?=.*money)",
    r"(?:\d(?=x)){3}.*",
    r".*(bot|node|robot).*(on|off).*",
    r"(?:[0-9a-f]{2}:){5}[0-9a-f]{2}",
    r".*key.*(?:[0-9a-f]{2}:){5}[0-9a-f]{2}",
    r".*(?:ab)*x",
    r"[0-9a-f]{64}",
]


@pytest.mark.parametrize(("pattern", "reason"), SLOW)
def test_slow_patterns_are_named(pattern, reason):
    re.compile(pattern)
    assert slow_pattern_reason(pattern) == reason


@pytest.mark.parametrize("pattern", FINE)
def test_ordinary_patterns_pass(pattern):
    assert slow_pattern_reason(pattern) is None


@pytest.mark.parametrize("pattern", FINE)
def test_what_passes_is_quick_on_a_long_line(pattern):
    compiled = re.compile(pattern, re.IGNORECASE)
    start = time.perf_counter()
    for text in ("a" * 200, "1" * 200, "ab" * 100, "bot " * 50):
        compiled.search(text + "!")
    assert time.perf_counter() - start < 2.0


def test_the_shipped_filter_templates_pass():
    templates = Path(__file__).parent.parent / "frontend" / "src" / "filterTemplates"
    found: list[str] = []

    def collect(value):
        if isinstance(value, dict):
            for key, child in value.items():
                if key in ("pattern", "random_name_patterns", "name_filter_patterns"):
                    found.extend(child if isinstance(child, list) else [child])
                else:
                    collect(child)
        elif isinstance(value, list):
            for child in value:
                collect(child)

    for path in templates.glob("*.json"):
        collect(json.loads(path.read_text(encoding="utf-8")))

    for pattern in found:
        try:
            re.compile(pattern)
        except re.error:
            continue  # a host repeater wildcard, not a regular expression
        assert slow_pattern_reason(pattern) is None, pattern


def test_the_hidden_names_setting_refuses_one():
    with pytest.raises(ValueError, match="repeat inside a repeat"):
        clean_patterns(["(a+)+$"])
    assert clean_patterns(["Bot\\d+"]) == ["Bot\\d+"]


def test_spam_guard_refuses_one_on_save():
    with pytest.raises(ValidationError, match="repeat inside a repeat"):
        SpamTunables(random_name_patterns=["(a+)+$"])


def test_spam_guard_leaves_a_stored_one_out_instead_of_failing():
    stored = {"random_name_patterns": ["(a+)+$", "Bot\\d+"], "window_seconds": 600}

    loaded = clamp_overrides(stored)

    assert loaded == {"random_name_patterns": ["Bot\\d+"], "window_seconds": 600}
    assert clamp_overrides(loaded) is loaded
    assert stored["random_name_patterns"] == ["(a+)+$", "Bot\\d+"]


def _policy(pattern: str) -> dict:
    return {
        "rules": [
            {
                "id": "r1",
                "if": {"field": "channel_sender", "op": "matches", "value": pattern},
                "then": {"action": "drop"},
            }
        ]
    }


def test_the_host_repeater_policy_refuses_one_on_save():
    with pytest.raises(ValidationError, match="repeat inside a repeat"):
        PolicyConfig.model_validate(_policy("(a+)+$"))


def test_the_host_repeater_policy_keeps_loading_a_stored_one():
    policy = PolicyConfig.model_validate(_policy("(a+)+$"), context=STORED_DOCUMENT)

    assert len(policy.rules) == 1
