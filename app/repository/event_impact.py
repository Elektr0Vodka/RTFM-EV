"""Reads for the before and after view of an event (``app/services/event_impact.py``).

Read only, on reader connections. A window is ``start <= timestamp < end``; the
hourly reads number the hours from ``start``. Every table and column name comes
from the fixed values here, never from a caller.
"""

from __future__ import annotations

import json
from typing import Any, Literal

from app.database import db
from app.repository.radio_identities import StatScope

HOUR = 3600

LevelSeries = Literal["noise_floor", "battery"]
_LEVELS: dict[str, tuple[str, str]] = {
    "noise_floor": ("noise_floor_samples", "noise_floor_dbm"),
    "battery": ("battery_history", "battery_mv"),
}

TelemetrySource = Literal["repeater_telemetry", "contact_telemetry", "snmp"]
_TELEMETRY_TABLES: dict[str, str] = {
    "repeater_telemetry": "repeater_telemetry_history",
    "contact_telemetry": "contact_telemetry_history",
    "snmp": "snmp_history",
}

_SAMPLE_TABLES = ("noise_floor_samples", "battery_history", "airtime_history")


async def _fetch(query: str, params: tuple) -> list[Any]:
    async with db.heavy_readonly() as conn:
        async with conn.execute(query, params) as cursor:
            return list(await cursor.fetchall())


