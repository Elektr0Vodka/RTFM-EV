"""Distress alerts: classify received messages, store alerts, notify.

Called for every realtime ``message`` event (``app/websocket.py``
``broadcast_event``), so it sees each received channel message, DM and room
post once its text is final (decompressed, ``Sender: `` prefix intact).
Receive only: nothing is sent, acknowledged on air or rebroadcast.

An alarm skips the push conversation list, channel mute, the hide filters
(hop size, radio SF, malformed, name pattern, spam, duplicates, bot lists)
and, in the browser, quiet hours and per-chat sound mute. It still honours the
user's own block list (``blocked_keys`` / ``blocked_names``): a blocked sender
makes no alert at all. A throttle stores extra alerts without sound or push,
since sender names and keys can be spoofed.
"""

from __future__ import annotations

import logging
import time
from collections import deque
from typing import Any, Literal

from app.decoder import TXT_TYPE_CLI_COMMAND
from app.distress import DistressInfo, DistressSettings, classify, headline
from app.mesh_names import name_listed
from app.meshcomod_contact import is_meshcomod_command_contact
from app.models import DistressEvent, DistressSettingsModel
from app.reaction_payloads import channel_sender, message_body

logger = logging.getLogger(__name__)

# Throttle (own constants). An alarm sounds and pushes unless one of these is used up:
# - per sender: PER_SENDER_MAX in PER_SENDER_WINDOW seconds;
# - over all senders: GLOBAL_MAX in GLOBAL_WINDOW seconds, and HOUR_MAX in an hour.
# A direct message from a contact the user marked favourite or wrote to is
# counted apart: it has the per-sender limit and a minute limit of its own, and
# the hour limit never holds it back. Acknowledging gives the hour back.
PER_SENDER_MAX = 3
PER_SENDER_WINDOW = 600
GLOBAL_MAX = 5
GLOBAL_WINDOW = 60
HOUR_MAX = 20
HOUR_WINDOW = 3600

# Why an alarm is kept without siren or push.
HeldReason = Literal["sender", "minute", "hour"]


class DistressThrottle:
    """Sliding-window counters; ``check`` records the alarm when it passes."""

    def __init__(self) -> None:
        self._per_sender: dict[str, deque[float]] = {}
        self._global: deque[float] = deque()
        self._global_known: deque[float] = deque()
        # Alarms that sounded in the last hour, oldest first (not the known contacts').
        self._sounded: deque[float] = deque()
        # The "further alarms are silent" notice went out and nothing reset it yet.
        self.hold_announced = False

    def reset(self) -> None:
        self._per_sender.clear()
        self._global.clear()
        self._global_known.clear()
        self._sounded.clear()
        self.hold_announced = False

    def acknowledged(self) -> None:
        """The user looked: the hour starts anew."""
        self._sounded.clear()
        self.hold_announced = False

    def seed(self, sounded_at: list[float]) -> None:
        """Take over the alarms that sounded before a restart (monotonic times)."""
        self._sounded = deque(sorted([*self._sounded, *sounded_at]))

    def check(self, sender: str, now: float, *, known: bool = False) -> HeldReason | None:
        """None when the alarm sounds (and is counted), else why it is held."""
        minute = self._global_known if known else self._global
        while minute and now - minute[0] >= GLOBAL_WINDOW:
            minute.popleft()
        hits = self._per_sender.setdefault(sender, deque())
        while hits and now - hits[0] >= PER_SENDER_WINDOW:
            hits.popleft()
        for key in [k for k, v in self._per_sender.items() if not v and k != sender]:
            del self._per_sender[key]
        while self._sounded and now - self._sounded[0] >= HOUR_WINDOW:
            self._sounded.popleft()
        if not self._sounded:
            self.hold_announced = False
        if len(hits) >= PER_SENDER_MAX:
            return "sender"
        if len(minute) >= GLOBAL_MAX:
            return "minute"
        if not known and len(self._sounded) >= HOUR_MAX:
            return "hour"
        hits.append(now)
        minute.append(now)
        if not known:
            self._sounded.append(now)
        return None

    def allow(self, sender: str, now: float, *, known: bool = False) -> bool:
        return self.check(sender, now, known=known) is None


