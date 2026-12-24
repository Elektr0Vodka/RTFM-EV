"""Tests for WebSocket manager functionality."""

import asyncio
import json
from unittest.mock import AsyncMock, patch

import pytest

from app.websocket import (
    EVENT_PROFILES,
    SEND_TIMEOUT_SECONDS,
    WebSocketManager,
    resolve_event_profile,
)


@pytest.fixture
def ws_manager():
    """Create a fresh WebSocketManager for each test."""
    return WebSocketManager()


@pytest.fixture
def mock_websocket():
    """Create a mock WebSocket connection."""
    ws = AsyncMock()
    ws.send_text = AsyncMock()
    return ws


class TestWebSocketBroadcast:
    """Tests for the broadcast functionality."""

    @pytest.mark.asyncio
    async def test_broadcast_sends_to_all_clients(self, ws_manager: WebSocketManager):
        """Broadcast should send message to all connected clients."""
        ws1 = AsyncMock()
        ws2 = AsyncMock()
        ws1.accept = AsyncMock()
        ws2.accept = AsyncMock()

        await ws_manager.connect(ws1)
        await ws_manager.connect(ws2)

        await ws_manager.broadcast("test", {"key": "value"})

        # Both clients should receive the message
        ws1.send_text.assert_called_once()
        ws2.send_text.assert_called_once()

        # Verify the message format
        import json

        expected = json.dumps({"type": "test", "data": {"key": "value"}})
        ws1.send_text.assert_called_with(expected)
        ws2.send_text.assert_called_with(expected)

    @pytest.mark.asyncio
    async def test_broadcast_removes_failed_clients(self, ws_manager: WebSocketManager):
        """Clients that fail to receive should be removed."""
        good_ws = AsyncMock()
        bad_ws = AsyncMock()
        good_ws.accept = AsyncMock()
        bad_ws.accept = AsyncMock()
        bad_ws.send_text.side_effect = Exception("Connection closed")

        await ws_manager.connect(good_ws)
        await ws_manager.connect(bad_ws)

        assert len(ws_manager.active_connections) == 2

        await ws_manager.broadcast("test", {})

        # Bad client should be removed
        assert len(ws_manager.active_connections) == 1
        assert good_ws in ws_manager.active_connections
        assert bad_ws not in ws_manager.active_connections

    @pytest.mark.asyncio
    async def test_broadcast_handles_timeout(self, ws_manager: WebSocketManager):
        """Clients that timeout should be removed."""
        good_ws = AsyncMock()
        slow_ws = AsyncMock()
        good_ws.accept = AsyncMock()
        slow_ws.accept = AsyncMock()

        # Make slow_ws hang indefinitely
        async def slow_send(_):
            await asyncio.sleep(SEND_TIMEOUT_SECONDS + 1)

        slow_ws.send_text.side_effect = slow_send

        await ws_manager.connect(good_ws)
        await ws_manager.connect(slow_ws)

        assert len(ws_manager.active_connections) == 2

        # Broadcast should complete despite slow client (due to timeout)
        await ws_manager.broadcast("test", {})

        # Slow client should be removed due to timeout
        assert len(ws_manager.active_connections) == 1
        assert good_ws in ws_manager.active_connections

    @pytest.mark.asyncio
    async def test_broadcast_concurrent_sends(self, ws_manager: WebSocketManager):
        """Verify that sends happen concurrently, not sequentially."""
        call_times = []

        async def record_send_time(ws_name):
            async def _send(_):
                call_times.append((ws_name, asyncio.get_event_loop().time()))
                await asyncio.sleep(0.1)  # Simulate some work

            return _send

        ws1 = AsyncMock()
        ws2 = AsyncMock()
        ws3 = AsyncMock()
        ws1.accept = AsyncMock()
        ws2.accept = AsyncMock()
        ws3.accept = AsyncMock()

        ws1.send_text.side_effect = await record_send_time("ws1")
        ws2.send_text.side_effect = await record_send_time("ws2")
        ws3.send_text.side_effect = await record_send_time("ws3")

        await ws_manager.connect(ws1)
        await ws_manager.connect(ws2)
        await ws_manager.connect(ws3)

        start_time = asyncio.get_event_loop().time()
        await ws_manager.broadcast("test", {})
        elapsed = asyncio.get_event_loop().time() - start_time

        # If sequential: 3 * 0.1 = 0.3s
        # If concurrent: ~0.1s
        # Allow some margin for test overhead
        assert elapsed < 0.2, f"Sends should be concurrent, took {elapsed}s"

    @pytest.mark.asyncio
    async def test_broadcast_does_not_block_on_slow_client(self, ws_manager: WebSocketManager):
        """A slow client should not block messages to fast clients."""
        fast_ws = AsyncMock()
        slow_ws = AsyncMock()
        fast_ws.accept = AsyncMock()
        slow_ws.accept = AsyncMock()

        fast_received_at = None
        slow_received_at = None

        async def fast_send(_):
            nonlocal fast_received_at
            fast_received_at = asyncio.get_event_loop().time()

        async def slow_send(_):
            nonlocal slow_received_at
            await asyncio.sleep(0.2)  # Slow client
            slow_received_at = asyncio.get_event_loop().time()

        fast_ws.send_text.side_effect = fast_send
        slow_ws.send_text.side_effect = slow_send

        await ws_manager.connect(slow_ws)
        await ws_manager.connect(fast_ws)

        start_time = asyncio.get_event_loop().time()
        await ws_manager.broadcast("test", {})

        # Fast client should receive message quickly, not waiting for slow client
        assert fast_received_at is not None
        assert fast_received_at - start_time < 0.1, "Fast client was blocked by slow client"

    @pytest.mark.asyncio
    async def test_broadcast_empty_connections(self, ws_manager: WebSocketManager):
        """Broadcast should handle empty connection list gracefully."""
        # Should not raise
        await ws_manager.broadcast("test", {"data": "value"})


