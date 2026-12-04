"""Storage for the observer poll reading ingest (migration _174).

Accepted readings go to ``repeater_telemetry_history`` like any other
telemetry; these tables only hold the replay marks and what is known about
each observer (its verified polling-key binding and reading counts).
"""

from __future__ import annotations

import json
from typing import Any

from app.database import db


class ObserverPollRepository:
    @staticmethod
    async def store_binding(
        origin_id: str, name: str, poll_key: str, timestamp: str, received_at: int
    ) -> bool:
        """Keep the newest verified binding per observer. Returns True when stored."""
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT binding_timestamp FROM observer_poll_observers WHERE origin_id = ?",
                (origin_id,),
            ) as cursor:
                row = await cursor.fetchone()
            current = row["binding_timestamp"] if row else None
            if current is not None and timestamp <= current:
                return False
            async with conn.execute(
                """
                INSERT INTO observer_poll_observers
                    (origin_id, name, poll_key, binding_timestamp, binding_received_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(origin_id) DO UPDATE SET
                    name = CASE WHEN excluded.name != '' THEN excluded.name ELSE name END,
                    poll_key = excluded.poll_key,
                    binding_timestamp = excluded.binding_timestamp,
                    binding_received_at = excluded.binding_received_at
                """,
                (origin_id, name, poll_key, timestamp, received_at),
            ):
                pass
        return True

    @staticmethod
    async def get_bound_poll_key(origin_id: str) -> str | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT poll_key FROM observer_poll_observers WHERE origin_id = ?",
                (origin_id,),
            ) as cursor:
                row = await cursor.fetchone()
        return row["poll_key"] if row else None

    @staticmethod
    async def accept_reading(
        *,
        origin_id: str,
        origin_name: str,
        node_id: str,
        sampled_at: str,
        timestamp: int,
        data: dict[str, Any],
    ) -> bool:
        """Store a verified reading unless it is a replay. Returns True when stored.

        The replay check and the writes share one transaction, so the same
        reading arriving over two brokers at once is stored once.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT sampled_at FROM observer_poll_targets WHERE origin_id = ? AND node_id = ?",
                (origin_id, node_id),
            ) as cursor:
                row = await cursor.fetchone()
            if row is not None and sampled_at <= row["sampled_at"]:
                return False
            async with conn.execute(
                """
                INSERT INTO observer_poll_targets (origin_id, node_id, sampled_at)
                VALUES (?, ?, ?)
                ON CONFLICT(origin_id, node_id) DO UPDATE SET sampled_at = excluded.sampled_at
                """,
                (origin_id, node_id, sampled_at),
            ):
                pass
            async with conn.execute(
                "INSERT INTO repeater_telemetry_history (public_key, timestamp, data) "
                "VALUES (?, ?, ?)",
                (node_id, timestamp, json.dumps(data)),
            ):
                pass
            async with conn.execute(
                """
                INSERT INTO observer_poll_observers
                    (origin_id, name, readings_accepted, last_reading_at)
                VALUES (?, ?, 1, ?)
                ON CONFLICT(origin_id) DO UPDATE SET
                    name = CASE WHEN excluded.name != '' THEN excluded.name ELSE name END,
                    readings_accepted = readings_accepted + 1,
                    last_reading_at = MAX(COALESCE(last_reading_at, 0), excluded.last_reading_at)
                """,
                (origin_id, origin_name, timestamp),
            ):
                pass
        return True

    @staticmethod
    async def list_observers() -> list[dict[str, Any]]:
        """Every known observer, newest reading first."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT o.origin_id, o.name, o.poll_key, o.binding_timestamp,
                       o.binding_received_at, o.readings_accepted, o.last_reading_at,
                       (SELECT COUNT(*) FROM observer_poll_targets t
                        WHERE t.origin_id = o.origin_id) AS target_count
                FROM observer_poll_observers o
                ORDER BY COALESCE(o.last_reading_at, 0) DESC, o.origin_id
                """
            ) as cursor:
                rows = await cursor.fetchall()
        return [dict(row) for row in rows]
