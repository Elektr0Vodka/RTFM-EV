"""Repository for ``repeater_declared_regions`` (migration _180, plan 37 Scope audit).

One row per repeater: the last region answer it gave to a request the user
started. Written only from code paths that already received such an answer;
nothing here asks a repeater for its regions.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Literal

from app.database import db

logger = logging.getLogger(__name__)

DeclaredSource = Literal["cli", "anon"]


@dataclass(frozen=True)
class DeclaredRegion:
    name: str
    depth: int
    flood_allowed: bool
    is_home: bool


@dataclass(frozen=True)
class DeclaredRegions:
    public_key: str
    source: DeclaredSource
    regions: tuple[DeclaredRegion, ...]
    truncated: bool
    fetched_at: int


def _row_to_declared(row) -> DeclaredRegions:
    try:
        raw = json.loads(row["regions"])
    except (TypeError, ValueError):
        raw = []
    regions = tuple(
        DeclaredRegion(
            name=str(entry.get("name")),
            depth=int(entry.get("depth") or 0),
            flood_allowed=bool(entry.get("flood_allowed")),
            is_home=bool(entry.get("is_home")),
        )
        for entry in raw
        if isinstance(entry, dict) and entry.get("name")
    )
    return DeclaredRegions(
        public_key=row["public_key"],
        source="anon" if row["source"] == "anon" else "cli",
        regions=regions,
        truncated=bool(row["truncated"]),
        fetched_at=int(row["fetched_at"]),
    )


class RepeaterDeclaredRegionsRepository:
    @staticmethod
    async def upsert(
        public_key: str,
        source: DeclaredSource,
        regions: list[DeclaredRegion],
        truncated: bool,
        fetched_at: int,
    ) -> bool:
        """Store a repeater's latest region answer, replacing the previous one.

        An empty list is not an answer (no reply), so it is ignored. Never
        raises: the answer already reached the caller, storing it is extra.
        Returns True when stored.
        """
        if not regions:
            return False
        blob = json.dumps(
            [
                {
                    "name": r.name,
                    "depth": r.depth,
                    "flood_allowed": r.flood_allowed,
                    "is_home": r.is_home,
                }
                for r in regions
            ]
        )
        try:
            async with db.tx() as conn:
                async with conn.execute(
                    """
                    INSERT INTO repeater_declared_regions
                        (public_key, source, regions, truncated, fetched_at)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(public_key) DO UPDATE SET
                        source = excluded.source,
                        regions = excluded.regions,
                        truncated = excluded.truncated,
                        fetched_at = excluded.fetched_at
                    """,
                    (public_key.lower(), source, blob, 1 if truncated else 0, fetched_at),
                ):
                    pass
        except Exception:
            logger.warning("Storing declared regions for %s failed", public_key[:12], exc_info=True)
            return False
        return True

    @staticmethod
    async def get(public_key: str) -> DeclaredRegions | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, source, regions, truncated, fetched_at "
                "FROM repeater_declared_regions WHERE public_key = ?",
                (public_key.lower(),),
            ) as cursor:
                row = await cursor.fetchone()
        return _row_to_declared(row) if row is not None else None

    @staticmethod
    async def get_all() -> list[DeclaredRegions]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, source, regions, truncated, fetched_at "
                "FROM repeater_declared_regions"
            ) as cursor:
                rows = await cursor.fetchall()
        return [_row_to_declared(row) for row in rows]