class _FakeSocket:
    """Records overlapping sends; `gate` holds every send until it is set."""

    def __init__(self, gate: asyncio.Event | None = None) -> None:
        self.gate = gate
        self.sent: list[str] = []
        self.closed = 0
        self.in_flight = 0
        self.max_in_flight = 0

    async def accept(self) -> None:
        pass

    async def _exclusive(self) -> None:
        self.in_flight += 1
        self.max_in_flight = max(self.max_in_flight, self.in_flight)
        try:
            await asyncio.sleep(0)
            if self.gate is not None:
                await self.gate.wait()
        finally:
            self.in_flight -= 1

    async def send_text(self, text: str) -> None:
        await self._exclusive()
        self.sent.append(text)

    async def close(self, code: int = 1000, reason: str | None = None) -> None:
        self.in_flight += 1
        self.max_in_flight = max(self.max_in_flight, self.in_flight)
        self.closed += 1
        self.in_flight -= 1


async def _wait_until(condition, timeout: float = 2.0) -> None:
    async with asyncio.timeout(timeout):
        while not condition():
            await asyncio.sleep(0.005)


class TestDroppedClientIsClosed:
    """A client taken off the list must lose its socket, or it never reconnects."""

    @pytest.mark.asyncio
    async def test_failed_send_closes_the_socket(self, ws_manager: WebSocketManager):
        ws = AsyncMock()
        ws.send_text.side_effect = RuntimeError("gone")
        await ws_manager.connect(ws)

        await ws_manager.broadcast("test", {})

        await _wait_until(lambda: ws.close.await_count == 1)
        assert ws not in ws_manager.active_connections

    @pytest.mark.asyncio
    async def test_timed_out_send_closes_the_socket(self, ws_manager: WebSocketManager):
        ws = _FakeSocket(gate=asyncio.Event())
        await ws_manager.connect(ws)

        with patch("app.websocket.SEND_TIMEOUT_SECONDS", 0.05):
            await ws_manager.broadcast("test", {})

        await _wait_until(lambda: ws.closed == 1)
        assert ws not in ws_manager.active_connections
        assert ws.max_in_flight == 1

    @pytest.mark.asyncio
    async def test_hanging_or_failing_close_does_not_hold_up_the_broadcast(
        self, ws_manager: WebSocketManager
    ):
        hanging = AsyncMock()
        hanging.send_text.side_effect = RuntimeError("gone")
        cancelled = asyncio.Event()

        async def hang(**_kwargs):
            try:
                await asyncio.Event().wait()
            finally:
                cancelled.set()

        hanging.close.side_effect = hang
        failing = AsyncMock()
        failing.send_text.side_effect = RuntimeError("gone")
        failing.close.side_effect = RuntimeError("already closed")
        good = AsyncMock()
        for ws in (hanging, failing, good):
            await ws_manager.connect(ws)

        with patch("app.websocket.CLOSE_TIMEOUT_SECONDS", 0.05):
            async with asyncio.timeout(1):
                await ws_manager.broadcast("test", {})
                good.send_text.assert_awaited_once()
                await cancelled.wait()

        failing.close.assert_awaited_once()
        assert ws_manager.active_connections == [good]


