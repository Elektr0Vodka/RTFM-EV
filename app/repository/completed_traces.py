import json
import logging
from dataclasses import asdict

from app.contact_location import effective_latlon
from app.database import db
from app.repository.settings import AppSettingsRepository
from app.trace_scores import CompletedTrace, Position, TraceHop, TraceSource

logger = logging.getLogger(__name__)

_COLUMNS = (
    "id, completed_at, source, radio_public_key, radio_name, radio_lat, radio_lon, "
    "hop_hash_bytes, hops, home_snr"
)
_KEYS_PER_QUERY = 500


def _row_to_trace(row) -> CompletedTrace | None:
    data = dict(row)
    try:
        data["hops"] = [TraceHop(**hop) for hop in json.loads(data["hops"])]
    except (json.JSONDecodeError, TypeError):
        logger.warning("completed_traces row %s has unreadable hops", data["id"])
        return None
    return CompletedTrace(**data)


class CompletedTraceRepository:
    """Traces that came home: Trace page path traces and direct traces to one node."""

    @staticmethod
    async def add(
        *,
        completed_at: int,
        source: TraceSource,
        radio_public_key: str | None,
        radio_name: str | None,
        radio_lat: float | None,
        radio_lon: float | None,
        hop_hash_bytes: int,
        hops: list[TraceHop],
        home_snr: float | None,
    ) -> None:
        async with db.tx() as conn:
            async with conn.execute(
                "INSERT INTO completed_traces (completed_at, source, radio_public_key, "
                "radio_name, radio_lat, radio_lon, hop_hash_bytes, hops, home_snr) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    completed_at,
                    source,
                    radio_public_key,
                    radio_name,
                    radio_lat,
                    radio_lon,
                    hop_hash_bytes,
                    json.dumps([asdict(hop) for hop in hops]),
                    home_snr,
                ),
            ):
                pass

    @staticmethod
    async def list_since(since: int = 0) -> list[CompletedTrace]:
        """Every trace completed at or after ``since`` (unix seconds), oldest first.

        ``app.trace_scores.trace_legs`` splits one into directed links with their SNR.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM completed_traces WHERE completed_at >= ? "
                "ORDER BY completed_at, id",
                (since,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [trace for row in rows if (trace := _row_to_trace(row)) is not None]

    @staticmethod
    async def get(trace_id: int) -> CompletedTrace | None:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT {_COLUMNS} FROM completed_traces WHERE id = ?", (trace_id,)
            ) as cursor:
                row = await cursor.fetchone()
        return _row_to_trace(row) if row else None

    @staticmethod
    async def delete(trace_id: int) -> bool:
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM completed_traces WHERE id = ?", (trace_id,)
            ) as cursor:
                return cursor.rowcount > 0

    @staticmethod
    async def current_positions(public_keys: set[str]) -> dict[str, Position]:
        """Where these contacts are now, by the app's own rule for hand-set locations."""
        manual_first = (await AppSettingsRepository.get()).manual_location_first
        keys = sorted(public_keys)
        positions: dict[str, Position] = {}
        async with db.readonly() as conn:
            for start in range(0, len(keys), _KEYS_PER_QUERY):
                chunk = keys[start : start + _KEYS_PER_QUERY]
                async with conn.execute(
                    "SELECT public_key, lat, lon, manual_lat, manual_lon FROM contacts "
                    f"WHERE public_key IN ({','.join('?' * len(chunk))})",
                    chunk,
                ) as cursor:
                    rows = await cursor.fetchall()
                for key, lat, lon, manual_lat, manual_lon in rows:
                    spot = effective_latlon(lat, lon, manual_lat, manual_lon, manual_first)
                    if spot:
                        positions[key] = spot
        return positions
