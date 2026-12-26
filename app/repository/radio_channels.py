"""What was on each radio's channel slots, and which slots RTFM-EV filled itself.

``radio_saved_channels`` and ``radio_filled_slots`` (migration ``_208``), both per radio
by its public key. Used by ``app/services/channel_put_back.py`` and ``channel_keep.py``.
``ChannelRepository.delete`` also removes a channel from the saved lists, in its own
transaction, and adds it to ``radio_hidden_channels`` (``_209``) while the option to keep
the channels on the radio is on; ``upsert`` takes it off that list.
"""

from dataclasses import dataclass
from typing import Literal

from app.database import db

ChannelSource = Literal["radio", "loadout"]


@dataclass(frozen=True)
class SavedChannel:
    channel_key: str
    name: str
    slot: int | None
    source: ChannelSource


class RadioChannelRepository:
    @staticmethod
    async def saved(radio_key: str) -> list[SavedChannel]:
        """The channels waiting to go back: found on the radio first, then by slot."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT channel_key, name, slot, source FROM radio_saved_channels "
                "WHERE radio_key = ? ORDER BY source = 'loadout', slot IS NULL, slot, channel_key",
                (radio_key,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            SavedChannel(row["channel_key"], row["name"], row["slot"], row["source"])
            for row in rows
        ]

    @staticmethod
    async def filled(radio_key: str) -> dict[int, str]:
        """Slot to key of what RTFM-EV itself last wrote there."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT slot, channel_key FROM radio_filled_slots WHERE radio_key = ?",
                (radio_key,),
            ) as cursor:
                return {row["slot"]: row["channel_key"] for row in await cursor.fetchall()}

    @staticmethod
    async def remember_found(radio_key: str, found: list[tuple[int, str, str]]) -> None:
        """Add the channels found on the radio, as ``(slot, name, key)``.

        What RTFM-EV wrote there itself is not the user's and is skipped. A found channel
        wins its slot; one saved earlier for that slot stays, without a slot.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT slot, channel_key FROM radio_filled_slots WHERE radio_key = ?",
                (radio_key,),
            ) as cursor:
                filled = {row["slot"]: row["channel_key"] for row in await cursor.fetchall()}
            seen: set[str] = set()
            for slot, name, key in found:
                if filled.get(slot) == key or key in seen:
                    continue
                seen.add(key)
                async with conn.execute(
                    "UPDATE radio_saved_channels SET slot = NULL WHERE radio_key = ? AND slot = ?",
                    (radio_key, slot),
                ):
                    pass
                async with conn.execute(
                    "INSERT INTO radio_saved_channels (radio_key, channel_key, name, slot, source) "
                    "VALUES (?, ?, ?, ?, 'radio') ON CONFLICT(radio_key, channel_key) "
                    "DO UPDATE SET name = excluded.name, slot = excluded.slot, source = 'radio'",
                    (radio_key, key, name, slot),
                ):
                    pass

    @staticmethod
    async def remember_loadout(radio_key: str, channels: list[tuple[str, str]]) -> None:
        """Keep channels loaded by hand, as ``(name, key)``; one saved already stays as it is."""
        async with db.tx() as conn:
            for name, key in channels:
                async with conn.execute(
                    "INSERT OR IGNORE INTO radio_saved_channels "
                    "(radio_key, channel_key, name, slot, source) VALUES (?, ?, ?, NULL, 'loadout')",
                    (radio_key, key.upper(), name),
                ):
                    pass

    @staticmethod
    async def forget_saved(radio_key: str) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM radio_saved_channels WHERE radio_key = ?", (radio_key,)
            ):
                pass

    @staticmethod
    async def filled_for_sends(radio_key: str) -> dict[int, str]:
        """As ``filled``, without what a loadout put there."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT slot, channel_key FROM radio_filled_slots "
                "WHERE radio_key = ? AND by_hand = 0",
                (radio_key,),
            ) as cursor:
                return {row["slot"]: row["channel_key"] for row in await cursor.fetchall()}

    @staticmethod
    async def loadouts_are_the_users(radio_key: str) -> None:
        """The channels are kept from now on: forget that RTFM-EV wrote the loadouts."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM radio_filled_slots WHERE radio_key = ? AND by_hand = 1",
                (radio_key,),
            ):
                pass

    @staticmethod
    async def is_hidden(channel_key: str) -> bool:
        """True when the channel was deleted in RTFM-EV while the radio keeps its channels."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT 1 FROM radio_hidden_channels WHERE channel_key = ?",
                (channel_key.upper(),),
            ) as cursor:
                return await cursor.fetchone() is not None

    @staticmethod
    async def set_filled(
        radio_key: str, slot: int, channel_key: str, *, by_hand: bool = False
    ) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT OR REPLACE INTO radio_filled_slots (radio_key, slot, channel_key, by_hand) "
                "VALUES (?, ?, ?, ?)",
                (radio_key, slot, channel_key.upper(), 1 if by_hand else 0),
            ):
                pass

    @staticmethod
    async def clear_filled(radio_key: str, slots: list[int]) -> None:
        async with db.tx() as conn:
            for slot in slots:
                async with conn.execute(
                    "DELETE FROM radio_filled_slots WHERE radio_key = ? AND slot = ?",
                    (radio_key, slot),
                ):
                    pass

    @staticmethod
    async def is_back(radio_key: str, slot: int, channel_key: str, *, ours: bool) -> None:
        """A channel is on the radio again: drop it from the list.

        ``ours`` keeps the slot marked as filled by RTFM-EV (the default loadout), so the
        next connect does not take the channel for one of the user's own.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM radio_saved_channels WHERE radio_key = ? AND channel_key = ?",
                (radio_key, channel_key),
            ):
                pass
            if ours:
                sql = (
                    "INSERT OR REPLACE INTO radio_filled_slots "
                    "(radio_key, slot, channel_key, by_hand) VALUES (?, ?, ?, 1)"
                )
                params: tuple = (radio_key, slot, channel_key)
            else:
                sql = "DELETE FROM radio_filled_slots WHERE radio_key = ? AND slot = ?"
                params = (radio_key, slot)
            async with conn.execute(sql, params):
                pass
