"""Retention prune service: applies every per-class retention setting.

Replaces the per-table daily loops (advert events, raw packets) and the
scattered prune-on-insert / hourly prune points (telemetry, link signal). One
loop ticks every minute and runs ``prune_once`` when
``retention_prune_interval_hours`` has elapsed since the last run, so an
interval change takes effect without a restart.
"""

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable

from app.database import db
from app.perf.recorders import loops as perf_loops
from app.repository import AppSettingsRepository
from app.repository.retention import RetentionRepository
from app.repository.spam import SpamEvidenceRepository, SpamGuardConfigRepository
from app.repository.wardrive import WardriveDriveRepository
from app.services.contact_cleanup import cleanup_unused_contacts
from app.services.relay_reception import rollup_relay_history
from app.spam.evidence import retention_days as spam_evidence_days

logger = logging.getLogger(__name__)

TICK_SECONDS = 60
DAY_SECONDS = 86400

_lock = asyncio.Lock()
_task: asyncio.Task | None = None
_last_run_at: int | None = None
_last_result: dict[str, int] = {}


def _cutoff(days: int, now: int) -> int:
    return now - days * DAY_SECONDS


async def _run_step(result: dict[str, int], key: str, step: Callable[[], Awaitable[int]]) -> None:
    """Run one prune step, isolating failures so other classes still run."""
    try:
        deleted = await step()
    except Exception as e:  # noqa: BLE001 - one class must not block the rest
        logger.error("Retention prune failed for %s: %s", key, e, exc_info=True)
        return
    result[key] = result.get(key, 0) + deleted


# Full capture damaged frames: a fixed week, they only help debug a link.
RX_BAD_FRAME_RETENTION_DAYS = 7
# Packet types rollup: the chart's longest window is 31 days.
PACKET_TYPE_MINUTES_RETENTION_DAYS = 31


async def prune_once(now: int | None = None) -> dict[str, int]:
    """Apply every retention setting once and return rows deleted per class.

    A value of 0 means keep forever (or no row cap) and skips that class.
    Settings are re-read on every call.
    """
    global _last_run_at, _last_result
    async with _lock:
        now = int(now if now is not None else time.time())
        s = await AppSettingsRepository.get()
        result: dict[str, int] = {}

        # Fold complete hours of relay receptions into the long-term hourly
        # history before their raw rows can be pruned. If that fails, keep the
        # raw rows this run so no history is lost.
        rolled_up = True
        try:
            await rollup_relay_history(now)
        except Exception as e:  # noqa: BLE001 - must not block the other classes
            rolled_up = False
            logger.error("Relay history rollup failed: %s", e, exc_info=True)

        age_settings = {
            "raw_packets": s.raw_packet_retention_days,
            "advert_events": s.advert_retention_days,
            "repeater_telemetry": s.telemetry_retention_days,
            "contact_telemetry": s.telemetry_retention_days,
            "snmp": s.telemetry_retention_days,
            "link_signal": s.link_signal_retention_days,
            "noise_floor": s.noise_floor_retention_days,
            "battery": s.battery_retention_days,
            "airtime": s.airtime_retention_days,
            "companion_filter": s.airtime_retention_days,
            "link_edges": s.link_edge_retention_days,
            "packet_receptions": s.packet_reception_retention_days if rolled_up else 0,
            "relay_history": s.relay_history_retention_days,
            "device_config": s.device_history_retention_days,
            "contact_locations": s.device_history_retention_days,
            "tracker_positions": s.device_history_retention_days,
            "tracker_objects": s.device_history_retention_days,
            "rx_bad_frames": RX_BAD_FRAME_RETENTION_DAYS,
            "packet_type_minutes": PACKET_TYPE_MINUTES_RETENTION_DAYS,
            "wardrive_obs": s.wardrive_retention_days,
            "wardrive_tracks": s.wardrive_retention_days,
        }
        for key, days in age_settings.items():
            if days > 0:
                cutoff = _cutoff(days, now)
                await _run_step(
                    result,
                    key,
                    lambda key=key, cutoff=cutoff: RetentionRepository.prune_older_than(
                        key, cutoff
                    ),
                )

        if s.wardrive_retention_days > 0:
            # A drive whose rows were all pruned is gone too.
            await _run_step(result, "wardrive_drives", WardriveDriveRepository.delete_empty)

        if s.telemetry_max_rows_per_node > 0:
            for key, table in (
                ("repeater_telemetry", "repeater_telemetry_history"),
                ("contact_telemetry", "contact_telemetry_history"),
            ):
                await _run_step(
                    result,
                    key,
                    lambda table=table: RetentionRepository.cap_rows_per_node(
                        table, s.telemetry_max_rows_per_node
                    ),
                )

        await _run_step(
            result,
            "advert_paths",
            lambda: RetentionRepository.trim_advert_paths(s.advert_paths_per_contact),
        )

        if s.contact_cleanup_enabled:
            # Contacts nobody used and not heard for 30 days (off by default).
            await _run_step(result, "unused_contacts", lambda: cleanup_unused_contacts(now))

        async def _prune_spam_evidence() -> int:
            # Its own setting: Spam Guard's ``evidence_days`` (1 to 30, default 7).
            stored = await SpamGuardConfigRepository.get()
            days = spam_evidence_days(stored[1] if stored else None)
            return await SpamEvidenceRepository.prune_older_than(_cutoff(days, now))

        await _run_step(result, "spam_evidence", _prune_spam_evidence)

        if s.message_retention_days > 0:
            linked_raw: list[int] = []

            async def _prune_messages() -> int:
                messages, raw = await RetentionRepository.prune_messages_older_than(
                    _cutoff(s.message_retention_days, now)
                )
                linked_raw.append(raw)
                return messages

            await _run_step(result, "messages", _prune_messages)
            if linked_raw:
                result["messages_raw_packets"] = linked_raw[0]

        if sum(result.values()) > 0:
            try:
                await RetentionRepository.incremental_vacuum()
            except Exception as e:  # noqa: BLE001 - space reclaim is best-effort
                logger.warning("incremental_vacuum after retention prune failed: %s", e)

        # Keep planner statistics current as tables grow and shrink.
        await db.optimize()

        deleted = {k: v for k, v in result.items() if v}
        if deleted:
            logger.info("Retention prune deleted rows: %s", deleted)

        _last_run_at = now
        _last_result = result
        return result


def status() -> dict:
    """Last run time (unix seconds, or None) and its per-class result."""
    return {"last_run_at": _last_run_at, "last_result": dict(_last_result)}


def is_due(now: float, interval_hours: int) -> bool:
    return _last_run_at is None or now - _last_run_at >= interval_hours * 3600


async def _loop() -> None:
    # First run shortly after startup, then whenever the interval has elapsed.
    while True:
        try:
            await asyncio.sleep(TICK_SECONDS)
            with perf_loops.tick("retention_pruner", TICK_SECONDS):
                settings = await AppSettingsRepository.get()
                if is_due(time.time(), settings.retention_prune_interval_hours):
                    await prune_once()
        except asyncio.CancelledError:
            logger.info("Retention prune task cancelled")
            break
        except Exception as e:
            logger.error("Error in retention prune loop: %s", e, exc_info=True)


def start_retention_prune() -> None:
    global _task
    if _task is None or _task.done():
        _task = asyncio.create_task(_loop())
        logger.info("Started retention prune loop")


async def stop_retention_prune() -> None:
    global _task
    if _task and not _task.done():
        _task.cancel()
        try:
            await _task
        except asyncio.CancelledError:
            pass
        _task = None
        logger.info("Stopped retention prune loop")
