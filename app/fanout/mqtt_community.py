"""Fanout module wrapping the community MQTT publisher."""

from __future__ import annotations

import logging
import re
import string
from collections import deque
from types import SimpleNamespace
from typing import Any

from app.fanout.base import FanoutModule
from app.fanout.community_mqtt import (
    CommunityMqttPublisher,
    _format_node_neighbors,
    _format_node_regions,
    _format_node_telemetry,
    _format_raw_packet,
)

logger = logging.getLogger(__name__)

_IATA_RE = re.compile(r"^[A-Z]{3}$")
_DEFAULT_PACKET_TOPIC_TEMPLATE = "meshcore/{IATA}/{PUBLIC_KEY}/packets"
_TOPIC_TEMPLATE_FIELD_CANONICAL = {
    "iata": "IATA",
    "public_key": "PUBLIC_KEY",
}

# Packets kept while the broker cannot be reached (per integration, in memory).
DEFAULT_OFFLINE_QUEUE_MAX = 500
MAX_OFFLINE_QUEUE_MAX = 5000


def _payload_type(data: dict) -> int | None:
    """MeshCore payload type (header bits 2-5) of a raw packet broadcast."""
    raw = data.get("data") or ""
    try:
        header = bytes.fromhex(raw[:2])
    except ValueError:
        return None
    return (header[0] >> 2) & 0x0F if header else None


def _type_allowed(config: dict, data: dict) -> bool:
    """True when the integration publishes this packet's payload type (empty list = all)."""
    allowed = config.get("packet_types") or []
    if not allowed:
        return True
    return _payload_type(data) in allowed


def _normalize_topic_template(topic_template: str) -> str:
    """Normalize packet topic template fields to canonical uppercase placeholders."""
    template = topic_template.strip() or _DEFAULT_PACKET_TOPIC_TEMPLATE
    parts: list[str] = []
    try:
        parsed = string.Formatter().parse(template)
        for literal_text, field_name, format_spec, conversion in parsed:
            parts.append(literal_text)
            if field_name is None:
                continue
            normalized_field = _TOPIC_TEMPLATE_FIELD_CANONICAL.get(field_name.lower())
            if normalized_field is None:
                raise ValueError(f"Unsupported topic template field(s): {field_name}")
            replacement = ["{", normalized_field]
            if conversion:
                replacement.extend(["!", conversion])
            if format_spec:
                replacement.extend([":", format_spec])
            replacement.append("}")
            parts.append("".join(replacement))
    except ValueError:
        raise

    return "".join(parts)


def _config_to_settings(config: dict) -> SimpleNamespace:
    """Map a fanout config blob to a settings namespace for the CommunityMqttPublisher."""
    return SimpleNamespace(
        community_mqtt_enabled=True,
        community_mqtt_broker_host=config.get("broker_host", "mqtt-us-v1.letsmesh.net"),
        community_mqtt_broker_port=config.get("broker_port", 443),
        community_mqtt_transport=config.get("transport", "websockets"),
        community_mqtt_use_tls=config.get("use_tls", True),
        community_mqtt_tls_verify=config.get("tls_verify", True),
        community_mqtt_auth_mode=config.get("auth_mode", "token"),
        community_mqtt_username=config.get("username", ""),
        community_mqtt_password=config.get("password", ""),
        community_mqtt_iata=config.get("iata", ""),
        community_mqtt_email=config.get("email", ""),
        community_mqtt_token_audience=config.get("token_audience", ""),
        community_mqtt_websocket_path=config.get("websocket_path", "/"),
        community_mqtt_publish_status=config.get("publish_status", True),
        community_mqtt_status_interval_ms=config.get("status_interval_ms", 300000),
        community_mqtt_publish_config=bool(config.get("publish_config", False)),
        # DMC ``filter`` / own ``neighbors`` topics: opt-in, host repeater shadow or armed only.
        community_mqtt_publish_filter=bool(config.get("publish_filter", False)),
        community_mqtt_filter_interval_ms=config.get("filter_interval_ms", 60000),
        community_mqtt_publish_own_neighbors=bool(config.get("publish_own_neighbors", False)),
        community_mqtt_listen_broker_errors=bool(config.get("listen_broker_errors", False)),
        # The config topic echoes the per-topic toggles, so hand the blob through.
        community_mqtt_fanout_config=dict(config),
    )


def _render_packet_topic(topic_template: str, *, iata: str, public_key: str) -> str:
    """Render the configured raw-packet publish topic."""
    template = _normalize_topic_template(topic_template)
    return template.format(IATA=iata, PUBLIC_KEY=public_key)


