import logging
import logging.config
import os
import re
from collections import deque
from threading import Lock
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.ha_addon.options import ADDON_OPTIONS_PATH, addon_overrides, load_addon_options
from app.log_redaction import CliSecretRedactFilter

MCP_TOKEN_MIN_CHARS = 32
BLE_PIN_RULE = "The Bluetooth PIN must be 1 to 6 digits."


def is_ble_pin(pin: str) -> bool:
    """Whether the meshcore library accepts ``pin`` (it refuses any other on Linux)."""
    return re.fullmatch(r"[0-9]{1,6}", pin) is not None


class Settings(BaseSettings):
    # Without input values: a startup error would print the passwords and the PIN.
    model_config = SettingsConfigDict(env_prefix="MESHCORE_", hide_input_in_errors=True)

    serial_port: str = ""  # Empty string triggers auto-detection
    serial_baudrate: int = 115200
    tcp_host: str = ""
    tcp_port: int = 5000
    ble_address: str = ""
    ble_pin: str = ""
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    # Per-request access log lines (uvicorn.access). "all" = unchanged;
    # "quiet" = leave out successful GET/HEAD lines (the browser's polling),
    # keep other methods and every 4xx/5xx; "off" = no access lines.
    access_log: Literal["all", "quiet", "off"] = "all"
    database_path: str = "data/meshcore.db"
    # SQLite page cache per connection in KB (writer and each of the 3
    # readers). 0 = sized from host memory (app/database.py CACHE_TIERS).
    sqlite_cache_kb: int = Field(default=0, ge=0)
    enable_message_poll_fallback: bool = False
    force_channel_slot_reconfigure: bool = False
    clowntown_do_clock_wraparound: bool = Field(
        default=False,
        validation_alias="__CLOWNTOWN_DO_CLOCK_WRAPAROUND",
    )
    enable_local_private_key_export: bool = False
    fleet_vault_enabled: bool = False
    # GET /api/metrics (Prometheus text). Off: the endpoint answers 404.
    metrics_enabled: bool = False
    # Read-only MCP server at /mcp for AI clients (app/mcp_server). Off: 404.
    mcp_enabled: bool = False
    mcp_token: str = ""
    mcp_private_channels: bool = False
    load_with_autoevict: bool = False
    skip_post_connect_sync: bool = False
    basic_auth_username: str = ""
    basic_auth_password: str = ""
    vapid_subject: str = "mailto:noreply@meshcore.local"
    update_check_enabled: bool = True
    # Multi-radio mode (plan 30): app.asgi serves the gateway, which runs one
    # worker process per radio. Off = this single-radio app, unchanged.
    multi_radio: bool = False
    # Set by the gateway on the worker of every radio after the first. Never set by
    # hand. A database such a worker creates is not a new install (app/database.py).
    added_radio: bool = False
    # Set by the gateway on every worker it starts. Never set by hand.
    worker_token: str = ""
    # Server switch (env half) for the host repeater: live forwarding (a later
    # phase) needs this AND the admin setting. Shadow mode does not need it.
    host_repeater_enabled: bool = False
    # TAK Stream: plaintext CoT over TCP for ATAK / WinTAK (no auth, trusted LAN only).
    tak_stream_enabled: bool = False
    tak_stream_host: str = "0.0.0.0"
    tak_stream_port: int = 8088
    # Wardrive plugin: drivers pair their own radio in the browser, forward to
    # the DutchMeshCore wardrive collectors and keep a copy here. Off = no page,
    # no API, no admin section.
    wardrive: bool = False
    # Companion bridge (env only): a MeshCore companion app connects over TCP as
    # if RTFM-EV were a WiFi companion radio. No authentication: trusted networks.
    companion_bridge_enabled: bool = False
    companion_bridge_host: str = "127.0.0.1"
    companion_bridge_port: int = 5000
    companion_bridge_allow_send: bool = True
    companion_bridge_max_contacts: int = 500
    # Home Assistant add-on mode: options come from /data/options.json, the
    # database lives in /data, and the Ingress prefix comes from the Supervisor.
    ha_addon: bool = False
    # Add-on mode only: let requests in that do not come through Ingress
    # (a mapped port). Off = Ingress and loopback only (app/ha_addon/access.py).
    ha_allow_direct: bool = False
    # Community channel catalog (Channel Registry > From community catalog).
    # Empty = the built-in default in app/routers/catalog.py.
    catalog_channels_base_url: str = ""
    # MCCL masterlist JSON ({"#name": "<hex key>"}). Empty = the built-in default.
    catalog_mccl_url: str = ""
    # Community region catalog (Settings > Radio > Known Regions). Empty = the
    # built-in default in app/routers/catalog.py.
    catalog_regions_base_url: str = ""

    @model_validator(mode="after")
    def validate_transport_exclusivity(self) -> "Settings":
        transports_set = sum(
            [
                bool(self.serial_port),
                bool(self.tcp_host),
                bool(self.ble_address),
            ]
        )
        if transports_set > 1:
            raise ValueError(
                "Only one transport may be configured at a time. "
                "Set exactly one of MESHCORE_SERIAL_PORT, MESHCORE_TCP_HOST, or MESHCORE_BLE_ADDRESS."
            )
        if self.ble_address and not self.ble_pin:
            raise ValueError("MESHCORE_BLE_PIN is required when MESHCORE_BLE_ADDRESS is set.")
        if self.ble_address and not is_ble_pin(self.ble_pin):
            raise ValueError(f"MESHCORE_BLE_PIN is not valid. {BLE_PIN_RULE}")
        if self.mcp_enabled and len(self.mcp_token) < MCP_TOKEN_MIN_CHARS:
            raise ValueError(
                f"MESHCORE_MCP_TOKEN must be at least {MCP_TOKEN_MIN_CHARS} characters when "
                "MESHCORE_MCP_ENABLED is on."
            )
        if self.basic_auth_partially_configured:
            raise ValueError(
                "MESHCORE_BASIC_AUTH_USERNAME and MESHCORE_BASIC_AUTH_PASSWORD "
                "must be set together."
            )
        return self

    @property
    def connection_type(self) -> Literal["serial", "tcp", "ble"]:
        if self.tcp_host:
            return "tcp"
        if self.ble_address:
            return "ble"
        return "serial"

    @property
    def basic_auth_enabled(self) -> bool:
        return bool(self.basic_auth_username and self.basic_auth_password)

    @property
    def basic_auth_partially_configured(self) -> bool:
        any_credentials_set = bool(self.basic_auth_username or self.basic_auth_password)
        return any_credentials_set and not self.basic_auth_enabled


