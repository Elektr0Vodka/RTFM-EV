"""Repository for ``packet_type_minutes`` (migration _181), the Packet types rollup.

One row per (minute, payload type, route, path hash size) holding how many
packets were stored in ``raw_packets`` in that minute. ``raw_packets`` keeps
one row per payload, so a copy heard again through another repeater counts
once here too. The Mesh Health "Packet types" chart reads this table; a day of
attack-level traffic is millions of ``raw_packets`` rows, too slow to group on
every refresh.

The hash size is read from the path byte in the packet bytes, not from
``raw_packets.hop_byte_width``: that column is 0 for a packet heard with no
hops yet, while the path byte still carries the hash mode the sender chose.
"""

from __future__ import annotations

import json

import aiosqlite

from app.database import db

# Bytes per path hash from the path byte: the byte after the header, or after
# the four transport codes on a transport route. Its upper two bits are the
# hash mode (0 = 1 byte, 1 = 2, 2 = 3, 3 reserved); the first hex digit holds
# them, so the digit's position in "0123456789ABCDEF" divided by 4 is the mode.
# 0 when the route is not known or the packet is too short. Migration _181
# keeps a frozen copy for its fill.
HASH_SIZE_SQL = """
    CASE (
        CASE
            WHEN route_type IN ('Flood', 'Direct') AND length(data) >= 2
                THEN (instr('0123456789ABCDEF', substr(hex(substr(data, 2, 1)), 1, 1)) - 1) / 4
            WHEN route_type IN ('TransportFlood', 'TransportDirect') AND length(data) >= 6
                THEN (instr('0123456789ABCDEF', substr(hex(substr(data, 6, 1)), 1, 1)) - 1) / 4
        END
    ) WHEN 0 THEN 1 WHEN 1 THEN 2 WHEN 2 THEN 3 ELSE 0 END
"""

_ADD_PACKET_SQL = f"""
    INSERT INTO packet_type_minutes (minute_ts, payload_type, route_type, hash_size, count)
    SELECT
        timestamp - timestamp % 60,
        COALESCE(payload_type, 'UNKNOWN'),
        COALESCE(route_type, 'Unknown'),
        {HASH_SIZE_SQL},
        1
    FROM raw_packets
    WHERE id = ?
    ON CONFLICT (minute_ts, payload_type, route_type, hash_size)
        DO UPDATE SET count = count + 1
"""


class PacketTypeMinutesRepository:
    @staticmethod
    async def add_packet(conn: aiosqlite.Connection, raw_packet_id: int) -> None:
        """Count a newly stored ``raw_packets`` row, inside the caller's transaction."""
        await conn.execute(_ADD_PACKET_SQL, (raw_packet_id,))

    @staticmethod
    async def hours_with_deleted_packets(hours: list[int]) -> set[int]:
        """The hours (given by their start) that counted more packets than ``raw_packets``
        still holds: retention, maintenance or a deleted message took some of them."""
        if not hours:
            return set()
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT hour.value AS hour FROM json_each(?) AS hour
                WHERE (
                    SELECT COALESCE(SUM(count), 0) FROM packet_type_minutes
                    WHERE minute_ts >= hour.value AND minute_ts < hour.value + 3600
                ) > (
                    SELECT COUNT(*) FROM raw_packets
                    WHERE timestamp >= hour.value AND timestamp < hour.value + 3600
                )
                """,
                (json.dumps(hours),),
            ) as cursor:
                return {int(row["hour"]) for row in await cursor.fetchall()}

    @staticmethod
    async def window(start_ts: int, end_ts: int, bucket_seconds: int) -> dict:
        """Counts per bucket, payload type, route and hash size.

        The window starts at the minute that holds ``start_ts`` (the rollup has
        no finer time) and ends before ``end_ts``. Buckets are
        ``bucket_seconds`` long from that start; the last one may be cut short.
        """
        start = start_ts - start_ts % 60
        size = max(60, bucket_seconds)
        bucket_count = max(1, -(-(end_ts - start) // size))
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT
                    (minute_ts - :start) / :size AS bucket,
                    payload_type, route_type, hash_size,
                    SUM(count) AS count
                FROM packet_type_minutes
                WHERE minute_ts >= :start AND minute_ts < :end
                GROUP BY bucket, payload_type, route_type, hash_size
                ORDER BY bucket, payload_type, route_type, hash_size
                """,
                {"start": start, "end": end_ts, "size": size},
            ) as cursor:
                rows = await cursor.fetchall()

        cells = [
            {
                "bucket": min(bucket_count - 1, int(row["bucket"])),
                "payload_type": row["payload_type"],
                "route_type": row["route_type"],
                "hash_size": int(row["hash_size"]),
                "count": int(row["count"]),
            }
            for row in rows
        ]
        return {
            "start_ts": start,
            "end_ts": end_ts,
            "bucket_seconds": size,
            "bucket_count": bucket_count,
            "total_packets": sum(cell["count"] for cell in cells),
            "cells": cells,
        }
