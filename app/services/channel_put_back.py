"""Put the radio's channels back before a planned disconnect (option, off by default).

RTFM-EV copies the channels it finds on the radio to its database and clears the slots.
With ``app_settings.channels_put_back`` on, ``read_and_save`` stores them per radio first,
and ``put_back`` writes them back when the user disconnects or the app shuts down.

Rules:

- Nothing is cleared before the list is stored, and a channel stays on the list until it
  is back on the radio or is deleted in RTFM-EV.
- Every slot is read right before it is written. Only an empty slot, or one that still
  holds what RTFM-EV put there, is written.
- While connected, sends use the slots. A channel found in such a slot that is not on the
  list yet is added to it first, and the slot is noted as RTFM-EV's before it is written
  (``claim_slot``), so a lost confirmation cannot turn RTFM-EV's channel into the user's.
- The library returns the next slot answer that arrives, also a late one from a command that
  was given up on. ``read_slot`` waits for the current answer about the slot it asked for.
  It relies on answers in the order of the commands. Over TCP a proxy can pass on the
  answers to other clients too. Only another client's read of the clock, in the moment that
  ours is late, can then still mislead it.
- With the option off a send does no extra work: what it loads is noted in memory only.
- One time limit covers the whole step, so a radio that does not answer cannot hold up a
  disconnect or a shutdown.

The caller holds the radio operation lock until the connection is closed. Local radio
commands only; nothing is transmitted, and no channel key is logged.
"""

import asyncio
import logging
import time
from dataclasses import dataclass
from typing import Any, Literal

from meshcore import EventType
from meshcore.events import Event

from app.channel_constants import is_public_channel_key
from app.models import ChannelPutBackFailure, ChannelPutBackResult
from app.radio import RadioOperationBusyError, radio_manager
from app.repository import AppSettingsRepository, ChannelRepository
from app.repository.radio_channels import RadioChannelRepository

logger = logging.getLogger(__name__)

DISCONNECT_SECONDS = 15.0
# Docker and the multi-radio supervisor kill the app 10 s after asking it to stop. This
# includes the wait for a busy radio.
SHUTDOWN_SECONDS = 6.0
SHUTDOWN_LOCK_SECONDS = 2.0
COMMAND_SECONDS = 2.0
CONNECT_SECONDS = 5.0
# As long as the library waits by itself, so a slow radio can send with the option on too.
SEND_SECONDS = 15.0
# Reading what is still queued on the radio may not use up the time for the channels.
DRAIN_SECONDS = 3.0
MAX_UNANSWERED = 2
CLOCK_GRACE_SECONDS = 1.0

CMD_SET_CHANNEL = 32
NAME_BYTES = 32

Reason = Literal["no_free_slot", "radio_error", "no_answer", "no_time"]


class _RadioSilent(Exception):
    """The radio left several commands in a row unanswered."""


class _Connection:
    """What is known about one connection, by its ``mc`` object."""

    def __init__(self, mc: Any):
        self.mc = mc
        # Slot reads whose answer can still come, each with the subscription that waits for it.
        self.open_reads: dict[int, Any] = {}
        # The same for reads of the radio's clock.
        self.clock_open = False
        # Messages stored from the radio's queue, so without a raw packet of their own.
        self.from_queue: set[int] = set()

    def close_reads(self) -> None:
        for subscription in self.open_reads.values():
            subscription.unsubscribe()
        self.open_reads.clear()


_connection: _Connection | None = None
# Per radio: slot to ``(key, by_hand)`` of what was loaded with both options off, not in the
# database yet.
_loaded: dict[str, dict[int, tuple[str, bool]]] = {}


def _connection_of(mc: Any) -> _Connection:
    global _connection
    if _connection is None or _connection.mc is not mc:
        _connection = _Connection(mc)
    return _connection


def forget_connection() -> None:
    """As after a restart of the app. For tests."""
    global _connection
    _connection = None
    _loaded.clear()


async def is_on(mc: Any) -> bool:
    """The option for this connection. Turning it on or off counts from the next connect."""
    if radio_manager.puts_channels_back is None:
        settings = await AppSettingsRepository.get()
        radio_manager.puts_channels_back = settings.channels_put_back is True
    return radio_manager.puts_channels_back


def stored_from_queue(mc: Any) -> set[int]:
    return _connection_of(mc).from_queue


def radio_key_of(mc: Any) -> str | None:
    info = getattr(mc, "self_info", None)
    key = info.get("public_key") if isinstance(info, dict) else None
    return key.strip().lower() if isinstance(key, str) and key.strip() else None


