"""REST API for fanout config CRUD."""

import logging
import re
import string

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.fanout.manager import fanout_manager
from app.fanout.mqtt_community import DEFAULT_OFFLINE_QUEUE_MAX, MAX_OFFLINE_QUEUE_MAX
from app.repository.fanout import FanoutConfigRepository

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/fanout", tags=["fanout"])

_VALID_TYPES = {
    "mqtt_private",
    "mqtt_community",
    "mqtt_ha",
    "webhook",
    "apprise",
    "sqs",
    "map_upload",
    "observer_poll",
}

_IATA_RE = re.compile(r"^[A-Z]{3}$")
_DEFAULT_COMMUNITY_MQTT_TOPIC_TEMPLATE = "meshcore/{IATA}/{PUBLIC_KEY}/packets"
_DEFAULT_COMMUNITY_MQTT_BROKER_HOST = "mqtt-us-v1.letsmesh.net"
_DEFAULT_COMMUNITY_MQTT_BROKER_PORT = 443
_DEFAULT_COMMUNITY_MQTT_TRANSPORT = "websockets"
_DEFAULT_COMMUNITY_MQTT_AUTH_MODE = "token"
_COMMUNITY_MQTT_TEMPLATE_FIELD_CANONICAL = {
    "iata": "IATA",
    "public_key": "PUBLIC_KEY",
}
_ALLOWED_COMMUNITY_MQTT_TRANSPORTS = {"tcp", "websockets"}
_ALLOWED_COMMUNITY_MQTT_AUTH_MODES = {"token", "password", "none"}


def _normalize_community_topic_template(topic_template: str) -> str:
    """Normalize Community MQTT topic template placeholders to canonical uppercase form."""
    template = topic_template.strip() or _DEFAULT_COMMUNITY_MQTT_TOPIC_TEMPLATE
    parts: list[str] = []
    try:
        parsed = string.Formatter().parse(template)
        for literal_text, field_name, format_spec, conversion in parsed:
            parts.append(literal_text)
            if field_name is None:
                continue
            normalized_field = _COMMUNITY_MQTT_TEMPLATE_FIELD_CANONICAL.get(field_name.lower())
            if normalized_field is None:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"topic_template may only use {{IATA}} and {{PUBLIC_KEY}}; got {field_name}"
                    ),
                )
            replacement = ["{", normalized_field]
            if conversion:
                replacement.extend(["!", conversion])
            if format_spec:
                replacement.extend([":", format_spec])
            replacement.append("}")
            parts.append("".join(replacement))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid topic_template: {exc}") from None

    return "".join(parts)


class FanoutConfigCreate(BaseModel):
    type: str = Field(description="Integration type: 'mqtt_private' or 'mqtt_community'")
    name: str = Field(min_length=1, description="User-assigned label")
    config: dict = Field(default_factory=dict, description="Type-specific config blob")
    scope: dict = Field(default_factory=dict, description="Scope controls")
    enabled: bool = Field(default=True, description="Whether enabled on creation")


class FanoutConfigUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, description="Updated label")
    config: dict | None = Field(default=None, description="Updated config blob")
    scope: dict | None = Field(default=None, description="Updated scope controls")
    enabled: bool | None = Field(default=None, description="Enable/disable toggle")


def _validate_and_normalize_config(config_type: str, config: dict) -> dict:
    """Validate a config blob and return the canonical persisted form."""
    normalized = dict(config)

    if config_type == "mqtt_private":
        _validate_mqtt_private_config(normalized)
    elif config_type == "mqtt_community":
        _validate_mqtt_community_config(normalized)
    elif config_type == "webhook":
        _validate_webhook_config(normalized)
    elif config_type == "apprise":
        _validate_apprise_config(normalized)
    elif config_type == "sqs":
        _validate_sqs_config(normalized)
    elif config_type == "map_upload":
        _validate_map_upload_config(normalized)
    elif config_type == "mqtt_ha":
        _validate_mqtt_ha_config(normalized)
    elif config_type == "observer_poll":
        _validate_observer_poll_config(normalized)

    return normalized


def _validate_mqtt_private_config(config: dict) -> None:
    """Validate mqtt_private config blob."""
    if not config.get("broker_host"):
        raise HTTPException(status_code=400, detail="broker_host is required for mqtt_private")
    port = config.get("broker_port", 1883)
    if not isinstance(port, int) or port < 1 or port > 65535:
        raise HTTPException(status_code=400, detail="broker_port must be between 1 and 65535")