class EventImpactRepository:
    @staticmethod
    async def radio_ids(public_key: str) -> list[int]:
        rows = await _fetch("SELECT id FROM radio_identities WHERE public_key = ?", (public_key,))
        return [int(row[0]) for row in rows]

    @staticmethod
    async def radios_in(start: int, end: int, scope: StatScope) -> set[int | None]:
        """The radios whose statistics the window holds (None: before radio tracking)."""
        where, params = scope.where()
        found: set[int | None] = set()
        for table in _SAMPLE_TABLES:
            rows = await _fetch(
                f"SELECT DISTINCT radio_identity_id FROM {table} "
                f"WHERE timestamp >= ? AND timestamp < ?{where}",
                (start, end, *params),
            )
            found.update(row[0] for row in rows)
        return found

    @staticmethod
    async def listened_hours(start: int, end: int, scope: StatScope, minutes: int) -> set[int]:
        """Hours in which radio statistics were recorded in at least ``minutes`` minutes."""
        where, params = scope.where()
        union = " UNION ALL ".join(
            f"SELECT timestamp AS ts FROM {table} WHERE timestamp >= ? AND timestamp < ?{where}"
            for table in _SAMPLE_TABLES
        )
        rows = await _fetch(
            f"SELECT (ts - ?) / {HOUR} AS hour FROM ({union}) GROUP BY hour "
            "HAVING COUNT(DISTINCT (ts - ?) / 60) >= ?",
            (start, *((start, end, *params) * len(_SAMPLE_TABLES)), start, minutes),
        )
        return {int(row["hour"]) for row in rows}

    @staticmethod
    async def packets_by_hour(start: int, end: int) -> dict[int, int]:
        rows = await _fetch(
            f"SELECT (minute_ts - ?) / {HOUR} AS hour, SUM(count) AS n FROM packet_type_minutes "
            "WHERE minute_ts >= ? AND minute_ts < ? GROUP BY hour",
            (start, start, end),
        )
        return {int(row["hour"]): int(row["n"]) for row in rows}

    @staticmethod
    async def messages_by_hour(channel_key: str, start: int, end: int) -> dict[int, int]:
        """Received messages of one channel; our own are not counted."""
        rows = await _fetch(
            f"SELECT (received_at - ?) / {HOUR} AS hour, COUNT(*) AS n FROM messages "
            "WHERE type = 'CHAN' AND conversation_key = ? AND outgoing = 0 "
            "AND received_at >= ? AND received_at < ? GROUP BY hour",
            (start, channel_key, start, end),
        )
        return {int(row["hour"]): int(row["n"]) for row in rows}

    @staticmethod
    async def level_by_hour(
        series: LevelSeries, start: int, end: int, scope: StatScope
    ) -> dict[int, float]:
        """Mean of each hour that has a sample; 0 is the radio's "no reading"."""
        table, column = _LEVELS[series]
        where, params = scope.where()
        rows = await _fetch(
            f"SELECT (timestamp - ?) / {HOUR} AS hour, AVG({column}) AS value FROM {table} "
            f"WHERE timestamp >= ? AND timestamp < ? AND {column} != 0{where} GROUP BY hour",
            (start, start, end, *params),
        )
        return {int(row["hour"]): float(row["value"]) for row in rows}

    @staticmethod
    async def has_rows(metric: str, start: int, end: int, scope: StatScope) -> bool:
        """Whether an own-radio metric has anything stored in the window."""
        if metric == "packets":
            query, params = (
                "SELECT 1 FROM packet_type_minutes WHERE minute_ts >= ? AND minute_ts < ? LIMIT 1",
                (start, end),
            )
        else:
            table, extra = {
                "noise_floor": ("noise_floor_samples", "AND noise_floor_dbm != 0"),
                "battery": ("battery_history", "AND battery_mv != 0"),
                "tx_airtime": ("airtime_history", ""),
                "rx_airtime": ("airtime_history", "AND rx_air_secs > 0"),
                "rx_errors": ("airtime_history", "AND recv_errors IS NOT NULL"),
            }[metric]
            where, scope_params = scope.where()
            query, params = (
                f"SELECT 1 FROM {table} WHERE timestamp >= ? AND timestamp < ? {extra}{where} "
                "LIMIT 1",
                (start, end, *scope_params),
            )
        return bool(await _fetch(query, params))

    @staticmethod
    async def has_messages(channel_key: str, start: int, end: int) -> bool:
        return bool(
            await _fetch(
                "SELECT 1 FROM messages WHERE type = 'CHAN' AND conversation_key = ? "
                "AND outgoing = 0 AND received_at >= ? AND received_at < ? LIMIT 1",
                (channel_key, start, end),
            )
        )

    @staticmethod
    async def direct_snr(public_key: str, start: int, end: int) -> list[tuple[int, float]]:
        """SNR of the node's adverts this radio heard directly."""
        rows = await _fetch(
            "SELECT observed_at, snr FROM link_signal WHERE subject_pubkey = ? "
            "AND observed_at >= ? AND observed_at < ? AND source = 'traffic' ORDER BY observed_at",
            (public_key, start, end),
        )
        return [(int(row["observed_at"]), float(row["snr"])) for row in rows]

    @staticmethod
    async def telemetry(
        source: TelemetrySource, public_key: str, start: int, end: int
    ) -> list[tuple[int, dict]]:
        """Stored readings of one node, oldest first."""
        rows = await _fetch(
            f"SELECT timestamp, data FROM {_TELEMETRY_TABLES[source]} "
            "WHERE public_key = ? AND timestamp >= ? AND timestamp < ? ORDER BY timestamp",
            (public_key, start, end),
        )
        found = []
        for row in rows:
            try:
                data = json.loads(row["data"])
            except (TypeError, ValueError):
                continue
            if isinstance(data, dict):
                found.append((int(row["timestamp"]), data))
        return found

    @staticmethod
    async def oldest_if_capped(source: TelemetrySource, public_key: str, cap: int) -> int | None:
        """The oldest reading of a node whose history is at the row cap: older
        ones were dropped for it. None while there is room."""
        rows = await _fetch(
            f"SELECT COUNT(*) AS n, MIN(timestamp) AS oldest FROM {_TELEMETRY_TABLES[source]} "
            "WHERE public_key = ?",
            (public_key,),
        )
        row = rows[0]
        return int(row["oldest"]) if row["oldest"] is not None and row["n"] >= cap else None