async def read_slot(mc: Any, slot: int, seconds: float | None = None) -> Any:
    """The radio's current answer about this slot; an error event with a reason when none came.

    While an answer to an earlier read of this slot can still come, a new one could not be
    told from it. ``_all_answers_are_in`` rules that out first.
    """
    if slot in _connection_of(mc).open_reads and not await _all_answers_are_in(mc, seconds):
        return Event(EventType.ERROR, {"reason": "timeout"})
    return await _ask_slot(mc, slot, seconds)


async def _all_answers_are_in(mc: Any, seconds: float | None) -> bool:
    """Reads the radio's clock. The radio answers in order, so with that answer everything
    asked before it has come, or never will."""
    connection = _connection_of(mc)
    earlier_one_open = connection.clock_open
    try:
        async with asyncio.timeout(seconds or COMMAND_SECONDS):
            event = await get_time(mc)
    except TimeoutError:
        return False
    if event is None or event.type != EventType.CURRENT_TIME:
        return False
    if earlier_one_open:
        # This can be the answer to that one. Ours comes right behind it, if both come.
        await asyncio.sleep(CLOCK_GRACE_SECONDS)
    connection.clock_open = False
    connection.close_reads()
    return True


async def get_time(mc: Any) -> Any:
    """The radio's clock. Every read of it has to go through here, so late answers count."""
    connection = _connection_of(mc)
    earlier_one_open, connection.clock_open = connection.clock_open, True
    event = await mc.commands.get_time()
    if event is not None and event.type == EventType.CURRENT_TIME:
        connection.clock_open = earlier_one_open
    return event


def _is_about(event: Any, slot: int) -> bool:
    return (
        event is not None
        and event.type == EventType.CHANNEL_INFO
        and event.payload.get("channel_idx") == slot
    )


async def _ask_slot(mc: Any, slot: int, seconds: float | None) -> Any:
    """One read. It stays in ``open_reads`` until its answer comes, also after giving up
    or being cancelled. An answer about another slot is from such an earlier read.

    Over TCP it stays there with an answer too: a proxy can pass on the answer to another
    client's read, and ours is then still on its way.
    """
    open_reads = _connection_of(mc).open_reads
    shared = not radio_manager.channel_slot_reuse_enabled()
    answer: asyncio.Future[Any] = asyncio.get_running_loop().create_future()

    def is_in() -> None:
        subscription.unsubscribe()
        if not shared and open_reads.get(slot) is subscription:
            del open_reads[slot]

    def take(event: Any) -> None:
        if not answer.done():
            answer.set_result(event)
        is_in()

    # Before asking, so an answer right behind a late one is not missed.
    subscription = mc.subscribe(EventType.CHANNEL_INFO, take, {"channel_idx": slot})
    open_reads[slot] = subscription
    try:
        async with asyncio.timeout(seconds or COMMAND_SECONDS):
            event = await mc.commands.get_channel(slot)
            if event is not None and event.type == EventType.CHANNEL_INFO:
                if not _is_about(event, slot):
                    event = await answer
                is_in()
            return event
    except TimeoutError:
        return Event(EventType.ERROR, {"reason": "timeout"})


async def get_channel(mc: Any, slot: int) -> Any:
    """For reads elsewhere in the app: the library's own read when both options are off."""
    try:
        matters = radio_manager.kept_slots is not None or await is_on(mc)
    except Exception as exc:
        logger.warning("Could not read the settings before reading a radio slot: %s", exc)
        matters = True
    if matters:
        return await read_slot(mc, slot, SEND_SECONDS)
    return await mc.commands.get_channel(slot)


def unanswered(event: Any) -> bool:
    """True when the library gave up waiting, as opposed to an answer from the radio."""
    if event is None:
        return True
    payload = event.payload if isinstance(event.payload, dict) else {}
    return event.type == EventType.ERROR and "reason" in payload


def content_of(event: Any) -> tuple[str, str] | None:
    """``(name, key)`` of a slot; an empty one is ``("", "")``. A named one can have key 0."""
    if event is None or event.type != EventType.CHANNEL_INFO:
        return None
    payload = event.payload or {}
    name = (payload.get("channel_name") or "").strip("\x00")
    key = bytes(payload.get("channel_secret") or b"").hex().upper()
    return name, "" if not name and key == "0" * len(key) else key or "0" * 32