def _build_settings() -> Settings:
    """Settings from the environment, plus add-on options in add-on mode."""
    if os.environ.get("MESHCORE_HA_ADDON", "").strip().lower() == "true":
        options = load_addon_options(ADDON_OPTIONS_PATH)
        return Settings(**addon_overrides(options, os.environ))  # type: ignore[arg-type]
    return Settings()


settings = _build_settings()


class _RingBufferLogHandler(logging.Handler):
    """Keep a bounded in-memory tail of formatted log lines."""

    def __init__(self, max_lines: int = 1000) -> None:
        super().__init__()
        self._buffer: deque[str] = deque(maxlen=max_lines)
        self._lock = Lock()

    def emit(self, record: logging.LogRecord) -> None:
        try:
            line = self.format(record)
        except Exception:
            self.handleError(record)
            return
        with self._lock:
            self._buffer.append(line)

    def get_lines(self, limit: int = 1000) -> list[str]:
        with self._lock:
            if limit <= 0:
                return []
            return list(self._buffer)[-limit:]

    def clear(self) -> None:
        with self._lock:
            self._buffer.clear()


_recent_log_handler = _RingBufferLogHandler(max_lines=1000)


def get_recent_log_lines(limit: int = 1000) -> list[str]:
    """Return recent formatted log lines from the in-memory ring buffer."""
    return _recent_log_handler.get_lines(limit)


def clear_recent_log_lines() -> None:
    """Clear the in-memory log ring buffer."""
    _recent_log_handler.clear()