def _validate_mqtt_community_config(config: dict) -> None:
    """Validate mqtt_community config blob. Normalizes IATA to uppercase."""
    broker_host = str(config.get("broker_host", _DEFAULT_COMMUNITY_MQTT_BROKER_HOST)).strip()
    if not broker_host:
        broker_host = _DEFAULT_COMMUNITY_MQTT_BROKER_HOST
    config["broker_host"] = broker_host

    port = config.get("broker_port", _DEFAULT_COMMUNITY_MQTT_BROKER_PORT)
    if not isinstance(port, int) or port < 1 or port > 65535:
        raise HTTPException(status_code=400, detail="broker_port must be between 1 and 65535")
    config["broker_port"] = port

    transport = str(config.get("transport", _DEFAULT_COMMUNITY_MQTT_TRANSPORT)).strip().lower()
    if transport not in _ALLOWED_COMMUNITY_MQTT_TRANSPORTS:
        raise HTTPException(
            status_code=400,
            detail="transport must be 'websockets' or 'tcp'",
        )
    config["transport"] = transport
    config["use_tls"] = bool(config.get("use_tls", True))
    config["tls_verify"] = bool(config.get("tls_verify", True))

    auth_mode = str(config.get("auth_mode", _DEFAULT_COMMUNITY_MQTT_AUTH_MODE)).strip().lower()
    if auth_mode not in _ALLOWED_COMMUNITY_MQTT_AUTH_MODES:
        raise HTTPException(
            status_code=400,
            detail="auth_mode must be 'token', 'password', or 'none'",
        )
    config["auth_mode"] = auth_mode
    username = str(config.get("username", "")).strip()
    password = str(config.get("password", "")).strip()
    if auth_mode == "password" and (not username or not password):
        raise HTTPException(
            status_code=400,
            detail="username and password are required when auth_mode is 'password'",
        )
    config["username"] = username
    config["password"] = password

    token_audience = str(config.get("token_audience", "")).strip()
    config["token_audience"] = token_audience

    iata = config.get("iata", "").upper().strip()
    if not iata or not _IATA_RE.fullmatch(iata):
        raise HTTPException(
            status_code=400,
            detail="IATA code is required and must be exactly 3 uppercase alphabetic characters",
        )
    config["iata"] = iata

    topic_template = str(
        config.get("topic_template", _DEFAULT_COMMUNITY_MQTT_TOPIC_TEMPLATE)
    ).strip()
    if not topic_template:
        topic_template = _DEFAULT_COMMUNITY_MQTT_TOPIC_TEMPLATE

    config["topic_template"] = _normalize_community_topic_template(topic_template)

    config["publish_status"] = bool(config.get("publish_status", True))
    config["publish_packets"] = bool(config.get("publish_packets", True))

    # Forwarding remote-node telemetry/neighbors/regions is opt-in (plan [24]):
    # each publishes a new observer-feed kind the analyzer drops until it adds a
    # path, so defaulting off keeps existing configs behaviour-identical.
    config["publish_telemetry"] = bool(config.get("publish_telemetry", False))
    # Telemetry read over SNMP on the LAN (contact_snmp.use_as_telemetry) goes out
    # only on top of publish_telemetry, and only when asked for.
    config["publish_snmp_telemetry"] = bool(config.get("publish_snmp_telemetry", False))
    config["publish_neighbors"] = bool(config.get("publish_neighbors", False))
    config["publish_regions"] = bool(config.get("publish_regions", False))
    # DMC ``config`` topic (node config snapshot): opt-in like the firmware's ``set mqtt.config 1``.
    config["publish_config"] = bool(config.get("publish_config", False))
    # DMC observer ``filter`` topic and this node's own ``neighbors`` topic, fed by the
    # host repeater: opt-in, and only published while the host repeater is active.
    config["publish_filter"] = bool(config.get("publish_filter", False))
    config["publish_own_neighbors"] = bool(config.get("publish_own_neighbors", False))
    filter_interval = config.get("filter_interval_ms", 60000)
    if (
        not isinstance(filter_interval, int)
        or isinstance(filter_interval, bool)
        or filter_interval < 60000
        or filter_interval > 600000
    ):
        filter_interval = 60000
    config["filter_interval_ms"] = filter_interval

    interval = config.get("status_interval_ms", 300000)
    if (
        not isinstance(interval, int)
        or isinstance(interval, bool)
        or interval < 1000
        or interval > 3600000
    ):
        interval = 300000
    config["status_interval_ms"] = interval

    # Payload types to publish (MeshCore header type 0-15); empty = every type.
    packet_types = config.get("packet_types", [])
    if not isinstance(packet_types, list) or any(
        not isinstance(t, int) or isinstance(t, bool) or t < 0 or t > 15 for t in packet_types
    ):
        raise HTTPException(
            status_code=400, detail="packet_types must be a list of payload types 0-15"
        )
    config["packet_types"] = sorted(set(packet_types))

    # Packets heard while the broker is unreachable wait in memory and go out on
    # reconnect, oldest first; past the limit the oldest are dropped.
    config["offline_queue"] = bool(config.get("offline_queue", True))
    queue_max = config.get("offline_queue_max", DEFAULT_OFFLINE_QUEUE_MAX)
    if (
        not isinstance(queue_max, int)
        or isinstance(queue_max, bool)
        or queue_max < 1
        or queue_max > MAX_OFFLINE_QUEUE_MAX
    ):
        queue_max = DEFAULT_OFFLINE_QUEUE_MAX
    config["offline_queue_max"] = queue_max

    # Read the broker's own error topic for this node (only brokers that publish
    # one; another broker may refuse the subscription), so refusals show up.
    config["listen_broker_errors"] = bool(config.get("listen_broker_errors", False))