def _set_channel_frame(slot: int, name: str, key: str) -> bytes:
    """Command 32 as the firmware reads it.

    Not the library's ``set_channel``: that replaces the key of every ``#`` name with one
    derived from the name.
    """
    raw = name.encode("utf-8")
    if len(raw) >= NAME_BYTES:
        raw = raw[: NAME_BYTES - 1].decode("utf-8", "ignore").encode("utf-8")
    return bytes([CMD_SET_CHANNEL, slot]) + raw.ljust(NAME_BYTES, b"\0") + bytes.fromhex(key)


async def read_all(mc: Any, channel_limit: int) -> dict[int, Any]:
    """The radio's answer for every slot; one that stays unanswered is asked twice."""
    results: dict[int, Any] = {}
    for idx in range(channel_limit):
        result = await read_slot(mc, idx, CONNECT_SECONDS)
        if unanswered(result):
            result = await read_slot(mc, idx, CONNECT_SECONDS)
        results[idx] = result
    return results


async def is_empty_slot(mc: Any, slot: int) -> bool:
    return content_of(await read_slot(mc, slot)) == ("", "")


async def write_slot(mc: Any, slot: int, name: str, key: str) -> Any:
    """The radio's answer to writing one slot, None when it takes too long."""
    try:
        # The library has its own time limit; this one also covers a stuck link.
        async with asyncio.timeout(COMMAND_SECONDS + 1):
            return await mc.commands.send(
                _set_channel_frame(slot, name, key),
                [EventType.OK, EventType.ERROR],
                timeout=COMMAND_SECONDS,
            )
    except TimeoutError:
        return None


# -- while connected --


async def read_and_save(mc: Any, channel_limit: int) -> dict[int, Any]:
    """Read every slot and store what is there; ``{}`` when the option is off.

    Raises when the list cannot be stored: the caller must then clear nothing.
    """
    try:
        wanted = await is_on(mc)
    except Exception as exc:
        # Unknown: save the channels in case they have to go back. The next send looks again.
        logger.warning("Could not read the settings before the channel sync: %s", exc)
        wanted = True
    if not wanted:
        await _forget_old_list(mc)
        return {}
    await save_loaded(mc)
    results = await read_all(mc, channel_limit)
    found: list[tuple[int, str, str]] = []
    for idx, result in results.items():
        content = content_of(result)
        if content and content[0]:
            found.append((idx, content[0], content[1]))
    if found:
        radio = radio_key_of(mc)
        if radio is None:
            raise RuntimeError("the radio reported no public key, so its channels cannot be saved")
        await RadioChannelRepository.remember_found(radio, found)
    return results


async def _forget_old_list(mc: Any) -> None:
    """The option is off and the slots are cleared again: a list from before is out of date."""
    radio = radio_key_of(mc)
    if radio is None:
        return
    try:
        if await RadioChannelRepository.saved(radio):
            await RadioChannelRepository.forget_saved(radio)
    except Exception as exc:
        logger.warning("Could not remove the old list of radio channels: %s", exc)


@dataclass(frozen=True)
class SlotClaim:
    """RTFM-EV is about to write a channel into a slot."""

    mc: Any
    slot: int
    key: str
    replaces: str | None
    """RTFM-EV's own channel that is in the slot now."""

    async def write_failed(self) -> None:
        """The write was refused or not confirmed: note what is in the slot. Never raises."""
        try:
            radio = radio_key_of(self.mc)
            if radio is None or not await _is_stored(self.mc):
                return
            content = content_of(await read_slot(self.mc, self.slot))
            # Unreadable: the write is on its way or lost. The note stays, it only counts
            # when the slot does hold this channel.
            if content is None or content[1] == self.key:
                return
            if self.replaces is not None and content[1] == self.replaces:
                await RadioChannelRepository.set_filled(radio, self.slot, self.replaces)
            else:
                await RadioChannelRepository.clear_filled(radio, [self.slot])
        except Exception as exc:
            logger.warning("Could not check radio slot %d: %s", self.slot, exc)


async def _save_what_is_there(mc: Any, slot: int, seconds: float | None = None) -> str | None:
    """Save a channel in the slot that is not RTFM-EV's own. Returns the key of one that is,
    else ``""``; None when the slot cannot be read and must be left alone."""
    content = content_of(await read_slot(mc, slot, seconds))
    radio = radio_key_of(mc)
    if content is None or radio is None:
        return None
    name, key = content
    if not name:
        return ""
    if (await RadioChannelRepository.filled(radio)).get(slot) == key:
        return key
    known = {(c.slot, c.channel_key, c.source) for c in await RadioChannelRepository.saved(radio)}
    if (slot, key, "radio") not in known:
        await RadioChannelRepository.remember_found(radio, [(slot, name, key)])
    return ""


