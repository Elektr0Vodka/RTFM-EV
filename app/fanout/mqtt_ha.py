"""Home Assistant MQTT Discovery fanout module.

Publishes HA-compatible discovery configs and state updates so that mesh
network devices appear natively in Home Assistant via its built-in MQTT
integration. No custom HA component is needed.

Entity types created:
- Local radio: binary_sensor (connectivity) + sensors (noise floor, battery,
  uptime, RSSI, SNR, airtime, packet counts)
- Per tracked repeater: sensor entities for telemetry fields, plus SNMP
  sensors when the repeater has SNMP polling set up
- Per tracked contact: device_tracker for GPS position
- Messages: event entity for scope-matched messages
"""

from __future__ import annotations

import logging
import ssl
from types import SimpleNamespace
from typing import Any

from app.fanout.base import FanoutModule, get_fanout_message_text
from app.fanout.mqtt_base import BaseMqttPublisher
from app.outbound_guard import OutboundPath, check_outbound
from app.snmp import mib

logger = logging.getLogger(__name__)

# ── Repeater telemetry sensor definitions ─────────────────────────────────

_REPEATER_SENSORS: list[dict[str, Any]] = [
    {
        "field": "battery_volts",
        "name": "Battery Voltage",
        "object_id": "battery_voltage",
        "device_class": "voltage",
        "state_class": "measurement",
        "unit": "V",
        "precision": 2,
    },
    {
        "field": "noise_floor_dbm",
        "name": "Noise Floor",
        "object_id": "noise_floor",
        "device_class": "signal_strength",
        "state_class": "measurement",
        "unit": "dBm",
        "precision": 0,
    },
    {
        "field": "last_rssi_dbm",
        "name": "Last RSSI",
        "object_id": "last_rssi",
        "device_class": "signal_strength",
        "state_class": "measurement",
        "unit": "dBm",
        "precision": 0,
    },
    {
        "field": "last_snr_db",
        "name": "Last SNR",
        "object_id": "last_snr",
        "device_class": None,
        "state_class": "measurement",
        "unit": "dB",
        "precision": 1,
    },
    {
        "field": "packets_received",
        "name": "Packets Received",
        "object_id": "packets_received",
        "device_class": None,
        "state_class": "total_increasing",
        "unit": None,
        "precision": 0,
    },
    {
        "field": "packets_sent",
        "name": "Packets Sent",
        "object_id": "packets_sent",
        "device_class": None,
        "state_class": "total_increasing",
        "unit": None,
        "precision": 0,
    },
    {
        "field": "recv_errors",
        "name": "RX Errors",
        "object_id": "recv_errors",
        "device_class": None,
        "state_class": "total_increasing",
        "unit": None,
        "precision": 0,
    },
    {
        "field": "uptime_seconds",
        "name": "Uptime",
        "object_id": "uptime",
        "device_class": "duration",
        "state_class": None,
        "unit": "s",
        "precision": 0,
    },
]

# ── LPP sensor metadata ─────────────────────────────────────────────────

_LPP_HA_META: dict[str, dict[str, Any]] = {
    "temperature": {"device_class": "temperature", "unit": "°C", "precision": 1},
    "humidity": {"device_class": "humidity", "unit": "%", "precision": 1},
    "barometer": {"device_class": "atmospheric_pressure", "unit": "hPa", "precision": 1},
    "voltage": {"device_class": "voltage", "unit": "V", "precision": 2},
    "current": {"device_class": "current", "unit": "A", "precision": 3},
    "luminosity": {"device_class": "illuminance", "unit": "lux", "precision": 0},
    "power": {"device_class": "power", "unit": "W", "precision": 1},
    "energy": {"device_class": "energy", "unit": "kWh", "precision": 2},
    "distance": {"device_class": "distance", "unit": "m", "precision": 3},
    "concentration": {"device_class": None, "unit": "ppm", "precision": 0},
    "direction": {"device_class": None, "unit": "°", "precision": 0},
    "altitude": {"device_class": None, "unit": "m", "precision": 1},
}


# ── SNMP sensor definitions (observer firmware, polled over the LAN) ───────
#
# One HA sensor per entry of the MeshCore OID table (app/snmp/mib.py), on a
# state topic of its own so the telemetry sensors are not touched. The OIDs
# added after the first release only get a sensor once the node serves them.