class _RepeatSquelch(logging.Filter):
    """Suppress rapid-fire identical messages and emit a summary instead.

    Attached to the ``meshcore`` library logger to catch its repeated
    "Serial Connection started" lines that flood the log when another
    process holds the serial port.
    """

    def __init__(self, threshold: int = 3) -> None:
        super().__init__()
        self._last_msg: str | None = None
        self._repeat_count: int = 0
        self._threshold = threshold

    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.getMessage()
        if msg == self._last_msg:
            self._repeat_count += 1
            if self._repeat_count == self._threshold:
                record.msg = (
                    "%s (repeated %d times - possible serial port contention from another process)"
                )
                record.args = (msg, self._repeat_count)
                record.levelno = logging.WARNING
                record.levelname = "WARNING"
                return True
            # Suppress further repeats beyond the threshold
            return self._repeat_count < self._threshold
        else:
            self._last_msg = msg
            self._repeat_count = 1
            return True


class _AccessLogFilter(logging.Filter):
    """Drops uvicorn access lines per ``MESHCORE_ACCESS_LOG`` ("quiet" / "off")."""

    def __init__(self, mode: str) -> None:
        super().__init__()
        self._mode = mode

    def filter(self, record: logging.LogRecord) -> bool:
        if self._mode == "off":
            return False
        if self._mode != "quiet":
            return True
        # uvicorn: (client_addr, method, path, http_version, status_code)
        args = record.args
        if not isinstance(args, tuple) or len(args) != 5:
            return True
        method, status = args[1], args[4]
        if not isinstance(status, int):
            return True
        return not (method in ("GET", "HEAD") and status < 400)


# The code points that are written as escapes in a log line. A table for
# str.translate, one range per line.
_CONTROL_CODES = (
    *range(0x00, 0x09),  # C0 up to tab, which is kept
    *range(0x0A, 0x20),  # C0 after tab
    *range(0x7F, 0xA0),  # DEL and C1
    0x061C,  # Arabic letter mark
    *range(0x200E, 0x2010),  # left-to-right and right-to-left mark
    *range(0x2028, 0x202F),  # line and paragraph separator, direction embeddings
    *range(0x2066, 0x206A),  # direction isolates
    *range(0xD800, 0xE000),  # lone surrogates
)
# These write multi-line messages of their own (tracebacks on failure).
_MULTILINE_LOGGERS = frozenset({"asyncio", "uvicorn", "uvicorn.error"})


def _escape_of(code: int) -> str:
    if code == 0x0A:
        return "\\n"
    if code == 0x0D:
        return "\\r"
    return f"\\x{code:02x}" if code < 0x100 else f"\\u{code:04x}"


_CONTROL_ESCAPES = {code: _escape_of(code) for code in _CONTROL_CODES}


def _escape_controls(text: str, *, keep_newlines: bool) -> str:
    if not keep_newlines:
        return text.translate(_CONTROL_ESCAPES)
    return "\n".join(line.translate(_CONTROL_ESCAPES) for line in text.split("\n"))


class _ControlCharFilter(logging.Filter):
    """Write control characters in a log line as visible escapes.

    Log lines hold names and text from the mesh. Sits on the handlers, so it
    covers every logger; the record is changed only when there is something to
    escape.
    """

    def filter(self, record: logging.LogRecord) -> bool:
        keep = record.name in _MULTILINE_LOGGERS
        try:
            message = record.getMessage()
        except Exception:
            return True  # the handler reports the broken record itself
        cleaned = _escape_controls(message, keep_newlines=keep)
        if cleaned != message:
            if record.name == "uvicorn.access" and isinstance(record.args, tuple):
                # Its formatter reads the arguments, so they have to stay.
                record.args = tuple(
                    _escape_controls(a, keep_newlines=False) if isinstance(a, str) else a
                    for a in record.args
                )
            else:
                record.msg = cleaned
                record.args = None
        if record.exc_info and not record.exc_text:
            record.exc_text = logging.Formatter().formatException(record.exc_info)
        if record.exc_text:
            record.exc_text = _escape_controls(record.exc_text, keep_newlines=True)
        if record.stack_info:
            record.stack_info = _escape_controls(record.stack_info, keep_newlines=True)
        return True


_control_char_filter = _ControlCharFilter()


