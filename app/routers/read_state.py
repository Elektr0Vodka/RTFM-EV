"""Read state management endpoints."""

import logging
import time

from fastapi import APIRouter

from app.models import ConversationPreview, ConversationPreviews, UnreadCounts
from app.repository import (
    AppSettingsRepository,
    ChannelRepository,
    ContactRepository,
    MessageRepository,
)
from app.services.bot_lists import bot_lists
from app.services.radio_runtime import radio_runtime as radio_manager
from app.services.read_state_events import broadcast_all_read

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/read-state", tags=["read-state"])


@router.get("/unreads", response_model=UnreadCounts)
async def get_unreads() -> UnreadCounts:
    """Get unread counts, mention flags, and last message times for all conversations.

    Computes unread counts server-side using last_read_at timestamps on
    channels and contacts, avoiding the need to fetch bulk messages.
    The radio's own name is sourced directly from the connected radio
    for @mention detection.
    """
    name: str | None = None
    mc = radio_manager.meshcore
    if mc and mc.self_info:
        name = mc.self_info.get("name") or None
    settings = await AppSettingsRepository.get()
    blocked_keys, blocked_names = await bot_lists.hidden_senders(settings)
    data = await MessageRepository.get_unread_counts(
        name,
        blocked_keys=blocked_keys,
        blocked_names=blocked_names,
        hidden_hop_widths=settings.hidden_hop_widths or None,
        hidden_radio_sfs=settings.hidden_radio_sfs or None,
        hide_malformed=settings.hide_malformed,
        hide_name_filtered=settings.hide_name_filtered,
        hide_spam=settings.hide_spam,
    )
    return UnreadCounts(**data)


@router.get("/previews", response_model=ConversationPreviews)
async def get_previews() -> ConversationPreviews:
    """Newest shown message of every conversation, for the chat list column.

    A separate call from ``/unreads`` so the unread refresh (and the gateway's
    20 s poll) stays free of message text. Same hide filters as ``/unreads``;
    channels without a stored key are left out.
    """
    settings = await AppSettingsRepository.get()
    blocked_keys, blocked_names = await bot_lists.hidden_senders(settings)
    data = await MessageRepository.get_conversation_previews(
        blocked_keys=blocked_keys,
        blocked_names=blocked_names,
        hidden_hop_widths=settings.hidden_hop_widths or None,
        hidden_radio_sfs=settings.hidden_radio_sfs or None,
        hide_malformed=settings.hide_malformed,
        hide_name_filtered=settings.hide_name_filtered,
        hide_spam=settings.hide_spam,
    )
    return ConversationPreviews(
        previews={key: ConversationPreview(**row) for key, row in data.items()}
    )


@router.post("/mark-all-read")
async def mark_all_read() -> dict:
    """Mark all contacts and channels as read.

    Updates last_read_at to current timestamp for all contacts and channels
    using two repository updates (same timestamp value across both tables).
    """
    now = int(time.time())

    await ContactRepository.mark_all_read(now)
    await ChannelRepository.mark_all_read(now)

    logger.info("Marked all contacts and channels as read at %d", now)
    broadcast_all_read(now)
    return {"status": "ok", "timestamp": now}
