"""What a source gets and what it returns."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, NamedTuple


@dataclass
class Candidate:
    """One event a source found.

    ``ref`` names it within its source, so a later run finds it again. With a
    ``merge_gap`` it is also the same event as an earlier one of the same subject
    that lies within that many seconds.
    """

    ref: str
    category: str
    title: str
    starts_at: int
    ends_at: int | None = None
    note: str | None = None
    subject_type: str = "install"
    subject_key: str | None = None
    kind: str | None = None
    merge_gap: int | None = None


@dataclass
class RunContext:
    """One run of one source.

    Events that end before ``since`` do not count. ``state`` is what the source
    remembers; it may change it. ``scan_from`` is how far back the stored data
    is read.
    """

    now: int
    since: int
    scan_from: int
    lang: str
    settings: dict[str, Any]
    state: dict[str, Any]


class Level(NamedTuple):
    """An hour counts when it reaches ``multiple`` times the median, at least ``minimum``."""

    multiple: float
    minimum: int


class Source(NamedTuple):
    id: str
    collect: Callable[[RunContext], Awaitable[list[Candidate]]]
    # Seconds between two runs.
    every: int
    # It reads stored data, so "look back" has something to read.
    history: bool = False
    level: Level | None = None
