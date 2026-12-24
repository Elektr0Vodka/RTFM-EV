"""WebSocket manager for real-time updates."""

import asyncio
import logging
from typing import Any

from fastapi import WebSocket

from app.background_tasks import run_in_background
from app.events import dump_ws_event

logger = logging.getLogger(__name__)

# Timeout for individual WebSocket send operations (seconds)
# Prevents a slow client from blocking broadcasts to other clients
SEND_TIMEOUT_SECONDS = 5.0

# Sends that may wait for one connection. A client this far behind is dropped
# instead of letting the backlog grow; it reconnects and reloads its state.
MAX_PENDING_SENDS = 1000

# How long a dropped connection may take to accept its close frame. The server
# library holds the frame back until the client reads again, so this is longer
# than its keepalive (20 s ping + 20 s timeout), which ends a dead connection.
CLOSE_TIMEOUT_SECONDS = 60.0

# Named event profiles a client can ask for with `/ws?events=<name>`. Each maps
# to the event types that connection does NOT receive. The chat popup uses
# "chat": it never renders packets, and `raw_packet` is by far the busiest event.
EVENT_PROFILES: dict[str, frozenset[str]] = {
    "chat": frozenset(
        {"raw_packet", "rx_bad_frame", "host_repeater", "lan_observer", "lan_packets"}
    ),
}


def resolve_event_profile(name: str | None) -> frozenset[str]:
    """Excluded event types for a profile name; unknown or missing = full stream."""
    if not name:
        return frozenset()
    return EVENT_PROFILES.get(name, frozenset())


class _Client:
    """Outgoing side of one connection."""

    def __init__(self, websocket: WebSocket) -> None:
        self.websocket = websocket
        self.lock = asyncio.Lock()  # held for each send and for the close
        self.pending = 0  # sends in progress or waiting for the lock
        self.gone = False  # disconnected or dropped: nothing more is sent


class WebSocketManager:
    """Manages WebSocket connections and broadcasts events."""

    def __init__(self):
        self.active_connections: list[WebSocket] = []
        # Event types each filtered connection opted out of (absent = full stream).
        self._excluded: dict[WebSocket, frozenset[str]] = {}
        self._clients: dict[WebSocket, _Client] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, exclude: frozenset[str] = frozenset()) -> None:
        await websocket.accept()
        async with self._lock:
            self.active_connections.append(websocket)
            self._clients[websocket] = _Client(websocket)
            if exclude:
                self._excluded[websocket] = exclude
        logger.info("WebSocket client connected (%d total)", len(self.active_connections))

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            if websocket in self.active_connections:
                self.active_connections.remove(websocket)
            self._excluded.pop(websocket, None)
            client = self._clients.pop(websocket, None)
            if client is not None:
                client.gone = True
        logger.info("WebSocket client disconnected (%d remaining)", len(self.active_connections))

    async def broadcast(self, event_type: str, data: Any) -> None:
        """Broadcast an event to all connected clients.

        Sends to all clients concurrently, without holding the manager lock
        during I/O. A client that cannot be reached within the timeout is
        dropped, see `send_text`.
        """
        message = dump_ws_event(event_type, data)

        async with self._lock:
            connections = [
                conn
                for conn in self.active_connections
                if event_type not in self._excluded.get(conn, ())
            ]

        if connections:
            await asyncio.gather(*[self.send_text(conn, message) for conn in connections])

    async def send_personal(self, websocket: WebSocket, event_type: str, data: Any) -> None:
        """Send an event to a specific client."""
        await self.send_text(websocket, dump_ws_event(event_type, data))

    async def send_text(self, websocket: WebSocket, message: str) -> None:
        """Send to one connected client, one message at a time and in call order.

        Never raises. The timeout covers the wait for earlier messages too, so
        a caller waits `SEND_TIMEOUT_SECONDS` at most. A client that times out,
        fails or falls `MAX_PENDING_SENDS` behind is dropped.
        """
        client = self._clients.get(websocket)
        if client is None:
            return
        if client.pending >= MAX_PENDING_SENDS:
            await self._drop(client, "too many messages waiting")
            return

        client.pending += 1
        try:
            async with asyncio.timeout(SEND_TIMEOUT_SECONDS), client.lock:
                if not client.gone:
                    await websocket.send_text(message)
        except TimeoutError:
            await self._drop(client, "send timed out")
        except Exception as e:
            await self._drop(client, f"send failed: {e}")
        finally:
            client.pending -= 1

    async def _drop(self, client: _Client, reason: str) -> None:
        """Take a client off the list and close its socket, so the browser
        notices and reconnects. The close runs apart from the caller."""
        if client.gone:
            return
        client.gone = True
        logger.debug("Dropping WebSocket client: %s", reason)
        run_in_background(self._close(client))
        await self.disconnect(client.websocket)

    async def _close(self, client: _Client) -> None:
        try:
            async with asyncio.timeout(CLOSE_TIMEOUT_SECONDS), client.lock:
                await client.websocket.close(code=1013)  # "try again later"
        except Exception as e:
            logger.debug("Could not close WebSocket client: %r", e)


# Global instance
ws_manager = WebSocketManager()


def broadcast_event(event_type: str, data: dict, *, realtime: bool = True) -> None:
    """Schedule a broadcast without blocking.

    Convenience function that creates an asyncio task to broadcast
    an event to all connected WebSocket clients and forward to fanout modules.

    Args:
        event_type: Event type string (e.g. "message", "raw_packet")
        data: Event payload dict
        realtime: If False, skip fanout dispatch (used for historical decryption)
    """
    run_in_background(ws_manager.broadcast(event_type, data))

    if realtime:
        from app.fanout.manager import fanout_manager

        if event_type == "message":
            run_in_background(fanout_manager.broadcast_message(data))

            from app.push.manager import push_manager

            run_in_background(push_manager.dispatch_message(data))

            if not data.get("outgoing"):
                from app.services.distress import distress_service

                run_in_background(distress_service.on_message(data))
        elif event_type == "raw_packet":
            run_in_background(fanout_manager.broadcast_raw(data))
        elif event_type == "contact":
            run_in_background(fanout_manager.broadcast_contact(data))

        if event_type in ("message", "message_acked"):
            from app.companion_bridge.server import companion_bridge

            companion_bridge.on_event(event_type, data)


def broadcast_error(message: str, details: str | None = None, *, code: str | None = None) -> None:
    """Broadcast an error notification to all connected clients.

    This appears as a toast notification in the frontend, which uses its own
    translated text for a ``code`` it knows.
    """
    data = {"message": message}
    if details:
        data["details"] = details
    if code:
        data["code"] = code
    run_in_background(ws_manager.broadcast("error", data))


def broadcast_success(message: str, details: str | None = None) -> None:
    """Broadcast a success notification to all connected clients.

    This appears as a toast notification in the frontend.
    """
    data = {"message": message}
    if details:
        data["details"] = details
    run_in_background(ws_manager.broadcast("success", data))


def broadcast_health(radio_connected: bool, connection_info: str | None = None) -> None:
    """Broadcast health status change to all connected clients."""

    async def _broadcast():
        from app.routers.health import build_health_data

        data = await build_health_data(radio_connected, connection_info)
        await ws_manager.broadcast("health", data)

    run_in_background(_broadcast())