# Keys and message links travel in request addresses. A key keeps its first
# eight characters, a link or search text is left out.
_ADDRESS_KEY = re.compile(r"(?<![0-9A-Za-z])([0-9A-Fa-f]{8})[0-9A-Fa-f]{24,}(?![0-9A-Za-z])")
_ADDRESS_TEXT = re.compile(r"([?&](?:url|q)=)[^&]*")


class _AccessAddressFilter(logging.Filter):
    """Shorten keys and drop message text in uvicorn access lines."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        # uvicorn: (client_addr, method, path, http_version, status_code)
        if record.name == "uvicorn.access" and isinstance(args, tuple) and len(args) == 5:
            path = str(args[2])
            short = _ADDRESS_TEXT.sub(r"\1***", _ADDRESS_KEY.sub(r"\1...", path))
            if short != path:
                record.args = (*args[:2], short, *args[3:])
        return True


_access_address_filter = _AccessAddressFilter()


def setup_logging() -> None:
    """Configure logging for the application."""
    logging.config.dictConfig(
        {
            "version": 1,
            "disable_existing_loggers": False,
            "formatters": {
                "default": {
                    "format": "%(asctime)s - %(name)s - %(levelname)s - %(message)s",
                    "datefmt": "%Y-%m-%d %H:%M:%S",
                },
                "uvicorn_access": {
                    "()": "uvicorn.logging.AccessFormatter",
                    "fmt": '%(asctime)s - %(name)s - %(levelname)s - %(client_addr)s - "%(request_line)s" %(status_code)s',
                    "datefmt": "%Y-%m-%d %H:%M:%S",
                    "use_colors": None,
                },
            },
            "handlers": {
                "default": {
                    "class": "logging.StreamHandler",
                    "formatter": "default",
                },
                "uvicorn_access": {
                    "class": "logging.StreamHandler",
                    "formatter": "uvicorn_access",
                },
            },
            "root": {
                "level": settings.log_level,
                "handlers": ["default"],
            },
            "loggers": {
                "uvicorn": {
                    "level": settings.log_level,
                    "handlers": ["default"],
                    "propagate": False,
                },
                "uvicorn.error": {
                    "level": settings.log_level,
                    "handlers": ["default"],
                    "propagate": False,
                },
                "uvicorn.access": {
                    "level": settings.log_level,
                    "handlers": ["uvicorn_access"],
                    "propagate": False,
                },
            },
        }
    )

    for logger_name in ("", "uvicorn.access"):
        for handler in logging.getLogger(logger_name).handlers:
            handler.addFilter(_control_char_filter)
            handler.addFilter(_access_address_filter)
    _recent_log_handler.addFilter(_control_char_filter)
    _recent_log_handler.addFilter(_access_address_filter)
    _recent_log_handler.setLevel(logging.DEBUG)
    _recent_log_handler.setFormatter(
        logging.Formatter(
            fmt="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
            datefmt="%Y-%m-%d %H:%M:%S",
        )
    )
    for logger_name in ("", "uvicorn", "uvicorn.error", "uvicorn.access"):
        target = logging.getLogger(logger_name)
        if _recent_log_handler not in target.handlers:
            target.addHandler(_recent_log_handler)

    access_logger = logging.getLogger("uvicorn.access")
    for old in [f for f in access_logger.filters if isinstance(f, _AccessLogFilter)]:
        access_logger.removeFilter(old)
    if settings.access_log != "all":
        access_logger.addFilter(_AccessLogFilter(settings.access_log))

    # Squelch repeated messages from the meshcore library (e.g. rapid-fire
    # "Serial Connection started" when the port is contended).
    logging.getLogger("meshcore").addFilter(_RepeatSquelch())
    # Keep remote CLI secrets (passwords, private keys) out of the library's
    # send_cmd debug line, which would otherwise reach /api/debug at DEBUG level.
    logging.getLogger("meshcore").addFilter(CliSecretRedactFilter())
    # Cap the library at INFO. meshcore <= 2.3.9.1 forced this on every
    # MeshCore(); 2.3.10+ leaves it to the app, and its DEBUG lines dump the
    # radio's private key export and channel secrets as hex.
    logging.getLogger("meshcore").setLevel(logging.INFO)
    # Its DEBUG lines hold every SQL parameter: API keys, tokens, channel keys.
    logging.getLogger("aiosqlite").setLevel(logging.INFO)