async def may_overwrite(mc: Any, slot: int) -> bool:
    """Before RTFM-EV clears a slot while connected: save a channel that is not its own.

    True when the slot may be used, always so with the option off. Another client can have
    put a channel there, or the slot could not be read or stored when connecting.
    """
    try:
        return not await is_on(mc) or await _save_what_is_there(mc, slot) is not None
    except Exception as exc:
        logger.warning("Could not save what is in radio slot %d: %s", slot, exc)
        return False


async def claim_slot(mc: Any, slot: int, channel_key: str) -> SlotClaim | None:
    """Before a send writes its channel into a slot. None: the slot must be left alone.

    As ``may_overwrite``, and notes first that the channel there is RTFM-EV's. Call
    ``write_failed`` on the result when the radio does not confirm the write.
    """
    key = channel_key.upper()
    try:
        if not await is_on(mc):
            _note_loaded(mc, key, slot)
            return SlotClaim(mc, slot, key, None)
        own = await _save_what_is_there(mc, slot, SEND_SECONDS)
        if own is None:
            return None
        radio = radio_key_of(mc)
        # Over TCP every send loads its channel again.
        if radio is not None and own != key:
            await RadioChannelRepository.set_filled(radio, slot, key)
        return SlotClaim(mc, slot, key, own or None)
    except Exception as exc:
        logger.warning("Could not save what is in radio slot %d: %s", slot, exc)
        return None


async def _is_stored(mc: Any) -> bool:
    """Whether it matters now what RTFM-EV loaded: one of the two options is on."""
    return radio_manager.kept_slots is not None or await is_on(mc)


def _note_loaded(mc: Any, channel_key: str, slot: int, by_hand: bool = False) -> None:
    radio = radio_key_of(mc)
    if radio is not None:
        _loaded.setdefault(radio, {})[slot] = (channel_key.upper(), by_hand)


async def save_loaded(mc: Any) -> None:
    """Store what was loaded with the option off, for when it is turned on. Never raises."""
    radio = radio_key_of(mc)
    try:
        if radio is not None:
            for slot, (key, by_hand) in _loaded.get(radio, {}).items():
                await RadioChannelRepository.set_filled(radio, slot, key, by_hand=by_hand)
            _loaded.pop(radio, None)
    except Exception as exc:
        logger.warning("Could not record the channels loaded on the radio: %s", exc)


async def note_filled(mc: Any, channel_key: str, slot: int, *, by_hand: bool = False) -> None:
    """Record that RTFM-EV wrote a channel into a slot. Never raises.

    ``by_hand``: from a loadout, so it is the user's once the channels are kept.
    """
    radio = radio_key_of(mc)
    if radio is None:
        return
    try:
        if not await _is_stored(mc):
            _note_loaded(mc, channel_key, slot, by_hand)
            return
        if (
            not by_hand
            and (await RadioChannelRepository.filled(radio)).get(slot) == channel_key.upper()
        ):
            return
        await RadioChannelRepository.set_filled(radio, slot, channel_key, by_hand=by_hand)
    except Exception as exc:
        logger.warning("Could not record the channel in radio slot %d: %s", slot, exc)


async def note_cleared(mc: Any, slots: list[int]) -> None:
    """Record that slots are empty again. Never raises."""
    radio = radio_key_of(mc)
    if radio is None or not slots:
        return
    for slot in slots:
        _loaded.get(radio, {}).pop(slot, None)
    try:
        await RadioChannelRepository.clear_filled(radio, slots)
    except Exception as exc:
        logger.warning("Could not record the cleared radio slots: %s", exc)


async def note_loadout(mc: Any, channels: list[tuple[str, str]]) -> None:
    """Keep channels the user loaded by hand, ``(name, key)``, for the disconnect."""
    radio = radio_key_of(mc)
    if radio is None or not await is_on(mc):
        return
    await RadioChannelRepository.remember_loadout(radio, channels)


# -- before closing --


@dataclass(frozen=True)
class _Wanted:
    key: str
    name: str
    slot: int | None
    ours: bool
    """From the default loadout only: still RTFM-EV's after going back."""


