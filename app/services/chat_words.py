"""Learn from chat: build channel finder wordlists from words in channel chat.

Two ways in:

* Live learning (off by default). Every ``TICK_SECONDS`` the learner reads the
  channel messages stored since its cursor. A word that no custom wordlist
  holds yet is either added straight to the chosen wordlist (mode ``auto``) or
  held in ``chat_words`` for the user to approve (mode ``review``). Switching
  it on moves the cursor to the newest message, so it learns from chat as it
  comes in.
* A one-off scan of stored chat over a time range, returned for the user to
  pick from (``scan``); nothing is stored until the user adds words.

Only received channel messages are read: no direct messages and none of the
user's own. Channels on the exclude list (``#coredrive`` and ``#wardrive`` by
default) are skipped. Read only: nothing here sends on the radio.
"""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, replace

from app.chat_words import (
    channel_match_key,
    extract_channel_mentions,
    extract_words,
    fold_diacritics,
    message_body,
)
from app.perf.recorders import loops as perf_loops
from app.repository.chat_words import ChannelMessageRow, ChatWordsRepository, LearnerConfig
from app.repository.wordlists import WordlistRepository
from app.wordlist_normalize import normalize_word

logger = logging.getLogger(__name__)

TICK_SECONDS = 30
FIRST_TICK_SECONDS = 20
PAGE_SIZE = 2000
DEFAULT_LIST_NAME = "From chat"
SCAN_RESULT_LIMIT = 5000
MENTION_PAGES_PER_TICK = 25
MESSAGE_CLIP = 200
# A live pass reads a message once it is this old, so a filter that flags
# messages a little after they arrive (Spam Guard) has had its say.
SETTLE_SECONDS = 150
# New words taken from chat per hour, new ``#channel`` names per hour in which
# their message arrived, and how many words may wait for review. Past a limit
# the most used words go first.
NEW_WORDS_PER_HOUR = 300
NEW_MENTIONS_PER_HOUR = 300
MAX_PENDING_WORDS = 5000
# How many different ``#channel`` names are counted in all. Past it only the
# names already there count on.
MAX_MENTION_NAMES = 5000
_HOUR_SECONDS = 3600


class HourBudget:
    """How many new items may still be taken this hour. In memory."""

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self._taken: list[tuple[int, int]] = []

    def reset(self) -> None:
        self._taken.clear()

    def left(self, now: int) -> int:
        self._taken = [(ts, n) for ts, n in self._taken if now - ts < _HOUR_SECONDS]
        return max(0, self.limit - sum(n for _, n in self._taken))

    def take(self, count: int, now: int) -> None:
        if count > 0:
            self._taken.append((now, count))


def _settled(rows: list[ChannelMessageRow], now: int) -> list[ChannelMessageRow]:
    """The rows up to the first one that is too young to read yet.

    A row dated after now (stored while the clock ran ahead) is not young: it
    is read, or it would hold everything behind it until that time comes.
    """
    cutoff = now - SETTLE_SECONDS
    for index, row in enumerate(rows):
        if cutoff < row.received_at <= now:
            return rows[:index]
    return rows


class ArrivalBudget:
    """New items per hour in which their message arrived. In memory.

    Counted by the hour of arrival, not by the hour in which the pass runs: a
    first pass over weeks of stored chat takes a few names from each hour and
    loses none, while a burst inside one hour is held to the limit whenever it
    is read.
    """

    def __init__(self, limit: int) -> None:
        self.limit = limit
        self._taken: dict[int, int] = {}

    def reset(self) -> None:
        self._taken.clear()

    def take(self, received_at: int) -> bool:
        """Whether an item that arrived at ``received_at`` still fits; counts it if so."""
        hour = received_at // _HOUR_SECONDS
        if self._taken.get(hour, 0) >= self.limit:
            return False
        if len(self._taken) > 50_000:  # years of hours; start over rather than grow
            self._taken.clear()
        self._taken[hour] = self._taken.get(hour, 0) + 1
        return True


