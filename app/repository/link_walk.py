"""Reads behind Link walk (``GET /api/links/{node}``). Read-only.

The measured levels and neighbour reports come from
``ReachCalibrationRepository.measured_links``; this module adds the overheard
relay chains, the stored contact routes and the names and positions.
"""

from dataclasses import dataclass
from typing import Any

from app.contact_location import effective_latlon
from app.database import db
from app.path_utils import normalize_contact_route
from app.repository.reach_calibration import EDGE_ENDS_CTE
from app.repository.settings import AppSettingsRepository

# Consecutive hops of the packets our radio received (adverts included). Rows
# with a level are left out: those are the last hop into our own radio and
# measured_links has them. Same loop order as EDGES_SQL, one covering index seek
# per pair (checked with EXPLAIN QUERY PLAN in tests/test_link_walk.py).
RELAY_SQL = (
    EDGE_ENDS_CTE
    + """
SELECT peer, COUNT(*) AS n, MAX(ts) AS last
FROM (
  SELECT e.a_pubkey AS peer, e.ts
  FROM lo CROSS JOIN link_edge_events e INDEXED BY ix_link_edge_events_edge_signal
  WHERE e.a_pubkey = lo.k AND e.b_pubkey = :node AND e.ts >= :since
    AND e.rssi IS NULL AND e.snr IS NULL
  UNION ALL
  SELECT e.b_pubkey AS peer, e.ts
  FROM hi CROSS JOIN link_edge_events e INDEXED BY ix_link_edge_events_edge_signal
  WHERE e.a_pubkey = :node AND e.b_pubkey = hi.k AND e.ts >= :since
    AND e.rssi IS NULL AND e.snr IS NULL
)
GROUP BY peer
"""
)

_IN_CHUNK = 500


@dataclass(frozen=True)
class StoredRoute:
    """A contact's learned route: ``us -> path[0] -> ... -> contact``."""

    public_key: str
    path_hex: str
    path_len: int
    hop_width: int
    updated_at: int | None


class LinkWalkRepository:
    @staticmethod
    async def relayed(node: str, since: int) -> list[dict[str, Any]]:
        """``peer``, ``n`` (packets) and ``last`` per node next to ``node`` in a path."""
        async with db.heavy_readonly() as conn:
            async with conn.execute(RELAY_SQL, {"node": node, "since": since}) as cur:
                return [dict(r) for r in await cur.fetchall()]

    @staticmethod
    async def stored_routes(since: int) -> list[StoredRoute]:
        """Learned routes updated in the window, or held by the radio now.

        Routes set by hand (``route_override_*``) are left out: they say what
        the user wants, not what was observed.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT public_key, direct_path, direct_path_len, direct_path_hash_mode, "
                "direct_path_updated_at FROM contacts WHERE direct_path_len IS NOT NULL "
                "AND direct_path_len != -1 AND LENGTH(public_key) = 64 "
                "AND (on_radio = 1 OR direct_path_updated_at >= ?)",
                (since,),
            ) as cur:
                rows = await cur.fetchall()
        out: list[StoredRoute] = []
        for r in rows:
            path, length, mode = normalize_contact_route(
                r["direct_path"], r["direct_path_len"], r["direct_path_hash_mode"]
            )
            if length >= 0:
                out.append(
                    StoredRoute(
                        r["public_key"].lower(), path, length, mode + 1, r["direct_path_updated_at"]
                    )
                )
        return out

    @staticmethod
    async def endpoints(pubkeys: list[str]) -> dict[str, dict[str, Any]]:
        """Name, kind, type and position per known key: contacts, else analyzer nodes."""
        manual_first = (await AppSettingsRepository.get()).manual_location_first
        found: dict[str, dict[str, Any]] = {}
        async with db.readonly() as conn:
            for start in range(0, len(pubkeys), _IN_CHUNK):
                chunk = pubkeys[start : start + _IN_CHUNK]
                marks = ",".join("?" * len(chunk))
                async with conn.execute(
                    "SELECT public_key, name, nickname, type, lat, lon, manual_lat, manual_lon "
                    f"FROM contacts WHERE public_key IN ({marks})",
                    chunk,
                ) as cur:
                    for r in await cur.fetchall():
                        loc = effective_latlon(
                            r["lat"], r["lon"], r["manual_lat"], r["manual_lon"], manual_first
                        )
                        found[r["public_key"].lower()] = {
                            "name": r["nickname"] or r["name"],
                            "kind": "contact",
                            "type": r["type"],
                            "lat": loc[0] if loc else None,
                            "lon": loc[1] if loc else None,
                        }
                missing = [k for k in chunk if k not in found]
                if not missing:
                    continue
                marks = ",".join("?" * len(missing))
                async with conn.execute(
                    f"SELECT pubkey, name, lat, lon FROM external_map_nodes WHERE pubkey IN ({marks})",
                    missing,
                ) as cur:
                    for r in await cur.fetchall():
                        loc = effective_latlon(r["lat"], r["lon"], None, None, False)
                        found[r["pubkey"].lower()] = {
                            "name": r["name"],
                            "kind": "external",
                            "lat": loc[0] if loc else None,
                            "lon": loc[1] if loc else None,
                        }
        return found
