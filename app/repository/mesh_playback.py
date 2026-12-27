"""Reads for playing back the stored flood copies (``app/services/mesh_playback.py``).

Read only, on reader connections, and always a part of the table: a range of
``packet_receptions`` by ``observed_at`` with a limit.
"""

from __future__ import annotations

import json
from dataclasses import dataclass

from app.database import db

MINUTE = 60
_SAMPLE_TABLES = ("noise_floor_samples", "battery_history", "airtime_history")


@dataclass(frozen=True)
class FloodCopyRow:
    observed_at: int
    raw_packet_id: int
    payload_type: str
    hash_size: int
    path_hex: str | None
    data: bytes | None
    """The stored packet of an advert, which names its sender."""


class MeshPlaybackRepository:
    @staticmethod
    async def sampled_minutes(start: int, end: int) -> set[int]:
        """Minutes (``unix // 60``) in ``[start, end)`` with a statistic of our radio: it
        answered, so the app was listening."""
        union = " UNION ".join(
            f"SELECT timestamp / {MINUTE} AS m FROM {table} WHERE timestamp >= ? AND timestamp < ?"
            for table in _SAMPLE_TABLES
        )
        async with db.heavy_readonly() as conn:
            async with conn.execute(union, (start, end) * len(_SAMPLE_TABLES)) as cursor:
                return {int(row["m"]) for row in await cursor.fetchall()}

    @staticmethod
    async def heard_minutes(start: int, end: int) -> set[int]:
        """Minutes in ``[start, end)`` in which a flood copy came in."""
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                f"SELECT DISTINCT observed_at / {MINUTE} AS m FROM packet_receptions "
                "WHERE observed_at >= ? AND observed_at < ?",
                (start, end),
            ) as cursor:
                return {int(row["m"]) for row in await cursor.fetchall()}

    @staticmethod
    async def flood_copies(start: int, end: int, limit: int) -> list[FloodCopyRow]:
        """The first ``limit`` copies in ``[start, end)``, oldest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT p.observed_at, p.raw_packet_id, p.payload_type, p.hash_size, p.path_hex, "
                "r.data AS data FROM packet_receptions p "
                "LEFT JOIN raw_packets r ON p.payload_type = 'ADVERT' AND r.id = p.raw_packet_id "
                "WHERE p.observed_at >= ? AND p.observed_at < ? "
                "ORDER BY p.observed_at LIMIT ?",
                (start, end, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            FloodCopyRow(
                observed_at=int(row["observed_at"]),
                raw_packet_id=int(row["raw_packet_id"] or 0),
                payload_type=row["payload_type"],
                hash_size=int(row["hash_size"]),
                path_hex=row["path_hex"],
                data=bytes(row["data"]) if row["data"] is not None else None,
            )
            for row in rows
        ]

    @staticmethod
    async def logged_links(raw_packet_ids: list[int]) -> dict[int, list[tuple[str, str]]]:
        """The links the link log has for each of these packets."""
        found: dict[int, list[tuple[str, str]]] = {}
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT DISTINCT raw_packet_id, a_pubkey, b_pubkey FROM link_edge_events "
                "WHERE raw_packet_id IN (SELECT value FROM json_each(?))",
                (json.dumps(sorted(set(raw_packet_ids))),),
            ) as cursor:
                for row in await cursor.fetchall():
                    found.setdefault(int(row["raw_packet_id"]), []).append(
                        (row["a_pubkey"], row["b_pubkey"])
                    )
        return found