_SNMP_NAMES: dict[str, str] = {
    "uptime_secs": "SNMP Uptime",
    "firmware_version": "SNMP Firmware Version",
    "node_name": "SNMP Node Name",
    "packets_recv": "SNMP Packets Received",
    "packets_sent": "SNMP Packets Sent",
    "recv_errors": "SNMP Receive Errors",
    "noise_floor": "SNMP Noise Floor",
    "last_rssi": "SNMP Last RSSI",
    "last_snr": "SNMP Last SNR",
    "sent_flood": "SNMP Flood Packets Sent",
    "sent_direct": "SNMP Direct Packets Sent",
    "recv_flood": "SNMP Flood Packets Received",
    "recv_direct": "SNMP Direct Packets Received",
    "total_air_time_secs": "SNMP Total Air Time",
    "mqtt_connected_slots": "SNMP MQTT Connected Slots",
    "mqtt_queue_depth": "SNMP MQTT Queue Depth",
    "mqtt_skipped_publishes": "SNMP MQTT Skipped Publishes",
    "free_heap": "SNMP Free Heap",
    "max_alloc": "SNMP Largest Free Block",
    "internal_free": "SNMP Free Internal RAM",
    "psram_free": "SNMP Free PSRAM",
    "wifi_rssi": "SNMP WiFi RSSI",
    "battery_mv": "SNMP Battery",
    "mcu_temp_c": "SNMP MCU Temperature",
    "reset_reason_code": "SNMP Reset Reason Code",
    "reset_reason": "SNMP Reset Reason",
    "tx_queue_len": "SNMP TX Queue",
    "flood_dups": "SNMP Duplicate Flood Packets",
    "direct_dups": "SNMP Duplicate Direct Packets",
    "rx_air_time_secs": "SNMP RX Air Time",
    "tx_duty_percent": "SNMP TX Duty Cycle",
    "error_flags": "SNMP Error Flags",
    "ntp_synced": "SNMP NTP Synced",
    "min_free_heap": "SNMP Lowest Free Heap",
    "dc_gate_enabled": "SNMP Duty Gate Enabled",
    "dc_gate_level": "SNMP Duty Gate Layers Gated",
    "dc_gate_max_level": "SNMP Duty Gate Max Layer",
    "dc_gate_threshold": "SNMP Duty Gate Threshold",
    "dc_gate_hysteresis": "SNMP Duty Gate Hysteresis",
    "filter_enabled": "SNMP Filter Enabled",
    "filter_dry_run": "SNMP Filter Dry Run",
    "filter_hop_limit_drops": "SNMP Filter Hop-Limit Drops",
    "filter_rate_limit_drops": "SNMP Filter Rate-Limit Drops",
    "filter_channel_drops": "SNMP Filter Blocked-Channel Drops",
    "filter_path_hash_drops": "SNMP Filter Path-Hash Size Drops",
    "filter_malformed_drops": "SNMP Filter Malformed Drops",
    "filter_advert_drops": "SNMP Filter Advert Window Drops",
    "filter_path_prefix_drops": "SNMP Filter Path-Prefix Drops",
    "filter_sender_drops": "SNMP Filter Sender Rule Drops",
    "filter_text_drops": "SNMP Filter Text Rule Drops",
    "filter_age_drops": "SNMP Filter Message Age Drops",
    "filter_air_saved_ms": "SNMP Filter Air Time Saved",
    "neighbour_count": "SNMP Neighbours",
    "companion_tcp_clients": "SNMP TCP Clients",
    "companion_ws_clients": "SNMP WebSocket Clients",
    "companion_contacts": "SNMP Contacts",
    "companion_channels": "SNMP Channels",
    "cfilter_enabled": "SNMP Receive Filter Enabled",
    "cfilter_malformed_drops": "SNMP Receive Filter Malformed Drops",
    "cfilter_age_drops": "SNMP Receive Filter Age Drops",
    "cfilter_path_drops": "SNMP Receive Filter Path Drops",
    "cfilter_sender_hidden": "SNMP Receive Filter Sender Hidden",
    "cfilter_text_hidden": "SNMP Receive Filter Text Hidden",
}

# The firmware resets these on reboot; total_increasing lets HA cope with that.
_SNMP_COUNTERS = frozenset(
    {
        "packets_recv",
        "packets_sent",
        "recv_errors",
        "sent_flood",
        "sent_direct",
        "recv_flood",
        "recv_direct",
        "total_air_time_secs",
        "mqtt_skipped_publishes",
        *(entry.key for entry in mib.ENTRIES if entry.kind == "counter"),
    }
)

# Codes, flags and on/off values: shown as they are, not kept as statistics.
_SNMP_STATES = frozenset(
    {
        "reset_reason_code",
        "error_flags",
        "ntp_synced",
        "dc_gate_enabled",
        "filter_enabled",
        "filter_dry_run",
        "cfilter_enabled",
    }
)

_SNMP_DEVICE_CLASSES: dict[str, str] = {
    "dBm": "signal_strength",
    "B": "data_size",
    "s": "duration",
    "ms": "duration",
    "mV": "voltage",
    "°C": "temperature",
}


def _snmp_sensor(entry: mib.MibEntry) -> dict[str, Any]:
    device_class: str | None = None
    state_class: str | None = "measurement"
    if entry.kind == "str" or entry.key in _SNMP_STATES:
        state_class = None
    elif entry.key in _SNMP_COUNTERS:
        state_class = "total_increasing"
    if entry.unit is not None:
        device_class = _SNMP_DEVICE_CLASSES.get(entry.unit)
    if entry.key == "uptime_secs":
        # Same as the telemetry uptime sensor: a duration, not a statistic.
        state_class = None
    return {
        "field": entry.key,
        "name": _SNMP_NAMES[entry.key],
        "object_id": f"snmp_{entry.key}",
        "device_class": device_class,
        "state_class": state_class,
        "unit": entry.unit,
        "always": entry in mib.FIRST_RELEASE_ENTRIES,
        "sentinel": entry.sentinel,
    }


# SNMP values that RTFM-EV shows but does not send to the broker.
_SNMP_NOT_PUBLISHED = frozenset(
    {
        "filter_forged_listed",
        "filter_forged_run",
        "filter_forged_drops",
        "filter_air_gate_enabled",
        "filter_air_gate_limit_percent",
        "filter_air_gate_drops",
        "filter_air_gate_over",
    }
)

_SNMP_SENSORS: list[dict[str, Any]] = [
    _snmp_sensor(entry) for entry in mib.ENTRIES if entry.key not in _SNMP_NOT_PUBLISHED
]

# A scheduled node's sensors go unavailable after this many missed polls.
_SNMP_EXPIRE_MISSED_POLLS = 3
_SNMP_EXPIRE_MIN_SECONDS = 600


def _snmp_state_topic(prefix: str, pub_key: str) -> str:
    return f"{prefix}/{_node_id(pub_key)}/snmp"


def _snmp_discovery_topic(pub_key: str, object_id: str) -> str:
    return f"homeassistant/sensor/meshcore_{_node_id(pub_key)}/{object_id}/config"


