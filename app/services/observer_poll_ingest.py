"""Ingest of signed observer poll readings into the repeater telemetry history.

Receive only: nothing here transmits on RF or publishes to MQTT. The MQTT
subscriber (``app/fanout/observer_poll.py``) hands every message here; the wire
format and signature rules live in ``app/services/observer_poll_format.py``.

A reading is stored when, in order:

1. it parses strictly and is a reading (``parse_strict``, ``check_reading``:
   field shapes, the node-key signature, ``sampled_at`` freshness);
2. its observer is on the subscriber's allowlist, when one is set;
3. the polled repeater is a known repeater or room server contact (the history
   table belongs to contacts);
4. its ``sampled_at`` is newer than the last stored one for that observer and
   repeater (replay rule).

The row gets ``source: "observer_poll"`` and an ``observer`` object with the
provenance (observer key and name, the observer's SNR / RSSI to the repeater,
the access the repeater granted, and whether the polling key is backed by a
verified binding).
"""

from __future__ import annotations

import logging
import time
from typing import Any

from app.models import CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM
from app.repository import ContactRepository
from app.repository.observer_poll import ObserverPollRepository
from app.services.observer_poll_format import (
    ParseError,
    check_binding,
    check_reading,
    message_kind,
    parse_strict,
    reading_to_history_data,
)

logger = logging.getLogger(__name__)

OBSERVER_POLL_SOURCE = "observer_poll"

# Largest message read; the firmware caps a reading at 1680 bytes.
MAX_PAYLOAD_BYTES = 8192

# Outcomes returned by ingest_message (also the counter names).
STORED = "stored"
BINDING_STORED = "binding_stored"
BINDING_NOT_NEWER = "binding_not_newer"
REJECTED = "rejected"
IGNORED_KIND = "ignored_kind"
NOT_ALLOWED = "observer_not_allowed"
UNKNOWN_TARGET = "unknown_target"
REPLAY = "replay"


def _poll_key_status(reading_key: str | None, bound_key: str | None) -> str:
    """``verified`` when the observer's binding names this polling key, else ``unverified``.

    ``none`` when the reading names no key. A binding may arrive after the
    first readings (the standard asks to show such a key as unverified, not
    to drop the reading).
    """
    if not reading_key:
        return "none"
    return "verified" if bound_key and bound_key == reading_key.lower() else "unverified"


def _observer_info(reading: Any, poll_key_status: str) -> dict[str, Any]:
    r = reading.reading
    info: dict[str, Any] = {
        "origin_id": reading.origin_id,
        "name": reading.origin_name,
        "method": reading.method,
        "poll_key_status": poll_key_status,
    }
    for key in ("snr", "rssi", "reply_hops", "access", "key", "requested"):
        if key in r:
            info[key] = r[key]
    if "poll_key" in r:
        info["poll_key"] = r["poll_key"].lower()
    return info


async def ingest_message(
    payload: bytes | str,
    *,
    allowed_observers: frozenset[str] | None = None,
    now: float | None = None,
) -> tuple[str, str | None]:
    """Handle one MQTT message. Returns ``(outcome, reason)``; never raises on bad input."""
    if len(payload) > MAX_PAYLOAD_BYTES:
        return REJECTED, "message too large"
    try:
        msg = parse_strict(payload)
    except ParseError as e:
        return REJECTED, f"not strict JSON: {e}"

    kind = message_kind(msg)
    clock = now if now is not None else time.time()

    if kind == "binding":
        binding, reason = check_binding(msg, now=clock)
        if binding is None:
            return REJECTED, reason
        if allowed_observers and binding.origin_id not in allowed_observers:
            return NOT_ALLOWED, None
        stored = await ObserverPollRepository.store_binding(
            binding.origin_id,
            binding.origin_name,
            binding.poll_key,
            binding.timestamp,
            int(clock),
        )
        return (BINDING_STORED if stored else BINDING_NOT_NEWER), None

    if kind != "reading":
        # Claims (.../polling) and anything else are not used.
        return IGNORED_KIND, None

    reading, reason = check_reading(msg, now=clock)
    if reading is None:
        return REJECTED, reason
    if allowed_observers and reading.origin_id not in allowed_observers:
        return NOT_ALLOWED, None

    contact = await ContactRepository.get_by_key(reading.node_id)
    if contact is None or contact.type not in (CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM):
        return UNKNOWN_TARGET, None

    bound = await ObserverPollRepository.get_bound_poll_key(reading.origin_id)
    data = reading_to_history_data(reading)
    data["source"] = OBSERVER_POLL_SOURCE
    data["observer"] = _observer_info(
        reading, _poll_key_status(reading.reading.get("poll_key"), bound)
    )
    stored = await ObserverPollRepository.accept_reading(
        origin_id=reading.origin_id,
        origin_name=reading.origin_name,
        node_id=reading.node_id,
        sampled_at=reading.sampled_at,
        timestamp=reading.sampled_at_epoch,
        data=data,
    )
    if not stored:
        return REPLAY, None
    logger.info(
        "Observer poll: stored %s reading of %s from observer %s",
        reading.method,
        contact.name or reading.node_id[:12],
        reading.origin_name or reading.origin_id[:12],
    )
    return STORED, None
