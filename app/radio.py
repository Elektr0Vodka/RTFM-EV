import asyncio
import glob
import logging
import platform
import re
import time
from collections import OrderedDict
from collections.abc import Callable
from contextlib import asynccontextmanager, nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from meshcore import EventType, MeshCore
from meshcore.ble_cx import BleConnectAfterPairingError
from meshcore.ble_pairing import BlePairingError
from serial.serialutil import SerialException

from app.config import settings
from app.keystore import clear_keys
from app.outbound_guard import OutboundPath, check_outbound
from app.perf.recorders import radio_ops

if TYPE_CHECKING:
    from app.models import ChannelPutBackResult

logger = logging.getLogger(__name__)
MAX_FRONTEND_RECONNECT_ERROR_BROADCASTS = 3
_SERIAL_PORT_ERROR_RE = re.compile(r"could not open port (?P<port>.+?):")


class RadioOperationError(RuntimeError):
    """Base class for shared radio operation lock errors."""


class RadioOperationBusyError(RadioOperationError):
    """Raised when a non-blocking radio operation cannot acquire the lock."""


class RadioDisconnectedError(RadioOperationError):
    """Raised when the radio disconnects between pre-check and lock acquisition."""


def detect_serial_devices() -> list[str]:
    """Detect available serial devices based on platform."""
    devices: list[str] = []
    system = platform.system()

    if system == "Darwin":
        # macOS: Use /dev/cu.* devices (callout devices, preferred over tty.*)
        patterns = [
            "/dev/cu.usb*",
            "/dev/cu.wchusbserial*",
            "/dev/cu.SLAB_USBtoUART*",
        ]
        for pattern in patterns:
            devices.extend(glob.glob(pattern))
        devices.sort()
    else:
        # Linux: Prefer /dev/serial/by-id/ for persistent naming
        by_id_path = Path("/dev/serial/by-id")
        if by_id_path.is_dir():
            devices.extend(str(p) for p in by_id_path.iterdir())

        # Also check /dev/ttyACM* and /dev/ttyUSB* as fallback
        resolved_paths = set()
        for dev in devices:
            try:
                resolved_paths.add(str(Path(dev).resolve()))
            except OSError:
                pass

        for pattern in ["/dev/ttyACM*", "/dev/ttyUSB*"]:
            for dev in glob.glob(pattern):
                try:
                    if str(Path(dev).resolve()) not in resolved_paths:
                        devices.append(dev)
                except OSError:
                    devices.append(dev)

        devices.sort()

    return devices


def _extract_serial_port_from_error(exc: Exception) -> str | None:
    """Best-effort extraction of a serial port path from a pyserial error."""
    message = str(exc)
    match = _SERIAL_PORT_ERROR_RE.search(message)
    if match:
        return match.group("port")
    return None


# BlueZ names for a radio that did not accept the PIN.
_BLE_PIN_REFUSED = {
    "org.bluez.Error.AuthenticationFailed",
    "org.bluez.Error.AuthenticationRejected",
}

# English text per code, for API clients and the log. The frontend translates
# the code (utils/radioErrors.ts).
BLE_ERROR_TEXT = {
    "ble_pin_refused": (
        "The radio refused the Bluetooth PIN. Check MESHCORE_BLE_PIN against the PIN set on "
        "the radio."
    ),
    "ble_pairing_failed": (
        "Pairing with the radio over Bluetooth failed. Check that it is on, in range and not "
        "connected to a phone."
    ),
    "ble_connect_after_pairing": (
        "Pairing worked, but the Bluetooth connection failed. The app tries again. If this "
        "keeps happening, remove the old pairing on the server and connect again."
    ),
    "ble_connect_failed": (
        "Could not connect to the radio over Bluetooth. Check that it is on, in range and not "
        "connected to a phone. If it was reset or its PIN changed, remove the old pairing on "
        "the server and connect again."
    ),
}


