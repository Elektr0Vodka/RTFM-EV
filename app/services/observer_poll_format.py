"""Wire format of observer poll readings (draft standard, kept in this one module).

Observer firmware (DMC / agessaman poll builds) logs in to direct-neighbour
repeaters, asks for status or telemetry, and publishes each reply as signed
JSON over MQTT. The format is a draft (CoreScope#2502), described in
``POLLING_PROTOCOL.md`` sections 6.1, 6.3 and 6.4 of the observer firmware
(Dutch-MeshCore/MeshCore ``dmc-observer-poll-dev``). Everything that depends on
that draft lives here, so a change to the standard touches one file.

Two message kinds are read:

- A **reading** on ``<prefix>/<IATA>/<NODE KEY>/telemetry`` (envelope ``v`` 2,
  or ``v`` 1 on the deprecated ``/battery`` leaf): one ``readings`` entry,
  signed with the observer's node key (``origin_id``) over
  ``corescope-reading/v2|...``. Only the v2 signature format is accepted; the
  v1 format from two days of early builds is refused (the standard makes it
  optional).
- A **polling-key binding** on ``.../pollkey`` (retained): signed by both the
  node key and the polling key over ``corescope-poll-key/v1|...``. It proves
  the observer holds the ``poll_key`` its readings name.

The receiver rules from the standard are applied in order: strict parse
(``parse_strict``), field shapes and precision (``_reading_shape_error``),
signature, freshness on ``sampled_at`` (``check_reading``). The replay rule
(``sampled_at`` newer than the last accepted one per observer and target) needs
storage and is applied by the ingest service.

Pure functions only: no database, no MQTT.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey

READING_SIG_PREFIX = "corescope-reading/v2"
BINDING_SIG_PREFIX = "corescope-poll-key/v1"

# A reading older than this (by sampled_at) is refused; one dated further than
# MAX_FUTURE_SECONDS ahead too. Same values as the firmware's reference verifier.
MAX_AGE_SECONDS = 3600
MAX_FUTURE_SECONDS = 300

ACCESS_VALUES = frozenset({"guest", "read_only", "read_write"})
KEY_VALUES = frozenset({"own", "password"})
STAT_NAMES = frozenset(
    {
        "uptime_secs",
        "noise_floor",
        "last_rssi",
        "last_snr",
        "tx_queue",
        "packets_recv",
        "packets_sent",
        "recv_flood",
        "recv_direct",
        "sent_flood",
        "sent_direct",
        "tx_air_secs",
        "rx_air_secs",
        "flood_dups",
        "direct_dups",
        "recv_errors",
        "err_events",
    }
)

_HEX64 = re.compile(r"[0-9a-fA-F]{64}")
_HEX128 = re.compile(r"[0-9a-fA-F]{128}")
_HEX16 = re.compile(r"[0-9a-fA-F]{16}")
_HEX_BYTES = re.compile(r"(?:[0-9a-fA-F]{2})*")
_STAMP = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}\+00:00")

# Status stat name -> repeater telemetry history field (names used by
# app/radio_sync.py _collect_repeater_telemetry).
_STAT_FIELDS = {
    "uptime_secs": "uptime_seconds",
    "noise_floor": "noise_floor_dbm",
    "last_rssi": "last_rssi_dbm",
    "last_snr": "last_snr_db",
    "tx_queue": "tx_queue_len",
    "packets_recv": "packets_received",
    "packets_sent": "packets_sent",
    "recv_flood": "recv_flood",
    "recv_direct": "recv_direct",
    "sent_flood": "sent_flood",
    "sent_direct": "sent_direct",
    "tx_air_secs": "airtime_seconds",
    "rx_air_secs": "rx_airtime_seconds",
    "flood_dups": "flood_dups",
    "direct_dups": "direct_dups",
    "recv_errors": "recv_errors",
    "err_events": "full_events",
}


class ParseError(ValueError):
    """The wire text is not strict JSON (duplicate key, NaN, Infinity, bad UTF-8)."""


@dataclass(frozen=True)
class VerifiedReading:
    """A reading whose signature and freshness checked out."""

    origin_id: str  # observer node key, lowercase hex
    origin_name: str  # unsigned display name
    node_id: str  # polled repeater, lowercase hex
    method: str  # "status" or "telemetry"
    sampled_at: str  # wire form, fixed width, so string order is time order
    sampled_at_epoch: int
    reading: dict[str, Any]


@dataclass(frozen=True)
class VerifiedBinding:
    """A polling-key binding whose two signatures checked out."""

    origin_id: str
    origin_name: str
    poll_key: str
    timestamp: str
    timestamp_epoch: int


# ── Strict parse ──────────────────────────────────────────────────────


def _no_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, value in pairs:
        if key in out:
            raise ParseError(f"duplicate key {key!r}")
        out[key] = value
    return out


def _refuse_constant(name: str) -> Any:
    raise ParseError(f"non-finite number {name}")


def _finite_float(text: str) -> float:
    value = float(text)
    if not math.isfinite(value):
        raise ParseError(f"number out of range {text}")
    return value


def parse_strict(payload: bytes | str) -> Any:
    """Parse wire JSON, refusing duplicate keys and NaN / Infinity.

    A duplicate key could show one value here while the signature was made
    over the other, so the plain ``json.loads`` is not enough.
    """
    try:
        text = payload.decode("utf-8") if isinstance(payload, bytes | bytearray) else payload
        return json.loads(
            text,
            object_pairs_hook=_no_duplicate_keys,
            parse_constant=_refuse_constant,
            parse_float=_finite_float,
        )
    except ParseError:
        raise
    except (ValueError, RecursionError) as e:
        raise ParseError(str(e)) from None


# ── Message kind ──────────────────────────────────────────────────────


def message_kind(msg: Any) -> str | None:
    """``"reading"``, ``"binding"``, ``"claim"`` or None for a mixed / non-object message.

    A message carrying the marks of two kinds is refused outright, so a signed
    reading with binding fields added can never pass as a binding.
    """
    if not isinstance(msg, dict):
        return None
    marks = [k for k in ("poll_key_sig", "readings", "nodes") if k in msg]
    if len(marks) > 1:
        return None
    if not marks:
        return "claim"
    return {"poll_key_sig": "binding", "readings": "reading", "nodes": "claim"}[marks[0]]


# ── Field checks ──────────────────────────────────────────────────────


def _is_int(value: Any) -> bool:
    return type(value) is int


def _at_precision(value: Any, scale: int, limit: float) -> bool:
    """Finite, within +-limit, and written no finer than 1/scale.

    The signature covers ``round(value * scale)``, so a finer value could be
    moved within one rounding step without breaking it.
    """
    if type(value) is int:
        return abs(value) <= limit
    if type(value) is not float or not math.isfinite(value) or abs(value) > limit:
        return False
    scaled = Decimal(repr(value)) * scale
    return scaled == scaled.to_integral_value()


def _reading_shape_error(msg: dict[str, Any]) -> str | None:
    """None when every signed field has its exact wire shape, else the reason."""
    if type(msg.get("v")) is not int or msg["v"] not in (1, 2):
        return "v is not 1 or 2"
    for field in ("origin_id", "timestamp", "sig"):
        if not isinstance(msg.get(field), str):
            return f"missing {field}"
    if not _HEX64.fullmatch(msg["origin_id"]):
        return "origin_id is not 64 hex digits"
    if not _HEX128.fullmatch(msg["sig"]):
        return "sig is not 128 hex digits"
    if not _STAMP.fullmatch(msg["timestamp"]):
        return "timestamp is not in the wire format"
    readings = msg.get("readings")
    if not isinstance(readings, list) or len(readings) != 1 or not isinstance(readings[0], dict):
        return "readings is not a list of one object"
    r = readings[0]
    if not isinstance(r.get("node_id"), str) or not _HEX64.fullmatch(r["node_id"]):
        return "node_id is not 64 hex digits"
    if r.get("method") not in ("status", "telemetry"):
        return "method is not status or telemetry"
    if not isinstance(r.get("sampled_at"), str) or not _STAMP.fullmatch(r["sampled_at"]):
        return "sampled_at is not in the wire format"
    if "reply_hops" in r and (not _is_int(r["reply_hops"]) or r["reply_hops"] < 0):
        return "reply_hops is not a non-negative integer"
    for key in ("battery_mv", "rssi", "tag"):
        if key in r and not _is_int(r[key]):
            return f"{key} is not an integer"
    if msg["v"] == 1 and "battery_mv" not in r:
        return "a v1 envelope has no battery_mv"
    if "temperature_c" in r and not _at_precision(r["temperature_c"], 10, 3276.8):
        return "temperature_c is not a finite number with one decimal"
    if "snr" in r and not _at_precision(r["snr"], 10, 30.0):
        return "snr is not a finite number with one decimal"
    if "packet_hash" in r and (
        not isinstance(r["packet_hash"], str) or not _HEX16.fullmatch(r["packet_hash"])
    ):
        return "packet_hash is not 16 hex digits"
    if "lpp" in r and (not isinstance(r["lpp"], str) or not _HEX_BYTES.fullmatch(r["lpp"])):
        return "lpp is not hex"
    if "requested" in r and not isinstance(r["requested"], bool):
        return "requested is not true or false"
    if "poll_key" in r and (
        not isinstance(r["poll_key"], str) or not _HEX64.fullmatch(r["poll_key"])
    ):
        return "poll_key is not 64 hex digits"
    if ("access" in r) != ("key" in r):
        return "access and key must appear together"
    if "access" in r and (
        not isinstance(r["access"], str)
        or not isinstance(r["key"], str)
        or r["access"] not in ACCESS_VALUES
        or r["key"] not in KEY_VALUES
    ):
        return "access or key is unknown"
    if "stats" in r:
        stats = r["stats"]
        if not isinstance(stats, dict):
            return "stats is not an object"
        for name, value in stats.items():
            if name not in STAT_NAMES:
                return f"unknown stat {name}"
            ok = _at_precision(value, 100, 8192.0) if name == "last_snr" else _is_int(value)
            if not ok:
                return f"stat {name} is not at its wire precision"
    return None


def _is_v2_signature_format(r: dict[str, Any]) -> bool:
    """True when the reading carries a field only the v2 signature format signs.

    A reading without any of them was made by a build that signed
    ``corescope-reading/v1``, which this receiver does not accept.
    """
    return r.get("requested") is False or any(k in r for k in ("poll_key", "access", "key"))


def reading_signed_bytes(msg: dict[str, Any]) -> bytes:
    """The ``corescope-reading/v2`` message, rebuilt from the fields.

    Call only on a message ``_reading_shape_error`` accepted. Each part is
    empty when its field is absent; temperature and SNR are signed x10,
    ``last_snr`` x100, ``requested`` as 1 / 0.
    """
    r = msg["readings"][0]

    def part(key: str, scale: int | None = None) -> str:
        if key not in r:
            return ""
        return str(round(r[key] * scale)) if scale else str(r[key])

    stats = ""
    if "stats" in r:
        stats = ",".join(
            f"{name}={round(value * 100) if name == 'last_snr' else value}"
            for name, value in sorted(r["stats"].items())
        )
    requested = r.get("requested")
    parts = [
        READING_SIG_PREFIX,
        str(msg["v"]),
        msg["origin_id"].lower(),
        msg["timestamp"],
        r["node_id"].lower(),
        r["method"],
        r["sampled_at"],
        part("battery_mv"),
        part("temperature_c", 10),
        part("snr", 10),
        part("rssi"),
        part("reply_hops"),
        part("tag"),
        r.get("packet_hash", "").lower(),
        r.get("lpp", "").lower(),
        stats,
        "" if requested is None else ("1" if requested else "0"),
        r.get("poll_key", "").lower(),
        r.get("access", ""),
        r.get("key", ""),
    ]
    return "|".join(parts).encode()


def binding_signed_bytes(msg: dict[str, Any]) -> bytes:
    return "|".join(
        [BINDING_SIG_PREFIX, msg["origin_id"].lower(), msg["poll_key"].lower(), msg["timestamp"]]
    ).encode()


def _signature_ok(public_key_hex: str, signature_hex: str, message: bytes) -> bool:
    try:
        VerifyKey(bytes.fromhex(public_key_hex)).verify(message, bytes.fromhex(signature_hex))
        return True
    except (BadSignatureError, ValueError, TypeError):
        return False


def _epoch(stamp: str) -> int | None:
    try:
        return int(datetime.fromisoformat(stamp).timestamp())
    except ValueError:
        return None


def _origin_name(msg: dict[str, Any]) -> str:
    name = msg.get("origin")
    return name.strip()[:64] if isinstance(name, str) else ""


# ── Public checks ─────────────────────────────────────────────────────


def check_reading(
    msg: Any, *, now: float | None = None
) -> tuple[VerifiedReading | None, str | None]:
    """Verify a parsed reading. Returns ``(reading, None)`` or ``(None, reason)``.

    Freshness is judged on ``sampled_at``, when the reply arrived: a reading
    held while the observer's broker was down can be published late.
    """
    if message_kind(msg) != "reading":
        return None, "not a reading"
    reason = _reading_shape_error(msg)
    if reason:
        return None, reason
    r = msg["readings"][0]
    if not _is_v2_signature_format(r):
        return None, "legacy v1 signature format"
    if not _signature_ok(msg["origin_id"], msg["sig"], reading_signed_bytes(msg)):
        return None, "signature does not match"
    sampled = _epoch(r["sampled_at"])
    if sampled is None:
        return None, "sampled_at is not a valid date"
    age = (now if now is not None else datetime.now(UTC).timestamp()) - sampled
    if age > MAX_AGE_SECONDS:
        return None, "too old"
    if age < -MAX_FUTURE_SECONDS:
        return None, "in the future"
    return (
        VerifiedReading(
            origin_id=msg["origin_id"].lower(),
            origin_name=_origin_name(msg),
            node_id=r["node_id"].lower(),
            method=r["method"],
            sampled_at=r["sampled_at"],
            sampled_at_epoch=sampled,
            reading=r,
        ),
        None,
    )


def check_binding(
    msg: Any, *, now: float | None = None
) -> tuple[VerifiedBinding | None, str | None]:
    """Verify a polling-key binding: both signatures, and not dated in the future.

    The binding is retained on the broker, so an old one is still valid.
    """
    if message_kind(msg) != "binding":
        return None, "not a binding"
    if type(msg.get("v")) is not int or msg["v"] != 1:
        return None, "v is not 1"
    for field in ("origin_id", "timestamp", "poll_key", "sig", "poll_key_sig"):
        if not isinstance(msg.get(field), str):
            return None, f"missing {field}"
    for field in ("origin_id", "poll_key"):
        if not _HEX64.fullmatch(msg[field]):
            return None, f"{field} is not 64 hex digits"
    for field in ("sig", "poll_key_sig"):
        if not _HEX128.fullmatch(msg[field]):
            return None, f"{field} is not 128 hex digits"
    if not _STAMP.fullmatch(msg["timestamp"]):
        return None, "timestamp is not in the wire format"
    signed = binding_signed_bytes(msg)
    if not _signature_ok(msg["poll_key"], msg["poll_key_sig"], signed):
        return None, "poll_key_sig does not match"
    if not _signature_ok(msg["origin_id"], msg["sig"], signed):
        return None, "signature does not match"
    stamp = _epoch(msg["timestamp"])
    if stamp is None:
        return None, "timestamp is not a valid date"
    if stamp - (now if now is not None else datetime.now(UTC).timestamp()) > MAX_FUTURE_SECONDS:
        return None, "in the future"
    return (
        VerifiedBinding(
            origin_id=msg["origin_id"].lower(),
            origin_name=_origin_name(msg),
            poll_key=msg["poll_key"].lower(),
            timestamp=msg["timestamp"],
            timestamp_epoch=stamp,
        ),
        None,
    )


# ── Mapping onto the telemetry history ────────────────────────────────


def _lpp_sensors(lpp_hex: str) -> list[dict[str, Any]]:
    """Single-value LPP records as ``{channel, type_name, value}`` (the RF shape).

    Multi-value records (GPS, accelerometer) are skipped, as in the RF path.
    Undecodable bytes give no sensors rather than an error.
    """
    if not lpp_hex:
        return []
    try:
        from meshcore.parsing import lpp_parse

        entries = lpp_parse(bytes.fromhex(lpp_hex))
    except Exception:
        return []
    sensors: list[dict[str, Any]] = []
    for entry in entries or []:
        value = entry.get("value")
        if isinstance(value, dict) or value is None:
            continue
        sensors.append(
            {
                "channel": entry.get("channel", 0),
                "type_name": str(entry.get("type", "unknown")),
                "value": value,
            }
        )
    return sensors


def reading_to_history_data(reading: VerifiedReading) -> dict[str, Any]:
    """Telemetry history fields for a verified reading (provenance not included).

    Only values the reading carries are written; nothing is filled in as 0.
    """
    r = reading.reading
    data: dict[str, Any] = {}
    mv = r.get("battery_mv")
    if isinstance(mv, int) and mv > 0:
        data["battery_volts"] = mv / 1000.0
    for name, value in (r.get("stats") or {}).items():
        field = _STAT_FIELDS.get(name)
        if field is not None:
            data[field] = value
    sensors = _lpp_sensors(r.get("lpp", ""))
    if sensors:
        data["lpp_sensors"] = sensors
    elif "temperature_c" in r:
        data["lpp_sensors"] = [
            {"channel": 1, "type_name": "temperature", "value": r["temperature_c"]}
        ]
    return data
