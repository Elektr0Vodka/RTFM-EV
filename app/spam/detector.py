"""RichGuard detector (pure, no I/O, clock injected).

Channel messages go in through ``ingest``; ``decide`` turns what was seen into
expiring *blocks*. A block describes spam behaviour, never a person:

- ``pattern``: a regular expression on the text, made by the user (``app/spam/patterns.py``)
- ``text`` / ``words``: a text (or a set of words) sent under several names
- ``hop``: a repeater that spam enters the mesh through
- ``suffix``: an onward route that keeps receiving spam from never-seen first
  repeaters (one spammer changing their repeater's identity)
- ``links``: links from names the detector does not know, during a campaign
- ``lockdown``: for a while, only known names get through, each from the first
  hops they are usually heard from

The detector decides nothing about forwarding itself. ``app/spam/rules.py``
renders the blocks as policy rules for a backend; ``_block_matches`` here
mirrors those rules so hit counts, the held list and the chat flag do not
depend on which backend is active.

Reasons and activity entries are codes plus numbers, not sentences: the
frontend words them in the user's language.

Behaviour is modelled on openhop-spamguard (flackrat/openhop-spamguard); the
code is our own. One deliberate difference: there is no way to block a sender
by name.
"""

from __future__ import annotations

import hashlib
import re
import time
from collections import OrderedDict, deque
from collections.abc import Callable, Collection, Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, field, fields
from typing import Any, Literal, cast, get_args

from app.spam.patterns import clean_text_pattern, pattern_matches
from app.spam.settings import (
    MIN_DUPLICATE_CHARS,
    PERMANENT_SECONDS,
    HopMatch,
    SpamConfig,
    SpamTunables,
    effective,
    normalise_hop,
)
from app.spam.text import (
    hops_related,
    is_disguised,
    is_unreadable,
    longest_piece,
    middle_piece,
    normalise,
    rule_length,
    shared_text,
    shared_words,
    shingles,
    similar,
    strip_emoji,
    strip_mentions,
    tagged_name_score,
    trailing_spaces,
)
from app.spam.text import name_score as _name_score  # ``ingest`` has a parameter of that name

BlockKind = Literal["text", "words", "pattern", "hop", "suffix", "links", "lockdown"]
BlockSource = Literal[
    "manual",
    "hop",
    "campaign",
    "dedupe",
    "repeat",
    "rotation",
    "links",
    "lockdown",
    "auto_lockdown",
]
# Sources that only hold back repeats: a caught message is a duplicate, not spam.
_REPEAT_SOURCES = frozenset({"dedupe", "repeat"})
# Automatic blocks that last as long as a setting says, and that setting.
_DURATION_SETTING = {
    "hop": "hop_block_ttl_seconds",
    "campaign": "block_ttl_seconds",
    "rotation": "block_ttl_seconds",
}
# An end this far away means "until removed".
_NO_END_SECONDS = PERMANENT_SECONDS // 2

DIRECT = "DIRECT"
LOCKDOWN_KEY = "lockdown"
# What an OpenHop node calls the sender of channel text without a "Name: " prefix.
UNKNOWN_SENDER = "Unknown"
LINKS_KEY = "links:new"
LINK_MARKERS = ["http", "www."]

# An event is judged for learning (known people, routes, history) once it is
# this old, so a campaign it belongs to has had time to show.
SETTLE_SECONDS = 120.0
SUPPRESS_SECONDS = 86400
LINK_HOLD_SECONDS = 3600
MAX_LOCKDOWN_MINUTES = 24 * 60
SENDER_HISTORY_SECONDS = 86400
MAX_SENDER_HISTORY = 5000
MAX_KNOWN = 5000
MAX_ROUTES = 5000
MAX_CAMPAIGN_EVENTS = 400
SHARED_CACHE_SIZE = 64
MIN_CAMPAIGN_CHARS = 8
# The repeat guard leaves shorter messages ("ok", "73") alone.
MIN_REPEAT_CHARS = 8
MAX_VARIANT_BLOCKS = 5
HISTORY_HOURS = 8 * 24
MAX_FLAGGED = 5000
# Usual first hops kept per name, and how many uncaught messages from a first
# hop make it one of them.
MAX_HOMES_PER_NAME = 4
HOME_MESSAGES = 3
# Someone chatting this long with at least this many messages is established:
# not yet known, perhaps, but no newcomer either.
ESTABLISHED_SECONDS = 3600
ESTABLISHED_MESSAGES = 5
# Spam, not opinions: a text block, and a repeater block that does not let known
# people through, lasts at most a week unless the user chose otherwise: for one
# block (``Block.kept``) or for automatic blocks as a whole (a duration of
# ``PERMANENT_SECONDS``, see ``SpamDetector.no_end_by_setting``). A text you block
# yourself must be long enough to be a spam message rather than a word or a name.
MAX_PEOPLE_BLOCK_SECONDS = 7 * 86400
MANUAL_TEXT_MIN_CHARS = 12
# Blocks on what a message says.
_TEXT_KINDS = frozenset({"text", "words", "pattern"})
# Text blocks the user made: they only stop names RichGuard does not know.
_USER_TEXT_REASONS = frozenset({"manual", "marked_spam"})
# A flood of made-up names through many repeaters at once, faster than blocks on
# single repeaters can follow: only known people get through for a while.
AUTO_LOCKDOWN_WINDOW = 120.0
AUTO_LOCKDOWN_NAMES = 12
AUTO_LOCKDOWN_HOPS = 6
AUTO_LOCKDOWN_SECONDS = 900
# Automatic lockdowns together last at most this long in any 24 hours.
AUTO_LOCKDOWN_DAY_SECONDS = 2 * 3600
# What is left of that is only used when it is at least this long.
AUTO_LOCKDOWN_MIN_SECONDS = 60
# Within this long after an automatic lockdown the next one is a renewal: the
# flood has to have gone on in most of the last windows, not only the newest.
AUTO_LOCKDOWN_REST = 3600
AUTO_LOCKDOWN_RENEW_WINDOWS = 5
AUTO_LOCKDOWN_RENEW_NEEDED = 3
# A repeater has a genuine history once it carried this many genuine messages
# over routes first heard at least this long ago.
GENUINE_HISTORY_MESSAGES = 2
GENUINE_HISTORY_SECONDS = 3600
# A campaign block that caught this many known people, each heard from home,
# is ordinary chat: it stops.
CAMPAIGN_REGULARS = 3
# Switching from Monitor to Protect by itself (``auto_protect``): after watching
# at least a day with this much spam it would have stopped, or after three
# quiet days; never while more than this many genuine-looking messages were
# held, or after the user marked something it would block as genuine.
AUTO_MIN_SECONDS = 86400
AUTO_QUIET_SECONDS = 3 * 86400
AUTO_MIN_SPAM = 10
AUTO_MAX_HELD = 3
MAX_GENUINE_MARKS = 100
# Shape of ``dump()``. 2: a name is known after ``known_min_msgs`` (3 by default,
# was 1) genuine messages; older state keeps the people it already knew.
# 3: contact trust means the contacts the user has a relationship with.
# 4: ``Block.kept`` is set on every block the user keeps, not only on patterns.
STATE_VERSION = 4
KNOWN_BEFORE_VERSION_2 = 3

# Blocks that hold people back rather than a spam text. A normal-looking name
# caught by one of these is a likely mistake and goes on the held list.
_PEOPLE_KINDS = frozenset({"hop", "suffix", "links", "lockdown"})
# Evaluation order, mirrored by the rule renderer: manual first, and blocks that
# let known people through after everything else.
_RANK = {"manual": 0, "hop": 1, "campaign": 2, "dedupe": 3, "repeat": 3}
_GATED_RANK = 10
_HOP_MODES = frozenset(get_args(HopMatch))


@dataclass(slots=True)
class Event:
    """One channel message as the detector sees it."""

    ts: float
    path: tuple[str, ...]
    sender: str
    text: str
    channel: str
    length: int
    message_id: int | None
    first_hop: str
    norm: str
    shingles: frozenset[str]
    name_score: int
    disguised: bool
    random: bool = False
    exempt: bool = False
    # Random characters or a clock that was never set (``app/malformed.py``).
    malformed: bool = False
    # Unreadable random text from a name RichGuard does not know.
    unreadable: bool = False
    # Caught by a block that can wrongly catch a regular (rotation, campaign,
    # lockdown, or a repeater block that lets known people through).
    forgivable: bool = False
    matched: str | None = None
    # Caught in a way that marks the message itself as spam (see ``_match``).
    spam: bool = False
    # Caught by duplicate suppression: a repeat, not spam by itself.
    duplicate: bool = False
    # The user removed the duplicate block made from this message: it starts
    # no new one. The next copy counts as a first copy again.
    released: bool = False
    campaign: int | None = None
    settled: bool = False
    # Protect was really withholding forwards when this message arrived. The
    # runtime sets it; the detector only carries it to ``SettledOutcome``.
    enforced: bool = False


@dataclass
class Block:
    key: str
    kind: BlockKind
    # text / pattern / hop: str; words / links / suffix: list[str]; lockdown: None
    value: Any
    channel: str | None
    # Stable code for why the block exists, with its numbers in ``detail``.
    reason: str
    source: BlockSource
    created: float
    expires: float
    detail: dict[str, Any] = field(default_factory=dict)
    hits: int = 0
    last_hit: float | None = None
    # Count matches but leave the block out of the rendered rules.
    observe: bool = False
    # Hop blocks: how to match; None follows the ``hop_match_mode`` setting.
    match: HopMatch | None = None
    # Text blocks from duplicate suppression: whose message it was. That sender
    # may re-send it, or with ``sender_only`` is the only one held back.
    sender: str | None = None
    sender_only: bool = False
    # With a sender who may re-send it: how many spaces their message ends in. A
    # text under their name that ends in more is a copy made by someone else.
    padding: int | None = None
    # Hop blocks in ``exact_paths`` mode: learnt full routes, and routes the
    # user said not to block.
    paths: list[str] = field(default_factory=list)
    ignored_paths: list[str] = field(default_factory=list)
    # Suffix blocks: first hops the user (or a trusted sender) let through.
    user_allowed: list[str] = field(default_factory=list)
    # The user chose to keep it until they remove it.
    kept: bool = False
    # Pattern blocks: it lets nobody through, known people and trusted names too.
    everyone: bool = False


Outcome = Literal["clean", "stopped", "let_through", "held"]


@dataclass(frozen=True)
class SettledOutcome:
    """How one stored message was counted when it settled (see ``_outcome``)."""

    message_id: int
    outcome: Outcome
    # Source of the block that caught it. None when nothing caught it, or when
    # the block had ended by the time the message settled.
    block: BlockSource | None
    enforced: bool


@dataclass
class DecideResult:
    # The block set or the known-names list changed: rules must be re-rendered.
    changed: bool
    # Worth writing to disk straight away. Routine duplicate-suppression blocks
    # are not: losing them in a power cut is harmless, and there are many.
    important: bool
    # Message ids to flag as spam in chat. Each id is reported once.
    flag: set[int]
    # Message ids caught by duplicate suppression, for the chat marker.
    duplicate: set[int] = field(default_factory=set)
    # Messages that settled in this call, each reported once, for the
    # statistics columns on the message (migration _148).
    settled: list[SettledOutcome] = field(default_factory=list)


@dataclass
class _SenderHistory:
    first: float
    last: float
    count: int = 0
    hops: set[str] = field(default_factory=set)


@dataclass
class _Campaign:
    events: list[Event] = field(default_factory=list)
    senders: set[str] = field(default_factory=set)
    # At least two senders look made-up, disguised or brand new.
    suspect: bool = False
    # At least two senders look made-up or disguised.
    strong: bool = False
    # Enough senders, and suspect: its text gets blocked.
    confirmed: bool = False


