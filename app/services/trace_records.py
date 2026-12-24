"""Keep every trace that came home, and read the records from them.

Only listens to traces the user already ran: nothing here transmits.
"""

import asyncio
import logging
import time
from dataclasses import replace
from typing import Any

from app.repository.completed_traces import CompletedTraceRepository
from app.trace_scores import (
    CompletedTrace,
    TraceHop,
    TraceRecords,
    TraceSource,
    place_hops,
    score_traces,
)

logger = logging.getLogger(__name__)


def _number(value: Any) -> float | None:
    return float(value) if isinstance(value, (int, float)) else None


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) and value else None


def _hop_keys(traces: list[CompletedTrace]) -> set[str]:
    return {hop.public_key for trace in traces for hop in trace.hops if hop.public_key}


async def store_completed_trace(
    source: TraceSource,
    self_info: Any,
    hop_hash_bytes: int,
    hops: list[TraceHop],
    home_snr: Any,
) -> None:
    """Store one trace. A failure is logged and never fails the trace itself."""
    try:
        info = self_info if isinstance(self_info, dict) else {}
        # Kept with the trace, so a record survives the contact being deleted later.
        positions = await CompletedTraceRepository.current_positions(
            {hop.public_key for hop in hops if hop.public_key}
        )
        placed = []
        for hop in hops:
            spot = positions.get(hop.public_key) if hop.public_key else None
            placed.append(replace(hop, lat=spot[0], lon=spot[1]) if spot else hop)
        await CompletedTraceRepository.add(
            completed_at=int(time.time()),
            source=source,
            radio_public_key=(_text(info.get("public_key")) or "").lower() or None,
            radio_name=_text(info.get("name")),
            radio_lat=_number(info.get("adv_lat")),
            radio_lon=_number(info.get("adv_lon")),
            hop_hash_bytes=hop_hash_bytes,
            hops=placed,
            home_snr=_number(home_snr),
        )
    except Exception:
        logger.exception("Could not store a completed trace")


async def get_trace_records() -> TraceRecords:
    traces = await CompletedTraceRepository.list_since()
    positions = await CompletedTraceRepository.current_positions(_hop_keys(traces))
    return await asyncio.to_thread(
        lambda: score_traces([place_hops(trace, positions) for trace in traces])
    )


async def get_stored_trace(trace_id: int) -> CompletedTrace | None:
    trace = await CompletedTraceRepository.get(trace_id)
    if trace is None:
        return None
    return place_hops(trace, await CompletedTraceRepository.current_positions(_hop_keys([trace])))
