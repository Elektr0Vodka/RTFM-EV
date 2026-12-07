import aiosqlite

# Days of stored packets copied into the rollup; the chart's longest window.
BACKFILL_DAYS = 31

# Bytes per path hash from the path byte: the byte after the header, or after
# the four transport codes on a transport route. Its upper two bits are the
# hash mode (0 = 1 byte, 1 = 2, 2 = 3, 3 reserved); the first hex digit holds
# them, so the digit's position in "0123456789ABCDEF" divided by 4 is the mode.
# A frozen copy of HASH_SIZE_SQL in app/repository/packet_type_minutes.py.
_HASH_SIZE_SQL = """
    CASE (
        CASE
            WHEN route_type IN ('Flood', 'Direct') AND length(data) >= 2
                THEN (instr('0123456789ABCDEF', substr(hex(substr(data, 2, 1)), 1, 1)) - 1) / 4
            WHEN route_type IN ('TransportFlood', 'TransportDirect') AND length(data) >= 6
                THEN (instr('0123456789ABCDEF', substr(hex(substr(data, 6, 1)), 1, 1)) - 1) / 4
        END
    ) WHEN 0 THEN 1 WHEN 1 THEN 2 WHEN 2 THEN 3 ELSE 0 END
"""


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``packet_type_minutes``, the Mesh Health "Packet types" rollup.

    One row per (minute, payload type, route, path hash size) with the number
    of stored packets. The chart reads these instead of scanning
    ``raw_packets``, which took tens of seconds for a day of attack-level
    traffic (millions of rows). Ingest adds to it in the transaction that
    stores a new ``raw_packets`` row; the retention pruner drops rows older
    than 31 days.

    Filled once from the stored ``raw_packets`` of the last 31 days.
    Idempotent: ``CREATE ... IF NOT EXISTS``, and the fill only runs while the
    table is empty. Skipped when ``raw_packets`` is missing or lacks a column
    it reads (a partial schema).
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS packet_type_minutes (
            minute_ts INTEGER NOT NULL,
            payload_type TEXT NOT NULL,
            route_type TEXT NOT NULL,
            hash_size INTEGER NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (minute_ts, payload_type, route_type, hash_size)
        ) WITHOUT ROWID
        """
    )
    # Fill only from a raw_packets table that has the columns read below.
    cursor = await conn.execute("PRAGMA table_info(raw_packets)")
    columns = {row[1] for row in await cursor.fetchall()}
    fillable = {"timestamp", "data", "payload_type", "route_type"} <= columns
    cursor = await conn.execute("SELECT 1 FROM packet_type_minutes LIMIT 1")
    if fillable and await cursor.fetchone() is None:
        cursor = await conn.execute("SELECT MAX(timestamp) FROM raw_packets")
        row = await cursor.fetchone()
        newest = row[0] if row else None
        if newest is not None:
            await conn.execute(
                f"""
                INSERT INTO packet_type_minutes
                    (minute_ts, payload_type, route_type, hash_size, count)
                SELECT
                    timestamp - timestamp % 60,
                    COALESCE(payload_type, 'UNKNOWN'),
                    COALESCE(route_type, 'Unknown'),
                    {_HASH_SIZE_SQL},
                    COUNT(*)
                FROM raw_packets
                WHERE timestamp >= ?
                GROUP BY 1, 2, 3, 4
                """,
                (int(newest) - BACKFILL_DAYS * 86400,),
            )
    await conn.commit()