@dataclass
class _HopSignals:
    random: set[str] = field(default_factory=set)
    new: set[str] = field(default_factory=set)
    campaign: set[str] = field(default_factory=set)
    random_long: set[str] = field(default_factory=set)


def _searchable(name: str) -> str:
    """A name to search in: any case, and ``NL_AER Richard`` finds ``NL-AER Richard``."""
    return re.sub(r"[\s_-]+", " ", name.casefold())


def _digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:10]


def text_key(snippet: str) -> str:
    return f"text:{_digest(snippet)}"


def pattern_block_key(pattern: str, channel: str | None) -> str:
    scope = channel or "*"
    return f"pattern:{_digest(f'{scope}|{pattern}')}"


def words_key(words: Sequence[str]) -> str:
    return f"words:{_digest('|'.join(words))}"


def _empty_hour() -> dict[str, Any]:
    return {
        "messages": 0,
        "stopped": 0,
        "let_through": 0,
        "held_genuine": 0,
        "airtime_ms": 0.0,
        # Spam (stopped or let through) per first hop, and when each was last seen.
        "hops": {},
        "last": {},
        # channel key -> {"messages", "stopped", "let_through"}, for the graphs of
        # one channel (since ``SpamDetector.channels_since``).
        "channels": {},
    }


class SpamDetector:
    def __init__(self, config: SpamConfig, *, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self.events: deque[Event] = deque()
        self.blocks: dict[str, Block] = {}
        self.suppressed: dict[str, float] = {}
        self.senders: dict[str, _SenderHistory] = {}
        # name -> [first seen, last seen, genuine messages]
        self.known: dict[str, list[float]] = {}
        # name -> first hop -> uncaught messages: where someone is usually heard from
        self.homes: dict[str, dict[str, int]] = {}
        # "27>B1>7E" -> [first seen, last seen, genuine messages, spam messages]
        self.routes: dict[str, list[float]] = {}
        # hop -> last time it was seen relaying (anywhere but first in a path)
        self.relays: dict[str, float] = {}
        # start of hour (epoch seconds) -> counters, see ``_empty_hour``
        self.hours: dict[int, dict[str, Any]] = {}
        # When counting per channel started (older hours have no split).
        self.channels_since: float | None = None
        # auto_protect: when the current watch began, and when the user said a
        # message it would have blocked was genuine.
        self.watch_since: float | None = None
        self.genuine_marks: list[float] = []
        self.held: deque[dict[str, Any]] = deque(maxlen=60)
        self.activity: deque[dict[str, Any]] = deque(maxlen=300)
        self.campaigns: dict[int, _Campaign] = {}
        self._flagged: OrderedDict[int, None] = OrderedDict()
        self._duplicated: OrderedDict[int, None] = OrderedDict()
        self._settled: list[SettledOutcome] = []
        self._changed = False
        self._important = False
        # The newest event when the user emptied the recent messages list.
        self._hidden_through: Event | None = None
        # Names of the contacts the user has a relationship with (the runtime
        # hands them over), and their public keys. Trusted while
        # ``trust_contacts`` is on; never stored with the state.
        self.contact_senders: set[str] = set()
        self.contact_keys: dict[str, frozenset[str]] = {}
        # Automatic lockdowns of the last day, oldest first: [start, end].
        self.lockdowns: list[list[float]] = []
        # Who gets through the lockdown now in force (see ``lockdown_passes``).
        self._passes: dict[str | None, list[str]] | None = None
        # Similarity cache: each distinct text is compared with the others once.
        self._sim_threshold = 0.0
        self._sim_shingles: dict[str, frozenset[str]] = {}
        self._sim_links: dict[str, set[str]] = {}
        # Shared text / words per set of copies. ``decide`` runs for every
        # message, and a running campaign's copies rarely change in between.
        self._shared_cache: dict[
            tuple[int, tuple[str, ...]], tuple[str | None, list[str] | None]
        ] = {}
        self.configure(config)

    # ── configuration ────────────────────────────────────────────────────

    def configure(self, config: SpamConfig) -> None:
        previous: SpamTunables | None = getattr(self, "tunables", None)
        previous_mode = getattr(self, "config", config).mode
        self.config = config
        self.tunables: SpamTunables = effective(config)
        if previous is not None and (
            (self.tunables.auto_protect and not previous.auto_protect)
            or (config.mode == "monitor" and previous_mode != "monitor")
        ):
            # A new watch: auto_protect counts from the later of the two.
            self.watch_since = self._clock()
            self._mark()
        if previous is not None and previous.dedupe_scope != self.tunables.dedupe_scope:
            # Duplicate blocks made for the other scope hold back the wrong people.
            for key in [k for k, b in self.blocks.items() if b.source == "dedupe"]:
                del self.blocks[key]
                self._mark()
        self._patterns = [re.compile(p, re.IGNORECASE) for p in self.tunables.random_name_patterns]
        for block in getattr(self, "blocks", {}).values():
            self._cap(block)  # the repeater matching mode may have changed
        self.allow_hops: set[str] = set(config.allow_hops)
        self.allow_senders: set[str] = set(config.allow_senders)
        # Names that never count as known or trusted, whatever else says so.
        self.deny_senders: set[str] = set(config.deny_senders)
        self.trust_contacts: bool = config.trust_contacts
        self.trust_allow_senders: bool = config.trust_allow_senders
        self.allow_texts: set[str] = set(config.allow_texts)

    def exceptions(self) -> dict[str, list[str]]:
        """The exception lists as changed by user actions, for the caller to store."""
        return {
            "allow_hops": sorted(self.allow_hops),
            "allow_senders": sorted(self.allow_senders),
            "deny_senders": sorted(self.deny_senders),
            "allow_texts": sorted(self.allow_texts),
        }

    def hop_allowed(self, hop: str) -> bool:
        return any(hops_related(hop, allowed) for allowed in self.allow_hops)

    def _text_allowed(self, text: str) -> bool:
        low = text.casefold()
        return any(allowed.casefold() in low for allowed in self.allow_texts)

    def _mark(self, *, important: bool = True) -> None:
        self._changed = True
        self._important = self._important or important

    def _note(self, event: str, **info: Any) -> None:
        self.activity.appendleft({"ts": self._clock(), "event": event, **info})

    # ── known people ─────────────────────────────────────────────────────

    def trusts(self, name: str) -> bool:
        """A trusted name: on the user's list (``trust_allow_senders``), or
        (``trust_contacts``) a contact the user has a relationship with. A
        never-trusted name is neither."""
        if name in self.deny_senders:
            return False
        return (self.trust_allow_senders and name in self.allow_senders) or (
            self._contact_name(name) is not None
        )

    def _contact_name(self, name: str) -> str | None:
        """The trusted contact a sender's name belongs to, while contacts are
        trusted. A chat message carries the name as sent, while a contact's name
        comes from its advert without the spaces around it."""
        if not self.trust_contacts:
            return None
        if name in self.contact_senders:
            return name
        bare = name.strip()
        return bare if bare in self.contact_senders and bare not in self.deny_senders else None

    def set_contact_senders(
        self, names: Iterable[str], keys: Mapping[str, Collection[str]] | None = None
    ) -> bool:
        """Take the names of the contacts the user has a relationship with, and
        their public keys by name. True when the names changed."""
        wanted = {name for name in names if name and name not in ("?", UNKNOWN_SENDER)}
        self.contact_keys = {
            name: frozenset(key.lower() for key in held)
            for name, held in (keys or {}).items()
            if name in wanted
        }
        if wanted == self.contact_senders:
            return False
        self.contact_senders = wanted
        return True

    def is_known(self, name: str) -> bool:
        if name in self.deny_senders:
            return False
        if self.trusts(name):
            return True
        entry = self.known.get(name)
        return entry is not None and entry[2] >= self.tunables.known_min_msgs

    def seed_known(self, rows: Iterable[tuple[str, int, float, float]]) -> int:
        """Learn known people from chat stored before RichGuard started reading.

        ``rows`` are ``(name, genuine messages, first seen, last seen)``. A fresh
        start would otherwise treat every regular as new, and a few of them
        saying the same thing ("good evening mesh") would look like a campaign.
        Names that look made-up or disguised, and ones that are no name at all,
        are left out; an existing entry is kept. Returns how many were added.
        Adds nothing while ``learn_known`` is off.
        """
        if not self.tunables.learn_known:
            return 0
        added = 0
        for name, count, first, last in rows:
            if not name or name in ("?", UNKNOWN_SENDER) or name in self.known:
                continue
            if name in self.deny_senders:
                continue
            score = max(_name_score(name, self._patterns), tagged_name_score(name))
            if score >= self.tunables.name_score_threshold or is_disguised(name, name=True):
                continue
            self.known[name] = [float(first), float(last), int(count)]
            added += 1
        if added:
            self._note("known_seeded", count=added)
            self._mark()
        return added

    def established(self, name: str) -> bool:
        """Known, or chatting under this name for over an hour with a few messages."""
        if name in self.deny_senders:
            return False
        if self.is_known(name):
            return True
        history = self.senders.get(name)
        return (
            history is not None
            and history.count >= ESTABLISHED_MESSAGES
            and history.first <= self._clock() - ESTABLISHED_SECONDS
        )

    def _at_home(self, event: Event) -> bool:
        """Heard from one of the first hops this name is usually heard from."""
        return self.homes.get(event.sender, {}).get(event.first_hop, 0) >= HOME_MESSAGES

    def _record_home(self, event: Event) -> None:
        if event.matched is not None or event.random or event.sender in ("", "?"):
            return
        lockdown = self.blocks.get(LOCKDOWN_KEY)
        if lockdown is not None and event.ts > lockdown.created:
            return  # where people are usually heard is learnt in normal times
        self._add_home(event, self.homes.get(event.sender, {}).get(event.first_hop, 0) + 1)

    def _add_home(self, event: Event, count: int) -> None:
        homes = self.homes.setdefault(event.sender, {})
        homes[event.first_hop] = count
        if len(homes) > MAX_HOMES_PER_NAME:
            del homes[min(homes, key=lambda hop: (homes[hop], hop == event.first_hop))]

    def _verified(self, sender: str, signer: str | None) -> bool:
        """Signed with the key of a contact of that name the user has a relationship with."""
        return (
            signer is not None
            and sender not in self.deny_senders
            and (contact := self._contact_name(sender)) is not None
            and signer.lower() in self.contact_keys.get(contact, ())
        )

    def usual_hops(self, name: str) -> set[str]:
        """The first hops a name is usually heard from: ``HOME_MESSAGES`` uncaught
        messages each, or while none has that many, every one heard so far."""
        homes = self.homes.get(name, {})
        return {hop for hop, count in homes.items() if count >= HOME_MESSAGES} or set(homes)

    def _passes_lockdown(self, event: Event) -> bool:
        """A known name heard from one of its usual first hops. A name nothing was
        learnt about yet (from stored chat, or added by hand) goes by the name."""
        if not self.is_known(event.sender):
            return False
        usual = self.usual_hops(event.sender)
        return not usual or event.first_hop in usual

    def lockdown_passes(self) -> dict[str | None, list[str]]:
        """Who gets through a lockdown, for the rules: first hop (``DIRECT`` for
        heard directly) -> names, and None -> names without a usual first hop."""
        passes: dict[str | None, list[str]] = {}
        for name in self.known_names():
            for hop in self.usual_hops(name) or {None}:
                passes.setdefault(hop, []).append(name)
        return passes

    def known_list(self, q: str = "", limit: int = 50, offset: int = 0) -> dict[str, Any]:
        """Known people and names still being learnt, most recently heard first.
        Names on the trusted list are not here: they have their own list.
        ``contact`` marks a name trusted as a stored contact. Names only, never
        messages."""
        needle = q.strip().casefold()
        people = [
            {
                "name": name,
                "genuine": int(entry[2]),
                "first": entry[0],
                "last": entry[1],
                "known": self.is_known(name),
                "contact": self._contact_name(name) is not None,
            }
            for name, entry in sorted(self.known.items(), key=lambda kv: -kv[1][1])
            if name not in self.allow_senders
        ]
        if needle:
            people = [p for p in people if needle in p["name"].casefold()]
        return {"total": len(people), "people": people[offset : offset + limit]}

    def contact_list(self, q: str = "", limit: int = 50, offset: int = 0) -> dict[str, Any]:
        """Contacts the user has a relationship with, whose name counts as trusted.
        Without the names on the user's own two lists (the trusted one only
        while it is in use: off, a contact on it is trusted as a contact).
        ``on_trusted`` and ``on_never`` say how many that leaves out, so an empty
        list can say why. A search counts only the names it would have shown, and
        takes a space, ``-`` and ``_`` for the same."""
        needle = _searchable(q).strip()
        found = {n for n in self.contact_senders if needle in _searchable(n)}
        mine = self.allow_senders if self.trust_allow_senders else set()
        names = sorted(found - mine - self.deny_senders, key=str.casefold)
        return {
            "total": len(names),
            "names": names[offset : offset + limit],
            "on_trusted": len((found & mine) - self.deny_senders),
            "on_never": len(found & self.deny_senders),
        }

    def _familiar(self, name: str) -> bool:
        """Trusted, known or established: a name the newer-flood signals leave alone."""
        return self.trusts(name) or self.established(name)

    def known_names(self) -> list[str]:
        """Names that pass the gated blocks, for the known-people rule."""
        trusted = set(self.allow_senders) if self.trust_allow_senders else set()
        if self.trust_contacts:
            trusted |= self.contact_senders
            # The rules compare a name as sent, spaces around it included.
            trusted |= {n for n in self.senders if n != n.strip() and self._contact_name(n)}
        return sorted(({n for n in self.known if self.is_known(n)} | trusted) - self.deny_senders)

    def _passing_through(self, event: Event) -> bool:
        """Held only because the route passes THROUGH a blocked repeater.

        Spam starts at the blocked repeater itself, so such a message still
        counts towards its sender becoming known.
        """
        block = self.blocks.get(event.matched) if event.matched else None
        return bool(
            block
            and block.kind == "hop"
            and self.gated(block)
            and event.path
            and event.path[0] != block.value
        )

    def _spammy(self, event: Event) -> bool:
        campaign = self.campaigns.get(event.campaign) if event.campaign is not None else None
        caught = event.matched is not None and not self._passing_through(event)
        return event.random or caught or bool(campaign and campaign.suspect)

    def _still_a_regular(self, event: Event) -> bool:
        """A regular a block caught at home: keep getting to know them.

        One wrong block (a campaign on an everyday phrase, a route or repeater
        regulars use, a lockdown) must not lock people out for good. A name heard
        from somewhere else may be copied, so it does not count.
        """
        return (
            event.forgivable
            and not (event.random or event.disguised or event.unreadable)
            and self.established(event.sender)
            and self._at_home(event)
        )

    def _learn_sender(self, event: Event) -> None:
        if event.sender in ("", "?") or event.sender in self.deny_senders:
            return
        if not self.tunables.learn_known and event.sender not in self.known:
            return
        if not self._still_a_regular(event):
            if self._spammy(event):
                return
            if any(
                b.kind == "hop" and event.path and event.path[0] == b.value
                for b in self.blocks.values()
            ):
                return
        if not self.tunables.learn_known:
            # Learning is off: a listed name only has its last-heard time refreshed,
            # so an active person is not aged out. Nothing is added or counted.
            entry = self.known[event.sender]
            entry[1] = max(entry[1], event.ts)
            return
        was_known = self.is_known(event.sender)
        entry = self.known.get(event.sender)
        if entry is None:
            self.known[event.sender] = [event.ts, event.ts, 1]
        else:
            entry[1] = max(entry[1], event.ts)
            entry[2] += 1
        if not was_known and self.is_known(event.sender):
            self._mark()

    def _forget_old(self, now: float) -> None:
        horizon = now - self.tunables.known_days * 86400
        stale = [name for name, entry in self.known.items() if entry[1] < horizon]
        for name in stale:
            del self.known[name]
            self._mark()
        if len(self.known) > MAX_KNOWN:
            newest = sorted(self.known.items(), key=lambda kv: -kv[1][1])[:MAX_KNOWN]
            self.known = dict(newest)
            self._mark()
        route_horizon = now - self.tunables.route_memory_days * 86400
        if len(self.routes) > MAX_ROUTES or any(r[1] < route_horizon for r in self.routes.values()):
            kept = {k: r for k, r in self.routes.items() if r[1] >= route_horizon}
            self.routes = dict(sorted(kept.items(), key=lambda kv: -kv[1][1])[:MAX_ROUTES])
            self.relays = {h: ts for h, ts in self.relays.items() if ts >= route_horizon}
        sender_horizon = now - SENDER_HISTORY_SECONDS
        for name in [n for n, h in self.senders.items() if h.last < sender_horizon]:
            del self.senders[name]
        for name in [n for n in self.homes if n not in self.known and n not in self.senders]:
            del self.homes[name]

    # ── block matching (mirrors the rendered rules) ──────────────────────

    def hop_mode(self, block: Block) -> HopMatch:
        return block.match or self.tunables.hop_match_mode

    def gated(self, block: Block) -> bool:
        """Blocks that let known people through.

        Rotation (``suffix``) blocks are gated too, unlike in openhop-spamguard:
        they hold back whoever arrives over a route, so they belong with the
        other blocks that hold people, and it keeps this matching identical to
        the rendered rules (see ``app/spam/rules.py``).
        """
        if block.kind in _TEXT_KINDS:
            # A pattern the user made for everyone.
            if block.everyone:
                return False
            # Spam, not opinions: a text you block stops names it does not know,
            # never what people it knows say.
            if block.reason in _USER_TEXT_REASONS:
                return True
            # ``except_known``: duplicates hold back everyone but known people.
            # Changing the scope drops the duplicate blocks (``configure``), so
            # the scope set now is the one each of them was made under.
            return block.source == "dedupe" and self.tunables.dedupe_scope == "except_known"
        return block.kind in ("links", "lockdown", "suffix") or (
            block.kind == "hop" and self.hop_mode(block) == "contains_known"
        )

    def week_at_most(self, block: Block) -> bool:
        """Blocks that may last at most ``MAX_PEOPLE_BLOCK_SECONDS``: every text
        block, and a repeater block that also stops known people, unless the user
        chose to have no end."""
        if block.kept or self.no_end_by_setting(block):
            return False
        return block.kind in _TEXT_KINDS or (block.kind == "hop" and not self.gated(block))

    def no_end_by_setting(self, block: Block) -> bool:
        """An automatic block whose duration the user set to "until I remove them"."""
        setting = _DURATION_SETTING.get(block.source)
        return setting is not None and getattr(self.tunables, setting) >= PERMANENT_SECONDS

    def _cap(self, block: Block) -> None:
        now = self._clock()
        setting = _DURATION_SETTING.get(block.source)
        if (
            setting is not None
            and not block.kept
            and not self.no_end_by_setting(block)
            and block.expires > now + _NO_END_SECONDS
        ):
            # Automatic blocks have an end again: so do the ones already there.
            block.expires = now + getattr(self.tunables, setting)
        if self.week_at_most(block):
            block.expires = min(block.expires, now + MAX_PEOPLE_BLOCK_SECONDS)

    def _drop_oldest_without_end(self) -> None:
        """Automatic blocks without an end would pile up for ever. No more of them
        than there may be rules: the ones that went longest without a catch go."""
        endless = [b for b in self.blocks.values() if not b.kept and self.no_end_by_setting(b)]
        over = len(endless) - self.tunables.max_total_rules
        if over <= 0:
            return
        endless.sort(key=lambda b: max(b.created, b.last_hit or 0.0))
        for block in endless[:over]:
            self._drop_block(block.key)
            self._note("block_expired", key=block.key, kind=block.kind, hits=block.hits)

    def known_origin(self, hop: str) -> bool:
        """A repeater with a genuine history: it relays, or has started genuine messages."""
        if self.hop_allowed(hop) or hop in self.relays:
            return True
        prefix = f"{hop}>"
        genuine = sum(r[2] for k, r in self.routes.items() if k == hop or k.startswith(prefix))
        return genuine >= 2

    def allowed_origins(self, block: Block) -> set[str]:
        """First hops let through a suffix block: known ones that have sent genuine
        traffic along exactly this route, plus any the user allowed."""
        suffix = ">".join(block.value)
        allowed = set(block.user_allowed)
        for route, record in self.routes.items():
            first, _, rest = route.partition(">")
            if rest == suffix and record[2] > 0 and self.known_origin(first):
                allowed.add(first)
        return allowed

    def _block_matches(self, block: Block, event: Event) -> bool:
        if block.channel is not None and block.channel != event.channel:
            return False
        if block.kind == "lockdown":
            return not self._passes_lockdown(event)
        if self.gated(block) and self.is_known(event.sender):
            return False
        if block.kind == "links":
            return any(marker in event.text for marker in block.value)
        if block.kind == "hop":
            mode = self.hop_mode(block)
            if mode == "exact_paths":
                return ">".join(event.path) in block.paths
            if mode == "starts_at":
                return bool(event.path) and event.path[0] == block.value
            return block.value in event.path
        if block.kind == "suffix":
            suffix = block.value
            return (
                len(event.path) == len(suffix) + 1
                and all(hop in event.path for hop in suffix)
                and event.first_hop not in self.allowed_origins(block)
            )
        if (
            block.sender
            and (event.sender == block.sender) != block.sender_only
            and not self._padded_copy(block, event)
        ):
            return False
        if block.kind == "pattern":
            return pattern_matches(block.value, event.text)
        if block.kind == "words":
            return all(word in event.text for word in block.value)
        return block.value in event.text

    @staticmethod
    def _padded_copy(block: Block, event: Event) -> bool:
        """The sender's message with spaces added at the end, under their own name."""
        return (
            block.padding is not None
            and event.sender == block.sender
            and trailing_spaces(event.text) > block.padding
        )

    def ordered_blocks(self) -> list[Block]:
        """Blocks in the order they are evaluated (and rendered as rules)."""
        return sorted(
            self.blocks.values(),
            key=lambda b: (
                _GATED_RANK if self.gated(b) else _RANK.get(b.source, 2),
                -b.created,
            ),
        )

    def _match(self, event: Event) -> None:
        for block in self.ordered_blocks():
            if event.ts < block.created - 1 or not self._block_matches(block, event):
                continue
            event.matched = block.key
            event.forgivable = block.source in (
                "rotation",
                "campaign",
                "lockdown",
                "auto_lockdown",
            ) or (block.kind == "hop" and self.gated(block))
            block.hits += 1
            block.last_hit = event.ts
            event.duplicate = block.source in _REPEAT_SOURCES
            if block.kind in _TEXT_KINDS:
                event.spam = block.source in ("campaign", "manual")
            elif block.kind in ("hop", "suffix"):
                event.spam = event.random or (
                    block.kind == "hop"
                    and self.tunables.mark_hop_catches
                    and not event.exempt
                    and not self.trusts(event.sender)
                )
            if block.kind in _PEOPLE_KINDS and not event.random:
                # A normal-looking name held back: the likely mistakes, for review.
                self.held.append(
                    {
                        "ts": event.ts,
                        "sender": event.sender,
                        "text": event.text[:160],
                        "channel": event.channel,
                        "path": list(event.path),
                        "matched": block.key,
                        "kind": block.kind,
                        "message_id": event.message_id,
                    }
                )
            return

    # ── ingest ───────────────────────────────────────────────────────────

    def ingest(
        self,
        *,
        ts: float,
        path: Sequence[str],
        sender: str,
        text: str,
        channel: str,
        length: int = 0,
        message_id: int | None = None,
        name_score: int | None = None,
        name_disguised: bool | None = None,
        malformed: bool = False,
        signer: str | None = None,
    ) -> Event:
        """Take in one channel message.

        ``name_score`` and ``name_disguised`` replace what the sender name looks
        like. They are for replaying a scrambled evidence export, where the name
        is a code and only the recorded signals say what it was. ``malformed``
        is the chat filter's verdict on the message (``app/malformed.py``).
        ``signer`` is the public key a valid MCMP v3 signature was made with.
        """
        now = self._clock()
        sender = sender or "?"
        hops = tuple(hop.upper() for hop in path)
        norm = normalise(text)
        trusted = self.trusts(sender)
        familiar = self._familiar(sender)
        if name_score is None:
            score = _name_score(sender, self._patterns)
            if not familiar:
                score = max(score, tagged_name_score(sender))
        else:
            score = name_score
        if name_disguised is None:
            name_disguised = is_disguised(sender, name=True)
        disguised = is_disguised(strip_mentions(text)) or name_disguised
        unreadable = (
            self.tunables.detect_unreadable and not familiar and is_unreadable(strip_mentions(text))
        )
        event = Event(
            ts=ts,
            path=hops,
            sender=sender,
            text=text,
            channel=channel.upper(),
            length=length,
            message_id=message_id,
            first_hop=hops[0] if hops else DIRECT,
            norm=norm,
            shingles=shingles(norm),
            name_score=score,
            disguised=disguised,
            random=not trusted
            and (
                score >= self.tunables.name_score_threshold
                or disguised
                or unreadable
                or (malformed and self.tunables.malformed_signal)
            ),
            exempt=self._text_allowed(text),
            malformed=malformed,
            unreadable=unreadable,
        )

        history = self.senders.get(sender)
        if history is None:
            history = self.senders[sender] = _SenderHistory(first=ts, last=ts)
            if sender != sender.strip() and self._contact_name(sender):
                self._mark(important=False)  # a new spelling for the known-people rule
        if (
            trusted
            and history.hops
            and not any(hops_related(event.first_hop, hop) for hop in history.hops)
        ):
            # Names can be faked: worth a look when a trusted one turns up elsewhere.
            self._note("trusted_new_place", sender=sender, hop=event.first_hop)
        history.count += 1
        history.last = max(history.last, ts)
        history.hops.add(event.first_hop)
        if len(self.senders) > MAX_SENDER_HISTORY:
            oldest = min(self.senders, key=lambda name: self.senders[name].last)
            del self.senders[oldest]

        if self._verified(sender, signer):
            # The signature says who it is, so where it came from is a usual place.
            homes = self.homes.get(sender, {})
            self._add_home(event, max(homes.get(event.first_hop, 0), HOME_MESSAGES))

        self._match(event)
        self.events.append(event)
        tun = self.tunables
        horizon = now - max(tun.long_window_seconds, tun.dedupe_seconds, tun.window_seconds) - 60
        while self.events and self.events[0].ts < horizon:
            self.events.popleft()
        return event

    # ── blocks ───────────────────────────────────────────────────────────

    def _add_block(
        self,
        key: str,
        kind: BlockKind,
        value: Any,
        reason: str,
        source: BlockSource,
        *,
        detail: dict[str, Any] | None = None,
        channel: str | None = None,
        ttl: float | None = None,
        from_ts: float | None = None,
        sender: str | None = None,
        sender_only: bool = False,
        padding: int | None = None,
        match: HopMatch | None = None,
        kept: bool = False,
        everyone: bool = False,
        observe: bool = False,
    ) -> bool:
        """Create the block, or renew it. True when it is new."""
        now = self._clock()
        lasts = ttl if ttl is not None else self.tunables.block_ttl_seconds
        # Your own block, for as long as automatic blocks, while those have no end.
        kept = kept or (source == "manual" and lasts >= PERMANENT_SECONDS)
        expires = (from_ts if from_ts is not None else now) + lasts
        if expires <= now:
            return False
        block = self.blocks.get(key)
        if block is None:
            self.blocks[key] = Block(
                key=key,
                kind=kind,
                value=value,
                channel=channel,
                reason=reason,
                source=source,
                created=now,
                expires=expires,
                detail=detail or {},
                sender=sender,
                sender_only=sender_only,
                padding=padding,
                match=match,
                kept=kept,
                everyone=everyone,
                observe=observe,
            )
            self._cap(self.blocks[key])
            if source != "dedupe":  # routine, and there are many of them
                self._note("block_started", key=key, kind=kind, value=value, reason=reason)
            self._mark(important=source != "dedupe")
            return True
        if expires >= block.expires:
            block.expires = expires
            self._cap(block)
            if block.source != "manual":
                block.reason = reason
                block.detail = detail or {}
            if padding is not None and block.padding is not None and padding < block.padding:
                block.padding = padding
                self._mark(important=False)
            if source == "campaign" and block.source == "dedupe":
                # A duplicate that turns out to be a campaign: longer life, and
                # no "original sender" who may keep re-sending it.
                block.source = "campaign"
                block.sender = None
                block.sender_only = False
                block.padding = None
                self._mark()
        return False

    def _want(self, key: str, *args: Any, **kwargs: Any) -> None:
        """Add or renew an automatic block, unless the user removed it recently."""
        if self.suppressed.get(key, 0) > self._clock():
            return
        self._add_block(key, *args, **kwargs)

    def _release(self, block: Block) -> None:
        """Forgive the copies a removed duplicate block was made from.

        Holding the block's key off, as for other blocks, would also let every
        later repeat through. Without either, the same copies would put the
        block straight back.
        """
        pieces = block.value if block.kind == "words" else [block.value]
        for event in self.events:
            if event.channel != block.channel:
                continue
            if block.sender_only and event.sender != block.sender:
                continue
            if all(piece in event.text for piece in pieces):
                event.released = True

    def _rule_piece(self, text: str) -> str:
        """The part of a message a duplicate rule matches."""
        length = self.tunables.text_rule_chars
        piece = middle_piece(text, length)
        if len(piece) < MIN_DUPLICATE_CHARS:
            piece = middle_piece(text, length, whole_words=False)
        return piece

    def _drop_block(self, key: str) -> Block | None:
        block = self.blocks.pop(key, None)
        if block is not None:
            self._mark()
        return block

    # ── detection ────────────────────────────────────────────────────────

    def _suspect(self, event: Event) -> bool:
        if self.trusts(event.sender):
            return False
        if event.random:
            return True
        # Regulars saying the same everyday thing ("good evening mesh") is a
        # conversation, even on the day they have only just started talking.
        if self.established(event.sender):
            return False
        history = self.senders.get(event.sender)
        return history is None or history.count <= 2

    def _find_campaigns(self, events: list[Event]) -> dict[int, _Campaign]:
        """Group near-identical messages sent under different names."""
        groups: dict[str, list[Event]] = {}
        for event in events[-MAX_CAMPAIGN_EVENTS:]:
            if not event.exempt and len(event.norm) >= MIN_CAMPAIGN_CHARS:
                groups.setdefault(event.norm, []).append(event)

        threshold = self.tunables.similarity / 100.0
        if threshold != self._sim_threshold:
            self._sim_threshold = threshold
            self._sim_shingles.clear()
            self._sim_links.clear()
        known, links = self._sim_shingles, self._sim_links
        for norm in [n for n in known if n not in groups]:  # left the window
            del known[norm]
            for other in links.pop(norm, ()):
                links.get(other, set()).discard(norm)
        for norm, members in groups.items():
            if norm in known:
                continue
            mine = members[0].shingles
            for other, theirs in known.items():
                if similar(mine, theirs, threshold):
                    links.setdefault(norm, set()).add(other)
                    links.setdefault(other, set()).add(norm)
            known[norm] = mine

        index = {norm: i for i, norm in enumerate(groups)}
        parent = list(range(len(groups)))

        def root(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        for norm, others in links.items():
            for other in others:
                if norm in index and other in index:
                    parent[root(index[norm])] = root(index[other])

        clusters: dict[int, _Campaign] = {}
        for norm, i in index.items():
            cluster = clusters.setdefault(root(i), _Campaign())
            for event in groups[norm]:
                cluster.events.append(event)
                cluster.senders.add(event.sender)

        campaigns: dict[int, _Campaign] = {}
        needed = self.tunables.text_distinct_senders
        for cid, cluster in clusters.items():
            if len(cluster.senders) < 2:
                continue
            cluster.events.sort(key=lambda e: e.ts)
            # Regulars saying the same thing ("evening all") is a conversation:
            # a campaign needs two senders that look made-up, disguised or new.
            suspects = {e.sender for e in cluster.events if self._suspect(e)}
            randoms = {e.sender for e in cluster.events if e.random}
            cluster.suspect = len(suspects) >= 2
            cluster.strong = len(randoms) >= 2
            cluster.confirmed = cluster.suspect and len(cluster.senders) >= needed
            for event in cluster.events:
                event.campaign = cid
            campaigns[cid] = cluster
        return campaigns

    @staticmethod
    def _one_piece(common: str | None, originals: Sequence[str], minimum: int) -> str | None:
        """Shared text was worked out with mentions removed; keep one unbroken
        piece that really is in every message, so a ``contains`` rule matches."""
        if not common:
            return None
        piece = longest_piece(common)
        if rule_length(piece) >= minimum and all(piece in text for text in originals):
            return piece
        return None

    def _shared(self, originals: Sequence[str]) -> tuple[str | None, list[str] | None]:
        """(shared text, shared words) worth a rule for these copies."""
        minimum = self.tunables.min_rule_chars
        key = (minimum, tuple(originals))
        cached = self._shared_cache.get(key)
        if cached is not None:
            return cached[0], list(cached[1]) if cached[1] else cached[1]
        stripped = [strip_mentions(text) for text in originals]
        common = self._one_piece(shared_text(stripped, minimum), originals, minimum)
        words = shared_words(stripped, minimum)
        if words and common and len(common) >= 0.6 * len(strip_emoji(stripped[-1])):
            words = None  # the shared text already covers the copies
        if len(self._shared_cache) >= SHARED_CACHE_SIZE:
            self._shared_cache.clear()
        self._shared_cache[key] = (common, list(words) if words else words)
        return common, words

    def _block_campaigns(self) -> None:
        tun = self.tunables
        for campaign in self.campaigns.values():
            if not campaign.confirmed:
                continue
            originals = list(dict.fromkeys(e.text for e in campaign.events))
            channel = campaign.events[-1].channel
            last = campaign.events[-1].ts
            ttl: float | None = None
            if campaign.strong and tun.spam_text_hours:
                # Made-up names: remember the text, so it is stopped from its
                # first copy when the spammer brings it back days later.
                ttl = max(tun.spam_text_hours * 3600, tun.block_ttl_seconds)
            detail = {"senders": len(campaign.senders)}
            common, words = self._shared(originals)
            if common:
                self._want(
                    text_key(common),
                    "text",
                    common,
                    "campaign",
                    "campaign",
                    detail=detail,
                    channel=channel,
                    from_ts=last,
                    ttl=ttl,
                )
            if words:
                self._want(
                    words_key(words),
                    "words",
                    words,
                    "campaign_changed",
                    "campaign",
                    detail=detail,
                    channel=channel,
                    from_ts=last,
                    ttl=ttl,
                )
            if not common and not words and campaign.strong:
                # Heavily varied copies share no usable text: block each variant.
                for original in originals[-MAX_VARIANT_BLOCKS:]:
                    piece = middle_piece(
                        longest_piece(strip_mentions(original)), tun.text_rule_chars
                    )
                    if rule_length(piece) >= tun.min_rule_chars:
                        self._want(
                            text_key(piece),
                            "text",
                            piece,
                            "campaign_variant",
                            "campaign",
                            detail=detail,
                            channel=channel,
                            from_ts=last,
                        )

    def _correct_campaigns(self, long_window: list[Event], now: float) -> None:
        """Stop a campaign block that keeps catching regulars.

        People RichGuard knows, each heard from where they usually are, saying
        the same thing is ordinary chat. A spammer copying a regular's name
        usually comes from somewhere else, so such a copy does not count. The
        key is held off for a day so the same messages do not bring it back.
        """
        for key, block in list(self.blocks.items()):
            if block.source != "campaign" or block.kind not in ("text", "words"):
                continue
            caught = {
                e.sender
                for e in long_window
                if e.matched == key and self.is_known(e.sender) and self._at_home(e)
            }
            if len(caught) >= CAMPAIGN_REGULARS:
                self._drop_block(key)
                self.suppressed[key] = now + SUPPRESS_SECONDS
                self._note("campaign_corrected", key=key, count=len(caught))

    def _stopped(self, event: Event) -> bool:
        """Already held back by an enforced block that is not duplicate suppression.

        Such a message needs no duplicate block of its own: its copies run into
        the same block, and the extra block would only be one more rule.
        """
        block = self.blocks.get(event.matched) if event.matched else None
        return block is not None and block.source != "dedupe" and not block.observe

    def _block_duplicates(
        self, recent: list[Event], judged: Event | None = None, fresh_seconds: float = 0.0
    ) -> None:
        """The first copy of a message gets through; its repeats do not.

        Whose repeats is the ``dedupe_scope`` setting: copies under other names
        (the first sender may re-send, but not with spaces added at the end: that
        is how a copy under their own name shows), the same name repeating itself,
        everyone, or everyone except known people (``except_known``: their
        copies do not count, and the block lets them through, see ``gated``).
        ``judged`` is the message a backend is about to judge with the
        rules this call makes, and a copy younger than ``fresh_seconds`` may
        still be waiting for that (see ``decide``): a block that holds back its
        own sender must not start with such a message as its only copy, or the
        first copy would be stopped too.
        """
        tun = self.tunables
        now = self._clock()
        scope = tun.dedupe_scope
        usable = [
            e
            for e in recent
            if not e.exempt
            and not e.released
            and not self.trusts(e.sender)
            and not (scope == "except_known" and self.is_known(e.sender))
            and not self._stopped(e)
        ]

        def hold(kind: BlockKind, value: Any, reason: str, copies: list[Event]) -> None:
            """Hold back repeats of ``copies`` (oldest first)."""
            senders = {e.sender for e in copies}
            # Whose message it is; nobody's when several people sent it.
            sender = copies[0].sender if reason == "duplicate" or len(senders) == 1 else None
            only = scope == "same"
            if only and sender is None:
                return
            if scope in ("everyone", "except_known"):
                sender = None
            if kind == "words":
                key = words_key([sender, *value] if only and sender else value)
            else:
                key = text_key(f"{sender}|{value}" if only else value)
            self._want(
                key,
                kind,
                value,
                reason,
                "dedupe",
                channel=copies[0].channel,
                ttl=tun.dedupe_seconds,
                from_ts=max(e.ts for e in copies),
                sender=sender,
                sender_only=only,
                padding=min(trailing_spaces(e.text) for e in copies if e.sender == sender)
                if sender and not only
                else None,
            )

        # One message re-sent with small changes (same normalised form).
        variants: dict[tuple[str, str | None], list[Event]] = {}
        for event in usable:
            if len(event.norm) >= tun.dedupe_min_chars * 0.6:
                # ``same`` looks at each name on its own.
                slot = (event.norm, event.sender if scope == "same" else None)
                variants.setdefault(slot, []).append(event)
        for copies in variants.values():
            originals = sorted({e.text for e in copies})
            if len(originals) < 2:
                continue
            # ``others``: one person editing their own message may keep doing so.
            common, words = self._shared(originals)
            if common:
                hold("text", common, "resent_changed", copies)
            if words:
                hold("words", words, "resent_changed", copies)

        # Exact copies: block a piece from the middle. Oldest first, so the
        # rule remembers who sent it first.
        copies_of: dict[tuple[str, str | None], list[Event]] = {}
        for event in usable:
            content = longest_piece(strip_mentions(event.text))
            if len(content) < tun.dedupe_min_chars:
                continue
            # ``min_rule_chars`` is not asked of this piece: it guards the text
            # rules, and the two lengths above are the ones set for duplicates.
            piece = self._rule_piece(content)
            if len(piece) < MIN_DUPLICATE_CHARS:
                continue
            slot = (piece, event.sender if scope == "same" else None)
            copies_of.setdefault(slot, []).append(event)
        for (piece, _), copies in copies_of.items():
            pending = copies[0] is judged or now - copies[0].ts < fresh_seconds
            if scope != "others" and len(copies) == 1 and pending:
                continue
            hold("text", piece, "duplicate", copies)

    def _block_repeats(self, recent: list[Event]) -> None:
        """One name sending the same message over and over (the repeat guard).

        After ``repeat_max`` copies within the window, further copies of that
        message from that name are held back for ``repeat_block_seconds``. Their
        first copies and anything else they say still go out, and other people
        quoting it are not affected. It also slows a known person's repeats: Spam
        Guard never blocks what someone says, only that they keep saying it.
        """
        tun = self.tunables
        copies: dict[tuple[str, str, str], list[tuple[Event, str]]] = {}
        for event in recent:
            if event.exempt or event.released or self.trusts(event.sender):
                continue
            if event.sender in ("", "?"):
                continue
            content = longest_piece(strip_mentions(event.text)).strip()
            if len(content) < MIN_REPEAT_CHARS:
                continue
            copies.setdefault((event.sender, event.channel, normalise(content)), []).append(
                (event, content)
            )
        for (sender, channel, _), seen in copies.items():
            if len(seen) <= tun.repeat_max:
                continue
            piece = self._rule_piece(seen[-1][1])
            self._want(
                f"repeat:{_digest(f'{sender}|{piece}')}",
                "text",
                piece,
                "repeat",
                "repeat",
                detail={"count": len(seen)},
                channel=channel,
                ttl=tun.repeat_block_seconds,
                from_ts=seen[-1][0].ts,
                sender=sender,
                sender_only=True,
            )

    def _block_repeaters(self, window: list[Event], long_window: list[Event], now: float) -> None:
        tun = self.tunables
        signals: dict[str, _HopSignals] = {}
        for event in long_window:
            if event.random:
                signals.setdefault(event.first_hop, _HopSignals()).random_long.add(event.sender)
        for event in window:
            hop = signals.setdefault(event.first_hop, _HopSignals())
            if event.random:
                hop.random.add(event.sender)
            history = self.senders.get(event.sender)
            if (
                history is not None
                and history.count <= 2
                and history.first >= now - tun.window_seconds
                and not self._familiar(event.sender)
            ):
                hop.new.add(event.sender)
            campaign = self.campaigns.get(event.campaign) if event.campaign is not None else None
            if campaign and campaign.confirmed:
                hop.campaign.add(event.sender)

        for hop_hash, hop in signals.items():
            if hop_hash == DIRECT or self.hop_allowed(hop_hash):
                continue
            checks = (
                ("hop_random", len(hop.random), tun.hop_random_senders),
                ("hop_new", len(hop.new), tun.hop_new_senders),
                ("hop_campaign", len(hop.campaign), tun.hop_campaign_senders),
                ("hop_random_long", len(hop.random_long), tun.hop_random_senders_long),
            )
            met = [(code, count) for code, count, needed in checks if count >= needed]
            if met:
                self._want(
                    f"hop:{hop_hash}",
                    "hop",
                    hop_hash,
                    met[0][0],
                    "hop",
                    detail={"count": met[0][1], "signals": [code for code, _ in met]},
                    ttl=tun.hop_block_ttl_seconds,
                )

    def _learn_paths(self, events: Iterable[Event]) -> None:
        """``exact_paths`` mode: remember each full route that starts at a blocked repeater."""
        for event in events:
            if not event.path:
                continue
            block = self.blocks.get(f"hop:{event.first_hop}")
            if block is None or self.hop_mode(block) != "exact_paths":
                continue
            if block.channel is not None and block.channel != event.channel:
                continue
            route = ">".join(event.path)
            if (
                route in block.paths
                or route in block.ignored_paths
                or len(block.paths) >= self.tunables.max_paths_per_hop
            ):
                continue
            block.paths.append(route)
            self._note("path_learnt", key=block.key, path=route)
            self._mark()

    def _settle(self, events: Iterable[Event], now: float) -> None:
        """Learn from events old enough for their campaigns to have shown."""
        for event in events:
            if event.settled or now - event.ts < SETTLE_SECONDS:
                continue
            event.settled = True
            outcome, block = self._count(event)
            if event.message_id is not None:
                self._settled.append(
                    SettledOutcome(
                        event.message_id,
                        outcome,
                        block.source if block is not None else None,
                        event.enforced,
                    )
                )
            self._record_home(event)
            self._learn_sender(event)
            if not event.path:
                continue
            for hop in event.path[1:]:
                self.relays[hop] = max(self.relays.get(hop, 0.0), event.ts)
            block = self.blocks.get(event.matched) if event.matched else None
            spam = (
                event.random
                or event.campaign is not None
                or (block is not None and block.source != "dedupe")
            )
            record = self.routes.setdefault(">".join(event.path), [event.ts, event.ts, 0, 0])
            record[1] = max(record[1], event.ts)
            record[3 if spam else 2] += 1

    def _block_rotation(self, window: list[Event]) -> None:
        """One spammer whose repeater keeps changing identity: never-seen first
        repeaters, always the same onward route.

        An established person heard from a new first hop is no evidence of that.
        Unlike openhop-spamguard, routes regulars use are not spared: a rotation
        block lets known people through here (``gated``), and the attack
        simulation (``tests/spam_redteam.py``) showed sparing them, or asking
        twice the evidence next to this repeater, let floods through without
        holding fewer regulars.
        """
        tun = self.tunables
        candidates: dict[tuple[str, ...], tuple[set[str], set[str]]] = {}
        for event in window:
            if not event.path or self.known_origin(event.first_hop):
                continue
            if self.established(event.sender):
                continue
            if not (event.random or event.campaign is not None):
                continue
            origins, senders = candidates.setdefault(event.path[1:], (set(), set()))
            origins.add(event.first_hop)
            senders.add(event.sender)

        # Onward routes already tied to a blocked repeater need less evidence.
        linked = {
            tuple(path.split(">")[1:])
            for block in self.blocks.values()
            if block.kind == "hop"
            for path in block.paths
        }
        for suffix, (origins, senders) in candidates.items():
            needed = 2 if suffix in linked else tun.rotate_first_hops
            if len(origins) >= needed and len(senders) >= 2:
                self._want(
                    f"suffix:{'>'.join(suffix)}",
                    "suffix",
                    list(suffix),
                    "rotation_linked" if suffix in linked else "rotation",
                    "rotation",
                    detail={"origins": len(origins)},
                )

        # A trusted person heard on a blocked route: let their repeater through.
        for event in window:
            if not (self.trust_allow_senders and event.sender in self.allow_senders):
                continue
            if not event.path:
                continue
            block = self.blocks.get(f"suffix:{'>'.join(event.path[1:])}")
            if block is not None and event.first_hop not in block.user_allowed:
                block.user_allowed.append(event.first_hop)
                self._note(
                    "origin_allowed", key=block.key, hop=event.first_hop, sender=event.sender
                )
                self._mark()

    def _genuine_hops(self, hops: set[str], now: float) -> set[str]:
        """Of these first hops, the repeaters with a genuine history: allowed by
        the user, or on routes that carried genuine messages for a while."""
        genuine = {hop for hop in hops if self.hop_allowed(hop)}
        carried = dict.fromkeys(hops - genuine, 0.0)
        for route, (first, _, messages, _) in self.routes.items():
            if messages > 0 and first <= now - GENUINE_HISTORY_SECONDS:
                for hop in carried.keys() & route.split(">"):
                    carried[hop] += messages
        return genuine | {h for h, count in carried.items() if count >= GENUINE_HISTORY_MESSAGES}

    def _flood(self, events: Iterable[Event], end: float, now: float) -> dict[str, int] | None:
        """The numbers of a big flood in the two minutes up to ``end``, if there
        was one: many made-up names through many repeaters with a genuine history."""
        recent = [
            e
            for e in events
            if end - AUTO_LOCKDOWN_WINDOW <= e.ts <= end
            and e.random
            and e.first_hop != DIRECT
            and not self._familiar(e.sender)
        ]
        names = {e.sender for e in recent}
        hops = {e.first_hop for e in recent}
        if len(names) < AUTO_LOCKDOWN_NAMES or len(hops) < AUTO_LOCKDOWN_HOPS:
            return None
        genuine = self._genuine_hops(hops, now)
        if len(genuine) < AUTO_LOCKDOWN_HOPS:
            return None
        return {"count": len(names), "origins": len(genuine)}

    def _auto_lockdown(self, window: list[Event], long_window: list[Event], now: float) -> None:
        """A big flood: only known people get through for 15 minutes, then it ends
        by itself. Newcomers are held too, so it can be switched off, it only
        renews while the flood goes on, and it has a daily limit."""
        block = self.blocks.get(LOCKDOWN_KEY)
        automatic = block is not None and block.source == "auto_lockdown"
        if self.lockdowns and not automatic and self.lockdowns[-1][1] > now:
            self.lockdowns[-1][1] = now  # ended early by the user
        if block is not None and (not automatic or block.expires > now):
            return
        if self.suppressed.get(LOCKDOWN_KEY, 0) > now:
            return
        flood = self._flood(window, now, now)
        if flood is None:
            return
        if self.lockdowns and self.lockdowns[-1][1] > now - AUTO_LOCKDOWN_REST:
            going_on = sum(
                self._flood(long_window, now - back * AUTO_LOCKDOWN_WINDOW, now) is not None
                for back in range(AUTO_LOCKDOWN_RENEW_WINDOWS)
            )
            if going_on < AUTO_LOCKDOWN_RENEW_NEEDED:
                return
        day_ago = now - 86400
        self.lockdowns = [span for span in self.lockdowns if span[1] > day_ago]
        spent = sum(end - max(start, day_ago) for start, end in self.lockdowns)
        ttl = min(float(AUTO_LOCKDOWN_SECONDS), AUTO_LOCKDOWN_DAY_SECONDS - spent)
        if ttl < AUTO_LOCKDOWN_MIN_SECONDS:
            if not any(a["event"] == "lockdown_limit" and a["ts"] > day_ago for a in self.activity):
                self._note("lockdown_limit", hours=AUTO_LOCKDOWN_DAY_SECONDS // 3600)
                self._mark()
            return
        self.lockdowns.append([now, now + ttl])
        self._want(
            LOCKDOWN_KEY,
            "lockdown",
            None,
            "auto_lockdown",
            "auto_lockdown",
            detail=flood,
            ttl=ttl,
        )

    def _hold_links(self, now: float) -> None:
        mode = self.tunables.hold_links
        current = self.blocks.get(LINKS_KEY)
        if current is not None and current.detail.get("mode") != mode:
            self._drop_block(LINKS_KEY)  # setting changed: start again under the new one
        if mode == "always":
            self._want(
                LINKS_KEY,
                "links",
                list(LINK_MARKERS),
                "links_always",
                "links",
                detail={"mode": mode},
                ttl=PERMANENT_SECONDS,
            )
        elif mode == "campaign":
            latest = max(
                (
                    max(b.created, b.last_hit or 0.0)
                    for b in self.blocks.values()
                    if b.source == "campaign" and b.kind in ("text", "words")
                ),
                default=0.0,
            )
            if latest > now - LINK_HOLD_SECONDS:
                self._want(
                    LINKS_KEY,
                    "links",
                    list(LINK_MARKERS),
                    "links_campaign",
                    "links",
                    detail={"mode": mode},
                    ttl=LINK_HOLD_SECONDS,
                    from_ts=latest,
                )

    def _collect_flags(self, events: Iterable[Event]) -> set[int]:
        flag: set[int] = set()
        for event in events:
            if event.message_id is None or event.message_id in self._flagged:
                continue
            campaign = self.campaigns.get(event.campaign) if event.campaign is not None else None
            in_campaign = bool(campaign and campaign.confirmed and not self.trusts(event.sender))
            malformed = (
                event.malformed
                and self.tunables.malformed_signal
                and not event.exempt
                and not self.trusts(event.sender)
            )
            if event.spam or in_campaign or malformed:
                flag.add(event.message_id)
                self._flagged[event.message_id] = None
        while len(self._flagged) > MAX_FLAGGED:
            self._flagged.popitem(last=False)
        return flag

    def _collect_duplicates(self, events: Iterable[Event]) -> set[int]:
        """Messages caught by duplicate suppression, each reported once."""
        found: set[int] = set()
        for event in events:
            if not event.duplicate or event.message_id is None:
                continue
            if event.message_id not in self._duplicated:
                found.add(event.message_id)
                self._duplicated[event.message_id] = None
        while len(self._duplicated) > MAX_FLAGGED:
            self._duplicated.popitem(last=False)
        return found

    def decide(self, rematch: Event | None = None, *, fresh_seconds: float = 0.0) -> DecideResult:
        """Turn what was seen into blocks.

        ``rematch`` is the message just ingested, for a backend that applies new
        rules before it judges that same message (the host repeater): if this
        call creates a block that catches it, it is counted as caught.
        ``fresh_seconds`` is for a call on such a backend that has no message of
        its own (the periodic tick, a user action): a message this young may not
        have been judged yet.
        """
        now = self._clock()
        tun = self.tunables
        window = [e for e in self.events if e.ts >= now - tun.window_seconds]
        long_window = [e for e in self.events if e.ts >= now - tun.long_window_seconds]

        for event in long_window:
            event.campaign = None
        self.campaigns = self._find_campaigns(long_window)

        if tun.enable_text_rules:
            self._block_campaigns()
        self._correct_campaigns(long_window, now)
        if tun.dedupe_enabled:
            self._block_duplicates(
                [e for e in long_window if e.ts >= now - tun.dedupe_seconds],
                judged=rematch,
                fresh_seconds=fresh_seconds,
            )
        if tun.repeat_guard:
            self._block_repeats([e for e in long_window if e.ts >= now - tun.repeat_window_seconds])
        if tun.enable_hop_rules:
            self._block_repeaters(window, long_window, now)
        self._learn_paths(long_window)
        self._settle(long_window, now)
        if tun.enable_rotation_guard:
            self._block_rotation(window)
        self._hold_links(now)
        if tun.auto_lockdown:
            self._auto_lockdown(window, long_window, now)

        for key in [k for k, b in self.blocks.items() if b.expires <= now]:
            block = self.blocks.pop(key)
            if block.source != "dedupe":
                self._note("block_expired", key=key, kind=block.kind, hits=block.hits)
            self._mark(important=block.source != "dedupe")
        self._drop_oldest_without_end()
        for key in [k for k, until in self.suppressed.items() if until <= now]:
            del self.suppressed[key]
        self._forget_old(now)
        passes = self.lockdown_passes() if LOCKDOWN_KEY in self.blocks else None
        if passes != self._passes:
            self._passes = passes
            self._mark(important=False)
        if rematch is not None and rematch.matched is None:
            self._match(rematch)

        changed, self._changed = self._changed, False
        important, self._important = self._important, False
        settled, self._settled = self._settled, []
        return DecideResult(
            changed=changed,
            important=important,
            flag=self._collect_flags(long_window),
            duplicate=self._collect_duplicates(long_window),
            settled=settled,
        )

    # ── history for the overview ─────────────────────────────────────────

    def _outcome(self, event: Event) -> tuple[Outcome, Block | None]:
        """How a settled message counts, and the block that caught it.

        The hourly numbers and the outcome stored on the message both come from
        here, so the overview and the statistics cannot disagree.
        """
        block = self.blocks.get(event.matched) if event.matched else None
        campaign = self.campaigns.get(event.campaign) if event.campaign is not None else None
        spammy = event.random or bool(campaign and campaign.strong)
        if event.matched:
            if block is not None and block.kind in _PEOPLE_KINDS and not spammy:
                return "held", block
            return "stopped", block
        return ("let_through" if spammy else "clean"), None

    def _count(self, event: Event) -> tuple[Outcome, Block | None]:
        hour = self.hours.setdefault(int(event.ts // 3600) * 3600, _empty_hour())
        hour["messages"] += 1
        outcome, block = self._outcome(event)
        if self.channels_since is None:
            self.channels_since = event.ts
        channel = hour.setdefault("channels", {}).setdefault(
            event.channel, {"messages": 0, "stopped": 0, "let_through": 0}
        )
        channel["messages"] += 1
        if outcome in ("stopped", "let_through"):
            channel[outcome] += 1
        if outcome == "held":
            hour["held_genuine"] += 1
        elif outcome != "clean":
            hour["stopped" if outcome == "stopped" else "let_through"] += 1
            hour["hops"][event.first_hop] = hour["hops"].get(event.first_hop, 0) + 1
            hour["last"][event.first_hop] = max(hour["last"].get(event.first_hop, 0.0), event.ts)
            if len(self.hours) > HISTORY_HOURS + 8:
                for stale in sorted(self.hours)[:-HISTORY_HOURS]:
                    del self.hours[stale]
        return outcome, block

    def visible_events(self) -> list[Event]:
        """The events for the recent messages list: those since the user last emptied it.

        Emptying the list hides messages, it does not forget them: they stay
        evidence for campaigns and duplicates.
        """
        events = list(self.events)
        marker = self._hidden_through
        if marker is None:
            return events
        for index, event in enumerate(events):
            if event is marker:
                return events[index + 1 :]
        # The marker left the window, and everything older went with it.
        self._hidden_through = None
        return events

    def add_airtime(self, ts: float, airtime_ms: float) -> None:
        """Airtime not spent re-sending a stopped message (the caller knows the radio)."""
        hour = self.hours.setdefault(int(ts // 3600) * 3600, _empty_hour())
        hour["airtime_ms"] = round(hour["airtime_ms"] + airtime_ms, 1)

    def airtime_window(self, start_ts: int, end_ts: int) -> dict[str, Any]:
        """Airtime saved in the hours that start inside [start_ts, end_ts).

        Hourly and for all channels only: airtime is not split per channel.
        ``partial`` says the window reaches back past the kept history
        (``HISTORY_HOURS``); ``from_ts`` is then where the sum really starts.
        """
        kept_from = int(self._clock()) - HISTORY_HOURS * 3600
        # Pruning keeps the last HISTORY_HOURS entries, which on a quiet node
        # can be older than kept_from: never count before from_ts.
        from_ts = max(start_ts, kept_from)
        total = sum(
            hour.get("airtime_ms", 0.0)
            for start, hour in self.hours.items()
            if from_ts <= start < end_ts
        )
        return {
            "airtime_ms": round(total, 1),
            "from_ts": from_ts,
            "to_ts": end_ts,
            "partial": start_ts < kept_from,
        }

    def auto_protect_status(self) -> dict[str, Any] | None:
        """Whether and when RichGuard switches itself from Monitor to Protect.

        None unless in Monitor with ``auto_protect`` on. ``waiting`` says what
        holds it back (``paused``, ``marked_genuine``, ``held``), or is None.
        Spam and held messages are counted from the start of the hour the watch
        began.
        """
        if self.config.mode != "monitor" or not self.tunables.auto_protect:
            return None
        if self.watch_since is None:
            self.watch_since = self._clock()
        since = self.watch_since
        first_hour = int(since // 3600) * 3600
        counted = [hour for start, hour in self.hours.items() if start >= first_hour]
        spam = sum(hour.get("stopped", 0) for hour in counted)
        held = sum(hour.get("held_genuine", 0) for hour in counted)
        waiting: str | None = None
        if self.config.paused:
            waiting = "paused"
        elif any(mark >= since for mark in self.genuine_marks):
            waiting = "marked_genuine"
        elif held > AUTO_MAX_HELD:
            waiting = "held"
        due = since + (AUTO_MIN_SECONDS if spam >= AUTO_MIN_SPAM else AUTO_QUIET_SECONDS)
        return {"since": since, "due": due, "spam": spam, "held": held, "waiting": waiting}

    def note_auto_protect(self, status: dict[str, Any]) -> None:
        """Activity entry for a switch to Protect the runtime just made by itself."""
        hours = round((self._clock() - status["since"]) / 3600)
        self._note("auto_protect", count=status["spam"], hours=hours)
        self._mark()

    def metrics(self, channel: str | None = None) -> dict[str, Any]:
        """Numbers for the overview. With ``channel`` the graphs (hourly, daily,
        hour of day) count that channel only; the totals and sources stay for
        all channels."""
        now = self._clock()
        key = channel.upper() if channel else None

        def pick(hour: dict[str, Any]) -> dict[str, Any]:
            if key is None:
                return hour
            return (hour.get("channels") or {}).get(key, {})

        day_ago, week_ago = now - 86400, now - 7 * 86400
        counters = ("messages", "stopped", "let_through", "held_genuine", "airtime_ms")

        def total(since: float) -> dict[str, Any]:
            out: dict[str, Any] = dict.fromkeys(counters, 0)
            for start, hour in self.hours.items():
                if start >= since - 3600:
                    for name in counters:
                        out[name] += hour.get(name, 0)
            spam = out["stopped"] + out["let_through"]
            out["spam"] = spam
            out["stop_rate"] = round(100 * out["stopped"] / spam) if spam else None
            out["spam_share"] = round(100 * spam / out["messages"]) if out["messages"] else None
            return out

        def point(start: int, hours: Iterable[dict[str, Any]]) -> dict[str, int]:
            out = {"t": start, "messages": 0, "stopped": 0, "let_through": 0}
            for hour in hours:
                for name in ("messages", "stopped", "let_through"):
                    out[name] += pick(hour).get(name, 0)
            return out

        this_hour = int(now // 3600) * 3600
        hourly = [
            point(start, [self.hours[start]] if start in self.hours else [])
            for start in range(this_hour - 23 * 3600, this_hour + 3600, 3600)
        ]
        local = time.localtime(now)
        midnight = int(time.mktime((local.tm_year, local.tm_mon, local.tm_mday, 0, 0, 0, 0, 0, -1)))
        daily = []
        for back in range(6, -1, -1):
            start = midnight - back * 86400
            daily.append(
                point(start, [h for s, h in self.hours.items() if start <= s < start + 86400])
            )

        by_hour = [0] * 24
        sources: dict[str, dict[str, Any]] = {}
        for start, hour in self.hours.items():
            if start < week_ago:
                continue
            # Hour of day in UTC: the server's time zone is not the viewer's, so
            # the frontend shifts this to local time.
            picked = pick(hour)
            by_hour[time.gmtime(start).tm_hour] += picked.get("stopped", 0) + picked.get(
                "let_through", 0
            )
            for hop, count in hour["hops"].items():
                source = sources.setdefault(hop, {"hop": hop, "d7": 0, "d1": 0, "last": 0})
                source["d7"] += count
                if start >= day_ago - 3600:
                    source["d1"] += count
                source["last"] = max(source["last"], hour["last"].get(hop, start))
        # Every hop, not a top few: a cut hid sources until rows above them went.
        top = sorted(sources.values(), key=lambda s: (-s["d7"], -s["d1"]))
        for source in top:
            source["blocked"] = f"hop:{source['hop']}" in self.blocks
            source["allowed"] = source["hop"] != DIRECT and self.hop_allowed(source["hop"])
        return {
            "d1": total(day_ago),
            "d7": total(week_ago),
            "hourly": hourly,
            "daily": daily,
            "by_hour": by_hour,
            "sources": top,
            "since": min(self.hours, default=None),
            "channel": key,
            "channel_since": self.channels_since if key else None,
        }

    # ── state ────────────────────────────────────────────────────────────

    def dump(self) -> dict[str, Any]:
        """Everything worth keeping across a restart, as plain JSON types."""
        return {
            "version": STATE_VERSION,
            "blocks": {key: asdict(block) for key, block in self.blocks.items()},
            "suppressed": dict(self.suppressed),
            "channels_since": self.channels_since,
            "watch_since": self.watch_since,
            "lockdowns": [list(span) for span in self.lockdowns],
            "genuine_marks": list(self.genuine_marks),
            "known": {name: list(entry) for name, entry in self.known.items()},
            "homes": {name: dict(hops) for name, hops in self.homes.items()},
            "routes": {route: list(record) for route, record in self.routes.items()},
            "relays": dict(self.relays),
            "hours": {str(start): hour for start, hour in self.hours.items()},
            "held": list(self.held),
            "activity": list(self.activity),
            "senders": {
                name: [h.first, h.last, h.count]
                for name, h in list(self.senders.items())[-MAX_SENDER_HISTORY:]
            },
        }

    def load(self, state: dict[str, Any]) -> None:
        """Restore ``dump()`` output. Expired entries are dropped and anything
        with the wrong shape is ignored, so a damaged row cannot stop a start."""
        now = self._clock()

        def section(name: str) -> dict[str, Any]:
            value = state.get(name)
            return value if isinstance(value, dict) else {}

        def rows(name: str, length: int) -> dict[str, list[float]]:
            return {
                str(key): list(row)
                for key, row in section(name).items()
                if isinstance(row, list)
                and len(row) == length
                and all(isinstance(v, (int, float)) for v in row)
            }

        self.blocks = {}
        names = {f.name for f in fields(Block)}
        for key, raw in section("blocks").items():
            if not isinstance(raw, dict):
                continue
            try:
                block = Block(**{k: v for k, v in raw.items() if k in names})
            except TypeError:
                continue
            if block.kind == "pattern":
                # Checked when it was saved, so this is a hand-edited database.
                try:
                    clean_text_pattern(block.value)
                except ValueError:
                    continue
            if isinstance(block.expires, (int, float)) and block.expires > now:
                self.blocks[str(key)] = block
        version = state.get("version")
        if not isinstance(version, int) or version < 4:
            for block in self.blocks.values():
                if self.gated(block) and block.expires > now + _NO_END_SECONDS:
                    block.kept = True  # Keep was pressed, or would have ended it
        for block in self.blocks.values():
            self._cap(block)
        self.suppressed = {
            str(k): float(v)
            for k, v in section("suppressed").items()
            if isinstance(v, (int, float)) and v > now
        }
        self.known = rows("known", 3)
        since = state.get("channels_since")
        self.channels_since = float(since) if isinstance(since, (int, float)) else None
        watch = state.get("watch_since")
        self.watch_since = float(watch) if isinstance(watch, (int, float)) else None
        marks = state.get("genuine_marks")
        self.genuine_marks = [
            float(mark)
            for mark in (marks if isinstance(marks, list) else [])
            if isinstance(mark, (int, float))
        ][-MAX_GENUINE_MARKS:]
        spans = state.get("lockdowns")
        self.lockdowns = [
            [float(span[0]), float(span[1])]
            for span in (spans if isinstance(spans, list) else [])
            if isinstance(span, list)
            and len(span) == 2
            and all(isinstance(value, (int, float)) for value in span)
        ]
        version = state.get("version")
        if not isinstance(version, int) or version < 2:
            for entry in self.known.values():
                entry[2] = max(entry[2], KNOWN_BEFORE_VERSION_2)
        self.homes = {
            str(name): {str(hop): count for hop, count in hops.items() if isinstance(count, int)}
            for name, hops in section("homes").items()
            if isinstance(hops, dict)
        }
        self.routes = rows("routes", 4)
        self.relays = {
            str(k): float(v) for k, v in section("relays").items() if isinstance(v, (int, float))
        }
        self.hours = {}
        for start, hour in section("hours").items():
            if (
                isinstance(hour, dict)
                and str(start).isdigit()
                and isinstance(hour.get("hops"), dict)
                and isinstance(hour.get("last", {}), dict)
            ):
                self.hours[int(start)] = {**_empty_hour(), **hour}
        self.senders = {
            name: _SenderHistory(first=row[0], last=row[1], count=int(row[2]))
            for name, row in rows("senders", 3).items()
        }
        for name, target in (("held", self.held), ("activity", self.activity)):
            target.clear()
            items = state.get(name)
            if isinstance(items, list):
                target.extend(item for item in items if isinstance(item, dict))
        if state and self.trust_contacts and (not isinstance(version, int) or version < 3):
            # Said once, where the user looks for what RichGuard did.
            self._note("contact_trust_changed")
            self._mark()

    # ── user actions ─────────────────────────────────────────────────────

    def action(self, op: str, **body: Any) -> dict[str, Any]:
        """Run one user action. Raises ValueError for bad input or an unknown ``op``."""
        handler = getattr(self, f"_do_{op}", None) if op.isidentifier() else None
        if handler is None:
            raise ValueError("Unknown action")
        try:
            result = handler(**body)
        except TypeError as exc:
            raise ValueError(f"Bad arguments for {op}: {exc}") from exc
        self._mark()
        return result or {}

    def _existing(self, key: str, kind: BlockKind | None = None) -> Block:
        block = self.blocks.get(key)
        if block is None or (kind is not None and block.kind != kind):
            raise ValueError("That block no longer exists")
        return block

    def _do_unblock(self, key: str, suppress_seconds: int = SUPPRESS_SECONDS) -> dict[str, Any]:
        block = self.blocks.pop(key, None)
        if block is not None:
            self._note("block_removed", key=key, kind=block.kind)
            if block.source in _REPEAT_SOURCES:
                self._release(block)
                return {"key": key}
            if block.source == "lockdown":  # your own: nothing would put it back
                return {"key": key}
        # Otherwise the same evidence would put it straight back.
        self.suppressed[key] = self._clock() + suppress_seconds
        return {"key": key}

    def _do_lockdown(self, minutes: int = 0, keep: bool = False) -> dict[str, Any]:
        """Start a lockdown for ``minutes``, or with ``keep`` until it is ended.
        Neither ends the one in force."""
        if minutes > MAX_LOCKDOWN_MINUTES:
            raise ValueError("A lockdown can last at most 24 hours, unless you keep it")
        ended = self.blocks.pop(LOCKDOWN_KEY, None)
        if minutes <= 0 and not keep:
            if ended is not None:
                self._note("lockdown_ended")
                if ended.source == "auto_lockdown":
                    # Ended by hand: the same flood must not start it again at once.
                    self.suppressed[LOCKDOWN_KEY] = self._clock() + SUPPRESS_SECONDS
            return {"active": False}
        self.suppressed.pop(LOCKDOWN_KEY, None)
        self._add_block(
            LOCKDOWN_KEY,
            "lockdown",
            None,
            "lockdown",
            "lockdown",
            detail={} if keep else {"minutes": minutes},
            ttl=PERMANENT_SECONDS if keep else minutes * 60,
            kept=bool(keep),
        )
        return {"active": True, "known": len(self.known_names())}

    def _do_block_hop(
        self,
        hop: str,
        ttl_seconds: int | None = None,
        match: str | None = None,
        channel: str | None = None,
        keep: bool = False,
    ) -> dict[str, Any]:
        """Block a repeater: on one protected channel, or on all of them without
        ``channel``. ``keep`` leaves it in place until it is removed."""
        hop_hash = normalise_hop(hop)
        if match is not None and match not in _HOP_MODES:
            raise ValueError("Unknown matching mode")
        scope = channel.strip().upper() if channel else None
        if scope is not None and scope not in {c.key for c in self.config.channels}:
            raise ValueError("That channel is not protected")
        key = f"hop:{hop_hash}"
        self.suppressed.pop(key, None)
        self.allow_hops = {a for a in self.allow_hops if not hops_related(a, hop_hash)}
        self.blocks.pop(key, None)
        self._add_block(
            key,
            "hop",
            hop_hash,
            "manual",
            "manual",
            channel=scope,
            ttl=PERMANENT_SECONDS if keep else ttl_seconds,
            match=cast("HopMatch | None", match),
            kept=bool(keep),
        )
        self._learn_paths(self.events)
        return {"key": key}

    def _manual_text(
        self, text: str, channel: str, reason: str, ttl: int | None, keep: bool
    ) -> dict[str, Any]:
        if len(text) < MANUAL_TEXT_MIN_CHARS:
            raise ValueError(
                f"Use at least {MANUAL_TEXT_MIN_CHARS} characters of the spam message: "
                "RichGuard blocks spam messages, not single words or names"
            )
        key = text_key(text)
        self.suppressed.pop(key, None)
        self.blocks.pop(key, None)
        self._add_block(
            key,
            "text",
            text,
            reason,
            "manual",
            channel=channel.upper(),
            ttl=PERMANENT_SECONDS if keep else ttl,
            kept=bool(keep),
        )
        return {"key": key, "text": text}

    def _do_block_text(
        self, text: str, channel: str, ttl_seconds: int | None = None, keep: bool = False
    ) -> dict[str, Any]:
        return self._manual_text(text.strip(), channel, "manual", ttl_seconds, keep)

    def pattern_channel(self, channel: str | None) -> str | None:
        """The channel a pattern is for, None for all of them; ValueError when
        RichGuard does not read it."""
        key = channel.strip().upper() if channel else None
        if key is not None and key not in self.config.detected_channels():
            raise ValueError("That channel is not protected, or RichGuard does not read it")
        return key

    def _do_block_pattern(
        self,
        pattern: str,
        channel: str | None = None,
        ttl_seconds: int | None = None,
        keep: bool = False,
        everyone: object = False,
        observe: object = False,
    ) -> dict[str, Any]:
        """Block messages a regular expression is found in: on one channel, or on
        every channel RichGuard reads without ``channel``. ``keep`` leaves it in
        place until it is removed; otherwise it ends within a week. ``everyone``
        also stops known people, trusted names and trusted contacts. ``observe`` makes
        no rule of it: matches are marked as spam here and still forwarded. For both
        only ``True`` itself counts. The same pattern on the same channel replaces the earlier
        block, whichever it was. The runtime first checks it against stored messages (``SpamGuardRuntime.try_pattern``)."""
        pattern = clean_text_pattern(pattern)
        scope = self.pattern_channel(channel)
        for allowed in self.allow_texts:
            if pattern_matches(pattern, allowed):
                raise ValueError(f"This pattern matches an allowed text: {allowed}")
        everyone = everyone is True
        key = pattern_block_key(pattern, scope)
        self.suppressed.pop(key, None)
        self.blocks.pop(key, None)
        self._add_block(
            key,
            "pattern",
            pattern,
            "manual",
            "manual",
            channel=scope,
            ttl=PERMANENT_SECONDS if keep else ttl_seconds,
            kept=bool(keep),
            everyone=everyone,
            observe=observe is True,
        )
        return {"key": key, "pattern": pattern}

    def _do_mark_spam(
        self,
        text: str,
        channel: str,
        ttl_seconds: int | None = None,
        sender: str = "",
        keep: bool = False,
    ) -> dict[str, Any]:
        if sender and self.is_known(sender):
            raise ValueError(
                f"{sender} is someone RichGuard knows, so it does not block what they say. "
                "If they keep repeating it, the repeat guard already slows that down"
            )
        length = max(self.tunables.text_rule_chars, MANUAL_TEXT_MIN_CHARS)
        piece = middle_piece(text, length)
        if len(piece) < MANUAL_TEXT_MIN_CHARS:
            piece = middle_piece(text, length, whole_words=False)
        return self._manual_text(piece, channel, "marked_spam", ttl_seconds, keep)

    def _do_not_spam(self, sender: str = "", matched: str | None = None) -> dict[str, Any]:
        if sender:
            self.allow_senders.add(sender)
            self.deny_senders.discard(sender)
        if matched:
            # It would have blocked a genuine message: auto_protect waits for the user.
            self.genuine_marks = [*self.genuine_marks, self._clock()][-MAX_GENUINE_MARKS:]
        block = self.blocks.get(matched) if matched else None
        removed = False
        if matched and block is not None and block.kind in ("text", "words"):
            del self.blocks[matched]
            self.suppressed[matched] = self._clock() + SUPPRESS_SECONDS
            removed = True
        self._note("not_spam", sender=sender, key=matched)
        return {"sender": sender, "removed": removed, "kind": block.kind if block else None}

    def _do_watch_again(self) -> None:
        """auto_protect: start counting again from now."""
        self.watch_since = self._clock()
        self._note("watch_again")
        self._mark()

    def _do_extend(self, key: str, seconds: int = 3600, permanent: bool = False) -> dict[str, Any]:
        """Add time to a block, or with ``permanent`` keep it until it is removed."""
        block = self._existing(key)
        now = self._clock()
        if permanent:
            block.kept = True
            block.expires = now + PERMANENT_SECONDS
        else:
            block.expires = max(block.expires, now) + seconds
        self._cap(block)
        if block.source == "dedupe":
            block.source = "manual"
        return {"key": key, "expires": block.expires}

    def _do_block_action(self, key: str, observe: bool) -> None:
        self._existing(key).observe = bool(observe)

    def _do_hop_mode(self, key: str, match: str | None = None) -> None:
        block = self._existing(key, "hop")
        if match is not None and match not in _HOP_MODES:
            raise ValueError("Unknown matching mode")
        block.match = cast("HopMatch | None", match)
        self._cap(block)
        self._learn_paths(self.events)

    def _do_forget_path(self, key: str, path: str) -> None:
        block = self._existing(key, "hop")
        if path in block.paths:
            block.paths.remove(path)
            block.ignored_paths.append(path)

    def _do_allow_origin(self, key: str, hop: str) -> None:
        block = self._existing(key, "suffix")
        hop_hash = normalise_hop(hop)
        if hop_hash not in block.user_allowed:
            block.user_allowed.append(hop_hash)

    def _do_unallow_origin(self, key: str, hop: str) -> None:
        block = self._existing(key, "suffix")
        hop_hash = normalise_hop(hop)
        if hop_hash in block.user_allowed:
            block.user_allowed.remove(hop_hash)

    def _do_allow_hop(self, hop: str) -> None:
        hop_hash = normalise_hop(hop)
        self.allow_hops.add(hop_hash)
        for key in [
            k for k, b in self.blocks.items() if b.kind == "hop" and hops_related(b.value, hop_hash)
        ]:
            del self.blocks[key]

    def _do_unallow_hop(self, hop: str) -> None:
        self.allow_hops.discard(hop.strip().upper())

    def _do_forget_known(self, name: str) -> None:
        """Count someone as new again: off the known list, their usual repeaters
        forgotten, and no longer trusted."""
        if name not in self.known and name not in self.allow_senders:
            raise ValueError("That name is not on the list")
        self.known.pop(name, None)
        self.homes.pop(name, None)
        self.allow_senders.discard(name)
        self._note("known_forgotten", sender=name)
        self._mark()

    def _do_allow_sender(self, sender: str) -> None:
        if not sender.strip():
            raise ValueError("Enter a name")
        self.allow_senders.add(sender)
        self.deny_senders.discard(sender)

    def _do_add_known(self, sender: str) -> dict[str, Any]:
        """Make a name Known at once, whether or not learning is on."""
        if not sender.strip():
            raise ValueError("Enter a name")
        if sender in self.deny_senders:
            raise ValueError("That name is on Never-trusted names; remove it there first")
        now = self._clock()
        entry = self.known.get(sender)
        first = entry[0] if entry else now
        count = max(entry[2] if entry else 0, self.tunables.known_min_msgs)
        self.known[sender] = [first, now, count]
        self._note("known_added", sender=sender)
        self._mark()
        return {"sender": sender, "known": True}

    def _do_unallow_sender(self, sender: str) -> None:
        self.allow_senders.discard(sender)

    def _do_deny_sender(self, sender: str) -> None:
        """Never trust this name: off the trusted and known lists, and never
        learnt again while it is listed."""
        if not sender.strip():
            raise ValueError("Enter a name")
        self.deny_senders.add(sender)
        self.allow_senders.discard(sender)
        self.known.pop(sender, None)
        self.homes.pop(sender, None)
        self._note("sender_denied", sender=sender)
        self._mark()

    def _do_undeny_sender(self, sender: str) -> None:
        self.deny_senders.discard(sender)

    def _do_allow_text(self, text: str) -> None:
        text = text.strip()
        if len(text) < 3:
            raise ValueError("Enter at least 3 characters")
        self.allow_texts.add(text)
        low = text.casefold()
        for key in [
            k
            for k, b in self.blocks.items()
            if (b.kind == "text" and low in b.value.casefold())
            or (b.kind == "pattern" and pattern_matches(b.value, text))
        ]:
            del self.blocks[key]

    def _do_unallow_text(self, text: str) -> None:
        self.allow_texts.discard(text.strip())

    def _do_clear_auto(self) -> None:
        now = self._clock()
        for key, block in list(self.blocks.items()):
            if block.source in ("manual", "lockdown"):
                continue
            del self.blocks[key]
            # Otherwise the same evidence would put it straight back.
            if block.source in _REPEAT_SOURCES:
                self._release(block)
            else:
                self.suppressed[key] = now + SUPPRESS_SECONDS
        self._note("cleared_auto")

    def _do_clear_suppressed(self) -> None:
        self.suppressed.clear()

    def _do_clear_held(self) -> None:
        self.held.clear()

    def _do_clear_messages(self) -> None:
        self._hidden_through = self.events[-1] if self.events else None

    def _do_forget_source(self, hop: str) -> None:
        """Take a repeater off the spam sources list. New spam through it lists it again."""
        code = hop.strip().upper()
        for hour in self.hours.values():
            hour["hops"].pop(code, None)
            hour["last"].pop(code, None)

    def _do_reset_learned(self) -> None:
        """Forget everything learnt: blocks, known names, routes, history and lists.

        The settings, with their exception lists, are not touched.
        """
        self.load({})
        self.events.clear()
        self.campaigns = {}
        self._flagged.clear()
        self._hidden_through = None
        self._sim_shingles.clear()
        self._sim_links.clear()
        self._shared_cache.clear()
        self._note("reset_learned")