def _validate_apprise_config(config: dict) -> None:
    """Validate apprise config blob."""
    urls = config.get("urls", "")
    if not urls or not urls.strip():
        raise HTTPException(status_code=400, detail="At least one Apprise URL is required")

    from app.fanout.apprise_mod import FORMAT_VARIABLES, _apply_format

    dummy_vars: dict[str, str] = dict.fromkeys(FORMAT_VARIABLES, "test")
    for field in ("body_format_dm", "body_format_channel"):
        value = config.get(field)
        if value is not None and not isinstance(value, str):
            raise HTTPException(status_code=400, detail=f"{field} must be a string")
        if isinstance(value, str) and value.strip():
            try:
                _apply_format(value, dummy_vars)
            except Exception:
                raise HTTPException(
                    status_code=400, detail=f"Invalid format string in {field}"
                ) from None

    config["markdown_format"] = bool(config.get("markdown_format", True))
    config["include_outgoing"] = bool(config.get("include_outgoing", False))
    config["mentions_only"] = bool(config.get("mentions_only", False))


def _validate_webhook_config(config: dict) -> None:
    """Validate webhook config blob."""
    url = config.get("url", "")
    if not url:
        raise HTTPException(status_code=400, detail="url is required for webhook")
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="url must start with http:// or https://")
    method = config.get("method", "POST").upper()
    if method not in ("POST", "PUT", "PATCH"):
        raise HTTPException(status_code=400, detail="method must be POST, PUT, or PATCH")
    headers = config.get("headers", {})
    if not isinstance(headers, dict):
        raise HTTPException(status_code=400, detail="headers must be a JSON object")


def _validate_sqs_config(config: dict) -> None:
    """Validate sqs config blob."""
    queue_url = str(config.get("queue_url", "")).strip()
    if not queue_url:
        raise HTTPException(status_code=400, detail="queue_url is required for sqs")
    if not queue_url.startswith(("https://", "http://")):
        raise HTTPException(status_code=400, detail="queue_url must start with http:// or https://")

    endpoint_url = str(config.get("endpoint_url", "")).strip()
    if endpoint_url and not endpoint_url.startswith(("https://", "http://")):
        raise HTTPException(
            status_code=400,
            detail="endpoint_url must start with http:// or https://",
        )

    access_key_id = str(config.get("access_key_id", "")).strip()
    secret_access_key = str(config.get("secret_access_key", "")).strip()
    session_token = str(config.get("session_token", "")).strip()
    has_static_keypair = bool(access_key_id) and bool(secret_access_key)
    has_partial_keypair = bool(access_key_id) != bool(secret_access_key)

    if has_partial_keypair:
        raise HTTPException(
            status_code=400,
            detail="access_key_id and secret_access_key must be set together for sqs",
        )
    if session_token and not has_static_keypair:
        raise HTTPException(
            status_code=400,
            detail="session_token requires access_key_id and secret_access_key for sqs",
        )