def is_blocked_sender(data: dict, blocked_keys: list[str], blocked_names: list[str]) -> bool:
    """The user's own block list: a DM partner, a room or channel author, a name."""
    keys = {k.lower() for k in blocked_keys}
    if keys:
        if data.get("type") == "PRIV" and str(data.get("conversation_key", "")).lower() in keys:
            return True
        sender_key = data.get("sender_key")
        if sender_key and str(sender_key).lower() in keys:
            return True
    name = data.get("sender_name")
    if not name and data.get("type") == "CHAN":
        name = channel_sender(str(data.get("text") or ""))
    return bool(blocked_names and name and name_listed(name, blocked_names))


def _to_detector_settings(model: DistressSettingsModel) -> DistressSettings:
    return DistressSettings(
        mecp=model.mecp,
        fieldmesh=model.fieldmesh,
        keyword=model.keyword,
        keyword_text=model.keyword_text,
    )


def _push_text(event: DistressEvent, info: DistressInfo) -> tuple[str, str]:
    who = event.sender_name or (event.sender_key or event.conversation_key)[:12]
    where = event.conversation_name
    title = f"{headline(info)} from {who}"
    body = f"{where}: {event.text}" if where and event.msg_type == "CHAN" else event.text
    return title, body


def _url_hash(event: DistressEvent) -> str:
    if event.msg_type == "PRIV":
        return f"#contact/{event.conversation_key}"
    return f"#channel/{event.conversation_key}"