class BloomFilter:
    """Set membership in about 2 bytes per word: no false negatives, ~0.1% false positives.

    Custom wordlists can be large uploads; a Python set of them would take far
    more memory. A false positive only means a new word is not learned.
    """

    HASHES = 7

    def __init__(self, expected: int):
        self.bits = max(1 << 16, expected * 16)
        self.array = bytearray((self.bits + 7) // 8)

    def _positions(self, word: str):
        # hash() is salted per process, which is fine: the filter lives in memory only.
        h1 = hash(word)
        h2 = hash((word, 1)) | 1
        for i in range(self.HASHES):
            yield (h1 + i * h2) % self.bits

    def add(self, word: str) -> None:
        for pos in self._positions(word):
            self.array[pos >> 3] |= 1 << (pos & 7)

    def __contains__(self, word: str) -> bool:
        return all(self.array[pos >> 3] & (1 << (pos & 7)) for pos in self._positions(word))


@dataclass
class Candidate:
    word: str
    mentions: int
    last_seen: int
    channel: str | None


def _collect(
    rows: list[ChannelMessageRow],
    excluded: set[str],
    is_known,
    into: dict[str, Candidate],
) -> None:
    for row in rows:
        if channel_match_key(row.channel_name) in excluded:
            continue
        for word in extract_words(message_body(row.text, row.sender_name)):
            if is_known(word):
                continue
            found = into.get(word)
            if found is None:
                into[word] = Candidate(word, 1, row.received_at, row.channel_name)
            else:
                found.mentions += 1
                if row.received_at >= found.last_seen:
                    found.last_seen = row.received_at
                    found.channel = row.channel_name or found.channel


class ChatWordLearner:
    def __init__(self) -> None:
        self._task: asyncio.Task | None = None
        self._lock = asyncio.Lock()
        self._known: BloomFilter | None = None
        self._known_signature: tuple | None = None
        # Time of the last live pass, kept in memory: a pass that changes
        # nothing writes no row (it runs every 30 s, also while switched off).
        self._last_run_at: int | None = None
        self._word_budget = HourBudget(NEW_WORDS_PER_HOUR)
        self._mention_budget = ArrivalBudget(NEW_MENTIONS_PER_HOUR)

    def reset(self) -> None:
        self._word_budget.reset()
        self._mention_budget.reset()
        self._known = None
        self._known_signature = None
        self._last_run_at = None

    def last_run_at(self, stored: int | None) -> int | None:
        """The newer of the stored and the in-memory last-pass time."""
        if self._last_run_at is None:
            return stored
        return max(stored or 0, self._last_run_at)

    # --- known words ------------------------------------------------------

    async def _known_words(self) -> BloomFilter:
        """Every word in every custom wordlist, rebuilt when a list changes."""
        lists = await WordlistRepository.list_all()
        signature = tuple(sorted((w["id"], w["entry_count"], w["size_bytes"]) for w in lists))
        if self._known is None or signature != self._known_signature:
            bloom = BloomFilter(sum(int(w["entry_count"]) for w in lists))
            for meta in lists:
                for word in await WordlistRepository.read_words(int(meta["id"])) or []:
                    bloom.add(word)
            self._known = bloom
            self._known_signature = signature
        return self._known

    def _note_added(self, words: list[str], signature_after: tuple | None) -> None:
        """Words just appended to a list: known now, without a rebuild."""
        if self._known is None:
            return
        for word in words:
            self._known.add(word)
        if signature_after is not None:
            self._known_signature = signature_after

    async def _signature(self) -> tuple:
        lists = await WordlistRepository.list_all()
        return tuple(sorted((w["id"], w["entry_count"], w["size_bytes"]) for w in lists))

    async def _is_known_fn(self) -> tuple[BloomFilter, dict[str, str]]:
        bloom = await self._known_words()
        held = await ChatWordsRepository.held_words()
        return bloom, held

    # --- adding words -----------------------------------------------------

    async def _target_list(self, wordlist_id: int | None, new_name: str | None) -> int:
        """The wordlist to add to: the given one, else a new one.

        Without a name the new list is "From chat", and an existing list of
        that name is reused rather than made twice.
        """
        if wordlist_id is not None and await WordlistRepository.get(wordlist_id) is not None:
            return wordlist_id
        name = (new_name or "").strip()
        if not name:
            for meta in await WordlistRepository.list_all():
                if meta["name"] == DEFAULT_LIST_NAME:
                    return int(meta["id"])
            name = DEFAULT_LIST_NAME
        meta = await WordlistRepository.create(name, [])
        return int(meta["id"])

    async def add_words(
        self, words: list[str], wordlist_id: int | None, new_name: str | None
    ) -> tuple[int, list[str]]:
        """Add words to a wordlist (a new one when ``wordlist_id`` is None).

        Returns the list id and the words it did not hold yet. The words leave
        the review list either way.
        """
        clean: list[str] = []
        for raw in words:
            word = normalize_word(fold_diacritics(raw))
            if word and word not in clean:
                clean.append(word)
        async with self._lock:
            target = await self._target_list(wordlist_id, new_name)
            added = await WordlistRepository.append_words(target, clean) or []
            await ChatWordsRepository.forget(clean)
            self._note_added(added, await self._signature())
        return target, added

    async def reject(self, words: list[str]) -> None:
        clean = [w for w in (normalize_word(fold_diacritics(raw)) for raw in words) if w]
        await ChatWordsRepository.reject(clean)

    # --- settings ---------------------------------------------------------

    async def update_config(
        self,
        *,
        enabled: bool | None = None,
        mode: str | None = None,
        wordlist_id: int | None = None,
        clear_wordlist: bool = False,
        exclude_channels: list[str] | None = None,
        mentions_enabled: bool | None = None,
    ) -> LearnerConfig:
        async with self._lock:
            config = await ChatWordsRepository.get_config()
            if enabled is not None:
                if enabled and not config.enabled:
                    # Learn from chat that arrives from now on.
                    config.cursor_id = await ChatWordsRepository.max_message_id()
                config.enabled = enabled
            if mode is not None:
                config.mode = "auto" if mode == "auto" else "review"
            if clear_wordlist:
                config.wordlist_id = None
            elif wordlist_id is not None:
                config.wordlist_id = wordlist_id
            if exclude_channels is not None:
                config.exclude_channels = exclude_channels
            if mentions_enabled is not None:
                config.mentions_enabled = mentions_enabled
            await ChatWordsRepository.save_config(config)
            return config

    @staticmethod
    async def _hidden_senders() -> tuple[list[str] | None, list[str] | None]:
        """Keys and names whose messages chat hides: they teach nothing either."""
        from app.repository import AppSettingsRepository
        from app.services.bot_lists import bot_lists

        await bot_lists.ensure_loaded()
        return await bot_lists.hidden_senders(await AppSettingsRepository.get())

    # --- live learning ----------------------------------------------------

    async def learn_once(self) -> int:
        """One live pass: count new ``#channel`` mentions, then learn new words.

        Returns how many words were added or held for review.
        """
        async with self._lock:
            config = await ChatWordsRepository.get_config()
            before = replace(config, exclude_channels=list(config.exclude_channels))
            if config.mentions_enabled:
                await self._track_mentions(config)
            total = await self._learn(config) if config.enabled else 0
            self._last_run_at = int(time.time())
            # Write only when the pass moved a cursor or a count.
            if config != before:
                config.last_run_at = self._last_run_at
                await ChatWordsRepository.save_config(config)
            return total

    async def _track_mentions(self, config: LearnerConfig) -> int:
        """Count ``#channel`` mentions in chat after the mention cursor.

        The first run reads all stored chat, ``MENTION_PAGES_PER_TICK`` pages a
        tick, so a large history does not hold the loop. Received channel
        messages on any channel count, except the ones a filter flagged and
        the ones of blocked senders. New names are limited per hour of arrival
        (``ArrivalBudget``).
        """
        recorded = 0
        now = int(time.time())
        blocked_keys, blocked_names = await self._hidden_senders()
        for _ in range(MENTION_PAGES_PER_TICK):
            page = await ChatWordsRepository.channel_messages(
                after_id=config.mentions_cursor_id,
                limit=PAGE_SIZE,
                blocked_keys=blocked_keys,
                blocked_names=blocked_names,
            )
            rows = _settled(page, now)
            if not rows:
                break
            found: dict[str, tuple[int, int, str | None, str]] = {}
            # When each name came by, one time per hour of arrival, oldest first.
            seen_at: dict[str, list[int]] = {}
            for row in rows:
                body = message_body(row.text, row.sender_name)
                for name in extract_channel_mentions(body):
                    count = found[name][0] + 1 if name in found else 1
                    found[name] = (count, row.received_at, row.channel_name, body[:MESSAGE_CLIP])
                    times = seen_at.setdefault(name, [])
                    if not times or times[-1] // _HOUR_SECONDS != row.received_at // _HOUR_SECONDS:
                        times.append(row.received_at)
            found = await self._within_mention_budget(found, seen_at)
            await ChatWordsRepository.record_mentions(found)
            recorded += sum(v[0] for v in found.values())
            config.mentions_cursor_id = rows[-1].id
            if len(page) < PAGE_SIZE or len(rows) < len(page):
                break
            await asyncio.sleep(0)
        return recorded

    async def _within_mention_budget(
        self, found: dict[str, tuple[int, int, str | None, str]], seen_at: dict[str, list[int]]
    ) -> dict[str, tuple[int, int, str | None, str]]:
        """Names already counted, plus the new ones there is room for.

        A new name fits when one of the hours it came by in still takes one,
        and while fewer than ``MAX_MENTION_NAMES`` names are counted in all.
        The names used most in these messages go first.
        """
        if not found:
            return found
        known = await ChatWordsRepository.known_mention_names(list(found))
        fresh = sorted((n for n in found if n not in known), key=lambda n: (-found[n][0], n))
        room = max(0, MAX_MENTION_NAMES - await ChatWordsRepository.mention_name_count())
        keep = set(known)
        for name in fresh:
            if room <= 0:
                break
            if any(self._mention_budget.take(at) for at in seen_at[name]):
                keep.add(name)
                room -= 1
        return {name: value for name, value in found.items() if name in keep}

    async def _learn(self, config: LearnerConfig) -> int:
        bloom, held = await self._is_known_fn()
        excluded = {channel_match_key(name) for name in config.exclude_channels}

        def is_known(word: str) -> bool:
            # A pending word is not "known": a later message adds to its count.
            return held.get(word) == "rejected" or word in bloom

        total = 0
        now = int(time.time())
        blocked_keys, blocked_names = await self._hidden_senders()
        while True:
            page = await ChatWordsRepository.channel_messages(
                after_id=config.cursor_id,
                limit=PAGE_SIZE,
                blocked_keys=blocked_keys,
                blocked_names=blocked_names,
            )
            rows = _settled(page, now)
            if not rows:
                break
            found: dict[str, Candidate] = {}
            _collect(rows, excluded, is_known, found)
            found = self._within_word_budget(found, held, config.mode, now)
            if found:
                words = list(found)
                if config.mode == "auto":
                    target = await self._target_list(config.wordlist_id, None)
                    config.wordlist_id = target
                    added = await WordlistRepository.append_words(target, words) or []
                    await ChatWordsRepository.forget(words)
                    self._note_added(added, await self._signature())
                    config.words_added += len(added)
                    total += len(added)
                else:
                    await ChatWordsRepository.hold(
                        {c.word: (c.mentions, c.last_seen, c.channel) for c in found.values()}
                    )
                    total += sum(1 for w in words if w not in held)
                    for word in words:
                        held.setdefault(word, "pending")
            config.cursor_id = rows[-1].id
            if len(page) < PAGE_SIZE or len(rows) < len(page):
                break
            await asyncio.sleep(0)
        if total:
            logger.info("Learn from chat: %d new word(s) (%s)", total, config.mode)
        return total

    def _within_word_budget(
        self, found: dict[str, Candidate], held: dict[str, str], mode: str, now: int
    ) -> dict[str, Candidate]:
        """Words already waiting for review, plus as many new ones as there is room for.

        Room is what this hour still takes and, in review mode, what the review
        list still holds. The words used most in these messages go first.
        """
        fresh = sorted(
            (c for c in found.values() if c.word not in held),
            key=lambda c: (-c.mentions, -c.last_seen, c.word),
        )
        room = self._word_budget.left(now)
        if mode != "auto":
            pending = sum(1 for status in held.values() if status == "pending")
            room = min(room, max(0, MAX_PENDING_WORDS - pending))
        taken = {c.word for c in fresh[:room]}
        self._word_budget.take(len(taken), now)
        return {w: c for w, c in found.items() if w in taken or w in held}

    # --- one-off scan -----------------------------------------------------

    async def scan(self, hours: int | None) -> tuple[list[Candidate], int, int]:
        """Words in stored channel chat that no custom wordlist holds.

        ``hours`` None reads all stored chat. Rejected words are left out;
        pending ones are included. Returns the candidates (most used first,
        at most ``SCAN_RESULT_LIMIT``), the total found and the messages read.
        """
        config = await ChatWordsRepository.get_config()
        bloom, held = await self._is_known_fn()
        excluded = {channel_match_key(name) for name in config.exclude_channels}
        since = int(time.time()) - hours * 3600 if hours else None

        def is_known(word: str) -> bool:
            return held.get(word) == "rejected" or word in bloom

        found: dict[str, Candidate] = {}
        scanned = 0
        cursor = 0
        blocked_keys, blocked_names = await self._hidden_senders()
        while True:
            rows = await ChatWordsRepository.channel_messages(
                after_id=cursor,
                limit=PAGE_SIZE,
                since=since,
                blocked_keys=blocked_keys,
                blocked_names=blocked_names,
            )
            if not rows:
                break
            scanned += len(rows)
            _collect(rows, excluded, is_known, found)
            cursor = rows[-1].id
            if len(rows) < PAGE_SIZE:
                break
            await asyncio.sleep(0)
        ordered = sorted(found.values(), key=lambda c: (-c.mentions, -c.last_seen, c.word))
        return ordered[:SCAN_RESULT_LIMIT], len(ordered), scanned

    # --- loop -------------------------------------------------------------

    async def _loop(self) -> None:
        delay = FIRST_TICK_SECONDS
        while True:
            try:
                await asyncio.sleep(delay)
                delay = TICK_SECONDS
                with perf_loops.tick("chat_words", TICK_SECONDS):
                    await self.learn_once()
            except asyncio.CancelledError:
                logger.info("Learn from chat task cancelled")
                break
            except Exception:
                logger.exception("Error in the Learn from chat loop")

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())
            logger.info("Started Learn from chat loop")

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None


chat_word_learner = ChatWordLearner()
