"""Put the radio's channels back before a planned disconnect (option, off by default).

RTFM-EV copies the channels it finds on the radio to its database and clears the slots.
With ``app_settings.channels_put_back`` on, ``read_and_save`` stores them per radio first,
and ``put_back`` writes them back when the user disconnects or the app shuts down.

Rules:

- Nothing is cleared before the list is stored, and a channel stays on the list until it
  is back on the radio or is deleted in RTFM-EV.
- Every slot is read right before it is written. Only an empty slot, or one that still
  holds what RTFM-EV put there, is written.
- One time limit covers the whole step, so a radio that does not answer cannot hold up a
  disconnect or a shutdown.

The caller holds the radio operation lock until the connection is closed. Local radio
commands only; nothing is transmitted, and no channel key is logged.
"""

import asyncio
import logging
from dataclasses import dataclass
from typing import Any, Literal

from meshcore import EventType

from app.channel_constants import is_public_channel_key
from app.models import ChannelPutBackFailure, ChannelPutBackResult
from app.radio import RadioOperationBusyError
from app.repository import AppSettingsRepository, ChannelRepository
from app.repository.radio_channels import RadioChannelRepository

logger = logging.getLogger(__name__)

DISCONNECT_SECONDS = 15.0
# Docker and the multi-radio supervisor kill the app 10 s after asking it to stop.
SHUTDOWN_SECONDS = 6.0
SHUTDOWN_LOCK_SECONDS = 2.0
COMMAND_SECONDS = 2.0
# Reading what is still queued on the radio may not use up the time for the channels.
DRAIN_SECONDS = 3.0
MAX_UNANSWERED = 2

CMD_SET_CHANNEL = 32
NAME_BYTES = 32

Reason = Literal["no_free_slot", "radio_error", "no_answer", "no_time"]


class _RadioSilent(Exception):
    """The radio left several commands in a row unanswered."""


def radio_key_of(mc: Any) -> str | None:
    info = getattr(mc, "self_info", None)
    key = info.get("public_key") if isinstance(info, dict) else None
    return key.strip().lower() if isinstance(key, str) and key.strip() else None


def unanswered(event: Any) -> bool:
    """True when the library gave up waiting, as opposed to an answer from the radio."""
    if event is None:
        return True
    payload = event.payload if isinstance(event.payload, dict) else {}
    return event.type == EventType.ERROR and "reason" in payload


def content_of(event: Any) -> tuple[str, str] | None:
    """``(name, key)`` of a slot; an empty slot has no name and an all-zero key."""
    if event is None or event.type != EventType.CHANNEL_INFO:
        return None
    payload = event.payload or {}
    name = (payload.get("channel_name") or "").strip("\x00")
    key = bytes(payload.get("channel_secret") or b"").hex().upper()
    return name, "" if key == "0" * len(key) else key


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
        result = await mc.commands.get_channel(idx)
        if unanswered(result):
            result = await mc.commands.get_channel(idx)
        results[idx] = result
    return results


async def read_slot(mc: Any, slot: int) -> Any:
    """The radio's answer for one slot, None when it takes too long."""
    try:
        async with asyncio.timeout(COMMAND_SECONDS):
            return await mc.commands.get_channel(slot)
    except TimeoutError:
        return None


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
        wanted = (await AppSettingsRepository.get()).channels_put_back
    except Exception as exc:
        # Unknown: do as if it is on, so nothing is cleared that may have to go back.
        logger.warning("Could not read the settings before the channel sync: %s", exc)
        wanted = True
    if not wanted:
        return {}
    results = await read_all(mc, channel_limit)
    found: list[tuple[int, str, str]] = []
    for idx, result in results.items():
        content = content_of(result)
        if content and content[0]:
            found.append((idx, content[0], content[1] or "00" * 16))
    if found:
        radio = radio_key_of(mc)
        if radio is None:
            raise RuntimeError("the radio reported no public key, so its channels cannot be saved")
        await RadioChannelRepository.remember_found(radio, found)
    return results


async def note_filled(mc: Any, channel_key: str, slot: int, *, by_hand: bool = False) -> None:
    """Record that RTFM-EV wrote a channel into a slot. Never raises: a send goes on.

    ``by_hand``: from a loadout, so it is the user's once the channels are kept.
    """
    radio = radio_key_of(mc)
    if radio is None:
        return
    try:
        await RadioChannelRepository.set_filled(radio, slot, channel_key, by_hand=by_hand)
    except Exception as exc:
        logger.warning("Could not record the channel in radio slot %d: %s", slot, exc)


async def note_cleared(mc: Any, slots: list[int]) -> None:
    """Record that slots are empty again. Never raises."""
    radio = radio_key_of(mc)
    if radio is None or not slots:
        return
    try:
        await RadioChannelRepository.clear_filled(radio, slots)
    except Exception as exc:
        logger.warning("Could not record the cleared radio slots: %s", exc)


async def note_loadout(mc: Any, channels: list[tuple[str, str]]) -> None:
    """Keep channels the user loaded by hand, ``(name, key)``, for the disconnect."""
    radio = radio_key_of(mc)
    if radio is None or not (await AppSettingsRepository.get()).channels_put_back:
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

    def _count(self, event: Any) -> None:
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
        return event is not None and event.type == EventType.OK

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
        if await self._write(slot, item.name, item.key):
            await self._is_back(item, slot)
            return True
        self.reasons[item.key] = "radio_error"
        return False

    async def _put_all_back(self) -> None:
        for item in [i for i in self.waiting.values() if i.slot is not None]:
            if item.slot is not None and item.slot < self.limit and item.slot not in self.settled:
                await self._try_slot(item, item.slot)
        # A slot that refused a write is no reason to put the channel somewhere else.
        homeless = [i for i in self.waiting.values() if i.key not in self.reasons]
        if homeless:
            await self._place(homeless)
        await self._remove_leftovers()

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

    async def _remove_leftovers(self) -> None:
        """Clear what RTFM-EV loaded for its own sends."""
        for slot, key in sorted(self.filled.items()):
            if slot in self.settled or slot >= self.limit:
                continue
            content = await self._read(slot)
            if content is None:
                continue
            if content[0] and content[1] == key and not await self._write(slot, "", "00" * 16):
                continue
            await RadioChannelRepository.clear_filled(self.radio, [slot])


async def _fetch_waiting_messages(mc: Any) -> None:
    """Fetch what the radio has queued: those messages name a slot, not a channel."""
    from app.radio_sync import drain_pending_messages

    await mc.stop_auto_message_fetching()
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
        if not (await AppSettingsRepository.get()).channels_put_back:
            return None
        wanted = await _wanted_channels(radio, kept)
        filled = await RadioChannelRepository.filled(radio)
        work = _PutBack(mc, radio, channel_limit, wanted, filled)
        async with asyncio.timeout(seconds):
            await _fetch_waiting_messages(mc)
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


async def put_back_at_shutdown(radio_manager: Any) -> None:
    """First step of a shutdown: put the channels back and close the connection.

    Does nothing with the option off. When something else keeps the radio busy, the end of
    the shutdown does it, once the background tasks have stopped.
    """
    if not radio_manager.is_connected:
        return
    try:
        if not (await AppSettingsRepository.get()).channels_put_back:
            return
        await radio_manager.pause_connection(
            put_back_seconds=SHUTDOWN_SECONDS, lock_seconds=SHUTDOWN_LOCK_SECONDS
        )
    except RadioOperationBusyError:
        logger.info("The radio is busy; its channels are put back at the end of the shutdown")
    except Exception:
        logger.exception("Could not close the radio connection at the start of the shutdown")