def _validate_map_upload_config(config: dict) -> None:
    """Validate and normalize map_upload config blob."""
    api_url = str(config.get("api_url", "")).strip()
    if api_url and not api_url.startswith(("http://", "https://")):
        raise HTTPException(
            status_code=400,
            detail="api_url must start with http:// or https://",
        )
    # Persist the cleaned value (empty string means use the module default)
    config["api_url"] = api_url
    config["dry_run"] = bool(config.get("dry_run", True))
    config["geofence_enabled"] = bool(config.get("geofence_enabled", False))
    try:
        radius = float(config.get("geofence_radius_km", 0) or 0)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="geofence_radius_km must be a number") from None
    if radius < 0:
        raise HTTPException(status_code=400, detail="geofence_radius_km must be >= 0")
    config["geofence_radius_km"] = radius


def _validate_mqtt_ha_config(config: dict) -> None:
    """Validate mqtt_ha config blob."""
    if not config.get("broker_host"):
        raise HTTPException(status_code=400, detail="broker_host is required for mqtt_ha")
    port = config.get("broker_port", 1883)
    if not isinstance(port, int) or port < 1 or port > 65535:
        raise HTTPException(status_code=400, detail="broker_port must be between 1 and 65535")
    for field in ("tracked_contacts", "tracked_repeaters"):
        value = config.get(field)
        if value is not None and not isinstance(value, list):
            raise HTTPException(status_code=400, detail=f"{field} must be a list of public keys")


_OBSERVER_KEY_RE = re.compile(r"^[0-9a-f]{64}$")
_TOPIC_PREFIX_RE = re.compile(r"^[^#+]+$")


def _validate_observer_poll_config(config: dict) -> None:
    """Validate and normalize the observer poll subscriber config blob."""
    broker_host = str(config.get("broker_host", "")).strip()
    if not broker_host:
        raise HTTPException(status_code=400, detail="broker_host is required for observer_poll")
    config["broker_host"] = broker_host
    port = config.get("broker_port", 1883)
    if not isinstance(port, int) or isinstance(port, bool) or port < 1 or port > 65535:
        raise HTTPException(status_code=400, detail="broker_port must be between 1 and 65535")
    config["broker_port"] = port
    config["username"] = str(config.get("username") or "")
    config["password"] = str(config.get("password") or "")
    config["use_tls"] = bool(config.get("use_tls", False))
    config["tls_insecure"] = bool(config.get("tls_insecure", False))
    transport = str(config.get("transport") or "tcp").strip().lower()
    if transport not in _ALLOWED_COMMUNITY_MQTT_TRANSPORTS:
        raise HTTPException(status_code=400, detail="transport must be 'tcp' or 'websockets'")
    config["transport"] = transport
    config["websocket_path"] = str(config.get("websocket_path") or "").strip()
    prefix = str(config.get("topic_prefix") or "meshcore").strip().strip("/") or "meshcore"
    if not _TOPIC_PREFIX_RE.match(prefix):
        raise HTTPException(status_code=400, detail="topic_prefix may not contain + or #")
    config["topic_prefix"] = prefix
    iata = str(config.get("iata") or "").strip().upper()
    if iata and not _IATA_RE.match(iata):
        raise HTTPException(
            status_code=400, detail="iata must be 3 letters, or blank for every region"
        )
    config["iata"] = iata
    observers = config.get("observers") or []
    if not isinstance(observers, list):
        raise HTTPException(status_code=400, detail="observers must be a list of node keys")
    keys: list[str] = []
    for value in observers:
        key = str(value).strip().lower()
        if not key:
            continue
        if not _OBSERVER_KEY_RE.match(key):
            raise HTTPException(
                status_code=400, detail="each observer must be a 64 hex digit public key"
            )
        if key not in keys:
            keys.append(key)
    config["observers"] = keys


def _data_placeholders_scope(scope: dict) -> str:
    """Validate the opt-in for GRP_DATA placeholder rows; missing means 'none'."""
    value = scope.get("data_placeholders", "none")
    if value not in ("all", "none"):
        raise HTTPException(
            status_code=400,
            detail="scope.data_placeholders must be 'all' or 'none'",
        )
    return value