def _snmp_state_payload(values: dict[str, Any]) -> dict[str, Any]:
    """Flat HA state payload for one SNMP poll.

    Values the node did not serve are left out, not sent as null: an absent
    key renders empty, which HA ignores, keeping the last value. So is a
    sentinel (battery 0 mV, MCU -127 C: the board cannot measure it).
    """
    return {
        sensor["field"]: values[sensor["field"]]
        for sensor in _SNMP_SENSORS
        if values.get(sensor["field"]) is not None and values[sensor["field"]] != sensor["sentinel"]
    }


def _snmp_served_keys(values: dict[str, Any] | None) -> set[str]:
    """The keys a node served in a poll (a missing OID decodes to None)."""
    return {key for key, value in (values or {}).items() if value is not None}


def _snmp_discovery_configs(
    prefix: str,
    pub_key: str,
    name: str,
    radio_key: str | None,
    *,
    expire_after: int | None,
    served: set[str] | frozenset[str] = frozenset(),
) -> list[tuple[str, dict]]:
    """HA discovery configs for the SNMP sensors of a tracked repeater.

    ``expire_after`` is set for a node on a poll schedule and left out for a
    node that is only polled by hand. The first-release sensors are always
    there; a later one only when its key is in ``served`` (the newest poll),
    so a node on older firmware or a room server gets no empty sensors.
    """
    nid = _node_id(pub_key)
    device = _device_payload(pub_key, name, "Repeater", via_device_key=radio_key)
    state_topic = _snmp_state_topic(prefix, pub_key)
    configs: list[tuple[str, dict]] = []
    for sensor in _SNMP_SENSORS:
        if not sensor["always"] and sensor["field"] not in served:
            continue
        cfg: dict[str, Any] = {
            "name": sensor["name"],
            "unique_id": f"meshcore_{nid}_{sensor['object_id']}",
            "device": device,
            "state_topic": state_topic,
            "value_template": "{{ value_json." + sensor["field"] + " }}",
        }
        if sensor["device_class"]:
            cfg["device_class"] = sensor["device_class"]
        if sensor["state_class"]:
            cfg["state_class"] = sensor["state_class"]
        if sensor["unit"]:
            cfg["unit_of_measurement"] = sensor["unit"]
        if expire_after:
            cfg["expire_after"] = expire_after
        configs.append((_snmp_discovery_topic(pub_key, sensor["object_id"]), cfg))
    return configs


def _lpp_sensor_key(type_name: str, channel: int) -> str:
    """Build the flat telemetry-payload key for an LPP sensor."""
    return f"lpp_{type_name}_ch{channel}"


def _is_geo_sensor(sensor: dict) -> bool:
    """True for multi-value GPS/location readings whose value is a lat/lon dict.

    These cannot be represented as a single numeric HA sensor (HA rejects the
    nested object on a ``state_class: measurement`` entity). They are routed to
    the contact ``device_tracker`` instead, so they are excluded from the flat
    numeric-sensor key assignment below.
    """
    if sensor.get("type_name") == "gps":
        return True
    value = sensor.get("value")
    return isinstance(value, dict) and "latitude" in value and "longitude" in value


def _extract_gps_reading(lpp_sensors: list[dict]) -> dict | None:
    """Return the first usable GPS reading as a device_tracker attributes payload.

    Mirrors the ``on_contact`` advert-sourced GPS shape (``latitude``,
    ``longitude``, ``gps_accuracy``, ``source_type``) and adds ``altitude`` when
    the reading carries it. Returns ``None`` when there is no GPS sensor or the
    coordinates are the ``(0, 0)`` "no fix" sentinel.
    """
    for sensor in lpp_sensors or []:
        if not _is_geo_sensor(sensor):
            continue
        value = sensor.get("value")
        if not isinstance(value, dict):
            continue
        lat = value.get("latitude")
        lon = value.get("longitude")
        if lat is None or lon is None or (lat == 0.0 and lon == 0.0):
            continue
        attrs: dict[str, Any] = {
            "latitude": lat,
            "longitude": lon,
            "gps_accuracy": 0,
            "source_type": "gps",
        }
        alt = value.get("altitude")
        if alt is not None:
            attrs["altitude"] = alt
        return attrs
    return None


def _legacy_geo_sensor_topics(nid: str, lpp_sensors: list[dict]) -> list[str]:
    """Discovery topics for GPS/location readings that older versions published
    as numeric sensors before GPS was routed to the device_tracker.

    These configs were published ``retain=True``, so after an upgrade they linger
    in the broker and HA keeps recreating a dead ``sensor.*_gps_ch*`` entity whose
    ``{{ value_json.lpp_gps_ch* }}`` template no longer resolves. We recompute the
    topics from current telemetry - replicating the pre-filter ``_assign_lpp_keys``
    numbering for geo sensors only - so they can be cleared even across a restart,
    when the in-memory ``_discovery_topics`` history no longer remembers them.
    """
    counts: dict[str, int] = {}
    topics: list[str] = []
    for sensor in lpp_sensors or []:
        if not _is_geo_sensor(sensor):
            continue
        base = _lpp_sensor_key(sensor.get("type_name", "unknown"), sensor.get("channel", 0))
        n = counts.get(base, 0) + 1
        counts[base] = n
        key = base if n == 1 else f"{base}_{n}"
        topics.append(f"homeassistant/sensor/meshcore_{nid}/{key}/config")
    return topics