async def _wanted_channels(radio: str, kept: bool) -> list[_Wanted]:
    """What should be on the radio, in the order in which it gets a slot.

    With the channels ``kept`` the radio already has what the user wants on it. Only
    channels cleared before that option was on, and never put back, are left to do.
    """
    settings = await AppSettingsRepository.get()
    default = None
    if settings.channels_put_back_what != "original" and not kept:
        for channel_set in await AppSettingsRepository.get_channel_sets():
            if channel_set.id == settings.channels_put_back_set:
                default = channel_set
    # A default loadout that is gone must not leave the radio empty.
    with_originals = default is None or settings.channels_put_back_what == "both"
    default_keys = {entry.key.upper() for entry in default.channels} if default else set()

    wanted: dict[str, _Wanted] = {}
    for saved in await RadioChannelRepository.saved(radio):
        if saved.source == "radio" and not with_originals and saved.channel_key not in default_keys:
            continue
        name = saved.name
        channel = await ChannelRepository.get_by_key(saved.channel_key)
        if channel is not None and not is_public_channel_key(saved.channel_key):
            # Renamed in RTFM-EV. (Public has one fixed name there, so that is no rename.)
            name = channel.name
        ours = saved.source == "loadout" and saved.channel_key in default_keys
        wanted[saved.channel_key] = _Wanted(saved.channel_key, name, saved.slot, ours)
    for entry in default.channels if default else []:
        key = entry.key.upper()
        channel = await ChannelRepository.get_by_key(key)
        if key not in wanted and channel is not None:
            wanted[key] = _Wanted(key, channel.name, None, True)
    return list(wanted.values())


class _PutBack:
    def __init__(self, mc: Any, radio: str, limit: int, wanted: list[_Wanted], filled: dict):
        self.mc = mc
        self.radio = radio
        self.limit = limit
        self.waiting = {item.key: item for item in wanted}
        self.filled: dict[int, str] = filled
        # Slots that hold what they should.
        self.settled: set[int] = set()
        self.reasons: dict[str, Reason] = {}
        self.restored = 0
        self.unanswered = 0
        # After one unanswered command a late confirmation can be taken for the next one.
        self.unsure = False

    def _count(self, event: Any) -> None:
        if unanswered(event):
            self.unsure = True
        self.unanswered = self.unanswered + 1 if unanswered(event) else 0
        if self.unanswered >= MAX_UNANSWERED:
            raise _RadioSilent

    async def _read(self, slot: int) -> tuple[str, str] | None:
        event = await read_slot(self.mc, slot)
        self._count(event)
        return content_of(event)

    async def _write(self, slot: int, name: str, key: str) -> bool:
        event = await write_slot(self.mc, slot, name, key)
        self._count(event)
        if not unanswered(event) and event.type != EventType.OK:
            return False
        if not self.unsure:
            return True
        content = await self._read(slot)
        return content is not None and content[1] == ("" if not name else key)

    def _may_write(self, slot: int, content: tuple[str, str] | None) -> bool:
        if content is None:
            return False
        return content == ("", "") or self.filled.get(slot) == content[1]

    async def _is_back(self, item: _Wanted, slot: int) -> None:
        self.settled.add(slot)
        del self.waiting[item.key]
        self.reasons.pop(item.key, None)
        self.restored += 1
        await RadioChannelRepository.is_back(self.radio, slot, item.key, ours=item.ours)

    async def _try_slot(self, item: _Wanted, slot: int) -> bool:
        """Read the slot, then write the channel if that is allowed. True when it is there."""
        content = await self._read(slot)
        if content is not None and content[1] == item.key and content[0]:
            await self._is_back(item, slot)
            return True
        if not self._may_write(slot, content):
            return False
        if item.ours:
            # Before writing: a lost confirmation must not make it the user's.
            await RadioChannelRepository.set_filled(self.radio, slot, item.key, by_hand=True)
        if await self._write(slot, item.name, item.key):
            await self._is_back(item, slot)
            return True
        self.reasons[item.key] = "radio_error"
        return False

    async def _put_all_back(self) -> None:
        await self._remove_ours()
        # The radio queues a message by its slot number. RTFM-EV's own slots are empty now,
        # so what is waiting still belongs to the channels that were in them.
        await _fetch_waiting_messages(self.mc)
        for item in [i for i in self.waiting.values() if i.slot is not None]:
            if item.slot is not None and item.slot < self.limit and item.slot not in self.settled:
                await self._try_slot(item, item.slot)
        # A slot that refused a write is no reason to put the channel somewhere else.
        homeless = [i for i in self.waiting.values() if i.key not in self.reasons]
        if homeless:
            await self._place(homeless)

    async def _place(self, items: list[_Wanted]) -> None:
        """Channels without a slot of their own: where they are already, else a free slot."""
        held: dict[int, tuple[str, str] | None] = {}
        for slot in range(self.limit):
            if slot not in self.settled:
                held[slot] = await self._read(slot)
        for item in items:
            for slot, content in held.items():
                if content and content[0] and content[1] == item.key:
                    await self._is_back(item, slot)
                    break
        for item in items:
            if item.key not in self.waiting:
                continue
            for slot, content in held.items():
                if slot in self.settled or not self._may_write(slot, content):
                    continue
                if await self._try_slot(item, slot) or item.key in self.reasons:
                    break
            else:
                self.reasons[item.key] = "no_free_slot"

    async def _remove_ours(self) -> None:
        """Clear what RTFM-EV loaded itself, except a channel that belongs in that slot."""
        for slot, key in sorted(self.filled.items()):
            if slot >= self.limit:
                continue
            content = await self._read(slot)
            if content is None:
                continue
            item = self.waiting.get(key)
            if content[0] and content[1] == key:
                if item is not None and item.slot == slot:
                    await self._is_back(item, slot)
                    continue
                if not await self._write(slot, "", "00" * 16):
                    continue
            del self.filled[slot]
            await RadioChannelRepository.clear_filled(self.radio, [slot])


