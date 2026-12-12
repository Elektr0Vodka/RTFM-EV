r"""The DMC filter pattern matcher against the firmware's own expectations.

The cases are those of DMC ``test/test_filter_rules/test_filter_rules.cpp`` (dmc-dev
0ecf6d4c), suites FilterRulesMatch and FilterPatterns.
"""

import pytest

from app.services.host_repeater_patterns import (
    MATCH_STEPS,
    _Matcher,
    is_extended,
    match_name,
    match_text,
    valid_pattern,
)


@pytest.mark.parametrize(
    ("pattern", "sender", "expected"),
    [
        # FilterRulesMatch.NameIsExactUnlessThePatternEndsWithAStar
        ("SpamBot", "SpamBot", True),
        ("SpamBot", "SpamBot2", False),
        ("SpamBot", "spambot", False),
        ("Spam*", "SpamBot2", True),
        ("Spam*", "MySpam", False),
        ("*", "Anyone", True),
        ("", "Anyone", False),
        # PlainPatternsKeepTheirMeaning
        ("Bot?", "Bot?", True),
        ("Bot?", "Bot1", False),
        # CharacterClasses
        ("Bot[0-9]", "Bot7", True),
        ("Bot[0-9]", "BotX", False),
        ("Bot[0-9]", "Bot77", False),
        ("[A-Z]bot", "Qbot", True),
        ("Bot[^0-9]", "BotX", True),
        ("Bot[^0-9]", "Bot3", False),
        ("x[-_]y", "x-y", True),
        ("x[a-]y", "x-y", True),
        ("x[]]y", "x]y", True),
        # Counts
        ("Bot[0-9]{3}", "Bot123", True),
        ("Bot[0-9]{3}", "Bot12", False),
        ("Bot[0-9]{3}", "Bot1234", False),
        ("Bot[0-9]{1,3}", "Bot1", True),
        ("Bot[0-9]{1,3}", "Bot123", True),
        ("Bot[0-9]{1,3}", "Bot", False),
        ("Bot[0-9]{2,}", "Bot123456", True),
        ("ab{2}c", "abbc", True),
        ("Bot[0-9]{0,3}x*", "Bot12xyz", True),
        # Alternation
        ("Spam*|Bot[0-9]", "SpamKing", True),
        ("Spam*|Bot[0-9]", "Bot4", True),
        ("Spam*|Bot[0-9]", "Alice", False),
        # Escapes
        ("Bob\\*", "Bob*", True),
        ("Bob\\*", "Bobby", False),
        # SpaceEscape and WhitespaceEscape
        ("Spam\\s", "Spam ", True),
        ("Spam\\s", "Spam", False),
        (".{0,64}\\s", "Spammer ", True),
        (".{0,64}\\s", "Tab\t", True),
        (".{0,64}\\s", "Newline\n", True),
        (".{0,64}\\s", "Return\r", True),
        (".{0,64}\\s", "Spammer", False),
        (".{0,64}\\s", "s", False),
        (".{0,64}\\s", "René", False),
        ("\\s*", " Leading", True),
        ("\\s*", "Leading", False),
        ("Mr\\sX", "Mr X", True),
        ("x[^\\s]y", "xzy", True),
        ("x[^\\s]y", "x y", False),
        # ABrokenPatternNeverMatches
        ("Bot[0-9", "Bot[0-9", False),
    ],
)
def test_sender_pattern(pattern, sender, expected):
    assert match_name(pattern, sender.encode()) is expected


