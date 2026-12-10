"""SQL for the retention prune service and its stats endpoint.

Every table/column name used in formatted SQL comes from the fixed maps below,
never from caller input; ``_table_for`` rejects anything else.
"""

import functools
import time
from collections.abc import Awaitable, Callable
from typing import ParamSpec, TypeVar

from app.database import db

# Retention key -> (table, timestamp column) for plain age-based pruning.
AGE_TABLES: dict[str, tuple[str, str]] = {
    "raw_packets": ("raw_packets", "timestamp"),
    "advert_events": ("advert_events", "first_seen"),
    "repeater_telemetry": ("repeater_telemetry_history", "timestamp"),
    "contact_telemetry": ("contact_telemetry_history", "timestamp"),
    "snmp": ("snmp_history", "timestamp"),
    "link_signal": ("link_signal", "observed_at"),
    "noise_floor": ("noise_floor_samples", "timestamp"),
    "battery": ("battery_history", "timestamp"),
    "airtime": ("airtime_history", "timestamp"),
    "companion_filter": ("companion_filter_history", "timestamp"),
    "messages": ("messages", "received_at"),
    "link_edges": ("link_edge_events", "ts"),
    "packet_receptions": ("packet_receptions", "observed_at"),
    "relay_history": ("relay_reception_hourly", "hour_ts"),
    # Device history (plan 14): a position ages by when it was last reported.
    "device_config": ("device_config_history", "timestamp"),
    "contact_locations": ("contact_location_history", "last_seen"),
    # ATAK / SAR trackers (migration 157), same retention knob as device history.
    "tracker_positions": ("tracker_positions", "received_at"),
    "tracker_objects": ("tracker_objects", "received_at"),
    "rx_bad_frames": ("rx_bad_frames", "timestamp"),
    # Mesh Health Packet types rollup (migration _181).
    "packet_type_minutes": ("packet_type_minutes", "minute_ts"),
    # Wardrive plugin: the local copy of drivers' receptions and listening intervals.
    "wardrive_obs": ("wardrive_obs", "rx_ts"),
    "wardrive_tracks": ("wardrive_tracks", "t0_ts"),
}

# Tables that also get a per-node row cap (newest kept).
TELEMETRY_TABLES: frozenset[str] = frozenset(
    {"repeater_telemetry_history", "contact_telemetry_history"}
)

# Stats-only entry: advert paths are trimmed by count, not age.
_ADVERT_PATHS = ("contact_advert_paths", "first_seen")

# Message retention keeps bookmarked messages (migration _173).
_NOT_BOOKMARKED = "id NOT IN (SELECT message_id FROM message_bookmarks)"

# Age pruning finds the old rows on a reader connection, then deletes them by
# rowid in write transactions of at most this many rows. A table without an
# index on its timestamp column (snmp_history) was scanned in full inside the
# DELETE, holding the single write lock for about 10 s after a restart on live
# and up to 114 s under disk load on a copy of it.
PRUNE_BATCH_ROWS = 200

# Pages returned to the OS per write transaction by ``incremental_vacuum``.
VACUUM_STEP_PAGES = 64

# WITHOUT ROWID tables: no rowid to batch on. Their primary key starts with the
# timestamp column, so the plain DELETE is an index range delete.
_WITHOUT_ROWID: frozenset[str] = frozenset({"packet_type_minutes"})


# ``stats`` runs one COUNT(*)/MIN scan per table (23 tables, the largest with
# about a million rows), so its result is kept this long. Every prune below
# drops it, so the Retention tab shows a prune's effect at once; other inserts
# and deletes show up within this many seconds.
STATS_CACHE_SECONDS = 60

# (database, generation, built_at, result). ``_stats_generation`` changes after
# every prune, so a stats read that overlapped a prune is never stored.
_stats_cache: tuple[object, int, float, dict[str, dict[str, int | None]]] | None = None
_stats_generation = 0

_P = ParamSpec("_P")
_R = TypeVar("_R")