class TestSendsAreSerialized:
    """One socket never sees two sends at the same time."""

    @pytest.mark.asyncio
    async def test_broadcast_personal_and_raw_text_do_not_overlap(
        self, ws_manager: WebSocketManager
    ):
        ws = _FakeSocket()
        await ws_manager.connect(ws)

        await asyncio.gather(
            ws_manager.broadcast("a", {}),
            ws_manager.send_personal(ws, "b", {}),
            ws_manager.send_text(ws, '{"type":"pong"}'),
            ws_manager.broadcast("c", {}),
        )

        assert ws.max_in_flight == 1
        types = [json.loads(m)["type"] for m in ws.sent]
        assert sorted(types) == ["a", "b", "c", "pong"]
        assert types.index("a") < types.index("c")

    @pytest.mark.asyncio
    async def test_stuck_client_does_not_delay_the_others(self, ws_manager: WebSocketManager):
        stuck = _FakeSocket(gate=asyncio.Event())
        fast = _FakeSocket()
        await ws_manager.connect(stuck)
        await ws_manager.connect(fast)

        tasks = [asyncio.create_task(ws_manager.broadcast("test", {"n": n})) for n in range(5)]
        await _wait_until(lambda: len(fast.sent) == 5)

        assert stuck.sent == []
        stuck.gate.set()
        await asyncio.gather(*tasks)
        assert [json.loads(m)["data"]["n"] for m in stuck.sent] == [0, 1, 2, 3, 4]

    @pytest.mark.asyncio
    async def test_queue_behind_a_stuck_client_is_bounded(self, ws_manager: WebSocketManager):
        stuck = _FakeSocket(gate=asyncio.Event())
        await ws_manager.connect(stuck)

        with patch("app.websocket.MAX_PENDING_SENDS", 3):
            tasks = [asyncio.create_task(ws_manager.broadcast("test", {})) for _ in range(4)]
            await _wait_until(lambda: stuck not in ws_manager.active_connections)
            stuck.gate.set()
            await asyncio.gather(*tasks)

        await _wait_until(lambda: stuck.closed == 1)
        # The send in progress finishes; the ones queued behind it are discarded.
        assert len(stuck.sent) == 1
        assert stuck.max_in_flight == 1

    @pytest.mark.asyncio
    async def test_queued_sends_all_end_with_the_first_timeout(self, ws_manager: WebSocketManager):
        stuck = _FakeSocket(gate=asyncio.Event())
        await ws_manager.connect(stuck)

        with patch("app.websocket.SEND_TIMEOUT_SECONDS", 0.05):
            async with asyncio.timeout(1):
                await asyncio.gather(*[ws_manager.broadcast("test", {}) for _ in range(50)])

        await _wait_until(lambda: stuck.closed == 1)
        assert stuck.sent == []


class TestWebSocketEventProfiles:
    """Per-connection event filtering (the chat popup's `?events=chat`)."""

    @pytest.mark.asyncio
    async def test_excluded_event_is_not_sent_to_that_client(self, ws_manager: WebSocketManager):
        full = AsyncMock()
        chat = AsyncMock()

        await ws_manager.connect(full)
        await ws_manager.connect(chat, exclude=EVENT_PROFILES["chat"])

        await ws_manager.broadcast("raw_packet", {"id": 1})

        full.send_text.assert_called_once()
        chat.send_text.assert_not_called()

    @pytest.mark.asyncio
    async def test_other_events_still_reach_a_filtered_client(self, ws_manager: WebSocketManager):
        chat = AsyncMock()
        await ws_manager.connect(chat, exclude=EVENT_PROFILES["chat"])

        await ws_manager.broadcast("message", {"id": 1})
        await ws_manager.broadcast("health", {"radio_connected": True})

        assert chat.send_text.call_count == 2

    @pytest.mark.asyncio
    async def test_disconnect_forgets_the_filter(self, ws_manager: WebSocketManager):
        chat = AsyncMock()
        await ws_manager.connect(chat, exclude=EVENT_PROFILES["chat"])
        await ws_manager.disconnect(chat)

        # Same object reconnecting without a profile gets the full stream.
        await ws_manager.connect(chat)
        await ws_manager.broadcast("raw_packet", {"id": 1})

        chat.send_text.assert_called_once()

    @pytest.mark.asyncio
    async def test_failed_filtered_client_is_cleaned_up(self, ws_manager: WebSocketManager):
        chat = AsyncMock()
        chat.send_text.side_effect = Exception("gone")
        await ws_manager.connect(chat, exclude=EVENT_PROFILES["chat"])

        await ws_manager.broadcast("message", {"id": 1})

        assert chat not in ws_manager.active_connections
        assert chat not in ws_manager._excluded

    def test_chat_profile_excludes_only_non_chat_events(self):
        assert EVENT_PROFILES["chat"] == frozenset(
            {"raw_packet", "rx_bad_frame", "host_repeater", "lan_observer", "lan_packets"}
        )

    def test_unknown_profile_means_full_stream(self):
        assert resolve_event_profile("nope") == frozenset()
        assert resolve_event_profile(None) == frozenset()
        assert resolve_event_profile("chat") == EVENT_PROFILES["chat"]


