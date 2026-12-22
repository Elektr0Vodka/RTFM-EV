"""Fanout module for Apprise push notifications."""

from __future__ import annotations

import asyncio
import logging
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from app.fanout.base import FanoutModule, get_fanout_message_text
from app.path_utils import split_path_hex

logger = logging.getLogger(__name__)

_URL_RE = re.compile(r"([a-zA-Z][a-zA-Z0-9+.-]*://)\S+")
# Apprise repeats input it cannot parse, which need not look like a URL.
_BAD_URL_RE = re.compile(r"((?:Unsupported|Unparseable) .*?URL:? )\S+")


def _redact_urls(record: logging.LogRecord) -> bool:
    """Keep URLs, which hold tokens, out of Apprise's own log lines."""
    message = _BAD_URL_RE.sub(r"\1****", record.getMessage())
    record.msg, record.args = _URL_RE.sub(r"\1****", message), ()
    return True


logging.getLogger("apprise").addFilter(_redact_urls)

_MAX_SEND_ATTEMPTS = 3
_RETRY_DELAY_S = 2

DEFAULT_BODY_FORMAT_DM = "**DM:** {sender_name}: {text} **via:** [{hops_backticked}]"
DEFAULT_BODY_FORMAT_CHANNEL = (
    "**{channel_name}:** {sender_name}: {text} **via:** [{hops_backticked}]"
)
_DEFAULT_BODY_FORMAT_DM_NO_PATH = "**DM:** {sender_name}: {text}"
_DEFAULT_BODY_FORMAT_CHANNEL_NO_PATH = "**{channel_name}:** {sender_name}: {text}"

# Plain-text variants (no markdown formatting)
DEFAULT_BODY_FORMAT_DM_PLAIN = "DM: {sender_name}: {text} via: [{hops}]"
DEFAULT_BODY_FORMAT_CHANNEL_PLAIN = "{channel_name}: {sender_name}: {text} via: [{hops}]"
_DEFAULT_BODY_FORMAT_DM_NO_PATH_PLAIN = "DM: {sender_name}: {text}"
_DEFAULT_BODY_FORMAT_CHANNEL_NO_PATH_PLAIN = "{channel_name}: {sender_name}: {text}"

# Variables available for user format strings
FORMAT_VARIABLES = (
    "type",
    "text",
    "sender_name",
    "sender_key",
    "channel_name",
    "conversation_key",
    "hops",
    "hops_backticked",
    "hop_count",
    "rssi",
    "snr",
)


def _parse_urls(raw: str) -> list[str]:
    """Split multi-line URL string into individual URLs."""
    return [line.strip() for line in raw.splitlines() if line.strip()]


def _normalize_discord_url(url: str) -> str:
    """Add avatar=no to Discord URLs to suppress identity override."""
    parts = urlsplit(url)
    scheme = parts.scheme.lower()
    host = parts.netloc.lower()

    is_discord = scheme in ("discord", "discords") or (
        scheme in ("http", "https")
        and host in ("discord.com", "discordapp.com")
        and parts.path.lower().startswith("/api/webhooks/")
    )
    if not is_discord:
        return url

    query = dict(parse_qsl(parts.query, keep_blank_values=True))
    query["avatar"] = "no"
    return urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), parts.fragment))


def _compute_hops(data: dict) -> tuple[str, str, int]:
    """Extract hop info from message data. Returns (hops, hops_backticked, hop_count)."""
    paths = data.get("paths")
    if paths and isinstance(paths, list) and len(paths) > 0:
        first_path = paths[0] if isinstance(paths[0], dict) else {}
        path_str = first_path.get("path", "")
        path_len = first_path.get("path_len")
    else:
        path_str = None
        path_len = None

    if path_str is None or path_str.strip() == "":
        return ("direct", "`direct`", 0)

    path_str = path_str.strip().lower()
    hop_count = path_len if isinstance(path_len, int) else len(path_str) // 2
    hops = split_path_hex(path_str, hop_count)
    if not hops:
        return ("direct", "`direct`", 0)

    return (
        ", ".join(hops),
        ", ".join(f"`{h}`" for h in hops),
        len(hops),
    )


# Characters that let mesh text add raw HTML, links/images or emphasis to a
# markdown body. Apprise converts markdown to HTML for HTML targets (email,
# Telegram, ...), passing raw HTML through, so names and messages from the mesh
# are backslash-escaped (CommonMark escapes; Apprise accepts all punctuation).
_MARKDOWN_ESCAPE_RE = re.compile(r"([\\`*_~\[\]<>])")

# Template variables whose values come from the mesh, not from this app.
_MESH_SOURCED_VARS = ("text", "sender_name", "channel_name")


def _escape_markdown(value: str) -> str:
    return _MARKDOWN_ESCAPE_RE.sub(r"\\\1", value)


