"""Trace records: the best completed traces, read and delete. Never transmits."""

import logging

from fastapi import APIRouter, HTTPException

from app.repository.completed_traces import CompletedTraceRepository
from app.services.trace_records import get_stored_trace, get_trace_records
from app.trace_scores import CompletedTrace, TraceRecords

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/trace-records", tags=["trace-records"])


@router.get("", response_model=TraceRecords)
async def read_trace_records() -> TraceRecords:
    """The record on each board with the trace behind it. A board nobody qualifies for is absent."""
    return await get_trace_records()


@router.get("/{trace_id}", response_model=CompletedTrace)
async def read_completed_trace(trace_id: int) -> CompletedTrace:
    """One stored trace, its hops where they are known to be now."""
    trace = await get_stored_trace(trace_id)
    if trace is None:
        raise HTTPException(status_code=404, detail="Trace not found")
    return trace


@router.delete("/{trace_id}")
async def delete_completed_trace(trace_id: int) -> dict[str, bool]:
    """Forget a stored trace. The next best one takes over its records."""
    if not await CompletedTraceRepository.delete(trace_id):
        raise HTTPException(status_code=404, detail="Trace not found")
    logger.info("Deleted completed trace %d", trace_id)
    return {"deleted": True}
