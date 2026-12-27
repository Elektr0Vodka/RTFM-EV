"""Shared base class for MQTT publisher lifecycle management.

Both ``MqttPublisher`` (private broker) and ``CommunityMqttPublisher``
(community aggregator) inherit from ``BaseMqttPublisher``, which owns
the connection-loop skeleton, reconnect/backoff logic, and publish method.
Subclasses override a small set of hooks to control configuration checks,
client construction, toast messages, and optional wait-loop behavior.
"""

from __future__ import annotations

import asyncio
import json
import logging
import sys
import time
from abc import ABC, abstractmethod
from typing import Any

import aiomqtt

from app.outbound_guard import OutboundPath, check_outbound

logger = logging.getLogger(__name__)

_BACKOFF_MIN = 5
# A connection that lived this long was fine: after it drops, the retry wait starts
# at the shortest again. A broker that keeps dropping sooner is retried ever slower.
_STABLE_CONNECTION_SECONDS = 60


def _format_error_detail(exc: Exception) -> str:
    """Return a short operator-facing error string."""
    message = str(exc).strip()
    if message:
        return message
    return type(exc).__name__


def _broadcast_health() -> None:
    """Push updated health (including MQTT status) to all WS clients."""
    from app.services.radio_runtime import radio_runtime as radio_manager
    from app.websocket import broadcast_health

    broadcast_health(radio_manager.is_connected, radio_manager.connection_info)


