"""Tell every connected browser that a conversation's read state changed.

Read state lives on the server (``last_read_at`` plus ``last_read_message_id``
on channels and contacts), but marking read used to return without any event,
so a second browser kept its unread badges until a reload (upstream #368).

After each change the routers call one of these helpers, which broadcast a
``read_state`` WebSocket event. ``has_unread`` is a cheap upper bound: False
means no incoming message is left after the read cursor at all, so a client can
clear the badge without asking. True means some may be left (hide filters and
mute can still make the real count 0), so the client fetches ``/unreads`` once.
"""

from __future__ import annotations

from typing import Literal

from app.repository import MessageRepository
from app.websocket import broadcast_event


async def broadcast_conversation_read_state(
    conversation_type: Literal["channel", "contact"], key: str
) -> None:
    """Broadcast the read state of one conversation after it changed."""
    normalized = key.upper() if conversation_type == "channel" else key.lower()
    last_read_at, has_unread = await MessageRepository.get_read_cursor_state(
        conversation_type, normalized
    )
    broadcast_event(
        "read_state",
        {
            "type": conversation_type,
            "key": normalized,
            "last_read_at": last_read_at,
            "has_unread": has_unread,
        },
    )


def broadcast_all_read(timestamp: int) -> None:
    """Broadcast that every conversation was marked read at ``timestamp``."""
    broadcast_event(
        "read_state",
        {"type": "all", "key": None, "last_read_at": timestamp, "has_unread": False},
    )
