"""Keeps ``messages.malformed`` in step with the operator's malformed settings."""

import asyncio
import logging

from app.malformed import SHORT_TEXT_ROW_EXTRA, MalformedRule, malformed_reason
from app.repository import AppSettingsRepository, MessageRepository
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

# Two saves in a row: the later scan runs last, on the limit saved last.
_rescan_lock = asyncio.Lock()
_BATCH = 2000


def _body(text: str | None, sender_name: str | None) -> str:
    """The message text without the ``sender: `` prefix, as checked at ingest."""
    body = text or ""
    prefix = f"{sender_name}: " if sender_name else ""
    return body[len(prefix) :] if prefix and body.startswith(prefix) else body


def _changes(rows: list[dict], rule: MalformedRule) -> list[tuple[int, bool, str | None]]:
    """The rows whose flag or reason is not what the rule says, with what it should be."""
    updates: list[tuple[int, bool, str | None]] = []
    for row in rows:
        reason = malformed_reason(
            _body(row["text"], row["sender_name"]),
            row["sender_timestamp"],
            row["received_at"],
            rule.clock_ahead_minutes,
            strict_text=rule.strict_text,
        )
        if bool(row["malformed"]) != (reason is not None) or row["malformed_reason"] != reason:
            updates.append((row["id"], reason is not None, reason))
    return updates


async def rescan_short_text() -> int:
    """Apply the stricter text check, on or off, to stored messages; returns rows changed.

    Only short messages can change, read in batches. Announced like
    ``rescan_clock_ahead``.
    """
    changed = last_id = 0
    async with _rescan_lock:
        rule = await AppSettingsRepository.get_malformed_rule()
        while True:
            rows = await MessageRepository.get_short_channel_rows(
                SHORT_TEXT_ROW_EXTRA, last_id, _BATCH
            )
            changed += await MessageRepository.set_malformed(_changes(rows, rule))
            if len(rows) < _BATCH:
                break
            last_id = rows[-1]["id"]
    if changed:
        logger.info("The stricter text check changed the malformed flag on %d message(s)", changed)
        broadcast_event("malformed_applied", {"changed": changed})
    return changed


async def rescan_clock_ahead() -> int:
    """Apply the saved limit to stored future-stamped messages; returns rows changed.

    Only a row stamped after it was received can change, so only those are
    read; the rest of the malformed rule (text, a clock never set) is checked
    again with them. Browsers hold loaded messages with the old flag, so a
    change is announced with a ``malformed_applied`` event and they load them
    again.
    """
    async with _rescan_lock:
        rule = await AppSettingsRepository.get_malformed_rule()
        rows = await MessageRepository.get_future_stamped_channel_rows()
        changed = await MessageRepository.set_malformed(_changes(rows, rule))
    if changed:
        logger.info("Clock-ahead limit changed the malformed flag on %d message(s)", changed)
        broadcast_event("malformed_applied", {"changed": changed})
    return changed