def _ble_failure_code(exc: Exception) -> str | None:
    """Code of a failed Bluetooth connect, or None for another connection type."""
    if settings.connection_type != "ble":
        return None
    if isinstance(exc, BlePairingError):
        return "ble_pin_refused" if exc.dbus_error in _BLE_PIN_REFUSED else "ble_pairing_failed"
    if isinstance(exc, BleConnectAfterPairingError):
        return "ble_connect_after_pairing"
    return "ble_connect_failed"


def _format_reconnect_failure(exc: Exception) -> tuple[str, str, bool]:
    """Return log message, frontend detail, and whether to log a traceback."""
    if settings.connection_type == "serial":
        if isinstance(exc, RuntimeError) and str(exc).startswith("No MeshCore radio found"):
            message = (
                "Could not find a MeshCore radio on any serial port. "
                "Did the radio get disconnected or change serial ports?"
            )
            return (message, message, False)

        if isinstance(exc, SerialException):
            port = settings.serial_port or _extract_serial_port_from_error(exc) or "the serial port"
            message = (
                f"Could not connect to serial port {port}. "
                "Did the radio get disconnected or change serial ports?"
            )
            return (message, message, False)

    code = _ble_failure_code(exc)
    if code is not None:
        return (f"{BLE_ERROR_TEXT[code]} ({type(exc).__name__}: {exc})", BLE_ERROR_TEXT[code], True)

    return (f"Reconnection failed: {exc}", str(exc), True)


async def test_serial_device(port: str, baudrate: int, timeout: float = 3.0) -> bool:
    """Test if a MeshCore radio responds on the given serial port."""
    mc = None
    try:
        logger.debug("Testing serial device %s", port)
        mc = await asyncio.wait_for(
            MeshCore.create_serial(port=port, baudrate=baudrate),
            timeout=timeout,
        )

        # Check if we got valid self_info (indicates successful communication)
        if mc.is_connected and mc.self_info:
            logger.debug("Device %s responded with valid self_info", port)
            return True

        return False
    except TimeoutError:
        logger.debug("Device %s timed out", port)
        return False
    except Exception as e:
        logger.debug("Device %s failed: %s", port, e)
        return False
    finally:
        if mc is not None:
            try:
                await mc.disconnect()
            except Exception:
                pass


async def find_radio_port(baudrate: int) -> str | None:
    """Find the first serial port with a responding MeshCore radio."""
    devices = detect_serial_devices()

    if not devices:
        logger.warning("No serial devices found")
        return None

    logger.info("Found %d serial device(s), testing for MeshCore radio...", len(devices))

    for device in devices:
        if await test_serial_device(device, baudrate):
            logger.info("Found MeshCore radio at %s", device)
            return device

    logger.warning("No MeshCore radio found on any serial device")
    return None


@dataclass
class KeptSlots:
    """What the radio's channel slots hold while its channels are kept (channel_keep)."""

    # Slot to channel key, '' for a free slot. A slot that could not be read is missing.
    held: dict[int, str] = field(default_factory=dict)
    # Channel key to when RTFM-EV last sent on it (monotonic seconds).
    used: dict[str, float] = field(default_factory=dict)
    read_at: float = 0.0
    # Slot to when RTFM-EV last wrote it (monotonic seconds).
    written: dict[int, float] = field(default_factory=dict)

    def wrote(self, slot: int, channel_key: str) -> None:
        self.held[slot] = channel_key
        self.written[slot] = time.monotonic()


