"""Leave the channels on the radio while RTFM-EV is connected (option, off by default).

With ``app_settings.channels_kept`` on, connecting copies the radio's channels to the
database and clears nothing. ``RadioManager.kept_slots`` then says what is in each slot;
it is None in a session without the option, and everything here is then unused.

Rules:

- A slot that holds a channel RTFM-EV did not load for its own sends is never written.
  Loadouts count as the user's.
- Other clients can change a slot at any time, so it is read again right before a send,
  and before and after a write. Between that last read and the send stays a gap of one
  command that RTFM-EV cannot close.
- A slot that cannot be read is not free, and neither is one with a key but no name.
- A channel deleted in RTFM-EV stays on the radio and out of the app.
- The choice is made once per connection (``decide``). As long as the setting cannot be
  read, the channels are kept, and the next connect, send or loadout tries again.

The caller holds the radio operation lock. Local radio commands only; nothing is
transmitted here, and no channel key is logged.
"""

import logging
import time
from typing import Any

from fastapi import HTTPException
from meshcore import EventType

from app.radio import KeptSlots
from app.repository import AppSettingsRepository, ChannelRepository
from app.repository.radio_channels import RadioChannelRepository
from app.services import channel_put_back as slots
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

NO_KEY = "0" * 32
# The message poll fallback asks for a check every 10 s; every slot is read this often.
REFRESH_SECONDS = 3000
# For finding and loading the slot of one send. A radio with 40 slots gets 0.7 s for each.
FIND_SLOT_SECONDS = 30.0


async def decide(radio_manager: Any) -> bool:
    """Whether the radio keeps its channels during this connection.

    Also called before a write, for a connection whose setup did not get this far: the
    slots were then not read, and a send looks at them itself.
    """
    if not radio_manager.kept_slots_decided:
        try:
            keep = (await AppSettingsRepository.get()).channels_kept
            radio_manager.kept_slots_decided = True
        except Exception as exc:
            logger.warning("Could not read the settings, so no channel is cleared: %s", exc)
            keep = True
        if not keep:
            radio_manager.kept_slots = None
        elif radio_manager.kept_slots is None:
            radio_manager.kept_slots = KeptSlots()
    return radio_manager.kept_slots is not None


def _held(content: tuple[str, str]) -> str:
    """What ``KeptSlots.held`` says about a slot: a key, or '' for a free one."""
    return "" if content == ("", "") else content[1] or NO_KEY


async def copy_to_database(event: Any) -> str | None:
    """Add a channel found in a slot to the app; its key, or None when it has no channel.

    A name given in RTFM-EV stays, and a channel deleted there stays away.
    """
    content = slots.content_of(event)
    if content is None or not content[0]:
        return None
    name, key = content[0], content[1] or NO_KEY
    if await RadioChannelRepository.is_hidden(key):
        return key
    if await ChannelRepository.get_by_key(key) is None:
        await ChannelRepository.upsert(
            key=key, name=name, is_hashtag=name.startswith("#"), on_radio=True
        )
        channel = await ChannelRepository.get_by_key(key)
        if channel is not None:
            broadcast_event("channel", channel.model_dump())
    return key


async def begin(mc: Any, radio_manager: Any, limit: int) -> dict:
    """In place of the clearing at connect: read every slot and copy its channel."""
    await slots.save_loaded(mc)
    synced = await _read_all(mc, radio_manager.kept_slots, limit)
    radio = slots.radio_key_of(mc)
    if radio is not None:
        await RadioChannelRepository.loadouts_are_the_users(radio)
        await _drop_replaced(radio, radio_manager.kept_slots)
    logger.info("Channels on the radio are kept: %d copied, none cleared", synced)
    return {"synced": synced, "cleared": 0}


async def _drop_replaced(radio: str, kept: KeptSlots) -> None:
    """A slot that holds something else by now is not RTFM-EV's, also not when its channel
    comes back later: then another client put it there."""
    filled = await RadioChannelRepository.filled(radio)
    gone = [slot for slot, key in filled.items() if kept.held.get(slot, key) != key]
    if gone:
        await RadioChannelRepository.clear_filled(radio, gone)


async def _drop_if_replaced(mc: Any, slot: int, key: str) -> None:
    """The same for one slot that was just read."""
    radio = slots.radio_key_of(mc)
    if radio and (await RadioChannelRepository.filled(radio)).get(slot, key) != key:
        await slots.note_cleared(mc, [slot])


async def refresh(mc: Any, kept: KeptSlots, limit: int) -> None:
    """The hourly check: take over what other clients changed on the radio."""
    if time.time() - kept.read_at >= REFRESH_SECONDS:
        await _read_all(mc, kept, limit)
        radio = slots.radio_key_of(mc)
        if radio is not None:
            await _drop_replaced(radio, kept)


async def _read_all(mc: Any, kept: KeptSlots, limit: int) -> int:
    events = await slots.read_all(mc, limit)
    # First the slots, then the database: a failing copy must not make a send guess.
    kept.held.clear()
    for slot, event in events.items():
        content = slots.content_of(event)
        if content is not None:
            kept.held[slot] = _held(content)
    kept.read_at = time.time()
    synced = 0
    for event in events.values():
        if await copy_to_database(event) is not None:
            synced += 1
    await _show_on_radio(kept)
    return synced


async def _show_on_radio(kept: KeptSlots) -> None:
    """Only for the "On radio" mark in the app, so a failure stops nothing."""
    try:
        await ChannelRepository.set_on_radio({key for key in kept.held.values() if key})
    except Exception as exc:
        logger.warning("Could not mark the channels on the radio: %s", exc)


# -- sending --