@pytest.mark.parametrize(
    ("pattern", "body", "expected"),
    [
        # FilterRulesMatch.TextIsSubstringUnlessAnchoredWithACaret
        ("BEACON", "hello BEACON 123", True),
        ("beacon", "hello BEACON 123", False),
        ("^BEACON", "BEACON 123", True),
        ("^BEACON", "hello BEACON", False),
        ("BEACON", "BEACO", False),
        ("", "anything", False),
        # PlainPatternsKeepTheirMeaning
        ("www.spam.nl", "go to www.spam.nl", True),
        ("www.spam.nl", "go to wwwXspamXnl", False),
        ("a*b", "xa*by", True),
        ("[Bb]uy", "please buy", True),
        # Counts
        ("BEACON.{0,8}#", "BEACON 1234 #", True),
        ("BEACON.{0,3}#", "BEACON 1234 #", False),
        # EndAnchor
        ("!!!$", "buy now!!!", True),
        ("!!!$", "!!! buy now", False),
        ("^ping$", "ping", True),
        ("^ping$", "ping me", False),
        ("costs 5\\$", "costs 5$ only", True),
        ("5$ off", "get 5$ off", True),
        # Alternation
        ("buy|sell", "we sell stuff", True),
        ("buy|sell", "buy it", True),
        ("buy|sell", "rent it", False),
        ("^ping$|^test$", "test", True),
        ("^ping$|^test$", "a test", False),
        ("[|]", "a|b", True),
        ("a\\|b", "a|b", True),
        # Escapes
        ("\\[x\\]", "say [x]", True),
        ("a\\{2}", "a{2}", True),
        ("quoted\\", "say quoted\\ now", True),
        # SpaceEscape and WhitespaceEscape
        ("koop\\snu", "koop nu goedkoop", True),
        ("koop\\snu", "koop\tnu", True),
        ("koop\\snu", "koopsnu", False),
        ("koop\\snu", "koopnu", False),
        ("koop\\s{1,3}nu", "koop   nu", True),
        ("\\s{3}", "a   b", True),
        ("\\s{3}", "a  b", False),
        ("@\\[.{1,32}\\s\\]", "@[Spammer ] hi", True),
        ("@\\[.{1,32}\\s\\]", "@[Spammer] hi", False),
        ("\\s$", "trailing ", True),
        ("\\s$", "no trailing", False),
        ("a[\\s_]b", "a b", True),
        ("a[\\s_]b", "a_b", True),
        ("a[\\s_]b", "asb", False),
        ("a[^\\s]b", "a b", False),
        ("a[^\\s]b", "axb", True),
        ("a\\\\s", "a\\s", True),
        # ABrokenPatternNeverMatches
        ("a{2", "a{2", False),
    ],
)
def test_text_pattern(pattern, body, expected):
    assert match_text(pattern, body.encode()) is expected


@pytest.mark.parametrize("pattern", ["Spam*", "^BEACON", "www.spam.nl", "buy now!"])
def test_a_pattern_without_the_new_characters_takes_the_plain_path(pattern):
    assert not is_extended(pattern.encode())


@pytest.mark.parametrize(
    ("pattern", "valid"),
    [
        # FilterPatterns.Validation
        ("plain text", True),
        ("Bot[0-9]{1,3}*", True),
        ("^a|b$", True),
        ("x\\", True),
        ("koop\\snu\\s", True),
        (".{0,64}\\s", True),
        ("[\\s]", True),
        ("Bot[0-9", False),
        ("a{2", False),
        ("a{3,1}", False),
        ("a{0}", False),
        ("a{99}", False),
        ("{2}", False),
        ("a||b", False),
        ("", False),
    ],
)
def test_pattern_syntax(pattern, valid):
    assert valid_pattern(pattern) is valid


def test_step_budget_stops_runaway_backtracking():
    body = b"a" * 150
    pattern = "a{0,9}a{0,9}a{0,9}x"
    assert valid_pattern(pattern)
    assert not match_text(pattern, body)
    # The same budget still finds an honest match on the same input.
    assert match_text("a{3}x$", body + b"x")


def test_running_out_of_steps_is_no_match_even_when_one_exists():
    # The x is there, but the budget is gone long before the search reaches it.
    pattern, body = "a{0,9}a{0,9}a{0,9}x", b"a" * 150 + b"x"
    assert match_text("a{9}x", body)
    matcher = _Matcher(pattern.encode(), body)
    assert not matcher.run(name=False) and matcher.steps < 0
    # A later alternative that would match gets no fresh budget.
    assert not match_text(pattern + "|^a", body)
    assert MATCH_STEPS == 4096