def _assign_lpp_keys(lpp_sensors: list[dict]) -> list[tuple[dict, str, int]]:
    """Pair each LPP sensor dict with a disambiguated flat key and occurrence.

    First occurrence keeps the base key (``lpp_temperature_ch1``), occurrence=1;
    subsequent duplicates of the same (type_name, channel) get ``_2``, ``_3``, etc.

    Multi-value GPS/location sensors are skipped here: they are surfaced through
    the device_tracker (see ``_extract_gps_reading``), not as numeric sensors.
    """
    counts: dict[str, int] = {}
    result: list[tuple[dict, str, int]] = []
    for sensor in lpp_sensors:
        if _is_geo_sensor(sensor):
            continue
        base = _lpp_sensor_key(sensor.get("type_name", "unknown"), sensor.get("channel", 0))
        n = counts.get(base, 0) + 1
        counts[base] = n
        result.append((sensor, base if n == 1 else f"{base}_{n}", n))
    return result


def _repeater_telemetry_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Build the flat HA state payload for a repeater telemetry snapshot.

    Status fields absent from the snapshot are omitted, not sent as null. An
    LPP-only snapshot (manual or scheduled LPP request) carries no status
    fields; a null would render as "None" and set HA's status sensors to
    unknown, while an absent key renders empty, which HA ignores for numeric
    sensors, keeping the last status values.
    """
    payload: dict[str, Any] = {}
    for sensor in _REPEATER_SENSORS:
        field = sensor["field"]
        if field is not None and field in data:
            payload[field] = data[field]

    for sensor, key, _ in _assign_lpp_keys(data.get("lpp_sensors", []) or []):
        payload[key] = sensor.get("value")

    return payload


def _contact_telemetry_payload(data: dict[str, Any]) -> dict[str, Any]:
    """Build the flat HA state payload for a contact LPP telemetry snapshot.

    Unlike repeaters, contacts only have LPP sensor data - no battery_volts,
    noise_floor_dbm, packets_received, etc.
    """
    payload: dict[str, Any] = {}
    for sensor, key, _ in _assign_lpp_keys(data.get("lpp_sensors", []) or []):
        payload[key] = sensor.get("value")
    return payload


def _lpp_discovery_configs(
    prefix: str,
    pub_key: str,
    device: dict,
    lpp_sensors: list[dict],
    state_topic: str,
) -> list[tuple[str, dict]]:
    """Build HA discovery configs for a repeater's LPP sensors."""
    configs: list[tuple[str, dict]] = []
    for sensor, field, occurrence in _assign_lpp_keys(lpp_sensors):
        type_name = sensor.get("type_name", "unknown")
        channel = sensor.get("channel", 0)
        meta = _LPP_HA_META.get(type_name, {})

        nid = _node_id(pub_key)
        object_id = field
        display = type_name.replace("_", " ").title()
        name = (
            f"{display} (Ch {channel})"
            if occurrence == 1
            else f"{display} (Ch {channel}) #{occurrence}"
        )

        cfg: dict[str, Any] = {
            "name": name,
            "unique_id": f"meshcore_{nid}_{object_id}",
            "device": device,
            "state_topic": state_topic,
            "value_template": "{{ value_json." + field + " }}",
            "state_class": "measurement",
            "expire_after": 36000,
        }
        if meta.get("device_class"):
            cfg["device_class"] = meta["device_class"]
        if meta.get("unit"):
            cfg["unit_of_measurement"] = meta["unit"]
        if meta.get("precision") is not None:
            cfg["suggested_display_precision"] = meta["precision"]

        topic = f"homeassistant/sensor/meshcore_{nid}/{object_id}/config"
        configs.append((topic, cfg))

    return configs


# ── Local radio sensor definitions ────────────────────────────────────────

_RADIO_SENSORS: list[dict[str, Any]] = [
    {
        "field": "noise_floor_dbm",
        "name": "Noise Floor",
        "object_id": "noise_floor",
        "device_class": "signal_strength",
        "state_class": "measurement",
        "unit": "dBm",
        "precision": 0,
    },
    {
        "field": "battery_volts",
        "name": "Battery",
        "object_id": "battery",
        "device_class": "voltage",
        "state_class": "measurement",
        "unit": "V",
        "precision": 2,
    },
    {
        "field": "uptime_secs",
        "name": "Uptime",
        "object_id": "uptime",
        "device_class": "duration",
        "state_class": None,
        "unit": "s",
        "precision": 0,
    },
    {
        "field": "last_rssi",
        "name": "Last RSSI",
        "object_id": "last_rssi",
        "device_class": "signal_strength",
        "state_class": "measurement",
        "unit": "dBm",
        "precision": 0,
    },
    {
        "field": "last_snr",
        "name": "Last SNR",
        "object_id": "last_snr",
        "device_class": None,
        "state_class": "measurement",
        "unit": "dB",
        "precision": 1,
    },
    {
        "field": "tx_air_secs",
        "name": "TX Airtime",
        "object_id": "tx_airtime",
        "device_class": "duration",
        "state_class": "total_increasing",
        "unit": "s",
        "precision": 0,
    },
    {
        "field": "rx_air_secs",
        "name": "RX Airtime",
        "object_id": "rx_airtime",
        "device_class": "duration",
        "state_class": "total_increasing",
        "unit": "s",
        "precision": 0,
    },
    {
        "field": "packets_recv",
        "name": "Packets Received",
        "object_id": "packets_received",
        "device_class": None,
        "state_class": "total_increasing",
        "unit": None,
        "precision": 0,
    },
    {
        "field": "packets_sent",
        "name": "Packets Sent",
        "object_id": "packets_sent",
        "device_class": None,
        "state_class": "total_increasing",
        "unit": None,
        "precision": 0,
    },
]


def _node_id(public_key: str) -> str:
    """Derive a stable, MQTT-safe node identifier from a public key."""
    return public_key[:12].lower()


def _device_payload(
    public_key: str,
    name: str,
    model: str,
    *,
    via_device_key: str | None = None,
) -> dict[str, Any]:
    """Build an HA device registry fragment."""
    dev: dict[str, Any] = {
        "identifiers": [f"meshcore_{_node_id(public_key)}"],
        "name": name or public_key[:12],
        "manufacturer": "MeshCore",
        "model": model,
    }
    if via_device_key:
        dev["via_device"] = f"meshcore_{_node_id(via_device_key)}"
    return dev


