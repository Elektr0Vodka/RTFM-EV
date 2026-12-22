"""What a failed Bluetooth connect tells the user."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from meshcore.ble_cx import BleConnectAfterPairingError
from meshcore.ble_pairing import BlePairingError

from app.radio import BLE_ERROR_TEXT, RadioManager, _format_reconnect_failure

REFUSED = BlePairingError("BLE pairing failed", "org.bluez.Error.AuthenticationFailed")


@pytest.fixture
def ble():
    with patch("app.radio.settings", MagicMock(connection_type="ble")):
        yield


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("error", "code"),
    [
        (REFUSED, "ble_pin_refused"),
        (
            BlePairingError("rejected", "org.bluez.Error.AuthenticationRejected"),
            "ble_pin_refused",
        ),
        (BlePairingError("BLE pairing timed out after 30s"), "ble_pairing_failed"),
        (
            BlePairingError("Page Timeout", "org.bluez.Error.ConnectionAttemptFailed"),
            "ble_pairing_failed",
        ),
        (BleConnectAfterPairingError("failed twice"), "ble_connect_after_pairing"),
        (RuntimeError("No response from radio"), "ble_connect_failed"),
    ],
)
async def test_failure_is_sent_once_with_its_code(ble, error, code):
    rm = RadioManager()
    rm.connect = AsyncMock(side_effect=error)
    with patch("app.websocket.broadcast_error") as sent:
        for _ in range(4):
            assert await rm.reconnect(broadcast_on_success=False) is False
    sent.assert_called_once_with("Reconnection failed", BLE_ERROR_TEXT[code], code=code)


@pytest.mark.asyncio
async def test_another_failure_and_a_failure_after_success_are_sent_again(ble):
    rm = RadioManager()
    codes = []

    async def connected():
        rm._meshcore = MagicMock(is_connected=True)

    with (
        patch("app.websocket.broadcast_error", side_effect=lambda *a, code: codes.append(code)),
        patch("app.websocket.broadcast_health"),
    ):
        for step in (REFUSED, RuntimeError("no link"), None, RuntimeError("no link")):
            rm._meshcore = None
            rm.connect = AsyncMock(side_effect=step or connected)
            await rm.reconnect(broadcast_on_success=False)
    assert codes == ["ble_pin_refused", "ble_connect_failed", "ble_connect_failed"]


def test_log_keeps_the_library_message(ble):
    log, shown, _ = _format_reconnect_failure(REFUSED)
    assert "BlePairingError: BLE pairing failed" in log
    assert shown == BLE_ERROR_TEXT["ble_pin_refused"]


def test_other_connection_types_keep_their_text():
    with patch("app.radio.settings", MagicMock(connection_type="tcp")):
        assert _format_reconnect_failure(RuntimeError("timed out"))[1] == "timed out"


@pytest.mark.asyncio
async def test_broadcast_error_carries_the_code_only_when_given():
    from app import websocket

    with patch.object(websocket.ws_manager, "broadcast", new=MagicMock()) as broadcast:
        with patch("app.websocket.run_in_background"):
            websocket.broadcast_error("Reconnection failed", "x", code="ble_pin_refused")
            websocket.broadcast_error("Send failed")
    assert [c.args[1] for c in broadcast.call_args_list] == [
        {"message": "Reconnection failed", "details": "x", "code": "ble_pin_refused"},
        {"message": "Send failed"},
    ]