class DistressService:
    def __init__(self) -> None:
        self.throttle = DistressThrottle()
        self._settings: DistressSettingsModel | None = None
        self._seeded = False

    def reset(self) -> None:
        self.throttle.reset()
        self._settings = None
        self._seeded = False

    async def _known_contact(self, msg_type: str, conversation_key: str) -> bool:
        """A direct message from a contact the user marked favourite or wrote to.

        Matched on the key the message was decrypted with, never on a name. A
        post in a room is stored under the room's key and can be from anybody
        in it, so a room is never one. When the lookup fails, a direct message
        counts as known: a favourite's alarm must not be held because of an
        error here.
        """
        if msg_type != "PRIV":
            return False
        from app.models import CONTACT_TYPE_ROOM
        from app.repository.contacts import ContactRepository
        from app.repository.distress import DistressRepository

        try:
            contact = await ContactRepository.get_by_key(conversation_key)
            if contact is None or contact.type == CONTACT_TYPE_ROOM:
                return False
            return bool(contact.favorite) or await DistressRepository.wrote_to(contact.public_key)
        except Exception:
            logger.warning("Could not look up the sender of a distress alert", exc_info=True)
            return True

    async def _seed(self) -> None:
        """Once after a start: count the alarms that sounded in the last hour.

        Open ones received after the last acknowledge, so an acknowledge holds
        over a restart, and none dated after now (a clock that started behind).
        """
        if self._seeded:
            return
        self._seeded = True
        from app.repository.distress import DistressRepository

        try:
            wall, mono = time.time(), time.monotonic()
            sounded = []
            for msg_type, key, received_at in await DistressRepository.sounded_since(
                int(wall) - HOUR_WINDOW, int(wall)
            ):
                if not await self._known_contact(msg_type, key):
                    sounded.append(mono - (wall - received_at))
            self.throttle.seed(sounded)
        except Exception:
            logger.debug("Could not read earlier distress alerts", exc_info=True)

    async def _announce_hold(self, settings: DistressSettingsModel) -> None:
        """Say once that further alarms are kept without siren or push."""
        if self.throttle.hold_announced:
            return
        self.throttle.hold_announced = True
        if not settings.push:
            return
        from app.push.manager import push_manager

        await push_manager.dispatch_alert(
            kind="distress",
            title="Further alarms are silent",
            body=(
                f"More than {HOUR_MAX} alarms in an hour. New ones are kept in the banner "
                "without siren or push until you acknowledge them."
            ),
            url_hash="",
            tag="meshcore-distress-held",
            require_interaction=True,
            i18n={
                "title": "push_distress_held_title",
                "body": "push_distress_held_body",
                "params": {"count": HOUR_MAX},
            },
        )

    async def settings(self) -> DistressSettingsModel:
        if self._settings is None:
            from app.repository.distress import DistressRepository

            try:
                self._settings = await DistressRepository.get_settings()
            except Exception:
                # Not cached: the next message tries the database again.
                logger.debug("Distress settings not readable, using defaults", exc_info=True)
                return DistressSettingsModel()
        return self._settings

    def set_settings(self, settings: DistressSettingsModel) -> None:
        self._settings = settings

    async def on_message(self, data: dict[str, Any]) -> DistressEvent | None:
        """Classify one realtime message event; store, broadcast and push an alert."""
        try:
            return await self._on_message(data)
        except Exception:
            logger.exception("Distress check failed for message %s", data.get("id"))
            return None

    async def _on_message(self, data: dict[str, Any]) -> DistressEvent | None:
        if data.get("outgoing") or data.get("txt_type") == TXT_TYPE_CLI_COMMAND:
            return None
        msg_type = data.get("type")
        conversation_key = str(data.get("conversation_key") or "")
        if msg_type not in ("PRIV", "CHAN") or not conversation_key:
            return None
        if msg_type == "PRIV" and is_meshcomod_command_contact(conversation_key):
            return None
        text = str(data.get("text") or "")
        body = message_body(text, msg_type)
        if not body:
            return None

        settings = await self.settings()
        channel_name = data.get("channel_name")
        # Only the FieldMesh rule needs the channel name: look it up for "!SOS" bodies only.
        if (
            msg_type == "CHAN"
            and not channel_name
            and settings.fieldmesh
            and body[:4].upper() == "!SOS"
        ):
            from app.repository.channels import ChannelRepository

            channel = await ChannelRepository.get_by_key(conversation_key)
            channel_name = channel.name if channel else None
        info = classify(
            body,
            msg_type=msg_type,
            channel_name=channel_name,
            settings=_to_detector_settings(settings),
        )
        if info is None:
            return None

        from app.repository.settings import AppSettingsRepository

        app_settings = await AppSettingsRepository.get()
        if is_blocked_sender(data, app_settings.blocked_keys, app_settings.blocked_names):
            return None

        sender_name = data.get("sender_name")
        if not sender_name and msg_type == "CHAN":
            sender_name = channel_sender(text)
        sender_key = data.get("sender_key")

        conversation_name = channel_name if msg_type == "CHAN" else None
        if msg_type == "PRIV":
            from app.repository.contacts import ContactRepository

            contact = await ContactRepository.get_by_key(conversation_key)
            conversation_name = contact.name if contact else None
            sender_name = sender_name or conversation_name

        from app.repository.distress import DistressRepository

        # Before this alert is stored, so it is not counted as an earlier one.
        await self._seed()
        event = await DistressRepository.create(
            message_id=data.get("id"),
            msg_type=msg_type,
            conversation_key=conversation_key,
            conversation_name=conversation_name,
            sender_key=sender_key,
            sender_name=sender_name,
            kind=info.kind,
            severity=info.severity,
            codes=list(info.codes),
            drill=info.drill,
            alarm=info.alarm,
            throttled=False,
            lat=info.lat,
            lon=info.lon,
            battery=info.battery,
            text=body,
            received_at=int(data.get("received_at") or time.time()),
        )
        if event is None:
            # Already stored: the same message broadcast again (another path).
            # Checked before the throttle, so repeats never use up its quota.
            return None

        # Throttle only a newly stored alarm; the insert above is the dedupe.
        throttled = False
        held: HeldReason | None = None
        if event.alarm:
            sender_id = str(sender_key or sender_name or conversation_key).lower()
            held = self.throttle.check(
                f"{msg_type}:{sender_id}",
                time.monotonic(),
                known=await self._known_contact(msg_type, conversation_key),
            )
            throttled = held is not None
            if throttled:
                await DistressRepository.mark_throttled(event.id)
                event = event.model_copy(update={"throttled": True})

        logger.warning(
            "Distress %s (%s) from %s in %s%s",
            headline(info),
            info.kind,
            (sender_key or "?")[:12],
            conversation_name or conversation_key[:12],
            " [throttled]" if throttled else "",
        )

        from app.websocket import ws_manager

        notify = event.alarm and not event.throttled
        await ws_manager.broadcast("distress", {**event.model_dump(), "notify": notify})

        if notify and settings.push:
            from app.push.manager import push_manager

            title, push_body = _push_text(event, info)
            await push_manager.dispatch_alert(
                kind="distress",
                title=title,
                body=push_body,
                url_hash=_url_hash(event),
                tag=f"meshcore-distress-{event.id}",
                require_interaction=True,
            )
        if held == "hour":
            await self._announce_hold(settings)
        return event


distress_service = DistressService()