# ── MQTT publisher subclass ───────────────────────────────────────────────


class _HaMqttPublisher(BaseMqttPublisher):
    """Thin MQTT lifecycle wrapper for the HA discovery module."""

    _backoff_max = 3600
    _log_prefix = "HA-MQTT"

    def __init__(self) -> None:
        super().__init__()
        self._on_connected_callback: Any = None

    def _is_configured(self) -> bool:
        s = self._settings
        return bool(s and s.broker_host)

    def _build_client_kwargs(self, settings: object) -> dict[str, Any]:
        s: Any = settings
        kw: dict[str, Any] = {
            "hostname": s.broker_host,
            "port": s.broker_port,
            "username": s.username or None,
            "password": s.password or None,
        }
        if s.use_tls:
            ctx = ssl.create_default_context()
            if s.tls_insecure:
                ctx.check_hostname = False
                ctx.verify_mode = ssl.CERT_NONE
            kw["tls_context"] = ctx
        return kw

    def _on_connected(self, settings: object) -> tuple[str, str]:
        s: Any = settings
        return ("HA MQTT connected", f"{s.broker_host}:{s.broker_port}")

    def _on_error(self) -> tuple[str, str]:
        return ("HA MQTT connection failure", "Please correct the settings or disable.")

    async def _on_connected_async(self, settings: object) -> None:
        if self._on_connected_callback:
            await self._on_connected_callback()


# ── Discovery config builders ─────────────────────────────────────────────


def _radio_discovery_configs(
    prefix: str,
    radio_key: str,
    radio_name: str,
) -> list[tuple[str, dict]]:
    """Build HA discovery config payloads for the local radio device."""
    nid = _node_id(radio_key)
    device = _device_payload(radio_key, radio_name, "Radio")
    state_topic = f"{prefix}/{nid}/health"
    configs: list[tuple[str, dict]] = []

    # binary_sensor: connected
    configs.append(
        (
            f"homeassistant/binary_sensor/meshcore_{nid}/connected/config",
            {
                "name": "Connected",
                "unique_id": f"meshcore_{nid}_connected",
                "device": device,
                "state_topic": state_topic,
                "value_template": "{{ 'ON' if value_json.connected else 'OFF' }}",
                "device_class": "connectivity",
                "payload_on": "ON",
                "payload_off": "OFF",
                "expire_after": 120,
            },
        )
    )

    # sensors from _RADIO_SENSORS (noise floor, battery, uptime, RSSI, etc.)
    for sensor in _RADIO_SENSORS:
        cfg: dict[str, Any] = {
            "name": sensor["name"],
            "unique_id": f"meshcore_{nid}_{sensor['object_id']}",
            "device": device,
            "state_topic": state_topic,
            "value_template": "{{ value_json." + sensor["field"] + " }}",  # type: ignore[operator]
            "expire_after": 120,
        }
        if sensor["device_class"]:
            cfg["device_class"] = sensor["device_class"]
        if sensor["state_class"]:
            cfg["state_class"] = sensor["state_class"]
        if sensor["unit"]:
            cfg["unit_of_measurement"] = sensor["unit"]
        if sensor.get("precision") is not None:
            cfg["suggested_display_precision"] = sensor["precision"]

        topic = f"homeassistant/sensor/meshcore_{nid}/{sensor['object_id']}/config"
        configs.append((topic, cfg))

    return configs


def _repeater_discovery_configs(
    prefix: str,
    pub_key: str,
    name: str,
    radio_key: str | None,
) -> list[tuple[str, dict]]:
    """Build HA discovery config payloads for a tracked repeater."""
    nid = _node_id(pub_key)
    device = _device_payload(pub_key, name, "Repeater", via_device_key=radio_key)
    state_topic = f"{prefix}/{nid}/telemetry"
    configs: list[tuple[str, dict]] = []

    for sensor in _REPEATER_SENSORS:
        cfg: dict[str, Any] = {
            "name": sensor["name"],
            "unique_id": f"meshcore_{nid}_{sensor['object_id']}",
            "device": device,
            "state_topic": state_topic,
            "value_template": "{{ value_json." + sensor["field"] + " }}",  # type: ignore[operator]
        }
        if sensor["device_class"]:
            cfg["device_class"] = sensor["device_class"]
        if sensor["state_class"]:
            cfg["state_class"] = sensor["state_class"]
        if sensor["unit"]:
            cfg["unit_of_measurement"] = sensor["unit"]
        if sensor.get("precision") is not None:
            cfg["suggested_display_precision"] = sensor["precision"]
        # 10 hours - margin over the 8-hour auto-collect cycle
        cfg["expire_after"] = 36000

        topic = f"homeassistant/sensor/meshcore_{nid}/{sensor['object_id']}/config"
        configs.append((topic, cfg))

    return configs


def _contact_tracker_discovery_config(
    prefix: str,
    pub_key: str,
    name: str,
    radio_key: str | None,
) -> tuple[str, dict]:
    """Build HA discovery config for a tracked contact's device_tracker."""
    nid = _node_id(pub_key)
    device = _device_payload(pub_key, name, "Node", via_device_key=radio_key)
    topic = f"homeassistant/device_tracker/meshcore_{nid}/config"
    cfg: dict[str, Any] = {
        "name": name or pub_key[:12],
        "unique_id": f"meshcore_{nid}_tracker",
        "device": device,
        "json_attributes_topic": f"{prefix}/{nid}/gps",
        "source_type": "gps",
    }
    return topic, cfg


