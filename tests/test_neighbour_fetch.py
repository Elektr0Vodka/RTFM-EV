"""The app's own bounded paging of a repeater's neighbour list."""

import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services import neighbour_fetch
from app.services.neighbour_fetch import (
    MAX_NEIGHBOURS_TOTAL,
    MAX_PAGES,
    fetch_neighbours,
)

KEY = "ab" * 32


def _page(total: int, entries: list[dict]) -> dict:
    return {
        "tag": "01020304",
        "neighbours_count": total,
        "results_count": len(entries),
        "neighbours": entries,
    }


def _entries(start: int, count: int) -> list[dict]:
    return [{"pubkey": f"{i:08x}", "snr": 1.0, "secs_ago": i} for i in range(start, start + count)]


def _mc(side_effect) -> MagicMock:
    mc = MagicMock()
    mc.commands.req_neighbours_sync = AsyncMock(side_effect=side_effect)
    return mc


async def _fetch(mc):
    return await fetch_neighbours(mc, KEY, timeout=10, min_timeout=5)


@pytest.mark.asyncio
async def test_honest_reply_in_one_page():
    mc = _mc([_page(3, _entries(0, 3))])

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 1
    assert result["neighbours_count"] == 3
    assert result["results_count"] == 3
    assert len(result["neighbours"]) == 3
    assert "tag" not in result


@pytest.mark.asyncio
async def test_honest_reply_over_several_pages():
    mc = _mc([_page(30, _entries(0, 14)), _page(30, _entries(14, 14)), _page(30, _entries(28, 2))])

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 3
    offsets = [c.kwargs["offset"] for c in mc.commands.req_neighbours_sync.await_args_list]
    assert offsets == [0, 14, 28]
    assert len(result["neighbours"]) == 30
    assert result["results_count"] == 30


@pytest.mark.asyncio
async def test_more_to_come_with_an_empty_page_stops_at_once():
    mc = _mc(lambda *a, **k: _page(32767, []))

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 1
    assert result["neighbours"] == []
    assert result["neighbours_count"] == MAX_NEIGHBOURS_TOTAL


@pytest.mark.asyncio
async def test_page_that_repeats_known_entries_stops():
    mc = _mc(lambda *a, **k: _page(32767, _entries(0, 1)))

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 2
    assert len(result["neighbours"]) == 1


@pytest.mark.asyncio
async def test_endless_new_entries_stop_at_the_page_cap():
    mc = _mc(lambda *a, **k: _page(32767, _entries(k["offset"], 1)))

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == MAX_PAGES
    assert len(result["neighbours"]) == MAX_PAGES


@pytest.mark.asyncio
async def test_changed_total_stops_the_paging():
    mc = _mc([_page(30, _entries(0, 14)), _page(31, _entries(14, 14))])

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 2
    assert len(result["neighbours"]) == 28
    assert result["neighbours_count"] == 30


@pytest.mark.asyncio
async def test_negative_total_counts_as_what_arrived():
    mc = _mc([_page(-5, _entries(0, 2))])

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 1
    assert result["neighbours_count"] == 2


@pytest.mark.asyncio
async def test_no_answer_returns_none():
    mc = _mc([None])

    assert await _fetch(mc) is None


@pytest.mark.asyncio
async def test_a_lost_page_is_retried_once_then_given_up():
    mc = _mc([_page(30, _entries(0, 14)), None, None])

    result = await _fetch(mc)

    assert mc.commands.req_neighbours_sync.await_count == 3
    assert len(result["neighbours"]) == 14


@pytest.mark.asyncio
async def test_overall_time_limit_returns_what_arrived(monkeypatch):
    monkeypatch.setattr(neighbour_fetch, "OVERALL_TIMEOUT_SECONDS", 0.05)

    async def answer(*_args, **kwargs):
        if kwargs["offset"] == 0:
            return _page(30, _entries(0, 14))
        await asyncio.sleep(30)

    mc = _mc(answer)

    result = await asyncio.wait_for(_fetch(mc), 5)

    assert len(result["neighbours"]) == 14