class BaseMqttPublisher(ABC):
    """Base class for MQTT publishers with shared lifecycle management.

    Subclasses implement the abstract hooks to control configuration checks,
    client construction, toast messages, and optional wait-loop behavior.

    The settings type is duck-typed - each subclass defines a Protocol
    describing the attributes it expects (e.g. ``PrivateMqttSettings``,
    ``CommunityMqttSettings``). Callers pass ``SimpleNamespace`` instances
    that satisfy the protocol.
    """

    _backoff_max: int = 30
    _log_prefix: str = "MQTT"
    _not_configured_timeout: float | None = None  # None = block forever

    def __init__(self) -> None:
        self._client: aiomqtt.Client | None = None
        self._task: asyncio.Task[None] | None = None
        self._settings: Any = None
        self._settings_version: int = 0
        self._version_event: asyncio.Event = asyncio.Event()
        self.connected: bool = False
        self.integration_name: str = ""
        self._last_error: str | None = None
        self._error_notified: bool = False
        # Set when the loop tears down a healthy connection for a planned,
        # self-healing reconnect (e.g. community-MQTT JWT renewal). The next
        # successful connect then skips the "connected" success toast so these
        # expected reconnects don't spam notifications. See issue #305.
        self._suppress_next_connect_toast: bool = False
        # Set when the current connection dropped, so the loop reconnects.
        self._connection_lost: bool = False
        # Per-broker publish statistics. Session counts are since this publisher
        # started; the baseline is the cumulative total loaded from the DB on
        # start(). Cumulative = baseline + session (see the *_published etc.
        # properties). Flushed to fanout_mqtt_stats periodically and on stop().
        self._config_id: str | None = None
        self._session_published: int = 0
        self._session_failures: int = 0
        self._session_reconnects: int = 0
        self._baseline_published: int = 0
        self._baseline_failures: int = 0
        self._baseline_reconnects: int = 0

    def set_integration_name(self, name: str) -> None:
        """Attach the configured fanout-module name for operator-facing logs."""
        self.integration_name = name.strip()

    def set_config_id(self, config_id: str) -> None:
        """Attach the owning fanout config id (key for persisted stats)."""
        self._config_id = config_id

    def _integration_label(self) -> str:
        """Return a concise label for logs, including the configured module name."""
        if self.integration_name:
            return f"{self._log_prefix} [{self.integration_name}]"
        return self._log_prefix

    @property
    def last_error(self) -> str | None:
        """Return the most recent retained connection/publish error."""
        return self._last_error

    @property
    def messages_published(self) -> int:
        """Cumulative messages published (persisted baseline + this session)."""
        return self._baseline_published + self._session_published

    @property
    def publish_failures(self) -> int:
        """Cumulative publish failures (persisted baseline + this session)."""
        return self._baseline_failures + self._session_failures

    @property
    def reconnects(self) -> int:
        """Cumulative reconnects (persisted baseline + this session)."""
        return self._baseline_reconnects + self._session_reconnects

    async def load_baseline(self) -> None:
        """Load persisted cumulative counters and reset the session counts to 0."""
        self._session_published = 0
        self._session_failures = 0
        self._session_reconnects = 0
        if not self._config_id:
            self._baseline_published = 0
            self._baseline_failures = 0
            self._baseline_reconnects = 0
            return
        from app.repository.fanout import FanoutMqttStatsRepository

        row = await FanoutMqttStatsRepository.get(self._config_id)
        self._baseline_published = row["messages_published"] if row else 0
        self._baseline_failures = row["publish_failures"] if row else 0
        self._baseline_reconnects = row["reconnects"] if row else 0

    async def flush_stats(self) -> None:
        """Persist the current cumulative counters (idempotent set). No-op without config id."""
        if not self._config_id:
            return
        from app.repository.fanout import FanoutMqttStatsRepository

        try:
            await FanoutMqttStatsRepository.set(
                self._config_id,
                self.messages_published,
                self.publish_failures,
                self.reconnects,
            )
        except Exception:
            logger.warning(
                "%s failed to flush MQTT stats", self._integration_label(), exc_info=True
            )

    # ── Lifecycle ──────────────────────────────────────────────────────

    async def start(self, settings: object) -> None:
        """Start the background connection loop."""
        self._settings = settings
        self._last_error = None
        self._settings_version += 1
        self._version_event.set()
        if self._task is None or self._task.done():
            await self.load_baseline()
            self._task = asyncio.create_task(self._connection_loop())

    async def stop(self) -> None:
        """Cancel the background task and disconnect."""
        await self.flush_stats()
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
        self._client = None
        self.connected = False
        self._last_error = None
        self._error_notified = False
        self._suppress_next_connect_toast = False

    async def restart(self, settings: object) -> None:
        """Called when settings change - stop + start."""
        await self.stop()
        await self.start(settings)

    async def publish(self, topic: str, payload: dict[str, Any], *, retain: bool = False) -> None:
        """Publish a JSON payload. Drops silently if not connected."""
        # Also here: timers publish without going through the dispatcher.
        check_outbound(OutboundPath.MQTT_PUBLISH, payload)
        if self._client is None or not self.connected:
            return
        client = self._client
        try:
            await client.publish(topic, json.dumps(payload), retain=retain)
            self._session_published += 1
        except Exception as e:
            self._session_failures += 1
            logger.warning(
                "%s publish failed on %s. This is usually transient network noise; "
                "if it self-resolves and reconnects, it is generally not a concern. Persistent errors may indicate a problem with your network connection or MQTT broker. Original error: %s",
                self._integration_label(),
                topic,
                e,
                exc_info=True,
            )
            self._mark_connection_lost(client, _format_error_detail(e))

    def _mark_connection_lost(self, client: aiomqtt.Client, detail: str) -> None:
        """Record that ``client`` dropped and wake the loop to reconnect.

        A failed publish and the watcher can both report the same drop; only the
        first one counts. The reconnect shows no toast when it works right away.
        """
        if client is not self._client or not self.connected:
            return
        self.connected = False
        self._connection_lost = True
        self._last_error = detail
        self._session_reconnects += 1
        self._suppress_next_connect_toast = True
        self._settings_version += 1
        self._version_event.set()

    async def _watch_connection(self, client: aiomqtt.Client) -> None:
        """Read incoming messages until the connection ends.

        aiomqtt reports a dropped connection only to whoever reads its messages or
        publishes, so without this a dead link stays "connected" until a publish.
        """
        try:
            async for message in client.messages:
                self._on_broker_message(message)
        except aiomqtt.MqttError as e:
            cause = e.__cause__
            detail = _format_error_detail(cause if isinstance(cause, Exception) else e)
            if client is self._client and self.connected:
                logger.warning(
                    "%s connection lost, reconnecting: %s", self._integration_label(), detail
                )
            self._mark_connection_lost(client, detail)

    # ── Abstract hooks ─────────────────────────────────────────────────

    @abstractmethod
    def _is_configured(self) -> bool:
        """Return True when this publisher should attempt to connect."""

    @abstractmethod
    def _build_client_kwargs(self, settings: object) -> dict[str, Any]:
        """Return the keyword arguments for ``aiomqtt.Client(...)``."""

    @abstractmethod
    def _on_connected(self, settings: object) -> tuple[str, str]:
        """Return ``(title, detail)`` for the success toast on connect."""

    @abstractmethod
    def _on_error(self) -> tuple[str, str]:
        """Return ``(title, detail)`` for the error toast on connect failure."""

    # ── Optional hooks ─────────────────────────────────────────────────

    def _should_break_wait(self, elapsed: float) -> bool:
        """Return True to break the inner wait (e.g. token expiry)."""
        return False

    async def _pre_connect(self, settings: object) -> bool:
        """Called before connecting. Return True to proceed, False to retry."""
        return True

    def _on_not_configured(self) -> None:
        """Called each time the loop finds the publisher not configured."""
        return  # no-op by default; subclasses may override

    async def _on_connected_async(self, settings: object) -> None:
        """Async hook called after connection succeeds (before health broadcast).

        Subclasses can override to publish messages immediately after connecting.
        """
        return  # no-op by default

    def _on_broker_message(self, message: aiomqtt.Message) -> None:
        """Called for each message on a subscribed topic. Subclasses may override."""
        return

    async def _on_periodic_wake(self, elapsed: float) -> None:
        """Called every ~60s while connected. Subclasses may override."""
        return

    # ── Connection loop ────────────────────────────────────────────────

    async def _connection_loop(self) -> None:
        """Background loop: connect, wait for version change, reconnect on failure."""
        from app.websocket import broadcast_error, broadcast_success

        backoff = _BACKOFF_MIN

        while True:
            if not self._is_configured():
                self._on_not_configured()
                self.connected = False
                self._client = None
                self._version_event.clear()
                try:
                    if self._not_configured_timeout is None:
                        await self._version_event.wait()
                    else:
                        await asyncio.wait_for(
                            self._version_event.wait(),
                            timeout=self._not_configured_timeout,
                        )
                except TimeoutError:
                    continue
                except asyncio.CancelledError:
                    return
                continue

            settings = self._settings
            assert settings is not None  # guaranteed by _is_configured()
            version_at_connect = self._settings_version
            connect_time: float | None = None
            watcher: asyncio.Task[None] | None = None
            self._connection_lost = False

            try:
                if not await self._pre_connect(settings):
                    continue

                client_kwargs = self._build_client_kwargs(settings)

                async with aiomqtt.Client(**client_kwargs) as client:
                    connect_time = time.monotonic()
                    self._client = client
                    self.connected = True
                    self._last_error = None
                    self._error_notified = False
                    watcher = asyncio.create_task(self._watch_connection(client))

                    if self._suppress_next_connect_toast:
                        # Planned/self-healing reconnect - health still updates,
                        # but skip the redundant "connected" toast.
                        self._suppress_next_connect_toast = False
                    else:
                        title, detail = self._on_connected(settings)
                        broadcast_success(title, detail)
                    await self._on_connected_async(settings)
                    _broadcast_health()

                    # Wait until cancelled or settings version changes.
                    # The 60s timeout is a housekeeping wake-up; actual connection
                    # liveness is handled by paho-mqtt's keepalive mechanism.
                    while self._settings_version == version_at_connect:
                        self._version_event.clear()
                        try:
                            await asyncio.wait_for(self._version_event.wait(), timeout=60)
                        except TimeoutError:
                            elapsed = time.monotonic() - connect_time
                            await self._on_periodic_wake(elapsed)
                            await self.flush_stats()
                            if self._should_break_wait(elapsed):
                                # Expected, self-healing reconnect surfaced by the
                                # periodic wake (e.g. community-MQTT JWT renewal),
                                # so don't toast "connected" when it comes back.
                                self._suppress_next_connect_toast = True
                                break
                            continue

                    # Closing the client ends its messages too; that is not a drop.
                    watcher.cancel()

                # async with exited - client is now closed
                self._client = None
                self.connected = False
                _broadcast_health()

                if self._connection_lost:
                    if time.monotonic() - connect_time >= _STABLE_CONNECTION_SECONDS:
                        backoff = _BACKOFF_MIN
                    await asyncio.sleep(backoff)
                    backoff = min(backoff * 2, self._backoff_max)

            except asyncio.CancelledError:
                self.connected = False
                self._client = None
                return

            except Exception as e:
                if not self._connection_lost:  # a drop was counted when it was noticed
                    self._session_reconnects += 1
                self.connected = False
                self._client = None
                self._last_error = _format_error_detail(e)
                if (
                    connect_time is not None
                    and time.monotonic() - connect_time >= _STABLE_CONNECTION_SECONDS
                ):
                    backoff = _BACKOFF_MIN

                # Windows ProactorEventLoop does not implement add_reader /
                # add_writer, which paho-mqtt requires.  The failure can
                # surface as a direct NotImplementedError (add_writer in
                # __aenter__) or as a generic timeout (add_reader fails
                # inside an event-loop callback, so paho never hears back).
                # Either way, if we're on Windows with Proactor the root
                # cause is the same and retrying won't help.
                _on_proactor = (
                    sys.platform == "win32"
                    and type(asyncio.get_event_loop()).__name__ == "ProactorEventLoop"
                )
                if _on_proactor:
                    broadcast_error(
                        "MQTT unavailable - Windows event loop incompatible",
                        "The default Windows event loop (ProactorEventLoop) does "
                        "not support MQTT. Add --loop asyncio:SelectorEventLoop to your uvicorn "
                        "command and restart. See docs/troubleshooting.md for details.",
                    )
                    _broadcast_health()
                    logger.error(
                        "%s cannot run: Windows ProactorEventLoop does not "
                        "implement add_reader/add_writer required by paho-mqtt. "
                        "Restart uvicorn with '--loop asyncio:SelectorEventLoop' to use "
                        "SelectorEventLoop instead. Giving up (will not retry).",
                        self._integration_label(),
                    )
                    return

                if not self._error_notified:
                    title, detail = self._on_error()
                    broadcast_error(title, detail)
                    _broadcast_health()
                    self._error_notified = True
                # The user saw an error, so tell them when it is over.
                self._suppress_next_connect_toast = False
                logger.warning(
                    "%s connection error. This is usually transient network noise; "
                    "if it self-resolves, it is generally not a concern: %s "
                    "(reconnecting in %ds). If this error persists, check your network connection and MQTT broker status.",
                    self._integration_label(),
                    e,
                    backoff,
                    exc_info=True,
                )

                try:
                    await asyncio.sleep(backoff)
                except asyncio.CancelledError:
                    return
                backoff = min(backoff * 2, self._backoff_max)

            finally:
                if watcher is not None:
                    watcher.cancel()