class TestWebSocketConnectionManagement:
    """Tests for connection/disconnection."""

    @pytest.mark.asyncio
    async def test_connect_adds_to_list(self, ws_manager: WebSocketManager, mock_websocket):
        """Connect should add websocket to active connections."""
        assert len(ws_manager.active_connections) == 0

        await ws_manager.connect(mock_websocket)

        assert len(ws_manager.active_connections) == 1
        assert mock_websocket in ws_manager.active_connections

    @pytest.mark.asyncio
    async def test_disconnect_removes_from_list(self, ws_manager: WebSocketManager, mock_websocket):
        """Disconnect should remove websocket from active connections."""
        await ws_manager.connect(mock_websocket)
        assert len(ws_manager.active_connections) == 1

        await ws_manager.disconnect(mock_websocket)

        assert len(ws_manager.active_connections) == 0

    @pytest.mark.asyncio
    async def test_disconnect_nonexistent_is_safe(
        self, ws_manager: WebSocketManager, mock_websocket
    ):
        """Disconnecting a non-connected websocket should not raise."""
        # Should not raise
        await ws_manager.disconnect(mock_websocket)
        assert len(ws_manager.active_connections) == 0


class TestBroadcastEventFanout:
    """Test that broadcast_event dispatches to WS and fanout manager."""

    @pytest.mark.asyncio
    async def test_broadcast_event_dispatches_to_ws_and_fanout(self):
        """broadcast_event creates a WS task and dispatches to fanout manager."""
        from app.websocket import broadcast_event

        with (
            patch("app.websocket.ws_manager") as mock_ws,
            patch("app.fanout.manager.fanout_manager") as mock_fm,
        ):
            mock_ws.broadcast = AsyncMock()
            mock_fm.broadcast_message = AsyncMock()

            broadcast_event("message", {"id": 1, "text": "hello"})

            # Let the asyncio tasks run
            await asyncio.sleep(0)

            mock_ws.broadcast.assert_called_once_with("message", {"id": 1, "text": "hello"})
            mock_fm.broadcast_message.assert_called_once_with({"id": 1, "text": "hello"})

    @pytest.mark.asyncio
    async def test_broadcast_event_raw_packet_dispatches_to_fanout(self):
        """broadcast_event for raw_packet dispatches to fanout broadcast_raw."""
        from app.websocket import broadcast_event

        with (
            patch("app.websocket.ws_manager") as mock_ws,
            patch("app.fanout.manager.fanout_manager") as mock_fm,
        ):
            mock_ws.broadcast = AsyncMock()
            mock_fm.broadcast_raw = AsyncMock()

            broadcast_event("raw_packet", {"data": "ff00"})
            await asyncio.sleep(0)

            mock_ws.broadcast.assert_called_once()
            mock_fm.broadcast_raw.assert_called_once_with({"data": "ff00"})


class TestTypedEventSerialization:
    """Tests for typed websocket event serialization."""

    def test_dump_ws_event_preserves_optional_message_acked_shape(self):
        from app.events import dump_ws_event

        serialized = dump_ws_event("message_acked", {"message_id": 7, "ack_count": 2})

        assert json.loads(serialized) == {
            "type": "message_acked",
            "data": {"message_id": 7, "ack_count": 2},
        }

    def test_dump_ws_event_falls_back_to_raw_payload_when_validation_fails(self):
        from app.events import dump_ws_event

        serialized = dump_ws_event("message_acked", {"ack_count": 2})

        assert json.loads(serialized) == {
            "type": "message_acked",
            "data": {"ack_count": 2},
        }