def _build_template_vars(data: dict, *, markdown: bool = False) -> dict[str, str]:
    """Build the variable dict for format string substitution.

    With ``markdown`` set, mesh-sourced values are escaped so they render as text.
    """
    hops_raw, hops_bt, hop_count = _compute_hops(data)

    paths = data.get("paths")
    rssi = ""
    snr = ""
    if paths and isinstance(paths, list) and len(paths) > 0:
        first_path = paths[0] if isinstance(paths[0], dict) else {}
        rssi_val = first_path.get("rssi")
        snr_val = first_path.get("snr")
        if rssi_val is not None:
            rssi = str(rssi_val)
        if snr_val is not None:
            snr = str(snr_val)

    variables = {
        "type": data.get("type", ""),
        "text": get_fanout_message_text(data),
        "sender_name": data.get("sender_name") or "Unknown",
        "sender_key": data.get("sender_key") or "",
        "channel_name": data.get("channel_name") or data.get("conversation_key", "channel"),
        "conversation_key": data.get("conversation_key", ""),
        "hops": hops_raw,
        "hops_backticked": hops_bt,
        "hop_count": str(hop_count),
        "rssi": rssi,
        "snr": snr,
    }
    if markdown:
        for key in _MESH_SOURCED_VARS:
            variables[key] = _escape_markdown(variables[key])
    return variables


def _apply_format(fmt: str, variables: dict[str, str]) -> str:
    """Apply template variables in a single pass to avoid re-expanding substituted values."""

    def _replacer(m: re.Match[str]) -> str:
        key = m.group(1)
        return variables.get(key, m.group(0))

    return re.sub(r"\{(\w+)\}", _replacer, fmt)


def _format_body(
    data: dict,
    *,
    body_format_dm: str | None = None,
    body_format_channel: str | None = None,
    markdown: bool = True,
) -> str:
    """Build a notification body from message data using format strings."""
    if body_format_dm is None:
        body_format_dm = DEFAULT_BODY_FORMAT_DM if markdown else DEFAULT_BODY_FORMAT_DM_PLAIN
    if body_format_channel is None:
        body_format_channel = (
            DEFAULT_BODY_FORMAT_CHANNEL if markdown else DEFAULT_BODY_FORMAT_CHANNEL_PLAIN
        )
    variables = _build_template_vars(data, markdown=markdown)
    msg_type = data.get("type", "")
    fmt = body_format_dm if msg_type == "PRIV" else body_format_channel
    try:
        return _apply_format(fmt, variables)
    except Exception:
        logger.warning("Apprise format string error, falling back to default")
        if markdown:
            default = DEFAULT_BODY_FORMAT_DM if msg_type == "PRIV" else DEFAULT_BODY_FORMAT_CHANNEL
        else:
            default = (
                DEFAULT_BODY_FORMAT_DM_PLAIN
                if msg_type == "PRIV"
                else DEFAULT_BODY_FORMAT_CHANNEL_PLAIN
            )
        return _apply_format(default, variables)


def _split_urls(raw: str) -> list[str]:
    """One entry per service; a line may hold several, split the way Apprise does."""
    from apprise.utils.parse import parse_urls

    return [url for line in _parse_urls(raw) for url in (parse_urls(line) or [line])]


def _url_label(position: int, url: str) -> str:
    """Name a URL by position and scheme only: the rest can hold tokens."""
    match = _URL_RE.match(url)
    return f"URL {position} ({match.group(1)})" if match else f"URL {position}"


def _build_notifier(url: str, *, preserve_identity: bool):
    """An Apprise instance holding this one URL, or None when Apprise refuses it."""
    import apprise as apprise_lib

    notifier = apprise_lib.Apprise()
    try:
        if preserve_identity:
            url = _normalize_discord_url(url)
        return notifier if notifier.add(url) else None
    except ValueError:
        return None


def _refused_urls(urls_raw: str, *, preserve_identity: bool) -> list[str]:
    """One error per URL Apprise will not add. Sends nothing."""
    return [
        f"Apprise refused {_url_label(position, url)}"
        for position, url in enumerate(_split_urls(urls_raw), start=1)
        if _build_notifier(url, preserve_identity=preserve_identity) is None
    ]


def _send_sync(
    url: str, body: str, *, preserve_identity: bool, markdown: bool = True
) -> bool | None:
    """Send to one URL. True on delivery, False on failure, None when refused."""
    from apprise import NotifyFormat

    notifier = _build_notifier(url, preserve_identity=preserve_identity)
    if notifier is None:
        return None

    body_fmt = NotifyFormat.MARKDOWN if markdown else NotifyFormat.TEXT
    return bool(notifier.notify(title="", body=body, body_format=body_fmt))