def reset_stats_cache() -> None:
    """Drop the cached stats (tests; also safe to call at any time)."""
    global _stats_cache, _stats_generation
    _stats_cache = None
    _stats_generation += 1


def _invalidates_stats(
    func: Callable[_P, Awaitable[_R]],
) -> Callable[_P, Awaitable[_R]]:
    """Drop the cached stats once ``func`` has run (or failed part way)."""

    @functools.wraps(func)
    async def wrapper(*args: _P.args, **kwargs: _P.kwargs) -> _R:
        try:
            return await func(*args, **kwargs)
        finally:
            reset_stats_cache()

    return wrapper


def _table_for(key: str) -> tuple[str, str]:
    if key not in AGE_TABLES:
        raise ValueError(f"Unknown retention key: {key}")
    return AGE_TABLES[key]


async def _rowids_older_than(table: str, column: str, cutoff_ts: int) -> list[int]:
    """Rowids of ``table`` rows with ``column < cutoff_ts``, read without the write lock.

    Sorted here, not in SQL: ``ORDER BY rowid`` made SQLite skip the timestamp
    index and walk the whole table (58 s on a million ``link_edge_events`` rows).
    """
    async with db.heavy_readonly() as conn:
        async with conn.execute(
            f"SELECT rowid FROM {table} WHERE {column} < ?", (cutoff_ts,)
        ) as cursor:
            return sorted(row[0] for row in await cursor.fetchall())


