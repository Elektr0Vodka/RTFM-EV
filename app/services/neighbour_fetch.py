"""Bounded paging of a repeater's neighbour list.

A list longer than one reply arrives in pages. The app asks for the pages itself,
with a fixed limit on pages, on the claimed total and on the time taken, so one
read always ends. Use this instead of ``mc.commands.fetch_all_neighbours``.
"""

import asyncio
import logging
from typing import Any

from meshcore import MeshCore

logger = logging.getLogger(__name__)

# Firmware keeps at most 50 neighbours and fits 14 (4 byte prefixes) in a reply,
# so a real list needs 4 pages.
MAX_PAGES = 8
# Upper bound for the total a repeater reports.
MAX_NEIGHBOURS_TOTAL = 512
# For the whole read, all pages together. The radio is held while it runs.
OVERALL_TIMEOUT_SECONDS = 90.0
# Later pages get more time: the requests are close together and the replies big.
_NEXT_PAGE_EXTRA_TIMEOUT = 25


async def fetch_neighbours(
    mc: MeshCore,
    public_key: str,
    *,
    timeout: float,
    min_timeout: float = 0,
) -> dict[str, Any] | None:
    """Fetch a repeater's neighbour list.

    Returns ``{"neighbours_count", "results_count", "neighbours"}`` with what
    arrived, or None when the first request got no answer.
    """
    neighbours: list[dict[str, Any]] = []
    seen: set[str] = set()
    total: int | None = None
    reported = False
    offset = 0

    async def request(page_min_timeout: float) -> dict[str, Any] | None:
        return await mc.commands.req_neighbours_sync(
            public_key,
            count=255,
            offset=offset,
            order_by=0,
            pubkey_prefix_length=4,
            # The library types these as int, it takes floats as well.
            timeout=timeout,  # type: ignore[arg-type]
            min_timeout=page_min_timeout,  # type: ignore[arg-type]
        )

    try:
        async with asyncio.timeout(OVERALL_TIMEOUT_SECONDS):
            for page_number in range(MAX_PAGES):
                if page_number == 0:
                    page = await request(min_timeout)
                    if page is None:
                        return None
                else:
                    page = await request(min_timeout + _NEXT_PAGE_EXTRA_TIMEOUT)
                    if page is None:
                        page = await request(min_timeout + _NEXT_PAGE_EXTRA_TIMEOUT)
                    if page is None:
                        break

                entries = page.get("neighbours") or []
                claimed = page.get("neighbours_count")
                reported = reported or claimed is not None
                claimed = len(entries) if claimed is None else claimed
                claimed = max(0, min(int(claimed), MAX_NEIGHBOURS_TOTAL))
                changed = total is not None and claimed != total
                if total is None:
                    total = claimed

                offset += len(entries)
                added = 0
                for entry in entries:
                    key = entry.get("pubkey", "")
                    if key in seen:
                        continue
                    seen.add(key)
                    neighbours.append(entry)
                    added += 1

                if changed or added == 0 or offset >= total:
                    break
    except TimeoutError:
        if total is None:
            return None
        logger.info(
            "Neighbour read from %s stopped after %.0f s with %d of %d entries",
            public_key[:12],
            OVERALL_TIMEOUT_SECONDS,
            len(neighbours),
            total,
        )

    if total is None:
        return None
    result: dict[str, Any] = {"results_count": len(neighbours), "neighbours": neighbours}
    if reported:
        result["neighbours_count"] = max(total, len(neighbours))
    return result
