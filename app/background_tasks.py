"""Fire-and-forget asyncio tasks that cannot disappear halfway.

The event loop keeps only a weak reference to a task, so a task whose result is
discarded may be garbage-collected before it finishes.
"""

import asyncio
import logging
from collections.abc import Coroutine
from typing import Any

logger = logging.getLogger(__name__)

_running: set[asyncio.Task] = set()


def run_in_background(coro: Coroutine[Any, Any, Any]) -> asyncio.Task:
    """Start `coro` as a task, keep it alive until done, and log what it raises."""
    # Looked up on the module at call time: tests patch `asyncio.create_task`,
    # some with a stand-in that returns nothing.
    task = asyncio.create_task(coro)
    if task is not None:
        _running.add(task)
        task.add_done_callback(_finished)
    return task


def _finished(task: asyncio.Task) -> None:
    _running.discard(task)
    if task.cancelled():
        return
    exc = task.exception()
    if exc is not None:
        name = getattr(task.get_coro(), "__qualname__", task.get_name())
        logger.error("Background task %s failed", name, exc_info=exc)
