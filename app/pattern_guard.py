"""Refuse regular expressions that could take very long to evaluate.

The patterns a user writes (hidden sender names, Spam Guard name patterns, the
host repeater policy) run on text received from the mesh, on the receive path,
and ``re`` has no time limit. So a pattern is judged when it is saved:

- a repeat inside a repeat (``(a+)+``) is refused,
- so is a choice inside a repeat whose options can overlap (``(a|aa)+``),
- and so are more ways of splitting the text than three open-ended repeats in a
  row give (``.*.*.*.*``). Spam Guard's message text patterns allow two.

It reads the parse tree of ``re`` itself, so it judges what would really run.
"""

import importlib
from typing import Any

# The parser ``re`` uses (Python 3.11 and later); not part of the public API.
_parser: Any = importlib.import_module("re._parser")
_constants: Any = importlib.import_module("re._constants")

# Received names and message lines stay under this many characters.
_TEXT_LENGTH = 200
# A repeat allowed this often or more counts as a loop.
_LOOP = 4
# Open-ended repeats in a row that a pattern may have. What is counted is the ways
# of splitting a text that its variable repeats add up to.
_OPEN_REPEATS = 3

_REPEATS = (_constants.MAX_REPEAT, _constants.MIN_REPEAT, _constants.POSSESSIVE_REPEAT)

NESTED = "it has a repeat inside a repeat, such as (a+)+"
OVERLAP = "it has a choice inside a repeat whose options can overlap, such as (a|aa)+"


def _too_many(open_repeats: int) -> str:
    example = ".*" * (open_repeats + 1)
    return f"it has too many repeats of varying length in a row, such as {example}"


TOO_MANY = _too_many(_OPEN_REPEATS)


class _Slow(Exception):
    pass


def _distinct(branches: list[Any]) -> bool:
    """Whether each option has a fixed length and its own first character."""
    firsts: set[str] = set()
    for branch in branches:
        low, high = branch.getwidth()
        if low != high or not branch.data or branch.data[0][0] != _constants.LITERAL:
            return False
        first = chr(branch.data[0][1]).lower()
        if first in firsts:
            return False
        firsts.add(first)
    return True


def _choices(tree: Any, in_loop: bool, most: int) -> int:
    """How many ways the variable parts of ``tree`` can split a text."""
    total = 1
    for op, value in tree.data:
        if op in _REPEATS:
            low, high, body = value
            if in_loop and low != high:
                raise _Slow(NESTED)
            total *= _choices(body, in_loop or high >= _LOOP, most) ** min(max(high, 1), _LOOP)
            total *= min(high - low, _TEXT_LENGTH) + 1
        elif op == _constants.BRANCH:
            branches = value[1]
            if in_loop and not _distinct(branches):
                raise _Slow(OVERLAP)
            total *= max(_choices(branch, in_loop, most) for branch in branches)
        elif op == _constants.SUBPATTERN:
            total *= _choices(value[3], in_loop, most)
        elif op == _constants.ATOMIC_GROUP:
            total *= _choices(value, in_loop, most)
        elif op in (_constants.ASSERT, _constants.ASSERT_NOT):
            # A lookaround is not gone back into, so it does not multiply.
            _choices(value[1], in_loop, most)
        elif op == _constants.GROUPREF:
            # Comparing with a group of any length costs up to that length.
            low, high = tree.state.groupwidths[value]
            total *= min(high - low, _TEXT_LENGTH) + 1
        elif op == _constants.GROUPREF_EXISTS:
            total *= max(
                _choices(branch, in_loop, most) for branch in value[1:] if branch is not None
            )
        if total > most:
            raise _Slow(TOO_MANY)
    return total


def slow_pattern_reason(pattern: str, *, open_repeats: int = _OPEN_REPEATS) -> str | None:
    """Why ``pattern`` could take very long, or None. It must compile.

    ``open_repeats``: how many open-ended repeats in a row are still fine.
    """
    try:
        _choices(_parser.parse(pattern), False, (_TEXT_LENGTH + 1) ** open_repeats)
    except _Slow as slow:
        reason = str(slow)
        return _too_many(open_repeats) if reason == TOO_MANY else reason
    except RecursionError:
        return "it is nested too deeply"
    return None
