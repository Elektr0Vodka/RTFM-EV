"""Fanout module that subscribes to observer poll readings (receive only).

Unlike the other fanout types this one publishes nothing: it connects to one
MQTT broker, subscribes to the observer firmware's reading and polling-key
binding topics, and hands each message to ``app/services/observer_poll_ingest``.
No RF traffic is caused by it.

Config blob:
- ``broker_host``, ``broker_port``, ``username``, ``password``
- ``use_tls``, ``tls_insecure``, ``transport`` (``tcp`` | ``websockets``), ``websocket_path``
- ``topic_prefix`` (default ``meshcore``), ``iata`` (blank = every region)
- ``observers``: optional allowlist of observer node keys (blank = any observer
  whose signature verifies)

Topics: ``<prefix>/<IATA or +>/+/telemetry`` and ``<prefix>/<IATA or +>/+/pollkey``.
"""

from __future__ import annotations

import asyncio
import logging
import ssl
import sys
from typing import Any

import aiomqtt

from app.fanout.base import FanoutModule, _broadcast_fanout_health
from app.services.observer_poll_ingest import ingest_message

logger = logging.getLogger(__name__)

_BACKOFF_MIN = 5
_BACKOFF_MAX = 300


def observer_poll_topics(config: dict[str, Any]) -> list[str]:
    """The two subscription filters for a config."""
    prefix = str(config.get("topic_prefix") or "meshcore").strip().strip("/") or "meshcore"
    iata = str(config.get("iata") or "").strip().upper() or "+"
    return [f"{prefix}/{iata}/+/telemetry", f"{prefix}/{iata}/+/pollkey"]


def _allowed_observers(config: dict[str, Any]) -> frozenset[str] | None:
    keys = config.get("observers") or []
    allowed = frozenset(str(k).strip().lower() for k in keys if str(k).strip())
    return allowed or None


class ObserverPollModule(FanoutModule):
    """Subscribes to signed observer poll readings and stores the valid ones."""

    def __init__(self, config_id: str, config: dict, *, name: str = "") -> None:
        super().__init__(config_id, config, name=name)
        self._task: asyncio.Task[None] | None = None
        self.connected = False
        self.counters: dict[str, int] = {}

    def _label(self) -> str:
        return f"Observer poll [{self.name or self.config_id}]"

    async def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        self.connected = False

    def _client_kwargs(self) -> dict[str, Any]:
        c = self.config
        tls: ssl.SSLContext | None = None
        if c.get("use_tls"):
            tls = ssl.create_default_context()
            if c.get("tls_insecure"):
                tls.check_hostname = False
                tls.verify_mode = ssl.CERT_NONE
        kwargs: dict[str, Any] = {
            "hostname": c.get("broker_host", ""),
            "port": int(c.get("broker_port") or 1883),
            "username": c.get("username") or None,
            "password": c.get("password") or None,
            "tls_context": tls,
        }
        if c.get("transport") == "websockets":
            kwargs["transport"] = "websockets"
            kwargs["websocket_path"] = str(c.get("websocket_path") or "").strip() or "/"
        return kwargs

    async def handle_payload(self, payload: Any) -> str:
        """Ingest one message payload; counts the outcome. Never raises."""
        if not isinstance(payload, bytes | bytearray | str):
            outcome, reason = "rejected", "payload is not text"
        else:
            try:
                outcome, reason = await ingest_message(
                    bytes(payload) if isinstance(payload, bytearray) else payload,
                    allowed_observers=_allowed_observers(self.config),
                )
            except Exception:
                logger.warning("%s: failed to ingest a message", self._label(), exc_info=True)
                outcome, reason = "error", None
        self.counters[outcome] = self.counters.get(outcome, 0) + 1
        if reason:
            logger.debug("%s: message %s: %s", self._label(), outcome, reason)
        return outcome

    async def _run(self) -> None:
        backoff = _BACKOFF_MIN
        topics = observer_poll_topics(self.config)
        while True:
            try:
                async with aiomqtt.Client(**self._client_kwargs()) as client:
                    for topic in topics:
                        await client.subscribe(topic, qos=1)
                    self.connected = True
                    self._set_last_error(None)
                    _broadcast_fanout_health()
                    backoff = _BACKOFF_MIN
                    logger.info("%s subscribed to %s", self._label(), ", ".join(topics))
                    async for message in client.messages:
                        await self.handle_payload(message.payload)
                self.connected = False
            except asyncio.CancelledError:
                self.connected = False
                raise
            except Exception as e:
                self.connected = False
                self._set_last_error(str(e).strip() or type(e).__name__)
                if (
                    sys.platform == "win32"
                    and type(asyncio.get_event_loop()).__name__ == "ProactorEventLoop"
                ):
                    logger.error(
                        "%s cannot run on the Windows ProactorEventLoop; start uvicorn "
                        "with '--loop asyncio:SelectorEventLoop'. Giving up.",
                        self._label(),
                    )
                    return
                logger.warning(
                    "%s connection error: %s (reconnecting in %ds)", self._label(), e, backoff
                )
            await asyncio.sleep(backoff)
            backoff = min(backoff * 2, _BACKOFF_MAX)

    @property
    def status(self) -> str:
        if not self.config.get("broker_host"):
            return "disconnected"
        if self.connected:
            return "connected"
        return "error" if self.last_error else "disconnected"