class RadioManager:
    """Manages the MeshCore radio connection."""

    def __init__(self):
        self._meshcore: MeshCore | None = None
        self._connection_info: str | None = None
        self._connection_desired: bool = True
        self._reconnect_task: asyncio.Task | None = None
        self._last_connected: bool = False
        self._reconnect_lock: asyncio.Lock | None = None
        self._operation_lock: asyncio.Lock | None = None
        self._setup_lock: asyncio.Lock | None = None
        self._setup_in_progress: bool = False
        self._setup_complete: bool = False
        # Set when meshcore re-established the transport on its own; the
        # connection monitor then re-runs post-connect setup.
        self._library_reconnect_pending: bool = False
        # Counts connections: a new number for every transport and after every loss, also
        # one that the library repairs by itself. The radio is identified when it has
        # answered on the current one; until then ``self_info`` can be of the radio before.
        self.connection_number: int = 0
        self._identified_connection: int | None = None
        self.connection_lost_listeners: set[Callable[[], None]] = set()
        self._frontend_reconnect_error_broadcasts: int = 0
        self._last_reconnect_error_code: str | None = None
        self.device_info_loaded: bool = False
        self.max_contacts: int | None = None
        self.device_model: str | None = None
        self.firmware_build: str | None = None
        self.firmware_version: str | None = None
        # Companion protocol version (FIRMWARE_VER_CODE). Gates version-dependent
        # host commands such as the mode-1 unscoped flood-scope frame (ver 12+).
        self.firmware_ver_code: int | None = None
        self.max_channels: int = 40
        self.path_hash_mode: int = 0
        self.path_hash_mode_supported: bool = False
        # Off-grid client-repeat state (fw ver >= 9). None = firmware does not
        # report support (fw < 9); RTFM-EV never sets this to True itself.
        self.client_repeat: bool | None = None
        self.allowed_repeat_freqs: list[dict] | None = None
        # meshcomod companion receive filter (`filter` CLI), probed at connect.
        self.companion_filter_supported: bool = False
        # Full capture (meshcomod 0xE0): flags the radio accepts, 0 = unsupported.
        self.full_capture_supported_flags: int = 0
        # Frames the radio lost to a full receive queue since connect (drop notices).
        self.rx_ring_drops: int = 0
        self._channel_slot_by_key: OrderedDict[str, int] = OrderedDict()
        self._channel_key_by_slot: dict[int, str] = {}
        self._pending_message_channel_key_by_slot: dict[int, str] = {}
        # Set at connect when the channels stay on the radio; then nothing uses the two above.
        self.kept_slots: KeptSlots | None = None
        # The option to put channels back, for this connection; None: not read yet.
        self.puts_channels_back: bool | None = None
        # Whether this connection knows if the channels are kept; the setup can fail first.
        self.kept_slots_decided = False
        # Live view of the radio lock (Performance > Radio queue): who holds it
        # since when, and who waits for it since when (monotonic seconds).
        self._op_holder: tuple[str, float] | None = None
        self._op_waiting: dict[int, tuple[str, float]] = {}
        self._op_wait_seq = 0

    def operation_queue(self) -> dict:
        """The operation holding the radio and the ones waiting, oldest first."""
        now = time.monotonic()
        holder = None
        if self._op_holder is not None:
            name, since = self._op_holder
            holder = {"name": name, "held_ms": round((now - since) * 1000)}
        waiting = [
            {"name": name, "waited_ms": round((now - since) * 1000)}
            for _seq, (name, since) in sorted(self._op_waiting.items())
        ]
        return {"holder": holder, "waiting": waiting}

    async def _acquire_operation_lock(
        self,
        name: str,
        *,
        blocking: bool,
    ) -> None:
        """Acquire the shared radio operation lock."""
        # Every radio command passes here first, setup after connecting included.
        check_outbound(OutboundPath.RADIO)

        if self._operation_lock is None:
            self._operation_lock = asyncio.Lock()

        if not blocking:
            if self._operation_lock.locked():
                raise RadioOperationBusyError(f"Radio is busy (operation: {name})")
            # In single-threaded asyncio the lock cannot be acquired between the
            # check above and the await below (no other coroutine runs until we
            # yield). The await returns immediately for an uncontested lock.
            await self._operation_lock.acquire()
        else:
            self._op_wait_seq += 1
            seq = self._op_wait_seq
            self._op_waiting[seq] = (name, time.monotonic())
            try:
                await self._operation_lock.acquire()
            finally:
                self._op_waiting.pop(seq, None)

        self._op_holder = (name, time.monotonic())
        logger.debug("Acquired radio operation lock (%s)", name)

    def _release_operation_lock(self, name: str) -> None:
        """Release the shared radio operation lock."""
        if self._operation_lock and self._operation_lock.locked():
            self._op_holder = None
            self._operation_lock.release()
            logger.debug("Released radio operation lock (%s)", name)
        else:
            logger.error("Attempted to release unlocked radio operation lock (%s)", name)

    def _reset_connected_runtime_state(self) -> None:
        """Clear cached runtime state after a transport teardown completes."""
        self._setup_complete = False
        self._library_reconnect_pending = False
        self.device_info_loaded = False
        self.max_contacts = None
        self.device_model = None
        self.firmware_build = None
        self.firmware_version = None
        self.firmware_ver_code = None
        self.max_channels = 40
        self.path_hash_mode = 0
        self.path_hash_mode_supported = False
        self.client_repeat = None
        self.allowed_repeat_freqs = None
        self.companion_filter_supported = False
        self.full_capture_supported_flags = 0
        self.rx_ring_drops = 0
        self.reset_channel_send_cache()
        self.forget_kept_slots()
        self.clear_pending_message_channel_slots()

    def forget_kept_slots(self) -> None:
        """A new connection: decide again what happens to the channels on the radio."""
        self.kept_slots = None
        self.kept_slots_decided = False
        self.puts_channels_back = None

    @asynccontextmanager
    async def radio_operation(
        self,
        name: str,
        *,
        pause_polling: bool = False,
        suspend_auto_fetch: bool = False,
        blocking: bool = True,
    ):
        """Acquire shared radio lock and optionally pause polling / auto-fetch.

        After acquiring the lock, resolves the current MeshCore instance and
        yields it.  Callers get a fresh reference via ``async with ... as mc:``,
        avoiding stale-reference bugs when a reconnect swaps ``_meshcore``
        between the pre-check and the lock acquisition.

        Args:
            name: Human-readable operation name for logs/errors.
            pause_polling: Pause fallback message polling while held.
            suspend_auto_fetch: Stop MeshCore auto message fetching while held.
            blocking: If False, fail immediately when lock is held.

        Raises:
            RadioDisconnectedError: If the radio disconnected before the lock
                was acquired (``_meshcore`` is ``None``).
        """
        waited = time.perf_counter()
        await self._acquire_operation_lock(name, blocking=blocking)
        held = time.perf_counter()
        failure: BaseException | None = None

        mc = self._meshcore
        if mc is None:
            self._release_operation_lock(name)
            raise RadioDisconnectedError("Radio disconnected")

        poll_context = nullcontext()
        if pause_polling:
            from app.radio_sync import pause_polling as pause_polling_context

            poll_context = pause_polling_context()

        auto_fetch_paused = False

        try:
            async with poll_context:
                if suspend_auto_fetch:
                    await mc.stop_auto_message_fetching()
                    auto_fetch_paused = True
                yield mc
        except Exception as exc:
            failure = exc
            raise
        finally:
            radio_ops.record(
                name,
                wait_ms=(held - waited) * 1000,
                hold_ms=(time.perf_counter() - held) * 1000,
                error=failure is not None,
                error_text=f"{type(failure).__name__}: {failure}" if failure else None,
            )
            try:
                if auto_fetch_paused:
                    try:
                        await mc.start_auto_message_fetching()
                    except Exception as e:
                        logger.warning("Failed to restart auto message fetching (%s): %s", name, e)
            finally:
                self._release_operation_lock(name)

    async def post_connect_setup(self) -> None:
        """Run shared post-connection orchestration after transport setup succeeds."""
        from app.services.radio_lifecycle import run_post_connect_setup

        await run_post_connect_setup(self)

    def reset_channel_send_cache(self) -> None:
        """Forget any session-local channel-slot reuse state."""
        self._channel_slot_by_key.clear()
        self._channel_key_by_slot.clear()

    def remember_pending_message_channel_slot(self, channel_key: str, slot: int) -> None:
        """Remember a channel key for later queued-message recovery."""
        self._pending_message_channel_key_by_slot[slot] = channel_key.upper()

    def get_pending_message_channel_key(self, slot: int) -> str | None:
        """Return the last remembered channel key for a radio slot."""
        return self._pending_message_channel_key_by_slot.get(slot)

    def clear_pending_message_channel_slots(self) -> None:
        """Drop any queued-message recovery slot metadata."""
        self._pending_message_channel_key_by_slot.clear()

    def channel_slot_reuse_enabled(self) -> bool:
        """Return whether this transport can safely reuse cached channel slots."""
        if settings.force_channel_slot_reconfigure:
            return False
        if self._connection_info:
            return not self._connection_info.startswith("TCP:")
        return settings.connection_type != "tcp"

    def get_channel_send_cache_capacity(self) -> int:
        """Return the app-managed channel cache capacity for the current session."""
        try:
            return max(1, int(self.max_channels))
        except (TypeError, ValueError):
            return 1

    def get_cached_channel_slot(self, channel_key: str) -> int | None:
        """Return the cached radio slot for a channel key, if present."""
        return self._channel_slot_by_key.get(channel_key.upper())

    def plan_channel_send_slot(
        self,
        channel_key: str,
        *,
        preferred_slot: int = 0,
    ) -> tuple[int, bool, str | None]:
        """Choose a radio slot for a channel send.

        Returns `(slot, needs_configure, evicted_channel_key)`.
        """
        if not self.channel_slot_reuse_enabled():
            return preferred_slot, True, None

        normalized_key = channel_key.upper()
        cached_slot = self._channel_slot_by_key.get(normalized_key)
        if cached_slot is not None:
            return cached_slot, False, None

        capacity = self.get_channel_send_cache_capacity()
        if len(self._channel_slot_by_key) < capacity:
            slot = self._find_first_free_channel_slot(capacity, preferred_slot)
            return slot, True, None

        evicted_key, slot = next(iter(self._channel_slot_by_key.items()))
        return slot, True, evicted_key

    def note_channel_slot_loaded(self, channel_key: str, slot: int) -> None:
        """Record that a channel is now resident in the given radio slot."""
        # Queued frames name only the slot, also where the send cache below is off.
        self.remember_pending_message_channel_slot(channel_key, slot)
        if not self.channel_slot_reuse_enabled():
            return

        normalized_key = channel_key.upper()
        previous_slot = self._channel_slot_by_key.pop(normalized_key, None)
        if previous_slot is not None and previous_slot != slot:
            self._channel_key_by_slot.pop(previous_slot, None)

        displaced_key = self._channel_key_by_slot.get(slot)
        if displaced_key is not None and displaced_key != normalized_key:
            self._channel_slot_by_key.pop(displaced_key, None)

        self._channel_key_by_slot[slot] = normalized_key
        self._channel_slot_by_key[normalized_key] = slot

    def note_channel_slot_used(self, channel_key: str) -> None:
        """Refresh LRU order for a previously loaded channel slot."""
        if not self.channel_slot_reuse_enabled():
            return

        normalized_key = channel_key.upper()
        slot = self._channel_slot_by_key.get(normalized_key)
        if slot is None:
            return
        self._channel_slot_by_key.move_to_end(normalized_key)
        self._channel_key_by_slot[slot] = normalized_key

    def invalidate_cached_channel_slot(self, channel_key: str) -> None:
        """Drop any cached slot assignment for a channel key."""
        normalized_key = channel_key.upper()
        slot = self._channel_slot_by_key.pop(normalized_key, None)
        if slot is None:
            return
        if self._channel_key_by_slot.get(slot) == normalized_key:
            self._channel_key_by_slot.pop(slot, None)

    def get_channel_send_cache_snapshot(self) -> list[tuple[str, int]]:
        """Return the current channel send cache contents in LRU order."""
        return list(self._channel_slot_by_key.items())

    def _find_first_free_channel_slot(self, capacity: int, preferred_slot: int) -> int:
        """Pick the first unclaimed app-managed slot, preferring the requested slot."""
        if preferred_slot < capacity and preferred_slot not in self._channel_key_by_slot:
            return preferred_slot

        for slot in range(capacity):
            if slot not in self._channel_key_by_slot:
                return slot

        return preferred_slot

    @property
    def meshcore(self) -> MeshCore | None:
        return self._meshcore

    @property
    def connection_info(self) -> str | None:
        return self._connection_info

    @property
    def is_connected(self) -> bool:
        return self._meshcore is not None and self._meshcore.is_connected

    @property
    def is_reconnecting(self) -> bool:
        return self._reconnect_lock is not None and self._reconnect_lock.locked()

    @property
    def is_setup_in_progress(self) -> bool:
        return self._setup_in_progress

    @property
    def is_setup_complete(self) -> bool:
        return self._setup_complete

    @property
    def library_reconnect_pending(self) -> bool:
        return self._library_reconnect_pending

    @property
    def connection_desired(self) -> bool:
        return self._connection_desired

    def resume_connection(self) -> None:
        """Allow connection monitor and manual reconnects to establish transport again."""
        self._connection_desired = True

    async def pause_connection(
        self,
        *,
        put_back_seconds: float | None = None,
        lock_seconds: float | None = None,
    ) -> "ChannelPutBackResult | None":
        """Stop automatic reconnect attempts and tear down any current transport.

        A planned disconnect: channels go back on the radio first when that option is on.
        """
        from app.services import channel_put_back

        self._connection_desired = False
        self._last_connected = False
        return await self.disconnect(
            put_back_seconds=put_back_seconds or channel_put_back.DISCONNECT_SECONDS,
            lock_seconds=lock_seconds,
            # Someone who presses Disconnect can wait for a running operation.
            wait_counts=put_back_seconds is not None,
        )

    def _reset_reconnect_error_broadcasts(self) -> None:
        self._frontend_reconnect_error_broadcasts = 0
        self._last_reconnect_error_code = None

    def _broadcast_reconnect_error_if_needed(self, details: str, code: str | None = None) -> None:
        from app.websocket import broadcast_error

        if code is not None:
            # These say what to do and that the app keeps trying: once is enough.
            if code != self._last_reconnect_error_code:
                self._last_reconnect_error_code = code
                broadcast_error("Reconnection failed", details, code=code)
            return

        self._frontend_reconnect_error_broadcasts += 1
        if self._frontend_reconnect_error_broadcasts > MAX_FRONTEND_RECONNECT_ERROR_BROADCASTS:
            return

        if self._frontend_reconnect_error_broadcasts == MAX_FRONTEND_RECONNECT_ERROR_BROADCASTS:
            details = f"{details} Further reconnect failures will be logged only until a connection succeeds."

        broadcast_error("Reconnection failed", details)

    async def _disable_meshcore_auto_reconnect(self, mc: MeshCore) -> None:
        """Disable library-managed reconnects so manual teardown fully releases transport."""
        connection_manager = getattr(mc, "connection_manager", None)
        if connection_manager is None:
            return

        if hasattr(connection_manager, "auto_reconnect"):
            connection_manager.auto_reconnect = False

        reconnect_task = getattr(connection_manager, "_reconnect_task", None)
        if reconnect_task is None or not isinstance(reconnect_task, asyncio.Task | asyncio.Future):
            return

        reconnect_task.cancel()
        try:
            await reconnect_task
        except asyncio.CancelledError:
            pass
        finally:
            connection_manager._reconnect_task = None

    async def connect(self) -> None:
        """Connect to the radio using the configured transport."""
        if self._meshcore is not None:
            await self.disconnect()

        connection_type = settings.connection_type
        if connection_type == "tcp":
            await self._connect_tcp()
        elif connection_type == "ble":
            await self._connect_ble()
        else:
            await self._connect_serial()
        self._watch_connection()
        self._watch_library_reconnects()

    @property
    def radio_identified(self) -> bool:
        """Has the radio said who it is on the connection of now?"""
        return self._identified_connection == self.connection_number

    def _watch_connection(self) -> None:
        """Record every loss of the transport at the moment it happens.

        meshcore repairs a lost transport within about a second and sends no event for
        the loss, so polling ``is_connected`` can miss it. The transport's own callback
        cannot. After a loss only an answer that comes in on the repaired connection
        counts: it may be another radio, or one that never answers.
        """
        mc = self._meshcore
        self.connection_number += 1
        if mc is None:
            return
        if mc.is_connected and mc.self_info:
            self._identified_connection = self.connection_number

        async def _on_lost(reason: str = "unknown") -> None:
            if self._meshcore is mc:
                self._connection_lost()
            await mc.connection_manager.handle_disconnect(reason)

        # Async like the library's own handler, which stores ``self_info`` and was
        # subscribed first: the facts are in place when this runs.
        async def _on_self_info(_event) -> None:
            if self._meshcore is mc and mc.is_connected:
                self._identified_connection = self.connection_number

        connection: Any = mc.connection_manager.connection  # not in the library's protocol
        connection.set_disconnect_callback(_on_lost)
        mc.subscribe(EventType.SELF_INFO, _on_self_info)  # type: ignore[arg-type]

    def _connection_lost(self) -> None:
        self.connection_number += 1
        for listener in tuple(self.connection_lost_listeners):
            try:
                listener()
            except Exception:
                logger.exception("Connection loss listener failed")

    def _watch_library_reconnects(self) -> None:
        """Flag transport reconnects that meshcore performs on its own.

        The library re-establishes a dropped transport within about a second,
        which the connection monitor's 5 s poll usually misses. A radio that
        rebooted in between has lost its RAM-only state (e.g. the flood-scope
        override, so it falls back to its stored default scope), so post-connect
        setup has to run again.
        """
        mc = self._meshcore
        if mc is None:
            return

        def _on_connected(event) -> None:
            payload = event.payload if isinstance(event.payload, dict) else {}
            if payload.get("reconnected") and self._meshcore is mc:
                logger.info(
                    "Radio transport was re-established by the library; "
                    "post-connect setup will re-run"
                )
                self._library_reconnect_pending = True

        mc.subscribe(EventType.CONNECTED, _on_connected)

    async def _connect_serial(self) -> None:
        """Connect to the radio over serial."""
        port = settings.serial_port

        # Auto-detect if no port specified
        if not port:
            logger.info("No serial port specified, auto-detecting...")
            port = await find_radio_port(settings.serial_baudrate)
            if not port:
                raise RuntimeError("No MeshCore radio found. Please specify MESHCORE_SERIAL_PORT.")

        logger.debug(
            "Connecting to radio at %s (baud %d)",
            port,
            settings.serial_baudrate,
        )
        self._meshcore = await MeshCore.create_serial(
            port=port,
            baudrate=settings.serial_baudrate,
            auto_reconnect=True,
            max_reconnect_attempts=10,
        )
        self._connection_info = f"Serial: {port}"
        self._last_connected = True
        self._setup_complete = False
        logger.debug("Serial connection established")

    async def _connect_tcp(self) -> None:
        """Connect to the radio over TCP."""
        host = settings.tcp_host
        port = settings.tcp_port

        logger.debug("Connecting to radio at %s:%d (TCP)", host, port)
        self._meshcore = await MeshCore.create_tcp(
            host=host,
            port=port,
            auto_reconnect=True,
            max_reconnect_attempts=10,
        )
        self._connection_info = f"TCP: {host}:{port}"
        self._last_connected = True
        self._setup_complete = False
        logger.debug("TCP connection established")

    async def _connect_ble(self) -> None:
        """Connect to the radio over BLE."""
        address = settings.ble_address
        pin = settings.ble_pin

        logger.debug("Connecting to radio at %s (BLE)", address)
        self._meshcore = await MeshCore.create_ble(
            address=address,
            pin=pin,
            auto_reconnect=True,
            max_reconnect_attempts=15,
        )
        self._connection_info = f"BLE: {address}"
        self._last_connected = True
        self._setup_complete = False
        logger.debug("BLE connection established")

    async def disconnect(
        self,
        *,
        put_back_seconds: float | None = None,
        lock_seconds: float | None = None,
        wait_counts: bool = True,
    ) -> "ChannelPutBackResult | None":
        """Disconnect from the radio.

        ``put_back_seconds`` marks a planned disconnect: channels go back on the radio
        within that time, under the same lock as the closing, so nothing can use the slots
        in between. The wait for a running radio operation is part of that time, unless
        ``wait_counts`` is False. ``lock_seconds`` limits that wait
        (``RadioOperationBusyError``); by default there is no limit.
        """
        from app.radio_sync import stop_background_contact_reconciliation

        clear_keys()
        self._reset_reconnect_error_broadcasts()
        if self._meshcore is None:
            return None

        await stop_background_contact_reconciliation()
        waiting_since = time.monotonic()
        try:
            async with asyncio.timeout(lock_seconds):
                await self._acquire_operation_lock("disconnect", blocking=True)
        except TimeoutError:
            raise RadioOperationBusyError("Radio is busy (operation: disconnect)") from None
        try:
            mc = self._meshcore
            if mc is None:
                return None

            put_back = None
            if put_back_seconds is not None:
                if wait_counts:
                    put_back_seconds -= time.monotonic() - waiting_since
                from app.radio_sync import get_radio_channel_limit
                from app.services import channel_put_back

                put_back = await channel_put_back.put_back(
                    mc,
                    get_radio_channel_limit(),
                    put_back_seconds,
                    kept=self.kept_slots is not None,
                )

            logger.debug("Disconnecting from radio")
            await self._disable_meshcore_auto_reconnect(mc)
            try:
                await mc.disconnect()
            finally:
                await self._disable_meshcore_auto_reconnect(mc)

            if self._meshcore is mc:
                self._meshcore = None
            self._reset_connected_runtime_state()
            logger.debug("Radio disconnected")
            return put_back
        finally:
            self._release_operation_lock("disconnect")

    async def reconnect(self, *, broadcast_on_success: bool = True) -> bool:
        """Attempt to reconnect to the radio.

        Returns True if reconnection was successful, False otherwise.
        Uses a lock to prevent concurrent reconnection attempts.
        """
        from app.websocket import broadcast_health

        # Lazily initialize lock (can't create in __init__ before event loop exists)
        if self._reconnect_lock is None:
            self._reconnect_lock = asyncio.Lock()

        async with self._reconnect_lock:
            if not self._connection_desired:
                logger.info("Reconnect skipped because connection is paused by operator")
                return False

            # If we became connected while waiting for the lock (another
            # reconnect succeeded ahead of us), skip the redundant attempt.
            if self.is_connected:
                logger.debug("Already connected after acquiring lock, skipping reconnect")
                return True

            logger.info("Attempting to reconnect to radio...")

            try:
                # Disconnect if we have a stale connection
                if self._meshcore is not None:
                    try:
                        await self.disconnect()
                    except Exception:
                        pass

                # Try to connect (will auto-detect if no port specified)
                await self.connect()

                if not self._connection_desired:
                    logger.info("Reconnect completed after pause request; disconnecting transport")
                    await self.disconnect()
                    return False

                if self.is_connected:
                    logger.info("Radio reconnected successfully at %s", self._connection_info)
                    radio_ops.note_reconnect(ok=True)
                    self._reset_reconnect_error_broadcasts()
                    if broadcast_on_success:
                        broadcast_health(True, self._connection_info)
                    return True
                else:
                    logger.warning("Reconnection failed: not connected after connect()")
                    radio_ops.note_reconnect(ok=False)
                    return False

            except Exception as e:
                radio_ops.note_reconnect(ok=False)
                log_message, frontend_detail, include_traceback = _format_reconnect_failure(e)
                logger.warning(log_message, exc_info=include_traceback)
                self._broadcast_reconnect_error_if_needed(frontend_detail, _ble_failure_code(e))
                return False

    async def start_connection_monitor(self) -> None:
        """Start background task to monitor connection and auto-reconnect."""
        from app.services.radio_lifecycle import connection_monitor_loop

        if self._reconnect_task is not None:
            return

        self._reconnect_task = asyncio.create_task(connection_monitor_loop(self))
        logger.info("Radio connection monitor started")

    async def stop_connection_monitor(self) -> None:
        """Stop the connection monitor task."""
        if self._reconnect_task is not None:
            self._reconnect_task.cancel()
            try:
                await self._reconnect_task
            except asyncio.CancelledError:
                pass
            self._reconnect_task = None
            logger.info("Radio connection monitor stopped")


radio_manager = RadioManager()
