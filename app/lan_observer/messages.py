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

from app.lan_observer.models import LanConfig, LanStatus

STATUS = "status"
CONFIG = "config"

# Largest message read, per topic. The firmware's config buffer goes up to 12 KB.
MAX_BYTES = {STATUS: 4096, CONFIG: 16384}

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


def subscriptions(prefix: str) -> list[str]:
    """``<prefix>/<key>/<type>`` and ``<prefix>/<region>/<key>/<type>``."""
    return [f"{prefix}/{middle}/{kind}" for kind in (STATUS, CONFIG) for middle in ("+", "+/+")]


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
