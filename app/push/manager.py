"""Web Push dispatch manager.

Checks the global push-enabled conversation list (stored in app_settings)
and sends push notifications to ALL registered devices when a matching
incoming message arrives.
"""

import asyncio
import json
import logging
from dataclasses import dataclass

from pywebpush import WebPushException

from app.chat_markup import plain_chat_text
from app.decoder import TXT_TYPE_CLI_COMMAND
from app.mesh_names import name_listed
from app.meshcomod_contact import is_meshcomod_command_contact
from app.outbound_guard import OutboundPath, check_outbound
from app.path_utils import message_hidden_by_hop_width
from app.push.send import send_push
from app.push.vapid import get_vapid_claims, get_vapid_private_key
from app.radio_stamp import message_hidden_by_radio_sf
from app.reaction_payloads import channel_sender
from app.repository.channels import ChannelRepository
from app.repository.contacts import ContactRepository
from app.repository.push_subscriptions import PushSubscriptionRepository
from app.repository.settings import AppSettingsRepository
from app.services.bot_lists import bot_lists

logger = logging.getLogger(__name__)

_SEND_TIMEOUT = 15  # seconds per push send


def _state_key_for_message(data: dict) -> str:
    """Derive the conversation state key from a message event payload."""
    msg_type = data.get("type", "")
    conversation_key = data.get("conversation_key", "")
    if msg_type == "PRIV":
        return f"contact-{conversation_key}"
    return f"channel-{conversation_key}"


def _build_payload(data: dict) -> str:
    """Build the push notification JSON payload from a message event."""
    msg_type = data.get("type", "")
    text = data.get("text", "")
    sender_name = data.get("sender_name") or ""
    channel_name = data.get("channel_name") or ""

    if msg_type == "PRIV":
        title = f"Message from {sender_name}" if sender_name else "New direct message"
        body = plain_chat_text(text)
    else:
        title = channel_name if channel_name else "Channel message"
        # Stored as "Sender: body"; keep the sender, drop chat markup from the body.
        prefix = channel_sender(text)
        body = (
            f"{prefix}: {plain_chat_text(text[len(prefix) + 2 :])}"
            if prefix
            else plain_chat_text(text)
        )

    conversation_key = data.get("conversation_key", "")
    state_key = _state_key_for_message(data)
    if msg_type == "PRIV":
        url_hash = f"#contact/{conversation_key}"
    else:
        url_hash = f"#channel/{conversation_key}"

    return json.dumps(
        {
            "title": title,
            "body": body,
            # Tag per conversation so different conversations coexist in the
            # notification tray, while repeated messages in the same
            # conversation replace each other.
            "tag": f"meshcore-{state_key}",
            "url_hash": url_hash,
        }
    )


def _is_blocked(data: dict, blocked_keys: list[str], blocked_names: list[str]) -> bool:
    """Same rule as the frontend's isMessageBlocked and the unread-count query."""
    if blocked_keys:
        keys = {k.lower() for k in blocked_keys}
        if data.get("type") == "PRIV" and str(data.get("conversation_key", "")).lower() in keys:
            return True
        sender_key = data.get("sender_key")
        if data.get("type") == "CHAN" and sender_key and str(sender_key).lower() in keys:
            return True
    sender_name = data.get("sender_name")
    if not sender_name and data.get("type") == "CHAN":
        # Stored without a sender (a name with brackets); chat shows the text's prefix.
        sender_name = channel_sender(str(data.get("text") or ""))
    return bool(blocked_names and sender_name and name_listed(sender_name, blocked_names))


async def _with_contact_nickname(data: dict) -> dict:
    """Name a DM's sender by the contact's local nickname when one is set.

    Web Push goes only to the user's own devices, so it shows the name the
    rest of the app shows. Room server posts keep the author's name.
    """
    try:
        contact = await ContactRepository.get_by_key(str(data.get("conversation_key") or ""))
    except Exception:
        logger.debug("Push dispatch: failed to look up the contact nickname", exc_info=True)
        return data
    if contact is None or contact.type == 3:
        return data
    nickname = (contact.nickname or "").strip()
    return {**data, "sender_name": nickname} if nickname else data


def _subscription_info(sub: dict) -> dict:
    """Build the subscription_info dict that pywebpush expects."""
    return {
        "endpoint": sub["endpoint"],
        "keys": {
            "p256dh": sub["p256dh"],
            "auth": sub["auth"],
        },
    }


@dataclass
class _SendResult:
    sub_id: str
    success: bool = False
    expired: bool = False


