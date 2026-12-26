"""Data from a LAN observer never leaves RTFM-EV again.

LAN observers are nodes on the user's own network whose MQTT output RTFM-EV
reads (``app/lan_observer/``). What they heard is for this app's own screens
only: it is never transmitted and never sent to a broker, webhook, push service,
phone app or another node. There is no setting for it.

Code that handles such data runs inside ``handling_lan_data()``. The marker is a
context variable, so every task, callback and ``asyncio.to_thread`` call started
in the block inherits it, also after the block has ended. ``check_outbound()``
sits at each way out and refuses when the marker is set, or when a payload names
a source that is not our own radio.

The marker does NOT follow data that another, already running task picks up
later: a queue, an event, a database row. So a worker's queue is checked where
something is put in (host repeater, DM outbox, OpenHop rules, TAK stream), and
the import rules in ``tests/test_lan_observer_imports.py`` keep the LAN tables
and the LAN package away from everything else.

``run_in_executor`` and new threads do not inherit it either: check before them.
"""

import logging
from collections import Counter
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from enum import StrEnum
from typing import Any, NoReturn

logger = logging.getLogger(__name__)


class DataSource(StrEnum):
    """Where a payload came from. Only ``OWN_RADIO`` may be sent out."""

    OWN_RADIO = "own_radio"
    LAN_OBSERVER = "lan_observer"


# Key (dict) or attribute (object) that carries the DataSource of a payload. Not
# "source": telemetry uses that one for "snmp" and "observer_poll".
SOURCE_KEY = "data_source"


class OutboundPath(StrEnum):
    """The checked ways out, as named in the log and in ``refusals()``."""

    RADIO = "radio"
    FANOUT = "fanout"
    MQTT_PUBLISH = "mqtt_publish"
    HOST_REPEATER = "host_repeater"
    DM_OUTBOX = "dm_outbox"
    OPENHOP = "openhop"
    WEB_CONFIG = "web_config"
    WEB_PUSH = "web_push"
    COMPANION_BRIDGE = "companion_bridge"
    TAK_STREAM = "tak_stream"
    SPAM_SITE = "spam_site"


class LanDataRefused(BaseException):
    """LAN observer data was about to leave RTFM-EV: a bug in the caller.

    A ``BaseException``, so the many ``except Exception`` handlers around sending
    code do not turn it into "send failed, try again". Catch it by name, and only
    where the handling of one LAN message starts.
    """


_handling_lan_data: ContextVar[bool] = ContextVar("handling_lan_data", default=False)
_refusals: Counter[OutboundPath] = Counter()


@contextmanager
def handling_lan_data() -> Iterator[None]:
    """Mark this task, and all it starts, as handling LAN observer data."""
    token = _handling_lan_data.set(True)
    try:
        yield
    finally:
        _handling_lan_data.reset(token)


def is_handling_lan_data() -> bool:
    return _handling_lan_data.get()


def check_outbound(path: OutboundPath, payload: Any = None) -> None:
    """Raise ``LanDataRefused`` when this must not go out over ``path``.

    A payload without a source is our own: everything that existed before LAN
    observers has none. A source that is named must be ``OWN_RADIO``; a value
    this function does not know is refused.
    """
    if _handling_lan_data.get():
        _refuse(path, "LAN observer data is being handled")
    if payload is None:
        return
    if isinstance(payload, dict):
        source = payload.get(SOURCE_KEY, DataSource.OWN_RADIO)
    else:
        source = getattr(payload, SOURCE_KEY, DataSource.OWN_RADIO)
    if source != DataSource.OWN_RADIO:
        _refuse(path, "the payload does not come from our own radio")


def _refuse(path: OutboundPath, reason: str) -> NoReturn:
    # Counted and logged here, not in a handler: a caller may lose the exception.
    _refusals[path] += 1
    logger.error("Refused to send data out over %s: %s", path.value, reason)
    raise LanDataRefused(f"{path.value}: {reason}")


def refusals() -> dict[str, int]:
    """Refused attempts per path since the start (only paths with one)."""
    return {path.value: count for path, count in _refusals.items()}


def reset_refusals() -> None:
    """Forget the counts (tests)."""
    _refusals.clear()
