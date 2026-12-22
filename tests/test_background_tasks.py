"""Fire-and-forget tasks keep a reference and report their exceptions."""

import ast
import asyncio
import gc
import logging
import weakref
from pathlib import Path
from unittest.mock import patch

import pytest

from app.background_tasks import _running, run_in_background

APP_DIR = Path(__file__).resolve().parent.parent / "app"


@pytest.mark.asyncio
async def test_task_survives_garbage_collection_until_done():
    async def work():
        # Only this coroutine refers to the future it waits on, so without a
        # reference held elsewhere the task and the future are garbage.
        await asyncio.get_running_loop().create_future()

    ref = weakref.ref(run_in_background(work()))
    await asyncio.sleep(0)
    gc.collect()

    task = ref()
    assert task is not None and not task.done()
    task.cancel()
    await asyncio.wait([task])
    await asyncio.sleep(0)
    assert task not in _running


@pytest.mark.asyncio
async def test_exception_is_logged_and_the_reference_released(caplog):
    async def fails():
        raise ValueError("boom")

    with caplog.at_level(logging.ERROR, logger="app.background_tasks"):
        task = run_in_background(fails())
        await asyncio.wait([task])
        await asyncio.sleep(0)

    assert task not in _running
    assert len(caplog.records) == 1
    assert "fails" in caplog.records[0].getMessage()
    assert caplog.records[0].exc_info[1] is task.exception()


@pytest.mark.asyncio
async def test_cancelled_task_is_not_logged_as_an_error(caplog):
    task = run_in_background(asyncio.sleep(60))
    task.cancel()
    await asyncio.wait([task])
    await asyncio.sleep(0)

    assert task not in _running
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


@pytest.mark.asyncio
async def test_uses_asyncio_create_task_so_a_patched_one_is_honoured():
    seen = []

    def schedule(coro):
        seen.append(coro)
        coro.close()

    with patch("asyncio.create_task", side_effect=schedule):
        assert run_in_background(asyncio.sleep(0)) is None
    assert len(seen) == 1


def test_no_app_module_discards_a_created_task():
    """`asyncio.create_task(...)` as a bare statement leaves the event loop with
    only a weak reference to the task."""
    offenders = []
    for path in APP_DIR.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
            if (
                isinstance(node, ast.Expr)
                and isinstance(node.value, ast.Call)
                and isinstance(node.value.func, ast.Attribute)
                and node.value.func.attr in ("create_task", "ensure_future")
            ):
                offenders.append(f"{path.relative_to(APP_DIR).as_posix()}:{node.lineno}")
    assert offenders == []