class PushManager:
    async def dispatch_message(self, data: dict) -> None:
        """Send push notifications for a message event to all devices."""
        # Don't notify for messages the operator just sent themselves
        if data.get("outgoing"):
            return

        # Remote CLI commands from other companions (txt_type 3) are not chat.
        if data.get("txt_type") == TXT_TYPE_CLI_COMMAND:
            return

        # Nor are the replies of meshcomod's local command contact.
        if data.get("type") == "PRIV" and is_meshcomod_command_contact(
            data.get("conversation_key")
        ):
            return

        # Check the global conversation list
        state_key = _state_key_for_message(data)
        try:
            push_conversations = await AppSettingsRepository.get_push_conversations()
        except Exception:
            logger.debug("Push dispatch: failed to load push_conversations", exc_info=True)
            return

        if state_key not in push_conversations:
            return

        # Skip blocked senders (contacts and channel sender names), and messages
        # the chat 'Hide by hop size', 'Hide malformed messages', 'Hide by name
        # pattern' and 'Hide spam' filters hide.
        try:
            settings = await AppSettingsRepository.get()
            hidden_keys, hidden_names = await bot_lists.hidden_senders(settings)
            if _is_blocked(data, hidden_keys or [], hidden_names or []):
                return
            if message_hidden_by_hop_width(data.get("paths"), settings.hidden_hop_widths):
                return
            if message_hidden_by_radio_sf(data.get("radio_stamp"), settings.hidden_radio_sfs):
                return
            if settings.hide_malformed and data.get("malformed"):
                return
            if settings.hide_name_filtered and data.get("name_filtered"):
                return
            if settings.hide_spam and data.get("spam"):
                return
        except Exception:
            logger.debug("Push dispatch: failed to check block lists", exc_info=True)

        # Skip muted channels
        if data.get("type") == "CHAN" and data.get("conversation_key"):
            try:
                ch = await ChannelRepository.get_by_key(data["conversation_key"])
                if ch and ch.muted:
                    return
            except Exception:
                logger.debug("Push dispatch: failed to check channel mute state", exc_info=True)

        if data.get("type") == "PRIV":
            data = await _with_contact_nickname(data)

        await self._send_all(_build_payload(data))

    async def dispatch_alert(
        self,
        *,
        kind: str,
        title: str,
        body: str,
        url_hash: str = "",
        tag: str | None = None,
        require_interaction: bool = False,
        i18n: dict | None = None,
    ) -> None:
        """Send a non-message alert (``kind``: e.g. "distress") to all devices.

        No ``push_conversations`` gate, no channel mute and no hide filters: the
        caller decides whether the alert is due (its own switch, block list,
        throttle). ``tag`` groups notifications in the tray (same tag replaces);
        ``require_interaction`` asks the browser to keep it on screen.
        ``i18n`` (optional): ``{"title": key, "body": key, "params": {...}}``
        with UI locale keys; the service worker shows them in the language the
        page last stored, and ``title``/``body`` (English) otherwise.
        """
        message: dict = {
            "title": title,
            "body": body,
            "tag": tag or f"meshcore-alert-{kind}",
            "url_hash": url_hash,
            "kind": kind,
            "require_interaction": require_interaction,
        }
        if i18n:
            message["i18n"] = i18n
        payload = json.dumps(message)
        await self._send_all(payload)

    async def _send_all(self, payload: str) -> None:
        """Send one payload to every subscription and record the outcomes."""
        # send_push() checks too, but the gather below keeps its exceptions to itself.
        check_outbound(OutboundPath.WEB_PUSH)
        try:
            subs = await PushSubscriptionRepository.get_all()
        except Exception:
            logger.debug("Push dispatch: failed to load subscriptions", exc_info=True)
            return

        if not subs:
            return

        vapid_key = get_vapid_private_key()
        if not vapid_key:
            logger.debug("Push dispatch: no VAPID key configured, skipping")
            return

        results = await asyncio.gather(
            *(self._send_one(sub, payload, vapid_key) for sub in subs),
            return_exceptions=True,
        )

        # Batch-update all delivery outcomes in one transaction.
        success_ids: list[str] = []
        failure_ids: list[str] = []
        remove_ids: list[str] = []
        for r in results:
            if isinstance(r, _SendResult):
                if r.expired:
                    remove_ids.append(r.sub_id)
                elif r.success:
                    success_ids.append(r.sub_id)
                else:
                    failure_ids.append(r.sub_id)
        if success_ids or failure_ids or remove_ids:
            try:
                await PushSubscriptionRepository.batch_record_outcomes(
                    success_ids, failure_ids, remove_ids
                )
            except Exception:
                logger.debug("Push dispatch: failed to record outcomes", exc_info=True)

    async def _send_one(self, sub: dict, payload: str, vapid_key: str) -> _SendResult:
        sub_id = sub["id"]
        result = _SendResult(sub_id=sub_id)
        try:
            async with asyncio.timeout(_SEND_TIMEOUT):
                await send_push(
                    subscription_info=_subscription_info(sub),
                    payload=payload,
                    vapid_private_key=vapid_key,
                    vapid_claims=get_vapid_claims(),
                )
            result.success = True
        except WebPushException as e:
            status = getattr(e, "response", None)
            status_code = getattr(status, "status_code", 0) if status else 0
            if status_code in (403, 404, 410):
                logger.info("Push subscription expired (HTTP %d), removing %s", status_code, sub_id)
                result.expired = True
            else:
                logger.warning("Push send failed for %s: %s", sub_id, e)
        except TimeoutError:
            logger.warning("Push send timed out for %s", sub_id)
        except Exception:
            logger.debug("Push send error for %s", sub_id, exc_info=True)
        return result


push_manager = PushManager()