async def _mentions_me(data: dict) -> bool:
    """Whether a message mentions the radio's current name."""
    from app.repository import MessageRepository
    from app.services.radio_runtime import radio_runtime

    mc = radio_runtime.meshcore
    name = mc.self_info.get("name") if mc and mc.self_info else None
    text = data.get("text")
    if not name or not isinstance(text, str):
        return False
    return await MessageRepository.text_mentions(text, name)


class AppriseModule(FanoutModule):
    """Sends push notifications via Apprise for matched messages."""

    def __init__(self, config_id: str, config: dict, *, name: str = "") -> None:
        super().__init__(config_id, config, name=name)

    async def start(self) -> None:
        """Report URLs Apprise refuses without waiting for the first message."""
        refused = await asyncio.to_thread(
            _refused_urls,
            self.config.get("urls", ""),
            preserve_identity=self.config.get("preserve_identity", True),
        )
        for error in refused:
            logger.warning("%s for module %s", error, self.config_id)
        self._set_last_error("; ".join(refused) or None)

    async def on_message(self, data: dict) -> None:
        # Skip outgoing messages by default. Operators can opt in when they
        # want RemoteTerm-originated manual sends mirrored to Apprise.
        if data.get("outgoing") and not self.config.get("include_outgoing", False):
            return

        urls = self.config.get("urls", "")
        if not urls or not urls.strip():
            return

        # Opt-in filter for channel messages, on top of the message scope.
        if (
            data.get("type") == "CHAN"
            and self.config.get("mentions_only", False)
            and not await _mentions_me(data)
        ):
            return

        preserve_identity = self.config.get("preserve_identity", True)
        markdown = self.config.get("markdown_format", True)

        # Read format strings; treat empty/whitespace as unset (use default).
        # Fall back to legacy include_path for pre-migration configs.
        body_format_dm = (self.config.get("body_format_dm") or "").strip() or None
        body_format_channel = (self.config.get("body_format_channel") or "").strip() or None
        if body_format_dm is None or body_format_channel is None:
            include_path = self.config.get("include_path", True)
            if body_format_dm is None:
                if markdown:
                    body_format_dm = (
                        DEFAULT_BODY_FORMAT_DM if include_path else _DEFAULT_BODY_FORMAT_DM_NO_PATH
                    )
                else:
                    body_format_dm = (
                        DEFAULT_BODY_FORMAT_DM_PLAIN
                        if include_path
                        else _DEFAULT_BODY_FORMAT_DM_NO_PATH_PLAIN
                    )
            if body_format_channel is None:
                if markdown:
                    body_format_channel = (
                        DEFAULT_BODY_FORMAT_CHANNEL
                        if include_path
                        else _DEFAULT_BODY_FORMAT_CHANNEL_NO_PATH
                    )
                else:
                    body_format_channel = (
                        DEFAULT_BODY_FORMAT_CHANNEL_PLAIN
                        if include_path
                        else _DEFAULT_BODY_FORMAT_CHANNEL_NO_PATH_PLAIN
                    )

        body = _format_body(
            data,
            body_format_dm=body_format_dm,
            body_format_channel=body_format_channel,
            markdown=markdown,
        )

        errors = await asyncio.gather(
            *(
                self._deliver(
                    _url_label(position, url),
                    url,
                    body,
                    preserve_identity=preserve_identity,
                    markdown=markdown,
                )
                for position, url in enumerate(_split_urls(urls), start=1)
            )
        )
        self._set_last_error("; ".join(error for error in errors if error) or None)

    async def _deliver(
        self, label: str, url: str, body: str, *, preserve_identity: bool, markdown: bool
    ) -> str | None:
        """Send to one URL, retrying only this one. Returns the error, or None."""
        raised = ""
        for attempt in range(_MAX_SEND_ATTEMPTS):
            try:
                sent = await asyncio.to_thread(
                    _send_sync,
                    url,
                    body,
                    preserve_identity=preserve_identity,
                    markdown=markdown,
                )
                if sent:
                    return None
                if sent is None:
                    logger.warning("Apprise refused %s for module %s", label, self.config_id)
                    return f"Apprise refused {label}"
                raised = ""
            except Exception as exc:
                # The exception text can repeat the URL, so only its type is kept.
                raised = f" ({type(exc).__name__})"
            logger.warning(
                "Apprise %s failed for module %s (attempt %d/%d)%s",
                label,
                self.config_id,
                attempt + 1,
                _MAX_SEND_ATTEMPTS,
                raised,
            )
            if attempt < _MAX_SEND_ATTEMPTS - 1:
                await asyncio.sleep(_RETRY_DELAY_S)
        return f"{label} not delivered after {_MAX_SEND_ATTEMPTS} attempts{raised}"

    @property
    def status(self) -> str:
        if not self.config.get("urls", "").strip():
            return "disconnected"
        if self.last_error:
            return "error"
        return "connected"
