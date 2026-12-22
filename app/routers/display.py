"""One read-only call for a wall display or small microcontroller screen.

Nothing is sent over RF, written or marked as read. Direct messages and room
server messages are never part of the answer, and channel keys are not either.
"""

import time

from fastapi import APIRouter, Query

from app.chat_markup import plain_chat_text
from app.models import DisplayChannelActivity, DisplayContact, DisplayFeed, DisplayMessage
from app.reaction_payloads import channel_sender, message_body
from app.repository import AppSettingsRepository
from app.repository.display import MAX_ACTIVITY_CHANNELS, TEXT_CHARS, DisplayRepository
from app.services.bot_lists import bot_lists
from app.services.radio_runtime import radio_runtime as radio_manager

router = APIRouter(prefix="/display", tags=["display"])


@router.get("/feed", response_model=DisplayFeed)
async def get_display_feed(
    message_limit: int = Query(default=10, ge=1, le=50),
    contact_limit: int = Query(default=10, ge=1, le=50),
    window: int = Query(default=60, ge=1, le=1440, description="Activity window in minutes"),
) -> DisplayFeed:
    """Latest channel messages, channel activity and recently heard contacts.

    Leaves out what the chat hides: blocked keys and names (and bots with Hide
    bots on), muted channels, reactions, and the messages the server-side chat
    filters hide.
    """
    now = int(time.time())
    settings = await AppSettingsRepository.get()
    blocked_keys, blocked_names = await bot_lists.hidden_senders(settings)
    hidden = {
        "blocked_keys": blocked_keys,
        "blocked_names": blocked_names,
        "hidden_hop_widths": settings.hidden_hop_widths or None,
        "hidden_radio_sfs": settings.hidden_radio_sfs or None,
        "hide_malformed": settings.hide_malformed,
        "hide_name_filtered": settings.hide_name_filtered,
        "hide_spam": settings.hide_spam,
        "hide_duplicates": settings.hide_duplicates,
    }
    rows = await DisplayRepository.get_latest_messages(message_limit, **hidden)
    activity = await DisplayRepository.get_channel_activity(now - window * 60, **hidden)
    contacts = await DisplayRepository.get_recent_contacts(
        contact_limit, blocked_keys, blocked_names
    )
    return DisplayFeed(
        generated_at=now,
        radio_connected=radio_manager.is_connected,
        window_minutes=window,
        messages=[
            DisplayMessage(
                id=row["id"],
                channel=row["channel"],
                # A name with brackets is stored without a sender; chat shows the prefix.
                sender=row["sender_name"] or channel_sender(row["text"]),
                text=plain_chat_text(message_body(row["text"], "CHAN"))[:TEXT_CHARS],
                outgoing=bool(row["outgoing"]),
                received_at=row["received_at"],
            )
            for row in rows
        ],
        channel_message_total=sum(row["count"] for row in activity),
        channel_activity=[
            DisplayChannelActivity(**row) for row in activity[:MAX_ACTIVITY_CHANNELS]
        ],
        contacts=[DisplayContact(**row) for row in contacts],
    )
