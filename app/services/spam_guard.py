"""Spam Guard runtime: feeds the detector, stores it, flags chat, applies rules.

The detector (``app/spam``) is pure. This module is its only owner: it feeds it
every new channel message on a protected channel, runs ``decide``, writes the
spam flag on stored messages, renders the blocks as rules for the forwarding
backend, and keeps the detector's state in the database.

Backend: the host repeater's policy engine on a companion radio. When the
connected radio is an OpenHop node the host repeater does not run and the node
forwards on its own, so the rules are synced into its policy through its API
(``spam_backend_openhop``). Exactly one backend holds our rules at a time.

Nothing here transmits. Protect mode only withholds forwards: on the host
repeater only when it is armed, on an OpenHop node once the rules are synced.

Writes to disk follow the same policy as the reference implementation: at once
for important changes (a real block, a newly known name, a user action),
otherwise at most every few minutes, and at shutdown.
"""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Callable, Iterable
from dataclasses import asdict, dataclass
from typing import Any

from pydantic import ValidationError

from app.channel_constants import PUBLIC_CHANNEL_KEY
from app.perf.recorders import loops as perf_loops
from app.repository import AppSettingsRepository, ContactRepository, MessageRepository
from app.repository.spam import (
    SpamEvidenceRepository,
    SpamGuardConfigRepository,
    SpamGuardStateRepository,
)
from app.services.host_repeater import host_repeater
from app.services.host_repeater_engine import lora_airtime_ms
from app.services.host_repeater_link import radio_snapshot
from app.services.policy_verdict import policy_verdicts
from app.services.spam_backend_host import HostBackend
from app.services.spam_backend_openhop import FAILURES_BAD, OpenHopBackend
from app.spam.detector import (
    CAMPAIGN_REGULARS,
    DecideResult,
    Event,
    SpamDetector,
)
from app.spam.evidence import label_record, message_record
from app.spam.patterns import clean_text_pattern, pattern_matches
from app.spam.rules import RuleSet, render
from app.spam.settings import (
    PRESETS,
    ProtectedChannel,
    SpamConfig,
    SpamTunables,
    clamp_overrides,
    effective,
)
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

TICK_SECONDS = 30.0
RECENT_MESSAGES = 100
RECENT_ACTIVITY = 100
# The host engine judges a frame shortly after its message was ingested. A
# decide() that is not that message's own (tick, user action) treats a message
# this young as not judged yet. Message times are whole seconds.
FRESH_FRAME_SECONDS = 3.0
# Unimportant changes (duplicate-suppression blocks, counters) wait this long.
LAZY_FLUSH_SECONDS = 300.0
# Chat stored in this window teaches a fresh start its first known people.
SEED_KNOWN_SECONDS = 86400
# Contacts counted as trusted, at most: those the user has a relationship with
# (``ContactRepository.related_client_names``). The host repeater carries the
# names inside its rules, so the list has to stay bounded.
MAX_CONTACT_SENDERS = 2000
# Trying a pattern on stored messages: how far back, how many at most, how long it
# may take, and how many examples come back. Newest first.
TRY_DAYS = 7
TRY_MESSAGES = 20_000
TRY_SECONDS = 2.0
TRY_SAMPLES = 20
# A pattern found in messages of this many people Spam Guard knows is ordinary
# chat (the number that also ends a campaign block, ``CAMPAIGN_REGULARS``).
TRY_KNOWN_PEOPLE = CAMPAIGN_REGULARS
# Why a settings document cannot be saved for the connected radio: code and
# sentence. The settings route answers the sentence, the filter library the code.
REFUSALS = {
    "openhop_starts_at": "OpenHop cannot match on the first hop; pick another repeater match mode",
}


@dataclass(frozen=True)
class MessageVerdict:
    """What Spam Guard made of one arriving channel message, for its chat row."""

    spam: bool = False
    # Caught by duplicate suppression: a repeat, shown with its own marker.
    duplicate: bool = False


def default_config() -> SpamConfig:
    """Never saved yet: Monitor mode, reading the Public channel only."""
    return SpamConfig(channels=[ProtectedChannel(key=PUBLIC_CHANNEL_KEY, name="Public")])


def split_path(path: str | None, hop_count: int | None) -> list[str]:
    """A stored path (hex) as a list of hop hashes, at the packet's hash width."""
    if not path or hop_count == 0:
        return []
    try:
        raw = bytes.fromhex(path)
    except ValueError:
        return []
    width = len(raw) // hop_count if hop_count and len(raw) % hop_count == 0 else 1
    if width not in (1, 2, 3):
        width = 1
    return [raw[i : i + width].hex().upper() for i in range(0, len(raw), width)]