def _enforce_scope(config_type: str, scope: dict) -> dict:
    """Enforce type-specific scope constraints. Returns normalized scope.

    Community MQTT and the map upload have a fixed scope and never
    receive GRP_DATA placeholder rows; the other types opt in per config via
    ``scope.data_placeholders`` (default ``"none"``).
    """
    if config_type == "mqtt_community":
        return {"messages": "none", "raw_packets": "all"}
    if config_type == "map_upload":
        return {"messages": "none", "raw_packets": "all"}
    if config_type == "observer_poll":
        # Receive only: it is handed no messages or packets.
        return {"messages": "none", "raw_packets": "none"}
    if config_type in ("webhook", "apprise", "mqtt_ha"):
        messages = scope.get("messages", "all")
        if messages not in ("all", "none") and not isinstance(messages, dict):
            raise HTTPException(
                status_code=400,
                detail="scope.messages must be 'all', 'none', or a filter object",
            )
        return {
            "messages": messages,
            "raw_packets": "none",
            "data_placeholders": _data_placeholders_scope(scope),
        }
    # For mqtt_private and sqs, validate scope values
    messages = scope.get("messages", "all")
    if messages not in ("all", "none") and not isinstance(messages, dict):
        raise HTTPException(
            status_code=400,
            detail="scope.messages must be 'all', 'none', or a filter object",
        )
    raw_packets = scope.get("raw_packets", "all")
    if raw_packets not in ("all", "none"):
        raise HTTPException(
            status_code=400,
            detail="scope.raw_packets must be 'all' or 'none'",
        )
    return {
        "messages": messages,
        "raw_packets": raw_packets,
        "data_placeholders": _data_placeholders_scope(scope),
    }


@router.get("")
async def list_fanout_configs() -> list[dict]:
    """List all fanout configs."""
    return await FanoutConfigRepository.get_all()


@router.get("/observer-poll/observers")
async def list_observer_poll_observers() -> list[dict]:
    """Observers whose signed poll readings or polling-key binding were accepted."""
    from app.repository.observer_poll import ObserverPollRepository

    return await ObserverPollRepository.list_observers()


@router.post("")
async def create_fanout_config(body: FanoutConfigCreate) -> dict:
    """Create a new fanout config."""
    if body.type not in _VALID_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid type '{body.type}'. Must be one of: {', '.join(sorted(_VALID_TYPES))}",
        )

    normalized_config = _validate_and_normalize_config(body.type, body.config)
    scope = _enforce_scope(body.type, body.scope)

    cfg = await FanoutConfigRepository.create(
        config_type=body.type,
        name=body.name,
        config=normalized_config,
        scope=scope,
        enabled=body.enabled,
    )

    # Start the module if enabled
    if cfg["enabled"]:
        await fanout_manager.reload_config(cfg["id"])

    logger.info("Created fanout config %s (type=%s, name=%s)", cfg["id"], body.type, body.name)
    return cfg


@router.patch("/{config_id}")
async def update_fanout_config(config_id: str, body: FanoutConfigUpdate) -> dict:
    """Update a fanout config. Triggers module reload."""
    existing = await FanoutConfigRepository.get(config_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Fanout config not found")

    kwargs = {}
    if body.name is not None:
        kwargs["name"] = body.name
    if body.enabled is not None:
        kwargs["enabled"] = body.enabled
    if body.scope is not None:
        kwargs["scope"] = _enforce_scope(existing["type"], body.scope)

    config_to_validate = body.config if body.config is not None else existing["config"]
    kwargs["config"] = _validate_and_normalize_config(existing["type"], config_to_validate)

    updated = await FanoutConfigRepository.update(config_id, **kwargs)
    if updated is None:
        raise HTTPException(status_code=404, detail="Fanout config not found")

    # Reload the module to pick up changes
    await fanout_manager.reload_config(config_id)

    logger.info("Updated fanout config %s", config_id)
    return updated


@router.delete("/{config_id}")
async def delete_fanout_config(config_id: str) -> dict:
    """Delete a fanout config."""
    existing = await FanoutConfigRepository.get(config_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Fanout config not found")

    # Stop the module first
    await fanout_manager.remove_config(config_id)
    await FanoutConfigRepository.delete(config_id)

    logger.info("Deleted fanout config %s", config_id)
    return {"deleted": True}