class MqttCommunityModule(FanoutModule):
    """Wraps a CommunityMqttPublisher for community packet sharing."""

    def __init__(self, config_id: str, config: dict, *, name: str = "") -> None:
        super().__init__(config_id, config, name=name)
        self._publisher = CommunityMqttPublisher()
        self._publisher.set_integration_name(name or config_id)
        self._publisher.set_config_id(config_id)
        self._publisher.after_connect = self._flush_offline_queue
        self._offline: deque[tuple[str, dict]] = deque()
        self._offline_dropped = 0

    async def start(self) -> None:
        settings = _config_to_settings(self.config)
        await self._publisher.start(settings)

    async def stop(self) -> None:
        await self._publisher.stop()
        self._offline.clear()

    def _queue_offline(self, topic: str, packet: dict) -> None:
        limit = self.config.get("offline_queue_max", DEFAULT_OFFLINE_QUEUE_MAX)
        if not isinstance(limit, int) or limit < 1:
            limit = DEFAULT_OFFLINE_QUEUE_MAX
        while len(self._offline) >= limit:
            self._offline.popleft()
            self._offline_dropped += 1
        self._offline.append((topic, packet))

    async def _flush_offline_queue(self) -> None:
        """Send the packets heard while disconnected, oldest first."""
        sent = 0
        while self._offline and self._publisher.connected:
            topic, packet = self._offline.popleft()
            await self._publisher.publish(topic, packet)
            if not self._publisher.connected:
                # The publish failed and the connection dropped: keep it for next time.
                self._offline.appendleft((topic, packet))
                break
            sent += 1
        if sent:
            logger.info(
                "Community MQTT %s: sent %d packet(s) heard while disconnected",
                self.name or self.config_id,
                sent,
            )

    async def on_message(self, data: dict) -> None:
        # Community MQTT only publishes raw packets, not decoded messages.
        pass

    async def on_raw(self, data: dict) -> None:
        if self._publisher._settings is None:
            return
        if not self.config.get("publish_packets", True):
            return
        if not _type_allowed(self.config, data):
            return
        prepared = _prepare_community_packet(self.config, data)
        if prepared is None:
            return
        topic, packet = prepared
        if self._publisher.connected:
            if self._offline:
                await self._flush_offline_queue()
            if self._publisher.connected:
                await self._publisher.publish(topic, packet)
                return
        if self.config.get("offline_queue", True) and self._publisher._is_configured():
            self._queue_offline(topic, packet)

    async def on_telemetry(self, data: dict) -> None:
        if not self._publisher.connected or self._publisher._settings is None:
            return
        if not self.config.get("publish_telemetry", False):
            return
        # Readings taken over SNMP on the LAN are a separate opt-in.
        if data.get("source") == "snmp" and not self.config.get("publish_snmp_telemetry", False):
            return
        await _publish_node_report(
            self._publisher,
            self.config,
            data,
            kind="node_telemetry",
            formatter=_format_node_telemetry,
        )

    async def on_neighbor(self, data: dict) -> None:
        if not self._publisher.connected or self._publisher._settings is None:
            return
        if not self.config.get("publish_neighbors", False):
            return
        await _publish_node_report(
            self._publisher,
            self.config,
            data,
            kind="node_neighbors",
            formatter=_format_node_neighbors,
        )

    async def on_region(self, data: dict) -> None:
        if not self._publisher.connected or self._publisher._settings is None:
            return
        if not self.config.get("publish_regions", False):
            return
        await _publish_node_report(
            self._publisher, self.config, data, kind="node_regions", formatter=_format_node_regions
        )

    @property
    def status(self) -> str:
        if self.last_error:
            return "error"
        if self._publisher._is_configured():
            return "connected" if self._publisher.connected else "disconnected"
        return "disconnected"

    @property
    def last_error(self) -> str | None:
        if self._publisher.last_error:
            return self._publisher.last_error
        if self._publisher.broker_error:
            return self._publisher.broker_error
        return self._key_unavailable_reason()

    @property
    def mqtt_counters(self) -> dict[str, int]:
        return {
            "messages_published": self._publisher.messages_published,
            "publish_failures": self._publisher.publish_failures,
            "reconnects": self._publisher.reconnects,
            "queued": len(self._offline),
            "queue_dropped": self._offline_dropped,
        }

    def _key_unavailable_reason(self) -> str | None:
        """Explain a silent "disconnected" caused by a missing radio key.

        Community MQTT can only authenticate (and derive its topic/identity)
        with the radio's own key, which is exported from the radio on connect.
        When the radio is fully connected and set up but the keystore is still
        empty, the key export was refused or never answered -- typically
        firmware without ENABLE_PRIVATE_KEY_EXPORT, or a proxy transport
        (e.g. Meshmonitor) that does not forward the key-export command.

        Surfacing this as the module's ``last_error`` promotes the fanout status
        to "error" and lights up the existing per-card error detail, instead of
        leaving the operator staring at a bare "Disconnected". See issue #321.

        Gated on ``is_setup_complete`` so we do not falsely accuse the radio
        during the normal connect/key-export window.
        """
        from app.keystore import get_public_key
        from app.services.radio_runtime import radio_runtime as radio_manager

        if get_public_key() is not None:
            return None
        if not (radio_manager.is_connected and radio_manager.is_setup_complete):
            return None
        return (
            "Community MQTT needs the radio's private key to authenticate, but it "
            "isn't available. Your radio firmware may not support key export "
            "(ENABLE_PRIVATE_KEY_EXPORT=1), or you're connecting through a proxy "
            "that doesn't forward the key-export command."
        )


