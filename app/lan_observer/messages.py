"""Reading one message of a LAN observer: topic, size, JSON, fields.

Pure: no database, no network. Everything that is wrong with a message ends in
``Rejected`` with a reason that is only a name, never a piece of the message.
"""

import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Generic, NoReturn, TypeVar

from pydantic import BaseModel, ValidationError

from app.lan_observer.models import LanConfig, LanFilter, LanNeighbours, LanStatus
from app.path_utils import packet_identity_digest, parse_packet_envelope

STATUS = "status"
CONFIG = "config"
PACKETS = "packets"
NEIGHBOURS = "neighbors"
FILTER = "filter"

# Largest message read, per topic. The firmware's config buffer goes up to 12 KB. A
# packet is at most 510 hex characters, with its path once more as a list. A neighbour
# table is cut off by the firmware at its buffer of 10,240 bytes. Filter statistics are at
# most about 10 KB, from a buffer of 12 KB.
MAX_BYTES = {STATUS: 4096, CONFIG: 16384, PACKETS: 4096, NEIGHBOURS: 16384, FILTER: 16384}
# Objects and lists inside each other in filter statistics; the firmware goes to 4.
MAX_FILTER_DEPTH = 10

MAX_FRAME_BYTES = 255  # MAX_TRANS_UNIT
_FRAME = re.compile(rf"(?:[0-9a-fA-F]{{2}}){{1,{MAX_FRAME_BYTES}}}")
_NUMBER = re.compile(r"-?\d{1,6}(?:\.\d{1,6})?")

_KEY = re.compile(r"[0-9a-f]{64}")
_MAX_NAME = 100
# The firmware sends 2024-01-01 when it has no clock; an unset clock starts in 1970.
_CLOCK_SET_AFTER = datetime(2024, 1, 2, tzinfo=UTC)

ReportT = TypeVar("ReportT", bound=BaseModel)