class _SlotFinder:
    def __init__(self, mc: Any, kept: KeptSlots, name: str, key: str, action: str):
        self.mc = mc
        self.kept = kept
        self.name = name
        self.key = key
        self.action = action
        self.unanswered = 0
        self.stop_at = time.monotonic() + FIND_SLOT_SECONDS

    def _give_up(self, what: str) -> HTTPException:
        logger.warning("%s while its channels were read before %s", what, self.action)
        return HTTPException(
            status_code=422,
            detail=(
                f"{what} while its channels were read before {self.action}. Try again in a "
                "moment. If this keeps happening, disconnect the radio and connect it again."
            ),
        )

    async def _read(self, slot: int) -> tuple[str, str] | None:
        if time.monotonic() >= self.stop_at:
            raise self._give_up("The radio took too long")
        event = await slots.read_slot(self.mc, slot)
        if slots.unanswered(event):
            self.unanswered += 1
            if self.unanswered >= slots.MAX_UNANSWERED:
                raise self._give_up("The radio did not answer")
        else:
            self.unanswered = 0
        content = slots.content_of(event)
        if content is None:
            self.kept.held.pop(slot, None)
        else:
            self.kept.held[slot] = _held(content)
            await _drop_if_replaced(self.mc, slot, content[1])
        return content

    def _is_ours(self, content: tuple[str, str] | None) -> bool:
        return content is not None and bool(content[0]) and content[1] == self.key

    async def _load(self, slot: int, replaces: str | None) -> bool:
        """Write the channel when the slot is still free (or holds ``replaces``)."""
        content = await self._read(slot)
        if self._is_ours(content):
            return True
        if content is None or (content != ("", "") and content[1] != replaces):
            return False
        # Noted first: when the answer gets lost, the channel is still known as RTFM-EV's.
        await slots.note_filled(self.mc, self.key, slot)
        event = await slots.write_slot(self.mc, slot, self.name, self.key)
        if event is None or event.type == EventType.ERROR:
            await slots.SlotClaim(self.mc, slot, self.key, replaces).write_failed()
            logger.warning(
                "Could not put the channel in radio slot %d before %s", slot, self.action
            )
            raise HTTPException(
                status_code=422,
                detail=f"Failed to configure channel on radio before {self.action}",
            )
        self.kept.wrote(slot, self.key)
        await _show_on_radio(self.kept)
        # The last thing before the send, so another client's change is seen.
        content = await self._read(slot)
        if content is None:
            # Not on to the next slot: the channel can be in this one.
            raise HTTPException(
                status_code=422,
                detail=f"The radio did not confirm the channel before {self.action}",
            )
        return self._is_ours(content)

    async def _find_slot(self, limit: int, shared: bool, radio: str | None) -> int:
        held = self.kept.held
        known = next((slot for slot, key in held.items() if key == self.key), None)
        if known is not None and self._is_ours(await self._read(known)):
            return known
        # Look everywhere when the list is wrong or incomplete, or may be: over TCP other
        # clients share the radio.
        if known is not None or shared or len(held) < limit:
            for slot in range(limit):
                if self._is_ours(await self._read(slot)):
                    return slot
        for slot in [s for s, key in sorted(held.items()) if key == ""]:
            if await self._load(slot, None):
                return slot
        # Full: a channel RTFM-EV loaded for an earlier send makes room, longest unused first.
        filled = await RadioChannelRepository.filled_for_sends(radio) if radio else {}
        own = [s for s, key in filled.items() if held.get(s) == key]
        for slot in sorted(own, key=lambda s: self.kept.used.get(filled[s], 0.0)):
            if await self._load(slot, filled[slot]):
                return slot
        unread = sum(slot not in held for slot in range(limit))
        if unread:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"No free channel slot found: the radio gave no answer about {unread} of "
                    f"{limit} channel slots. Try again in a moment. If this keeps happening, "
                    "disconnect the radio and connect it again."
                ),
            )
        raise HTTPException(
            status_code=409,
            detail=(
                f"No free channel slot on the radio: all {limit} channel slots are in use and "
                "RTFM-EV is set to keep them. Remove a channel from the radio, or turn off "
                "'Keep channels on the radio' in Settings > Contacts and channels."
            ),
        )


async def slot_for_send(
    mc: Any, radio_manager: Any, *, name: str, key: str, limit: int, action: str
) -> int:
    """The slot that holds the channel, loaded there when needed; read just before returning."""
    kept = radio_manager.kept_slots
    assert kept is not None
    finder = _SlotFinder(mc, kept, name, key.upper(), action)
    slot = await finder._find_slot(
        limit, not radio_manager.channel_slot_reuse_enabled(), slots.radio_key_of(mc)
    )
    kept.used[key.upper()] = time.monotonic()
    return slot


# -- queued messages --


async def channel_in_slot(slot: object, expected: str, arrived_at: float | None) -> str:
    """The key of the channel a queued message came in on; ``expected`` when unknown.

    The message names only its slot, and another client may have changed that one, so the
    slot is read. Not when RTFM-EV itself wrote it after the message arrived
    (``arrived_at``, monotonic): ``expected`` is from before that.
    """
    from app.radio import radio_manager

    kept = radio_manager.kept_slots
    if kept is None or not isinstance(slot, int):
        return expected
    try:
        async with radio_manager.radio_operation("check_channel_slot") as mc:
            # Under the lock: a send that was busy has written its slot by now.
            if arrived_at is not None and kept.written.get(slot, -1.0) >= arrived_at:
                return expected
            event = await slots.read_slot(mc, slot)
        content = slots.content_of(event)
        if content is None or not content[0]:
            return expected
        kept.held[slot] = _held(content)
        await _drop_if_replaced(mc, slot, content[1])
        return await copy_to_database(event) or expected
    except Exception as exc:
        logger.debug("Could not check channel slot %d: %s", slot, exc)
        return expected