class SpamGuardRuntime:
    def __init__(
        self, *, clock: Callable[[], float] = time.time, openhop: OpenHopBackend | None = None
    ) -> None:
        self._clock = clock
        self.enabled = False
        self.loaded = False
        self.version = 0
        self.config = default_config()
        self.detector = SpamDetector(self.config, clock=clock)
        self.host = HostBackend()
        self.openhop = openhop or OpenHopBackend()
        # A sync finishes on its own time; the page follows it through the summary.
        self.openhop.on_change = self.broadcast
        # The packet feed judges packets with the policy as the sync last saw it.
        self.openhop.on_policy = policy_verdicts.update
        self._backend: str | None = None
        self.load_error: str | None = None
        self.last_message_at: float | None = None
        self.last_error: str | None = None
        # Names the bot lists want kept off the air (``BotListService`` hands them over).
        self.bot_senders: tuple[str, ...] = ()
        self._channel_keys: frozenset[str] = frozenset()
        self._detect_keys: frozenset[str] = frozenset()
        self._channel_names: dict[str, str] = {}
        self._lock = asyncio.Lock()
        self._dirty = False
        self._saved_at = 0.0
        self._tick_task: asyncio.Task[None] | None = None
        self._index_channels()

    # ── lifecycle ────────────────────────────────────────────────────────

    def _index_channels(self) -> None:
        self._channel_keys = frozenset(channel.key for channel in self.config.channels)
        # Bots-only channels (``detect`` off) stay protected for the bot rule
        # but are not read by the detector.
        self._detect_keys = frozenset(self.config.detected_channels())
        self._channel_names = {channel.key: channel.name for channel in self.config.channels}

    async def load(self) -> None:
        settings = await AppSettingsRepository.get()
        stored = await SpamGuardConfigRepository.get()
        self.load_error = None
        if stored is None:
            self.version, self.config = 0, default_config()
        else:
            version, data = stored
            if isinstance(data, dict) and "overrides" in data:
                data = {**data, "overrides": clamp_overrides(data["overrides"])}
            try:
                config = SpamConfig.model_validate(data)
            except ValidationError as exc:
                # Which fields, not their values: a value can be a channel key.
                fields = sorted(
                    {".".join(str(part) for part in error["loc"]) for error in exc.errors()}
                )
                logger.warning(
                    "Stored Spam Guard settings are invalid; using defaults (fields: %s)",
                    ", ".join(fields) or "whole document",
                )
                self.load_error = str(exc)
                config = default_config()
            self.version, self.config = version, config
        self.detector = SpamDetector(self.config, clock=self._clock)
        state = await SpamGuardStateRepository.get()
        if state:
            self.detector.load(state)
        else:
            await self._seed_known()
        await self._read_contacts()
        self._index_channels()
        self._saved_at = self._clock()
        self.loaded = True
        await self.set_enabled(settings.spam_guard_enabled)

    async def _seed_known(self) -> None:
        """Learn the first known people from the chat stored in the last day."""
        since = int(self._clock()) - SEED_KNOWN_SECONDS
        try:
            rows = await MessageRepository.channel_sender_counts(
                sorted(self.config.detected_channels()), since
            )
        except Exception:
            logger.warning("Could not read stored chat to learn known people", exc_info=True)
            return
        self.detector.seed_known(rows)

    async def _read_contacts(self) -> bool:
        """Hand the detector the names and keys of the contacts the user has a
        relationship with. True when the list of names changed. Skipped while
        ``trust_contacts`` is off."""
        if not self.config.trust_contacts:
            return self.detector.set_contact_senders(())
        try:
            rows = await ContactRepository.related_client_names(MAX_CONTACT_SENDERS)
        except Exception:
            logger.warning("Could not read the contacts Spam Guard trusts", exc_info=True)
            return False
        keys: dict[str, set[str]] = {}
        for name, key in rows:
            keys.setdefault(name, set()).add(key)
        return self.detector.set_contact_senders(keys, keys)

    async def refresh_contacts_while_off(self) -> None:
        """Off, no tick reads the contacts: the page asks for them when it loads."""
        if not self.enabled:
            await self._read_contacts()

    async def contact_marked(self) -> None:
        """A contact became a favorite or stopped being one: follow it now, not at
        the next tick, so the page that asked for it can show the result. The
        favorite is stored already, so a failure here is logged, never raised."""
        if not (self.loaded and self.enabled):
            return
        try:
            async with self._lock:
                changed = await self._read_contacts()
                if changed:
                    self.apply_rules()
            if changed:
                self.broadcast()
        except Exception:
            logger.exception("Spam Guard could not follow a changed favorite")

    async def ensure_loaded(self) -> None:
        if not self.loaded:
            await self.load()

    async def set_enabled(self, enabled: bool) -> None:
        """Follow the master switch: off clears our rules and stops the clock."""
        self.enabled = enabled
        if enabled:
            # They may have changed while it was off; the rules carry the names.
            # No lock: ``load`` can run inside one (``action`` -> ``ensure_loaded``).
            await self._read_contacts()
            if self._tick_task is None or self._tick_task.done():
                self._tick_task = asyncio.create_task(self._tick_loop())
        else:
            await self._stop_tick()
            await self.flush(force=True)
        self.apply_rules()
        self.broadcast()

    async def _stop_tick(self) -> None:
        task, self._tick_task = self._tick_task, None
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def stop(self) -> None:
        await self._stop_tick()
        # OpenHop rules do not expire by themselves: do not leave ours behind
        # on a node while nothing here is deciding when a block ends.
        await self.openhop.stop()
        await self.flush(force=True)

    async def _tick_loop(self) -> None:
        while True:
            await asyncio.sleep(TICK_SECONDS)
            try:
                with perf_loops.tick("spam_guard.tick", TICK_SECONDS):
                    await self.tick()
            except Exception:
                logger.exception("Spam Guard tick failed")

    async def tick(self) -> None:
        """Expire blocks, settle recent messages and catch up on a radio change."""
        if not self.enabled:
            return
        async with self._lock:
            # A contact marked, talked to, renamed or removed.
            contacts_changed = await self._read_contacts()
            result = self._decide()
            await self._after_decide(result)
            # Cheap, and it picks up a radio swapped for (or from) an OpenHop node.
            self.apply_rules()
            if contacts_changed:
                self.broadcast()
            await self.flush()
            switched = await self._maybe_auto_protect()
        if switched:
            self.broadcast()

    async def _maybe_auto_protect(self) -> bool:
        """Switch from Monitor to Protect by itself when ``auto_protect`` says it
        is due. Never past a refusal for the connected radio. Caller holds the lock."""
        status = self.detector.auto_protect_status()
        if status is None or status["waiting"] or self._clock() < status["due"]:
            return False
        target = self.config.model_copy(update={"mode": "protect"})
        if self.refusal(target) is not None:
            return False
        version = await SpamGuardConfigRepository.save(self.version, target.model_dump(mode="json"))
        if version is None:
            return False
        self.version, self.config = version, target
        self.detector.configure(target)
        self.detector.note_auto_protect(status)
        logger.info(
            "Spam Guard switched itself to Protect after watching (spam %s)", status["spam"]
        )
        self.apply_rules()
        self._dirty = True
        await self.flush(force=True)
        return True

    # ── backend ──────────────────────────────────────────────────────────

    def backend_name(self) -> str:
        """``openhop`` when the radio is an OpenHop node, else ``host``.

        The answer only changes while a radio is connected and has said what it
        is. A dropped link to an OpenHop node must not look like a switch to
        the host repeater: the node keeps forwarding, and blocks that end in
        the meantime still have to be taken off it.
        """
        snapshot = radio_snapshot()
        if self._backend is None or (snapshot.connected and snapshot.device_model):
            self._backend = "openhop" if snapshot.is_openhop else "host"
        return self._backend

    def refusal(self, config: SpamConfig) -> str | None:
        """The ``REFUSALS`` code when the connected radio cannot run these settings."""
        if self.backend_name() == "openhop" and effective(config).hop_match_mode == "starts_at":
            return "openhop_starts_at"
        return None

    def openhop_rules(self, *, preview: bool = False) -> RuleSet:
        """The rule set for an OpenHop node, without private channels not agreed to."""
        return render(
            self.detector,
            "openhop",
            preview=preview,
            channels=self.config.shareable_channels(),
            bot_senders=self.bot_senders,
        )

    def set_bot_senders(self, names: Iterable[str]) -> None:
        """Take the names the bot lists want forward-blocked; re-render on a change."""
        wanted = tuple(sorted({name for name in names if name}))
        if wanted == self.bot_senders:
            return
        self.bot_senders = wanted
        if self.loaded:
            self.apply_rules()
            self.broadcast()

    def bot_forward(self) -> dict[str, Any]:
        """What Block forwards on the bot lists is doing, and on how many channels.

        ``active`` only when a rule of ours can really keep a packet off the
        air: the host repeater armed, or the rules synced to the OpenHop node.
        """
        channels = 0
        if not self.enabled:
            state = "off"
        elif self.config.mode != "protect":
            state = "monitor"
        elif self.config.paused:
            state = "paused"
        elif not self.bot_senders:
            # A list blocks forwards, but none of its names is confirmed (or left).
            state = "no_names"
        elif self.last_error:
            # ``apply_rules`` failed and cleared every managed rule.
            state = "rules_failed"
        else:
            on_openhop = self.backend_name() == "openhop"
            # Only channels with "Block listed bots here" on get a bot rule.
            bot_keys = {c.key for c in self.config.channels if c.drop_bots}
            keys = (
                self.config.shareable_channels() if on_openhop else self._channel_keys
            ) & bot_keys
            reach = min(len(keys), self.detector.tunables.max_total_rules)
            if not reach:
                if not self._channel_keys:
                    state = "no_channels"
                elif not bot_keys:
                    state = "no_bot_channels"
                else:
                    # On OpenHop a private channel only counts once its key may be copied there.
                    state = "key_not_shared"
            elif on_openhop and self.openhop.status()["state"] != "synced":
                state = "not_synced"
            elif not on_openhop and host_repeater.state != "armed":
                state = "not_armed"
            else:
                state, channels = "active", reach
        return {"state": state, "channels": channels, "names": len(self.bot_senders)}

    def _decide(self) -> DecideResult:
        """A ``decide()`` that belongs to no arriving message (tick, user action)."""
        on_host = self.backend_name() == "host"
        return self.detector.decide(fresh_seconds=FRESH_FRAME_SECONDS if on_host else 0.0)

    def apply_rules(self) -> None:
        """Hand the current rule set to the active backend and clear the other one.

        The host engine takes it at once. An OpenHop node is synced in the
        background (``OpenHopBackend``); this only says what should be there.
        """
        try:
            backend = self.backend_name() if self.enabled else None
            if backend == "host":
                self.host.apply(render(self.detector, "host", bot_senders=self.bot_senders))
            else:
                self.host.clear()
            if backend == "openhop":
                self.openhop.start()
                self.openhop.want(self.openhop_rules())
            else:
                self.openhop.release()
            self.last_error = None
        except Exception as exc:
            # Never leave half a rule set behind: no managed rules is the safe state.
            logger.exception("Spam Guard could not apply its rules")
            self.last_error = str(exc)
            self.host.clear()
            self.openhop.release()

    # ── feed ─────────────────────────────────────────────────────────────

    async def on_channel_message(
        self,
        *,
        message_id: int,
        channel_key: str,
        sender: str | None,
        text: str,
        path: str | None,
        path_len: int | None,
        received_at: int,
        packet_len: int | None = None,
        raw_frame: bool = True,
        malformed: bool = False,
        signer_key: str | None = None,
    ) -> MessageVerdict:
        """Feed one newly stored channel message; says how its chat row is marked.

        Called from message ingest before the message is broadcast. Never raises:
        a detector problem must not cost a message.

        ``raw_frame`` is false for a message the radio handed over without its
        raw packet (CHANNEL_MSG_RECV). The host engine never judged such a
        message, so a block it confirms does not count it as caught.
        ``malformed`` is the chat filter's verdict (``app/malformed.py``).
        ``signer_key`` is the key a valid MCMP v3 signature was made with
        (``app/signed_posts.py``).
        """
        if not (self.enabled and self.loaded) or channel_key.upper() not in self._detect_keys:
            return MessageVerdict()
        try:
            async with self._lock:
                event = self.detector.ingest(
                    ts=float(received_at),
                    path=split_path(path, path_len),
                    sender=sender or "",
                    text=text,
                    channel=channel_key,
                    length=packet_len or 0,
                    message_id=message_id,
                    malformed=malformed,
                    signer=signer_key,
                )
                self.last_message_at = self._clock()
                # The host engine judges this frame after ingest, with the rules
                # this call is about to apply; an OpenHop node already forwarded it.
                on_host = raw_frame and self.backend_name() == "host"
                result = self.detector.decide(rematch=event if on_host else None)
                event.enforced = self._enforcing(event)
                self._count_airtime(event)
                await self._after_decide(result, arriving=message_id)
                if self.detector.tunables.evidence_log:
                    await self._keep_evidence(
                        message_record(
                            event,
                            known=self.detector.is_known(event.sender),
                            channel_name=self._channel_names.get(event.channel, ""),
                        )
                    )
                await self.flush()
                return MessageVerdict(
                    spam=message_id in result.flag, duplicate=message_id in result.duplicate
                )
        except Exception:
            logger.exception("Spam Guard failed on message %s", message_id)
            return MessageVerdict()

    def _enforcing(self, event: Event) -> bool:
        """Whether the block that caught ``event`` is really withholding forwards now."""
        if event.matched is None or self.config.mode != "protect" or self.config.paused:
            return False
        if self.backend_name() == "host" and not host_repeater.armed:
            return False
        if self.backend_name() == "openhop" and self.openhop.status()["state"] != "synced":
            return False
        block = self.detector.blocks.get(event.matched)
        return block is not None and not block.observe

    def _count_airtime(self, event: Event) -> None:
        """Airtime not spent re-sending a caught message, when we really withheld it."""
        if not event.enforced:
            return
        radio = radio_snapshot().radio
        if radio is None or event.length <= 0:
            return
        self.detector.add_airtime(event.ts, lora_airtime_ms(event.length, radio))

    async def _after_decide(self, result: DecideResult, arriving: int | None = None) -> None:
        if result.settled:
            try:
                await MessageRepository.set_spam_outcomes(
                    [(s.message_id, s.outcome, s.block, s.enforced) for s in result.settled]
                )
            except Exception:
                # A statistic, nothing more: the decision and the chat flags stand.
                logger.warning("Could not store Spam Guard outcomes", exc_info=True)
        if result.flag:
            changed = await MessageRepository.set_spam(sorted(result.flag))
            # The arriving message carries its flag in its own broadcast.
            earlier = [message_id for message_id in changed if message_id != arriving]
            if earlier:
                self._broadcast("message_spam", {"message_ids": earlier, "spam": True})
        if result.duplicate:
            # Only ever the arriving message, which carries the marker in its own
            # broadcast: a copy is caught when it comes in, never afterwards.
            await MessageRepository.set_duplicate(sorted(result.duplicate))
        if result.changed:
            self.apply_rules()
            self._dirty = True
            self.broadcast()
            if result.important:
                await self.flush(force=True)

    # ── settings and actions ─────────────────────────────────────────────

    async def save_config(self, expected_version: int, config: SpamConfig) -> int | None:
        """Persist the settings if ``expected_version`` is current; None on a conflict."""
        async with self._lock:
            await self.ensure_loaded()
            if self.config.mode == "protect" and config.mode == "monitor":
                # Choosing Monitor yourself: do not switch back by itself.
                config = config.model_copy(
                    update={"overrides": {**config.overrides, "auto_protect": False}}
                )
            version = await SpamGuardConfigRepository.save(
                expected_version, config.model_dump(mode="json")
            )
            if version is None:
                return None
            self.version, self.config = version, config
            self.detector.configure(config)
            await self._read_contacts()
            self._index_channels()
            result = self._decide()
            await self._after_decide(result)
            self.apply_rules()
        self.broadcast()
        return version

    async def try_pattern(
        self, pattern: str, channel: str | None = None, *, everyone: bool = False
    ) -> dict[str, Any]:
        """What a pattern would have caught in the stored messages of the last week.

        With ``everyone`` the block would stop known people too, so their messages
        come first in the examples.

        Changes nothing. Raises ValueError for a pattern that is refused as it
        stands; ``refusal`` says when it is refused for what it matches. The
        text searched is the stored one, so a compressed message counts here
        while a repeater, which sees it as sent, cannot read it.
        """
        pattern = clean_text_pattern(pattern)
        scope = self.detector.pattern_channel(channel)
        channels = [scope] if scope else sorted(self.config.detected_channels())
        since = int(self._clock()) - TRY_DAYS * 86400
        rows = await MessageRepository.channel_texts_since(channels, since, TRY_MESSAGES + 1)
        deadline = time.monotonic() + TRY_SECONDS

        def scan() -> tuple[int, list[tuple[int, str, str, str]]]:
            found = []
            for index, row in enumerate(rows[:TRY_MESSAGES]):
                if time.monotonic() > deadline:
                    return index, found
                if pattern_matches(pattern, row[2]):
                    found.append(row)
            return min(len(rows), TRY_MESSAGES), found

        # Off the event loop: a week of messages may take a while on a small machine.
        checked, found = await asyncio.to_thread(scan)
        known = [self.detector.is_known(sender) for _, sender, _, _ in found]
        people = {row[1] for row, familiar in zip(found, known, strict=True) if familiar}
        shown = list(zip(found, known, strict=True))
        if everyone:
            shown.sort(key=lambda match: not match[1])  # stable: newest first in each
        return {
            "pattern": pattern,
            "days": TRY_DAYS,
            "checked": checked,
            "limited": checked < len(rows),
            "matched": len(found),
            # Matches from known people, and from how many: let through, or with
            # ``everyone`` stopped.
            "known": sum(known),
            "known_people": len(people),
            "refusal": "known_people" if len(people) >= TRY_KNOWN_PEOPLE else None,
            "samples": [
                {
                    "ts": ts,
                    "sender": sender,
                    "text": text[:160],
                    "channel": key,
                    "known": familiar,
                }
                for (ts, sender, text, key), familiar in shown[:TRY_SAMPLES]
            ],
        }

    async def _check_pattern(self, body: dict[str, Any]) -> None:
        """Refuse a pattern that is found in what several known people say.

        ``anyway: true`` in the body skips this check: the user saw the number
        and wants the block. Known people still pass it, unless the body has
        ``everyone: true``.
        """
        if body.get("anyway") is True:
            return
        everyone = body.get("everyone") is True
        tried = await self.try_pattern(
            body.get("pattern", ""), body.get("channel"), everyone=everyone
        )
        if tried["refusal"]:
            effect = (
                "with this choice it would stop them too"
                if everyone
                else "it would also hold back ordinary chat from new names"
            )
            raise ValueError(
                f"This pattern matches messages of {tried['known_people']} people Spam Guard "
                f"knows in the last {TRY_DAYS} days, so {effect}"
            )

    async def action(
        self, op: str, body: dict[str, Any], *, message_id: int | None = None
    ) -> dict[str, Any]:
        """Run one user action on the detector. Raises ValueError for bad input.

        ``message_id`` is the stored message a 'This is spam' / 'Not spam' was
        pressed on; its chat flag follows the answer.
        """
        if op == "block_pattern":
            await self.ensure_loaded()
            # Before the lock: arriving messages do not wait for this scan.
            await self._check_pattern(body)
            body = {name: value for name, value in body.items() if name != "anyway"}
        async with self._lock:
            await self.ensure_loaded()
            if op == "reset_settings":
                return await self._reset_settings(body)
            if op == "stay_in_monitor":
                return await self._stay_in_monitor()
            if op == "not_spam" and message_id is not None and not body.get("matched"):
                body = {**body, "matched": self._block_behind(message_id)}
            if op == "mark_spam" and message_id is not None and not body.get("sender"):
                # Spam, not opinions: the detector refuses a name it knows.
                message = await MessageRepository.get_by_id(message_id)
                if message is not None and message.sender_name:
                    body = {**body, "sender": message.sender_name}
            outcome = self.detector.action(op, **body)
            if op == "reset_learned":
                await self._seed_known()
            if message_id is not None and op in ("mark_spam", "not_spam"):
                await self.set_message_spam(message_id, op == "mark_spam")
                if self.detector.tunables.evidence_log:
                    await self._keep_label(op, body, message_id)
            exceptions = self.detector.exceptions()
            if any(getattr(self.config, name) != values for name, values in exceptions.items()):
                # The action changed an exception list: it is part of the settings.
                config = self.config.model_copy(update=exceptions)
                version = await SpamGuardConfigRepository.save(
                    self.version, config.model_dump(mode="json")
                )
                if version is not None:
                    self.version, self.config = version, config
                    self.detector.configure(config)
            result = self._decide()
            await self._after_decide(result)
            self.apply_rules()
            self._dirty = True
            await self.flush(force=True)
        self.broadcast()
        return outcome

    async def _stay_in_monitor(self) -> dict[str, Any]:
        """Turn auto_protect off. Caller holds the lock."""
        config = self.config.model_copy(
            update={"overrides": {**self.config.overrides, "auto_protect": False}}
        )
        version = await SpamGuardConfigRepository.save(self.version, config.model_dump(mode="json"))
        if version is None:
            raise ValueError("Spam Guard settings were changed elsewhere; reload and try again")
        self.version, self.config = version, config
        self.detector.configure(config)
        self._dirty = True
        await self.flush(force=True)
        self.broadcast()
        return {"version": version}

    async def _reset_settings(self, body: dict[str, Any]) -> dict[str, Any]:
        """Put the settings back to those of a fresh install. Caller holds the lock.

        That is Monitor mode reading the Public channel, the Balanced preset
        and empty exception lists, except the two lists of names: trusted and
        never-trusted names are kept, they are work to type in again. What the
        detector learnt stays, and so does the master switch.
        """
        if body:
            raise ValueError("Bad arguments for reset_settings")
        config = default_config().model_copy(
            update={
                "allow_senders": list(self.config.allow_senders),
                "deny_senders": list(self.config.deny_senders),
            }
        )
        version = await SpamGuardConfigRepository.save(self.version, config.model_dump(mode="json"))
        if version is None:
            raise ValueError("Spam Guard settings were changed elsewhere; reload and try again")
        self.version, self.config = version, config
        self.detector.configure(config)
        await self._read_contacts()
        self._index_channels()
        result = self._decide()
        await self._after_decide(result)
        self.apply_rules()
        self._dirty = True
        await self.flush(force=True)
        self.broadcast()
        return {"version": version}

    def _block_behind(self, message_id: int) -> str | None:
        """The text block a 'Not spam' from chat should undo for this message.

        Chat does not know block keys. A block the user made with 'This is
        spam' on this very text comes first, so the two buttons undo each
        other; otherwise the block that caught the message.
        """
        event = next(
            (e for e in reversed(self.detector.events) if e.message_id == message_id), None
        )
        if event is None:
            return None
        for block in self.detector.blocks.values():
            if block.kind == "text" and block.reason == "marked_spam" and block.value in event.text:
                return block.key
        return event.matched

    # ── evidence log ─────────────────────────────────────────────────────

    async def _keep_evidence(self, record: dict[str, Any]) -> None:
        """Write one evidence record. A failure costs the record, nothing else."""
        try:
            await SpamEvidenceRepository.add(record)
        except Exception:
            logger.warning("Could not write a Spam Guard evidence record", exc_info=True)

    async def _keep_label(self, op: str, body: dict[str, Any], message_id: int) -> None:
        """The user's 'This is spam' / 'Not spam' on a message, for replay to score against."""
        event = next(
            (e for e in reversed(self.detector.events) if e.message_id == message_id), None
        )
        if event is not None:
            sender, text, channel = event.sender, event.text, event.channel
        else:
            # Older than the detector's window: take it from the stored message.
            message = await MessageRepository.get_by_id(message_id)
            sender = (message.sender_name if message else None) or str(body.get("sender") or "")
            text = (message.text if message else None) or str(body.get("text") or "")
            channel = (message.conversation_key if message else None) or str(
                body.get("channel") or ""
            )
        await self._keep_evidence(
            label_record(
                ts=self._clock(),
                label="spam" if op == "mark_spam" else "genuine",
                message_id=message_id,
                sender=sender,
                text=text,
                channel=channel,
            )
        )

    async def set_message_spam(self, message_id: int, spam: bool) -> None:
        """A user's 'This is spam' / 'Not spam' on one stored message."""
        try:
            await MessageRepository.set_spam_label(message_id, "spam" if spam else "genuine")
        except Exception:
            # A statistic, nothing more: the chat flag and the block still follow the answer.
            logger.warning(
                "Could not store the spam label of message %s", message_id, exc_info=True
            )
        changed = await MessageRepository.set_spam([message_id], spam)
        if changed:
            self._broadcast("message_spam", {"message_ids": changed, "spam": spam})
        if not spam and await MessageRepository.set_duplicate([message_id], False):
            # 'Not spam' on a caught repeat: the duplicate marker goes too.
            self._broadcast(
                "message_spam", {"message_ids": [message_id], "spam": False, "duplicate": False}
            )

    # ── persistence and broadcasts ───────────────────────────────────────

    async def flush(self, *, force: bool = False) -> bool:
        """Write the detector state when it is due. True when a write happened."""
        if not self._dirty or not self.loaded:
            return False
        now = self._clock()
        if not force and now - self._saved_at < LAZY_FLUSH_SECONDS:
            return False
        try:
            await SpamGuardStateRepository.save(self.detector.dump())
        except Exception:
            logger.warning("Could not save Spam Guard state", exc_info=True)
            return False
        self._dirty = False
        self._saved_at = now
        return True

    def health(self) -> dict[str, Any]:
        """Whether Spam Guard is doing its job: ``off``, ``ok``, ``warn`` or ``bad``."""
        backend = self.backend_name()
        on_openhop = backend == "openhop"
        sync = self.openhop.status()
        status = sync if on_openhop else self.host.status()
        ticking = self._tick_task is not None and not self._tick_task.done()
        protecting = self.config.mode == "protect" and not self.config.paused
        problems: list[str] = []
        warnings: list[str] = []
        if self.enabled:
            if not ticking:
                problems.append("not_running")
            if self.last_error:
                problems.append("rules_failed")
            if not on_openhop and status["rules_expected"] != status["rules_present"]:
                problems.append("rules_missing")
            if on_openhop and sync["failures"] >= FAILURES_BAD:
                problems.append("openhop_sync_failed")
            if self.load_error:
                warnings.append("settings_invalid")
            if protecting and not on_openhop and host_repeater.state != "armed":
                # Protect asks for drops, but nothing is being forwarded to drop.
                warnings.append("host_not_armed")
            if on_openhop and sync["state"] == "refused":
                warnings.append("openhop_spamguard_present")
            if protecting and on_openhop and sync["state"] == "unconfigured":
                # No API url and token: there is no way to put a rule on the node.
                warnings.append("openhop_not_configured")
            if protecting and on_openhop and sync["patterns"] == "unsupported":
                warnings.append("openhop_no_patterns")
            if protecting and on_openhop and self.config.private_unshared_channels():
                warnings.append("openhop_key_not_shared")
            if not self.config.channels:
                warnings.append("no_channels")
        state = "off" if not self.enabled else "bad" if problems else "warn" if warnings else "ok"
        return {
            "state": state,
            "problems": problems,
            "warnings": warnings,
            "running": ticking,
            "backend": backend,
            "backend_state": self._backend_state(backend),
            "rules_expected": status["rules_expected"],
            "rules_present": status["rules_present"],
            # OpenHop only: idle / pending / synced / unconfigured / refused / failed,
            # how often our rules had to be put back, and the last good sync.
            "sync_state": sync["state"] if on_openhop else None,
            "repairs": sync["repairs"] if on_openhop else 0,
            "last_sync_at": sync["last_sync_at"] if on_openhop else None,
            "last_message_at": self.last_message_at,
            "last_saved_at": self._saved_at or None,
            # No error text here: ``problems`` and ``warnings`` carry the codes, the
            # text (which can quote stored values or a node URL) goes to the log.
        }

    def _backend_state(self, backend: str) -> str:
        """Host: off / shadow / armed. OpenHop: the state of the rule sync."""
        return host_repeater.state if backend == "host" else self.openhop.status()["state"]

    def snapshot(self) -> dict[str, Any]:
        """Everything the Spam Guard page shows."""
        det = self.detector
        blocks = []
        for block in det.ordered_blocks():
            entry = asdict(block)
            entry["gated"] = det.gated(block)
            entry["week_at_most"] = det.week_at_most(block)
            entry["mode"] = det.hop_mode(block) if block.kind == "hop" else None
            if block.kind == "suffix":
                entry["allowed_origins"] = sorted(det.allowed_origins(block))
            blocks.append(entry)
        messages = [
            {
                "ts": event.ts,
                "message_id": event.message_id,
                "sender": event.sender,
                "text": event.text,
                "channel": event.channel,
                "path": list(event.path),
                "name_score": event.name_score,
                "random": event.random,
                "disguised": event.disguised,
                "known": det.is_known(event.sender),
                "exempt": event.exempt,
                "malformed": event.malformed,
                "duplicate": event.duplicate,
                "matched": event.matched,
                "spam": event.spam,
                "campaign": event.campaign,
            }
            for event in det.visible_events()[-RECENT_MESSAGES:]
        ]
        messages.reverse()
        campaigns = [
            {
                "id": cid,
                "senders": len(campaign.senders),
                "messages": len(campaign.events),
                "suspect": campaign.suspect,
                "strong": campaign.strong,
                "confirmed": campaign.confirmed,
                "sample": campaign.events[-1].text[:160],
                "last": campaign.events[-1].ts,
            }
            for cid, campaign in det.campaigns.items()
        ]
        return {
            **self.public_state(),
            "settings": self.config.model_dump(mode="json"),
            "tunables": det.tunables.model_dump(mode="json"),
            "presets": PRESETS,
            "defaults": SpamTunables().model_dump(mode="json"),
            "health": self.health(),
            "metrics": det.metrics(),
            "block_list": blocks,
            "auto_protect": det.auto_protect_status(),
            "held": list(det.held)[::-1],
            "messages": messages,
            "campaigns": campaigns,
            "activity": list(det.activity)[:RECENT_ACTIVITY],
            "known_names": det.known_names(),
            # How many names are trusted as a stored contact (``/contacts`` lists them).
            "contact_names": det.contact_list(limit=1)["total"],
            "suppressed": dict(det.suppressed),
            # Protected channels whose key is a secret: on OpenHop each needs the
            # user's agreement (``share_key``) before a rule may carry it.
            "private_channels": [c.key for c in self.config.channels if not c.key_is_public],
            # What Block forwards on the bot lists is doing (see ``bot_forward``).
            "bot_forward": self.bot_forward(),
        }

    def public_state(self) -> dict[str, Any]:
        """The small summary pushed over the WebSocket; the API serves the detail."""
        backend = self.backend_name()
        return {
            "enabled": self.enabled,
            "version": self.version,
            "mode": self.config.mode,
            "paused": self.config.paused,
            "backend": backend,
            "backend_state": self._backend_state(backend),
            # Routine duplicate suppression is not counted: there is one such
            # block for nearly every long message, and they last minutes.
            "blocks": sum(1 for b in self.detector.blocks.values() if b.source != "dedupe"),
            "lockdown": "lockdown" in self.detector.blocks,
        }

    def broadcast(self) -> None:
        self._broadcast("spam_guard", self.public_state())

    @staticmethod
    def _broadcast(event: str, data: dict[str, Any]) -> None:
        try:
            broadcast_event(event, data)
        except RuntimeError:
            # No running event loop (sync test context); nothing to notify.
            pass


spam_guard = SpamGuardRuntime()