async def _publish_node_report(
    publisher: CommunityMqttPublisher,
    config: dict,
    data: dict[str, Any],
    *,
    kind: str,
    formatter: Any,
) -> None:
    """Publish a forwarded remote-node report to ``meshcore/{IATA}/{SELF}/{kind}``.

    ``origin_id`` stays the local publisher (self) so the broker's
    publisher==origin rule holds; the heard node is carried in the payload's
    ``subject_id`` (see the ``_format_node_*`` builders). ``kind`` is a new
    observer-feed kind the analyzer drops until it adds a path, so this is safe
    to enable immediately.
    """
    try:
        from app.keystore import get_public_key
        from app.services.radio_runtime import radio_runtime as radio_manager

        public_key = get_public_key()
        if public_key is None:
            return

        pubkey_hex = public_key.hex().upper()

        device_name = ""
        if radio_manager.meshcore and radio_manager.meshcore.self_info:
            device_name = radio_manager.meshcore.self_info.get("name", "")

        payload = formatter(data, device_name, pubkey_hex)
        if payload is None:
            return

        iata = config.get("iata", "").upper().strip()
        if not _IATA_RE.fullmatch(iata):
            logger.debug(
                "Community MQTT: skipping %s publish - no valid IATA code configured", kind
            )
            return

        topic = f"meshcore/{iata}/{pubkey_hex}/{kind}"
        await publisher.publish(topic, payload)

    except Exception as e:
        logger.warning("Community MQTT %s broadcast error: %s", kind, e, exc_info=True)


def _takes_freq_error(config: dict) -> bool:
    """Whether packets for this broker say how far the transmitter was beside the frequency.

    The brokers that DMC observer firmware sends it to by itself (``mqttN.freqerror auto``).
    Others may not expect the field.
    """
    host = str(config.get("broker_host") or "").strip().lower()
    return host.endswith(".dutchmeshcore.nl") or host == "mqtt.meshcore-analyzer.eu"


def _prepare_community_packet(config: dict, data: dict[str, Any]) -> tuple[str, dict] | None:
    """Topic and payload for a raw packet, or None when it cannot be published.

    Built when the packet is heard, so a packet that waits in the offline queue
    keeps its receive time and the radio name it was heard with.
    """
    try:
        from app.keystore import get_public_key
        from app.services.radio_runtime import radio_runtime as radio_manager

        public_key = get_public_key()
        if public_key is None:
            return None

        pubkey_hex = public_key.hex().upper()

        device_name = ""
        if radio_manager.meshcore and radio_manager.meshcore.self_info:
            device_name = radio_manager.meshcore.self_info.get("name", "")

        packet = _format_raw_packet(data, device_name, pubkey_hex)
        if packet is None:
            return None
        freq_error = data.get("freq_error")
        if freq_error is not None and _takes_freq_error(config):
            packet["freq_error"] = str(freq_error)
        iata = config.get("iata", "").upper().strip()
        if not _IATA_RE.fullmatch(iata):
            logger.debug("Community MQTT: skipping publish - no valid IATA code configured")
            return None
        topic = _render_packet_topic(
            str(config.get("topic_template", _DEFAULT_PACKET_TOPIC_TEMPLATE)),
            iata=iata,
            public_key=pubkey_hex,
        )
        return topic, packet

    except Exception as e:
        logger.warning("Community MQTT broadcast error: %s", e, exc_info=True)
        return None


async def _publish_community_packet(
    publisher: CommunityMqttPublisher,
    config: dict,
    data: dict[str, Any],
) -> None:
    """Format and publish a raw packet to the community broker."""
    prepared = _prepare_community_packet(config, data)
    if prepared is None:
        return
    topic, packet = prepared
    await publisher.publish(topic, packet)