def _message_event_discovery_config(
    prefix: str, radio_key: str, radio_name: str
) -> tuple[str, dict]:
    """Build HA discovery config for the message event entity."""
    nid = _node_id(radio_key)
    device = _device_payload(radio_key, radio_name, "Radio")
    topic = f"homeassistant/event/meshcore_{nid}/messages/config"
    cfg: dict[str, Any] = {
        "name": "Messages",
        "unique_id": f"meshcore_{nid}_messages",
        "device": device,
        "state_topic": f"{prefix}/{nid}/events/message",
        "event_types": ["message_received"],
    }
    return topic, cfg


# ── Module class ──────────────────────────────────────────────────────────


def _config_to_settings(config: dict) -> SimpleNamespace:
    return SimpleNamespace(
        broker_host=config.get("broker_host", ""),
        broker_port=config.get("broker_port", 1883),
        username=config.get("username", ""),
        password=config.get("password", ""),
        use_tls=config.get("use_tls", False),
        tls_insecure=config.get("tls_insecure", False),
    )


class MqttHaModule(FanoutModule):
    """Home Assistant MQTT Discovery fanout module."""

    def __init__(self, config_id: str, config: dict, *, name: str = "") -> None:
        super().__init__(config_id, config, name=name)
        self._publisher = _HaMqttPublisher()
        self._publisher.set_integration_name(name or config_id)
        self._publisher.set_config_id(config_id)
        self._publisher._on_connected_callback = self._publish_discovery
        self._discovery_topics: list[str] = []
        self._radio_key: str | None = None
        self._radio_name: str | None = None

    @property
    def _prefix(self) -> str:
        return self.config.get("topic_prefix", "meshcore")

    @property
    def _tracked_contacts(self) -> list[str]:
        return self.config.get("tracked_contacts") or []

    @property
    def _tracked_repeaters(self) -> list[str]:
        return self.config.get("tracked_repeaters") or []

    # ── Lifecycle ──────────────────────────────────────────────────────

    async def start(self) -> None:
        self._seed_radio_identity_from_runtime()
        settings = _config_to_settings(self.config)
        await self._publisher.start(settings)

    async def stop(self) -> None:
        await self._remove_discovery()
        await self._publisher.stop()
        self._discovery_topics.clear()

    # ── Discovery publishing ──────────────────────────────────────────

    async def _publish_discovery(self) -> None:
        """Publish HA discovery configs and one-shot cached repeater state."""
        if not self._radio_key:
            # Don't publish discovery until we know the radio identity -
            # the first health heartbeat will provide it and trigger this.
            return

        configs: list[tuple[str, dict]] = []
        cached_repeater_states: list[tuple[str, dict[str, Any]]] = []
        # Retained GPS-sensor configs published by older versions, to be cleared.
        legacy_geo_topics: list[str] = []

        radio_name = self._radio_name or "MeshCore Radio"
        configs.extend(_radio_discovery_configs(self._prefix, self._radio_key, radio_name))

        # Tracked repeaters - resolve names and LPP sensors from DB best-effort
        for pub_key in self._tracked_repeaters:
            rname = await self._resolve_contact_name(pub_key)
            configs.extend(
                _repeater_discovery_configs(self._prefix, pub_key, rname, self._radio_key)
            )
            latest = await self._resolve_latest_telemetry(pub_key)
            latest_data = latest.get("data", {}) if latest else {}
            # Dynamic LPP sensor entities from last known telemetry snapshot
            lpp_sensors = latest_data.get("lpp_sensors", [])
            if lpp_sensors:
                nid = _node_id(pub_key)
                device = _device_payload(pub_key, rname, "Repeater", via_device_key=self._radio_key)
                state_topic = f"{self._prefix}/{nid}/telemetry"
                configs.extend(
                    _lpp_discovery_configs(self._prefix, pub_key, device, lpp_sensors, state_topic)
                )
                legacy_geo_topics.extend(_legacy_geo_sensor_topics(nid, lpp_sensors))
            if latest_data:
                cached_repeater_states.append(
                    (
                        f"{self._prefix}/{_node_id(pub_key)}/telemetry",
                        _repeater_telemetry_payload(latest_data),
                    )
                )
            # SNMP sensors, only for a repeater that has SNMP polling set up.
            snmp_config = await self._resolve_snmp_config(pub_key)
            if snmp_config is not None:
                expire_after = None
                if snmp_config["poll_enabled"]:
                    expire_after = max(
                        _SNMP_EXPIRE_MIN_SECONDS,
                        snmp_config["poll_interval_minutes"] * 60 * _SNMP_EXPIRE_MISSED_POLLS,
                    )
                latest_snmp = await self._resolve_latest_snmp(pub_key)
                configs.extend(
                    _snmp_discovery_configs(
                        self._prefix,
                        pub_key,
                        rname,
                        self._radio_key,
                        expire_after=expire_after,
                        served=_snmp_served_keys(latest_snmp["values"] if latest_snmp else None),
                    )
                )
                if latest_snmp:
                    cached_repeater_states.append(
                        (
                            _snmp_state_topic(self._prefix, pub_key),
                            _snmp_state_payload(latest_snmp["values"]),
                        )
                    )

        # Tracked contacts - resolve names and LPP sensors from DB best-effort
        for pub_key in self._tracked_contacts:
            cname = await self._resolve_contact_name(pub_key)
            configs.append(
                _contact_tracker_discovery_config(self._prefix, pub_key, cname, self._radio_key)
            )
            # LPP sensor entities for contacts with telemetry history
            latest_ct = await self._resolve_latest_contact_telemetry(pub_key)
            latest_ct_data = latest_ct.get("data", {}) if latest_ct else {}
            ct_lpp_sensors = latest_ct_data.get("lpp_sensors", [])
            if ct_lpp_sensors:
                ct_nid = _node_id(pub_key)
                ct_device = _device_payload(pub_key, cname, "Node", via_device_key=self._radio_key)
                ct_state_topic = f"{self._prefix}/{ct_nid}/telemetry"
                configs.extend(
                    _lpp_discovery_configs(
                        self._prefix, pub_key, ct_device, ct_lpp_sensors, ct_state_topic
                    )
                )
                legacy_geo_topics.extend(_legacy_geo_sensor_topics(ct_nid, ct_lpp_sensors))
            if latest_ct_data:
                ct_payload = _contact_telemetry_payload(latest_ct_data)
                cached_repeater_states.append(
                    (f"{self._prefix}/{_node_id(pub_key)}/telemetry", ct_payload)
                )

        # Message event entity (namespaced to this radio)
        configs.append(_message_event_discovery_config(self._prefix, self._radio_key, radio_name))

        # Clear any retained discovery configs we previously published but no
        # longer generate (e.g. the legacy broken GPS numeric sensor, now routed
        # to the device_tracker, or sensors from an untracked node). Without this
        # the broker's retained config would keep recreating the dead entity.
        #
        # `_discovery_topics` only covers configs this process published, so it
        # cannot reach a stale GPS sensor config left retained by an older
        # version before the upgrade+restart. `legacy_geo_topics` recomputes
        # those deterministically from current telemetry to close that gap.
        new_topics = [topic for topic, _ in configs]
        new_topic_set = set(new_topics)
        stale_set = {t for t in self._discovery_topics if t not in new_topic_set}
        stale_set.update(t for t in legacy_geo_topics if t not in new_topic_set)
        stale = sorted(stale_set)
        if stale:
            await self._clear_retained_topics(stale)
        self._discovery_topics = new_topics

        for topic, payload in configs:
            await self._publisher.publish(topic, payload, retain=True)

        for topic, payload in cached_repeater_states:
            # Replay cached state after discovery so newly created HA entities
            # populate immediately, but do not retain it or HA will treat a
            # broker reconnect as fresh telemetry and reset expire_after.
            await self._publisher.publish(topic, payload)

        logger.info(
            "HA MQTT: published %d discovery configs (%d repeaters, %d contacts, %d cached telemetry states)",
            len(configs),
            len(self._tracked_repeaters),
            len(self._tracked_contacts),
            len(cached_repeater_states),
        )

    async def _clear_retained_topics(self, topics: list[str]) -> None:
        """Publish empty retained payloads to remove entries from broker."""
        check_outbound(OutboundPath.MQTT_PUBLISH)  # does not use the publisher's publish()
        for topic in topics:
            try:
                if self._publisher._client:
                    await self._publisher._client.publish(topic, b"", retain=True)
            except Exception:
                pass  # best-effort cleanup

    async def _remove_discovery(self) -> None:
        """Publish empty retained payloads to remove all HA entities."""
        if not self._publisher.connected or not self._discovery_topics:
            return
        await self._clear_retained_topics(self._discovery_topics)

    @staticmethod
    async def _resolve_contact_name(pub_key: str) -> str:
        """Look up a contact's display name, falling back to 12-char prefix."""
        try:
            from app.repository.contacts import ContactRepository

            contact = await ContactRepository.get_by_key(pub_key)
            if contact and contact.name:
                return contact.name
        except Exception:
            pass
        return pub_key[:12]

    @staticmethod
    async def _resolve_latest_telemetry(pub_key: str) -> dict | None:
        """Return the most recent telemetry row for a repeater, or None."""
        try:
            from app.repository.repeater_telemetry import RepeaterTelemetryRepository

            return await RepeaterTelemetryRepository.get_latest(pub_key)
        except Exception:
            pass
        return None

    @staticmethod
    async def _resolve_snmp_config(pub_key: str) -> dict | None:
        """Schedule fields of a repeater's SNMP settings, or None when SNMP is
        not set up. Only ``poll_enabled`` and ``poll_interval_minutes`` leave
        the repository row; the address and community do not."""
        try:
            from app.repository.contact_snmp import ContactSnmpRepository

            row = await ContactSnmpRepository.get(pub_key)
        except Exception:
            return None
        if row is None:
            return None
        return {
            "poll_enabled": row["poll_enabled"],
            "poll_interval_minutes": row["poll_interval_minutes"],
        }

    @staticmethod
    async def _resolve_latest_snmp(pub_key: str) -> dict | None:
        """The newest stored SNMP poll of a repeater, or None."""
        try:
            from app.repository.contact_snmp import SnmpHistoryRepository

            return await SnmpHistoryRepository.get_latest(pub_key)
        except Exception:
            return None

    @staticmethod
    async def _resolve_latest_contact_telemetry(pub_key: str) -> dict | None:
        """Return the most recent contact telemetry row, or None."""
        try:
            from app.repository.contact_telemetry import ContactTelemetryRepository

            return await ContactTelemetryRepository.get_latest(pub_key)
        except Exception:
            pass
        return None

    def _seed_radio_identity_from_runtime(self) -> None:
        """Best-effort bootstrap from the currently connected radio session."""
        try:
            from app.services.radio_runtime import radio_runtime

            if not radio_runtime.is_connected:
                return

            mc = radio_runtime.meshcore
            self_info = mc.self_info if mc is not None else None
            if not isinstance(self_info, dict):
                return

            pub_key = self_info.get("public_key")
            if isinstance(pub_key, str) and pub_key.strip():
                self._radio_key = pub_key.strip().lower()

            name = self_info.get("name")
            if isinstance(name, str) and name.strip():
                self._radio_name = name.strip()
        except Exception:
            logger.debug("HA MQTT: failed to seed radio identity from runtime", exc_info=True)

    # ── Event handlers ────────────────────────────────────────────────

    async def on_health(self, data: dict) -> None:
        if not self._publisher.connected:
            return

        # Cache radio identity for discovery config generation
        pub_key = data.get("public_key")
        if pub_key:
            new_name = data.get("name")
            key_changed = pub_key != self._radio_key
            name_changed = new_name and new_name != self._radio_name

            if key_changed:
                old_key = self._radio_key
                old_topics = list(self._discovery_topics)
                if old_topics:
                    await self._clear_retained_topics(old_topics)
                    self._discovery_topics.clear()
                self._radio_key = pub_key
                self._radio_name = new_name
                # Remove stale discovery entries from the old identity (e.g.
                # "unknown" placeholder from before the radio key was known),
                # then re-publish with the real identity.
                if old_key is not None and not old_topics:
                    await self._clear_retained_topics(
                        [t for t, _ in _radio_discovery_configs(self._prefix, old_key, "")]
                    )
                await self._publish_discovery()
            elif name_changed:
                self._radio_name = new_name
                await self._publish_discovery()

        # Don't publish health state until we know the radio identity -
        # otherwise we create a stale "unknown" device in HA.
        if not self._radio_key:
            return

        nid = _node_id(self._radio_key)
        payload: dict[str, Any] = {"connected": data.get("connected", False)}
        for sensor in _RADIO_SENSORS:
            field = sensor["field"]
            if field is not None:
                payload[field] = data.get(field)

        # Normalize battery from millivolts to volts for consistency with
        # repeater battery and the discovery config (unit: V, precision: 2).
        battery_mv = data.get("battery_mv")
        if battery_mv is not None:
            payload["battery_volts"] = battery_mv / 1000.0

        await self._publisher.publish(f"{self._prefix}/{nid}/health", payload)

    async def on_contact(self, data: dict) -> None:
        if not self._publisher.connected:
            return

        pub_key = data.get("public_key", "")
        if pub_key not in self._tracked_contacts:
            return

        lat = data.get("lat")
        lon = data.get("lon")
        if lat is None or lon is None or (lat == 0.0 and lon == 0.0):
            return

        nid = _node_id(pub_key)
        await self._publisher.publish(
            f"{self._prefix}/{nid}/gps",
            {
                "latitude": lat,
                "longitude": lon,
                "gps_accuracy": 0,
                "source_type": "gps",
            },
        )

    async def on_telemetry(self, data: dict) -> None:
        if not self._publisher.connected:
            return

        pub_key = data.get("public_key", "")
        if pub_key not in self._tracked_repeaters and pub_key not in self._tracked_contacts:
            return

        nid = _node_id(pub_key)
        is_repeater = pub_key in self._tracked_repeaters
        payload = (
            _repeater_telemetry_payload(data) if is_repeater else _contact_telemetry_payload(data)
        )
        lpp_sensors: list[dict] = data.get("lpp_sensors", [])
        rediscover = False
        for _, key, _ in _assign_lpp_keys(lpp_sensors):
            expected_topic = f"homeassistant/sensor/meshcore_{nid}/{key}/config"
            if expected_topic not in self._discovery_topics:
                rediscover = True

        # If new LPP sensor types appeared, re-publish discovery *before*
        # the state payload so HA already knows the entity when the value arrives.
        if rediscover:
            await self._publish_discovery()

        await self._publisher.publish(f"{self._prefix}/{nid}/telemetry", payload)

        # Route any GPS/location reading to the contact device_tracker instead of
        # a numeric sensor. Only tracked contacts have a device_tracker entity;
        # repeaters expose no tracker, so their GPS readings are simply dropped.
        if not is_repeater:
            gps_attrs = _extract_gps_reading(lpp_sensors)
            if gps_attrs is not None:
                await self._publisher.publish(f"{self._prefix}/{nid}/gps", gps_attrs)

    async def on_snmp(self, data: dict) -> None:
        if not self._publisher.connected:
            return

        pub_key = data.get("public_key", "")
        if pub_key not in self._tracked_repeaters:
            return

        # SNMP may have been set up after the last discovery run, or the node
        # now serves a value it did not before (firmware update): publish the
        # sensor configs before the state so HA knows the entities.
        values = data.get("values") or {}
        served = _snmp_served_keys(values)
        known = set(self._discovery_topics)
        if any(
            _snmp_discovery_topic(pub_key, sensor["object_id"]) not in known
            for sensor in _SNMP_SENSORS
            if sensor["always"] or sensor["field"] in served
        ):
            await self._publish_discovery()

        await self._publisher.publish(
            _snmp_state_topic(self._prefix, pub_key),
            _snmp_state_payload(values),
        )

    async def on_message(self, data: dict) -> None:
        if not self._publisher.connected or not self._radio_key:
            return

        text = get_fanout_message_text(data)
        nid = _node_id(self._radio_key)
        await self._publisher.publish(
            f"{self._prefix}/{nid}/events/message",
            {
                "event_type": "message_received",
                "sender_name": data.get("sender_name", ""),
                "sender_key": data.get("sender_key", ""),
                "text": text,
                "conversation_key": data.get("conversation_key", ""),
                "message_type": data.get("type", ""),
                "channel_name": data.get("channel_name"),
                "outgoing": data.get("outgoing", False),
            },
        )

    # ── Status ────────────────────────────────────────────────────────

    @property
    def status(self) -> str:
        if not self.config.get("broker_host"):
            return "disconnected"
        if self._publisher.last_error:
            return "error"
        return "connected" if self._publisher.connected else "disconnected"

    @property
    def last_error(self) -> str | None:
        return self._publisher.last_error

    @property
    def mqtt_counters(self) -> dict[str, int]:
        return {
            "messages_published": self._publisher.messages_published,
            "publish_failures": self._publisher.publish_failures,
            "reconnects": self._publisher.reconnects,
        }
