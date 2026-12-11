"""Repository for externally-synced map nodes (``external_map_nodes``).

A local cache of located nodes pulled from an external analyzer directory. A
sync is a full-directory refresh, so :meth:`replace_all` swaps the whole table
atomically. Reads are bounding-box scoped for the viewport-driven map overlay.
"""

from app.database import db
from app.models import ExternalMapNode

# ``status`` is a COUNT(*) over every row (tens of thousands of wide rows), and
# the table only changes in ``replace_all``. The result is kept per database
# until the next replace. ``_status_generation`` changes on every replace, so a
# count that overlapped one is never stored.
_status_cache: tuple[object, int, tuple[int, int | None]] | None = None
_status_generation = 0


def reset_status_cache() -> None:
    """Drop the cached status (after every replace; tests; safe at any time)."""
    global _status_cache, _status_generation
    _status_cache = None
    _status_generation += 1


class ExternalMapRepository:
    @staticmethod
    async def replace_all(nodes: list[ExternalMapNode], source: str, synced_at: int) -> int:
        """Atomically replace the cached node set with ``nodes``.

        The external directory returns every node each fetch, so a full replace
        keeps the cache in step (nodes dropped from the directory disappear).
        Returns the number of rows written.
        """
        rows = [
            (
                n.pubkey.lower(),
                n.name,
                n.role,
                n.lat,
                n.lon,
                n.last_seen,
                n.advert_count,
                1 if n.mobile else 0,
                source,
                synced_at,
            )
            for n in nodes
        ]
        async with db.tx() as conn:
            await conn.execute("DELETE FROM external_map_nodes")
            if rows:
                await conn.executemany(
                    """
                    INSERT INTO external_map_nodes
                        (pubkey, name, role, lat, lon, last_seen, advert_count,
                         mobile, source, synced_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(pubkey) DO UPDATE SET
                        name = excluded.name,
                        role = excluded.role,
                        lat = excluded.lat,
                        lon = excluded.lon,
                        last_seen = excluded.last_seen,
                        advert_count = excluded.advert_count,
                        mobile = excluded.mobile,
                        source = excluded.source,
                        synced_at = excluded.synced_at
                    """,
                    rows,
                )
        reset_status_cache()
        return len(rows)

    @staticmethod
    async def query_bbox(
        min_lat: float,
        min_lon: float,
        max_lat: float,
        max_lon: float,
        limit: int = 2000,
    ) -> list[ExternalMapNode]:
        """Return located nodes inside a lat/lon bounding box, newest first.

        Capped at ``limit`` rows (ordered by ``last_seen`` desc) to keep the map
        responsive when a wide view spans many nodes.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT pubkey, name, role, lat, lon, last_seen, advert_count, mobile
                FROM external_map_nodes
                WHERE lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?
                ORDER BY last_seen DESC
                LIMIT ?
                """,
                (min_lat, max_lat, min_lon, max_lon, limit),
            ) as cursor:
                rows = await cursor.fetchall()
        return [
            ExternalMapNode(
                pubkey=row["pubkey"],
                name=row["name"],
                role=row["role"],
                lat=row["lat"],
                lon=row["lon"],
                last_seen=row["last_seen"],
                advert_count=row["advert_count"],
                mobile=bool(row["mobile"]),
            )
            for row in rows
        ]

    @staticmethod
    async def all_identities() -> list[tuple[str, str, float, float]]:
        """``(pubkey, name, lat, lon)`` for every cached node.

        Used to match partial-node prefixes against the full external directory.
        All rows have coordinates (the table only stores located nodes).
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT pubkey, name, lat, lon FROM external_map_nodes"
            ) as cursor:
                rows = await cursor.fetchall()
        return [(row["pubkey"], row["name"], row["lat"], row["lon"]) for row in rows]

    @staticmethod
    async def get(pubkey: str) -> ExternalMapNode | None:
        """Return one cached node by full pubkey, or ``None``."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT pubkey, name, role, lat, lon, last_seen, advert_count, mobile "
                "FROM external_map_nodes WHERE pubkey = ?",
                (pubkey.lower(),),
            ) as cursor:
                row = await cursor.fetchone()
        if row is None:
            return None
        return ExternalMapNode(
            pubkey=row["pubkey"],
            name=row["name"],
            role=row["role"],
            lat=row["lat"],
            lon=row["lon"],
            last_seen=row["last_seen"],
            advert_count=row["advert_count"],
            mobile=bool(row["mobile"]),
        )

    @staticmethod
    async def cached_source() -> str | None:
        """The URL the cached node set was fetched from, or ``None`` when empty.

        A sync replaces every row, so one row speaks for all of them.
        """
        async with db.readonly() as conn:
            async with conn.execute("SELECT source FROM external_map_nodes LIMIT 1") as cursor:
                row = await cursor.fetchone()
        return (row["source"] or None) if row else None

    @staticmethod
    async def status() -> tuple[int, int | None]:
        """Return ``(count, last_synced_at)`` for the cached node set.

        Kept until the next replace.
        """
        global _status_cache
        cached = _status_cache
        if cached is not None and cached[0] is db and cached[1] == _status_generation:
            return cached[2]
        generation = _status_generation
        async with db.heavy_readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) AS c, MAX(synced_at) AS m FROM external_map_nodes"
            ) as cursor:
                row = await cursor.fetchone()
        result: tuple[int, int | None] = (int(row["c"] or 0), row["m"]) if row else (0, None)
        if generation == _status_generation:
            _status_cache = (db, generation, result)
        return result
