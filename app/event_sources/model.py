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

    ``open`` means it is still going on: it gets no end until a later run sees
    it end, or no longer sees it. A wave has a ``peak`` and the ``level`` it was
    marked from; ``note_for`` writes its note from the highest peak remembered.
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
    open: bool = False
    peak: int | None = None
    level: int | None = None
    note_for: Callable[[int, int], str] | None = None
    # Refs of events of this source that are part of this one now.
    absorbs: tuple[str, ...] = ()


@dataclass
class RunContext:
    """One run of one source.

    Events that end before ``since`` do not count. ``state`` is what the source
    remembers; it may change it. ``scan_from`` is how far back the stored data
    is read. ``cache`` lasts as long as the process and is shared with the
    preview: hour to "that hour's packets had many destinations".
    """

    now: int
    since: int
    scan_from: int
    lang: str
    settings: dict[str, Any]
    state: dict[str, Any]
    cache: dict[int, bool]
    # What the source's ``load`` got, for a source that has one.
    data: Any = None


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
    # Its events are history from somewhere else: they count whenever they were,
    # and there is nothing to preview without fetching.
    imports: bool = False
    # The slow part of a run, done before it and without the collector's lock:
    # given the settings, and whether a new answer is asked for.
    load: Callable[[dict[str, Any], bool], Awaitable[Any]] | None = None