class Rejected(Exception):
    """This message is not used."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Report(Generic[ReportT]):
    name: str | None
    reported_at: int | None
    data: ReportT


@dataclass(frozen=True)
class PacketReport:
    """A frame the observer heard (``rx``) or sent (``tx``); ``head + payload`` is all of it."""

    packet_hash: bytes
    direction: str
    head: bytes
    payload: bytes
    payload_type: int
    snr: float | None
    rssi: int | None
    score: int | None
    freq_error: int | None  # Hz: its own frequency minus that of the transmitter
    reported_at: int | None


def subscriptions(
    prefix: str, *, packets: bool, neighbours: bool = False, filters: bool = False
) -> list[str]:
    """``<prefix>/<key>/<type>`` and ``<prefix>/<region>/<key>/<type>``."""
    kinds = [STATUS, CONFIG]
    kinds += [
        kind
        for kind, wanted in ((PACKETS, packets), (NEIGHBOURS, neighbours), (FILTER, filters))
        if wanted
    ]
    return [f"{prefix}/{middle}/{kind}" for kind in kinds for middle in ("+", "+/+")]


def parse_topic(topic: str, prefix: str) -> tuple[str, str] | None:
    """The node key (lowercase) and the type of a topic, or None when it is not ours."""
    if not topic.startswith(f"{prefix}/"):
        return None
    parts = topic[len(prefix) + 1 :].split("/")
    if len(parts) not in (2, 3):
        return None
    key, kind = parts[-2].lower(), parts[-1]
    if kind not in MAX_BYTES or not _KEY.fullmatch(key):
        return None
    return key, kind


def read_status(payload: bytes, key: str) -> Report[LanStatus]:
    message = _read_object(payload, key, STATUS)
    stats = message.get("stats", {})
    if not isinstance(stats, dict):
        raise Rejected("wrong_field")
    return _report(message, _checked(LanStatus, message | stats))


def read_config(payload: bytes, key: str) -> Report[LanConfig]:
    message = _read_object(payload, key, CONFIG)
    return _report(message, _checked(LanConfig, message))


def read_neighbours(payload: bytes, key: str) -> Report[LanNeighbours]:
    message = _read_object(payload, key, NEIGHBOURS)
    if "subject_id" in message:  # the table of another node, passed on by the sender
        raise Rejected("other_subject")
    return _report(message, _checked(LanNeighbours, message))


def read_filter(payload: bytes, key: str) -> Report[LanFilter]:
    message = _read_object(payload, key, FILTER)
    if _deeper_than(MAX_FILTER_DEPTH, message):
        raise Rejected("wrong_field")
    gate = message.get("air_gate")
    if isinstance(gate, dict):
        # ``limit: null`` is "no limit"; without a ``limit`` nothing is known about it.
        gate = {name: value for name, value in gate.items() if name != "no_limit"}
        if "limit" in gate:
            gate["no_limit"] = gate["limit"] is None
        message["air_gate"] = gate
    return _report(message, _checked(LanFilter, message))


def _deeper_than(depth: int, value: Any) -> bool:
    level = [value]
    for _ in range(depth):
        level = [
            child
            for item in level
            if isinstance(item, dict | list)
            for child in (item.values() if isinstance(item, dict) else item)
        ]
    return any(isinstance(item, dict | list) for item in level)


def read_packet(payload: bytes, key: str) -> PacketReport:
    message = _read_object(payload, key, PACKETS)
    direction = message.get("direction")
    if message.get("type") != "PACKET" or direction not in ("rx", "tx"):
        raise Rejected("wrong_field")
    raw = message.get("raw")
    if not isinstance(raw, str) or not _FRAME.fullmatch(raw):
        raise Rejected("bad_packet")
    frame = bytes.fromhex(raw)
    envelope, packet_hash = parse_packet_envelope(frame), packet_identity_digest(frame)
    if envelope is None or packet_hash is None:
        raise Rejected("bad_packet")
    # The observer sends the first 8 bytes of the same hash. Ours is the one that is used.
    claimed = message.get("hash")
    if not isinstance(claimed, str) or claimed.lower() != packet_hash[:8].hex():
        raise Rejected("wrong_hash")

    def signal(name: str, low: float, high: float) -> float | None:
        return _number(message.get(name), low, high) if direction == "rx" else None

    rssi, score = signal("RSSI", -200, 50), signal("score", -100_000, 100_000)
    # Half the widest bandwidth, 500 kHz, is as far as a radio can still hear anything.
    freq_error = signal("freq_error", -250_000, 250_000)
    if any(value is not None and value != int(value) for value in (rssi, score, freq_error)):
        raise Rejected("wrong_field")
    return PacketReport(
        packet_hash=packet_hash,
        direction=direction,
        head=frame[: envelope.payload_offset],
        payload=envelope.payload,
        payload_type=envelope.payload_type,
        snr=signal("SNR", -100, 100),
        rssi=None if rssi is None else int(rssi),
        score=None if score is None else int(score),
        freq_error=None if freq_error is None else int(freq_error),
        reported_at=reported_time(message.get("timestamp")),
    )


def _number(value: Any, low: float, high: float) -> float | None:
    """A number the firmware sends as text; None when it had no measurement."""
    if value is None:
        return None
    if not isinstance(value, str) or not _NUMBER.fullmatch(value):
        raise Rejected("wrong_field")
    number = float(value)
    if not low <= number <= high:
        raise Rejected("wrong_field")
    return number


def reported_time(value: Any) -> int | None:
    """The node's own time stamp as unix time; None when it has no usable clock."""
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return int(parsed.timestamp()) if parsed >= _CLOCK_SET_AFTER else None


def _read_object(payload: bytes, key: str, kind: str) -> dict[str, Any]:
    if len(payload) > MAX_BYTES[kind]:
        raise Rejected("too_large")
    try:
        message = json.loads(payload.decode("utf-8"), parse_constant=_no_constant)
    except (ValueError, RecursionError):
        raise Rejected("not_json") from None
    if not isinstance(message, dict):
        raise Rejected("not_json")
    origin = message.get("origin_id")
    if not isinstance(origin, str) or origin.lower() != key:
        raise Rejected("wrong_origin")
    return message


def _no_constant(name: str) -> NoReturn:
    raise ValueError(name)


def _checked(model: type[ReportT], fields: dict[str, Any]) -> ReportT:
    try:
        return model.model_validate(fields)
    except ValidationError:
        raise Rejected("wrong_field") from None


def _report(message: dict[str, Any], data: ReportT) -> Report[ReportT]:
    name = message.get("origin")
    if name is not None and (not isinstance(name, str) or len(name) > _MAX_NAME):
        raise Rejected("wrong_field")
    return Report(name=name or None, reported_at=reported_time(message.get("timestamp")), data=data)