class RetentionRepository:
    @staticmethod
    @_invalidates_stats
    async def prune_older_than(key: str, cutoff_ts: int) -> int:
        """Delete rows of ``key`` older than ``cutoff_ts``. Not for messages.

        The rows are found on a reader, then deleted in batches of
        ``PRUNE_BATCH_ROWS``, one short write transaction each, so other writes
        get the lock in between. Every batch re-checks the age, so a row made
        newer after the scan is kept.
        """
        if key == "messages":
            raise ValueError("Use prune_messages_older_than for messages")
        table, column = _table_for(key)
        if table in _WITHOUT_ROWID:
            async with db.tx() as conn:
                async with conn.execute(
                    f"DELETE FROM {table} WHERE {column} < ?", (cutoff_ts,)
                ) as cursor:
                    return cursor.rowcount

        rowids = await _rowids_older_than(table, column, cutoff_ts)
        deleted = 0
        for start in range(0, len(rowids), PRUNE_BATCH_ROWS):
            batch = rowids[start : start + PRUNE_BATCH_ROWS]
            marks = ",".join("?" * len(batch))
            async with db.tx() as conn:
                async with conn.execute(
                    f"DELETE FROM {table} WHERE rowid IN ({marks}) AND {column} < ?",
                    (*batch, cutoff_ts),
                ) as cursor:
                    deleted += cursor.rowcount
        return deleted

    @staticmethod
    @_invalidates_stats
    async def cap_rows_per_node(table: str, max_rows: int) -> int:
        """Keep only the newest ``max_rows`` telemetry rows per public_key."""
        if table not in TELEMETRY_TABLES:
            raise ValueError(f"Not a telemetry table: {table}")
        async with db.tx() as conn:
            async with conn.execute(
                f"""
                DELETE FROM {table} WHERE id IN (
                    SELECT id FROM (
                        SELECT id, ROW_NUMBER() OVER (
                            PARTITION BY public_key ORDER BY timestamp DESC, id DESC
                        ) AS rn
                        FROM {table}
                    ) WHERE rn > ?
                )
                """,
                (max_rows,),
            ) as cursor:
                return cursor.rowcount

    @staticmethod
    @_invalidates_stats
    async def trim_advert_paths(max_paths: int) -> int:
        """Keep the ``max_paths`` most recent unique advert paths per contact.

        Ordering matches ``ContactAdvertPathRepository.record_observation``.
        """
        async with db.tx() as conn:
            async with conn.execute(
                """
                DELETE FROM contact_advert_paths WHERE id IN (
                    SELECT id FROM (
                        SELECT id, ROW_NUMBER() OVER (
                            PARTITION BY public_key
                            ORDER BY last_seen DESC, heard_count DESC, path_len ASC, path_hex ASC
                        ) AS rn
                        FROM contact_advert_paths
                    ) WHERE rn > ?
                )
                """,
                (max(1, max_paths),),
            ) as cursor:
                return cursor.rowcount

    @staticmethod
    @_invalidates_stats
    async def prune_messages_older_than(cutoff_ts: int) -> tuple[int, int]:
        """Delete messages received before ``cutoff_ts`` and their linked raw packets.

        The linked raw packets go first, in the same transaction, so historical
        decryption cannot recreate a pruned message from its stored packet.
        Bookmarked messages (``message_bookmarks``) are kept, with their packets.
        Returns ``(messages_deleted, raw_packets_deleted)``.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM raw_packets WHERE message_id IN "
                f"(SELECT id FROM messages WHERE received_at < ? AND {_NOT_BOOKMARKED})",
                (cutoff_ts,),
            ) as cursor:
                raw_deleted = cursor.rowcount
            async with conn.execute(
                f"DELETE FROM messages WHERE received_at < ? AND {_NOT_BOOKMARKED}",
                (cutoff_ts,),
            ) as cursor:
                return cursor.rowcount, raw_deleted

    @staticmethod
    async def count_messages_older_than(cutoff_ts: int) -> int:
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT COUNT(*) AS n FROM messages WHERE received_at < ? AND {_NOT_BOOKMARKED}",
                (cutoff_ts,),
            ) as cursor:
                row = await cursor.fetchone()
        return int(row["n"]) if row else 0

    @staticmethod
    async def stats() -> dict[str, dict[str, int | None]]:
        """Row count and oldest timestamp for every retention class.

        Cached for ``STATS_CACHE_SECONDS``; any prune drops the cache.
        """
        global _stats_cache
        now = time.monotonic()
        cached = _stats_cache
        if (
            cached is not None
            and cached[0] is db
            and cached[1] == _stats_generation
            and now - cached[2] < STATS_CACHE_SECONDS
        ):
            return {key: dict(v) for key, v in cached[3].items()}
        generation = _stats_generation
        result = await RetentionRepository._read_stats()
        if generation == _stats_generation:
            _stats_cache = (db, generation, now, result)
        return {key: dict(v) for key, v in result.items()}

    @staticmethod
    async def _read_stats() -> dict[str, dict[str, int | None]]:
        entries = {**AGE_TABLES, "advert_paths": _ADVERT_PATHS}
        result: dict[str, dict[str, int | None]] = {}
        async with db.heavy_readonly() as conn:
            for key, (table, column) in entries.items():
                async with conn.execute(
                    f"SELECT COUNT(*) AS n, MIN({column}) AS oldest FROM {table}"
                ) as cursor:
                    row = await cursor.fetchone()
                result[key] = {
                    "rows": int(row["n"]) if row else 0,
                    "oldest_ts": int(row["oldest"]) if row and row["oldest"] is not None else None,
                }
        return result

    @staticmethod
    async def incremental_vacuum() -> None:
        """Return freed pages to the OS (the DB uses auto_vacuum=INCREMENTAL, _020).

        Works in steps of ``VACUUM_STEP_PAGES``, one write transaction each,
        until the free list is empty or stops shrinking. In one step, freeing
        the pages of an 842k-row prune held the write lock for 774 s.
        """
        previous: int | None = None
        while True:
            async with db.tx() as conn:
                # Each result row is one reclaimed page; step it to completion.
                async with conn.execute(
                    f"PRAGMA incremental_vacuum({VACUUM_STEP_PAGES})"
                ) as cursor:
                    await cursor.fetchall()
                async with conn.execute("PRAGMA freelist_count") as cursor:
                    row = await cursor.fetchone()
            free = int(row[0]) if row else 0
            if free == 0 or (previous is not None and free >= previous):
                return
            previous = free