async def _fetch_waiting_messages(mc: Any) -> None:
    """Fetch what the radio has queued: those messages name a slot, not a channel."""
    from app.radio_sync import drain_pending_messages

    try:
        async with asyncio.timeout(DRAIN_SECONDS):
            await drain_pending_messages(mc)
    except TimeoutError:
        logger.warning("The radio's waiting messages were not all fetched before disconnecting")


async def put_back(
    mc: Any, channel_limit: int, seconds: float, *, kept: bool = False
) -> ChannelPutBackResult | None:
    """Put the channels back; None when the option is off or the radio is gone.

    Never raises. The caller holds the radio operation lock and closes the connection next.
    """
    work: _PutBack | None = None
    timed_out = False
    rest: Reason = "radio_error"
    try:
        radio = radio_key_of(mc)
        if radio is None or not mc.is_connected:
            return None
        if not await is_on(mc):
            return None
        await save_loaded(mc)
        wanted = await _wanted_channels(radio, kept)
        filled = await RadioChannelRepository.filled(radio)
        work = _PutBack(mc, radio, channel_limit, wanted, filled)
        async with asyncio.timeout(seconds):
            await mc.stop_auto_message_fetching()
            # The connection can stay open when closing it fails. Sends must then not count
            # on a slot this changes.
            radio_manager.reset_channel_send_cache()
            await work._put_all_back()
    except TimeoutError:
        timed_out, rest = True, "no_time"
    except _RadioSilent:
        rest = "no_answer"
    except Exception:
        logger.exception("Putting the channels back on the radio failed")
    if work is None:
        return None
    result = ChannelPutBackResult(
        restored=work.restored,
        failed=[
            ChannelPutBackFailure(name=item.name, reason=work.reasons.get(item.key, rest))
            for item in work.waiting.values()
        ],
        timed_out=timed_out,
    )
    logger.log(
        logging.WARNING if result.failed else logging.INFO,
        "Channels put back on the radio: %d, not put back: %d%s",
        result.restored,
        len(result.failed),
        " (out of time)" if timed_out else "",
    )
    return result


def seconds_left(stopping_at: float) -> float | None:
    """Time to put channels back at the end of a shutdown; None when there is too little."""
    left = SHUTDOWN_SECONDS - (time.monotonic() - stopping_at)
    return left if left >= 1 else None


async def put_back_at_shutdown(manager: Any) -> None:
    """First step of a shutdown: put the channels back and close the connection.

    Does nothing with the option off. When something else keeps the radio busy, the end of
    the shutdown does it, once the background tasks have stopped.
    """
    if not manager.is_connected:
        return
    try:
        if not await is_on(manager.meshcore):
            await save_loaded(manager.meshcore)
            return
        await manager.pause_connection(
            put_back_seconds=SHUTDOWN_SECONDS, lock_seconds=SHUTDOWN_LOCK_SECONDS
        )
    except RadioOperationBusyError:
        logger.info("The radio is busy; its channels are put back at the end of the shutdown")
    except Exception:
        logger.exception("Could not close the radio connection at the start of the shutdown")
