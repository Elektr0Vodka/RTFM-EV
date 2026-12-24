"""Write a contact's routing override back when the radio replaced it.

The radio stores a new route for a contact every time that contact returns a
path, also when a routing override is set. The PATH_UPDATE push only carries the
public key, so the route the radio has now is read back from its contact table
and compared with the override. The comparison notes when the route was replaced,
and for a contact with ``route_keep`` it writes the override back.

Everything here is a local read or write on the radio; nothing is transmitted.

Guards:
- one check at a time per contact, and at most one per ``CHECK_INTERVAL_SECONDS``.
  Requests in between are combined into one check at the end of the interval.
- nothing is read or written while the radio is disconnected.
- only a contact the radio has in its table is written, so a write-back never
  adds a contact.
- a radio that already has the override is left alone.
"""

import asyncio
import logging
import time

from meshcore import EventType

from app.background_tasks import run_in_background
from app.path_utils import normalize_contact_route
from app.repository import ContactRepository
from app.services.radio_runtime import radio_runtime as radio_manager
from app.websocket import broadcast_event

logger = logging.getLogger(__name__)

CHECK_INTERVAL_SECONDS = 60.0

# public key -> time of the path update that asked for the check (None: no path update)
_requested: dict[str, int | None] = {}
_running: set[str] = set()
_next_check_at: dict[str, float] = {}


def request_check(public_key: str, *, path_updated_at: int | None = None) -> None:
    """Compare the radio's route with the override soon, in the background."""
    key = public_key.lower()
    _requested[key] = path_updated_at if path_updated_at is not None else _requested.get(key)
    if key in _running:
        return
    _running.add(key)
    run_in_background(_run(key))


async def _run(key: str) -> None:
    try:
        while key in _requested:
            wait = _next_check_at.get(key, 0.0) - time.monotonic()
            if wait > 0:
                await asyncio.sleep(wait)
            path_updated_at = _requested.pop(key, None)
            try:
                await _check(key, path_updated_at)
            except Exception:
                logger.warning("Route check failed for %s", key[:12], exc_info=True)
    finally:
        _running.discard(key)
        _requested.pop(key, None)
        now = time.monotonic()
        for old in [k for k, at in _next_check_at.items() if at <= now]:
            del _next_check_at[old]


def _comparable(path: object, path_len: object, hash_mode: object) -> tuple[str, int, int]:
    route = normalize_contact_route(path, path_len, hash_mode)  # type: ignore[arg-type]
    # Flood and direct have no hops, so their hop width means nothing.
    return route if route[1] > 0 else ("", route[1], 0)


async def _check(key: str, path_updated_at: int | None) -> None:
    contact = await ContactRepository.get_by_key(key)
    if contact is None or not contact.has_route_override() or not radio_manager.is_connected:
        return

    replaced_at: int | None = None
    written_back_at: int | None = None
    async with radio_manager.radio_operation("kept_route_check") as mc:
        # Read again: the override can be changed or forgotten while we waited.
        contact = await ContactRepository.get_by_key(key)
        if contact is None or not contact.has_route_override():
            return
        _next_check_at[key] = time.monotonic() + CHECK_INTERVAL_SECONDS

        result = await mc.commands.get_contact_by_key(bytes.fromhex(key))
        if result is None or result.type == EventType.ERROR:
            logger.debug("No contact record from the radio for %s, not writing", key[:12])
            return
        record = result.payload
        if str(record.get("public_key", "")).lower() != key:
            logger.warning("Radio answered with another contact than %s", key[:12])
            return

        kept_path, kept_len, kept_mode = contact.effective_route_tuple()
        current = _comparable(
            record.get("out_path"), record.get("out_path_len"), record.get("out_path_hash_mode")
        )
        if current == _comparable(kept_path, kept_len, kept_mode):
            return
        # No route on the radio is our own reset before a flood retry, not a new route.
        if current[1] >= 0:
            replaced_at = path_updated_at or int(time.time())

        if contact.route_keep:
            # The radio's own record with only the route changed.
            written = await mc.commands.add_contact(
                {
                    **record,
                    "out_path": kept_path,
                    "out_path_len": kept_len,
                    "out_path_hash_mode": kept_mode,
                }
            )
            if written is None or written.type == EventType.ERROR:
                logger.warning(
                    "Failed to write the kept route back for %s: %s",
                    key[:12],
                    written.payload if written is not None else "no response",
                )
            else:
                written_back_at = int(time.time())
                logger.info("Wrote the kept route back for %s", key[:12])

        if replaced_at is None and written_back_at is None:
            return
        # Still inside the radio operation, so a forget cannot run in between.
        await ContactRepository.record_route_check(
            key, replaced_at=replaced_at, written_back_at=written_back_at
        )

    updated = await ContactRepository.get_by_key(key)
    if updated is not None:
        broadcast_event("contact", updated.model_dump())
