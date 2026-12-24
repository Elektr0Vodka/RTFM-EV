"""Measured direct links of one node, for the Reach forecast's calibration
panel (``/api/reach/measured-links``). Read-only, on the reader pool.

Three stored sources, all already written by the app:

- ``link_edge_events`` rows with signal: the final hop into our own node,
  per received packet (SNR and RSSI measured by our radio).
- ``link_signal`` rows with ``source='traffic'``: SNR/RSSI our node measured
  on a direct (0-hop) advert. The same adverts are usually in the edge log
  too, so a peer's level comes from the edge log when it has one and from
  these rows only otherwise; the two are never added up.
- ``link_signal`` rows with ``source='repeater_query'``: the SNR a repeater
  reported for a neighbour (no RSSI). The neighbour is a key prefix; it is
  resolved to a contact only when exactly one contact matches.
"""

from typing import Any

from app.database import db


def _merge_mean(
    count_a: int, mean_a: float | None, count_b: int, mean_b: float | None
) -> tuple[int, float | None]:
    total = count_a + count_b
    if total == 0:
        return 0, None
    return total, ((mean_a or 0.0) * count_a + (mean_b or 0.0) * count_b) / total


# Every read is an index seek bounded by time; nothing scans a whole table.
# Checked with EXPLAIN QUERY PLAN in tests/test_reach_router.py.
#
# Edges: a pair is stored once with a_pubkey < b_pubkey, so the node can be on
# either side, and no index starts with b_pubkey. Splitting the OR and reading
# the b side through ix_link_edge_events_ts costs one random lookup per row of
# the whole window (3.3 s for 365 days on 500,000 rows here, slower than the
# full scan it replaces). Instead the other ends are walked as a skip-scan of
# ix_link_edge_events_edge_signal (a_pubkey, b_pubkey, ts, rssi, snr; migration
# _191): `lo` lists the distinct a_pubkey below the node, `hi` the distinct
# b_pubkey of rows with a_pubkey = node, one index seek each; then every pair is
# a seek on (a_pubkey=?, b_pubkey=?, ts>=?) that never reads the table. CROSS
# JOIN keeps that loop order.
# The two lists on their own; Link walk (repository/link_walk.py) reads pairs with it too.
EDGE_ENDS_CTE = """
WITH RECURSIVE
  lo(k) AS (
    SELECT MIN(a_pubkey) FROM link_edge_events WHERE a_pubkey < :node
    UNION ALL
    SELECT (SELECT MIN(a_pubkey) FROM link_edge_events
            WHERE a_pubkey > lo.k AND a_pubkey < :node)
    FROM lo WHERE lo.k IS NOT NULL
  ),
  hi(k) AS (
    SELECT MIN(b_pubkey) FROM link_edge_events WHERE a_pubkey = :node
    UNION ALL
    SELECT (SELECT MIN(b_pubkey) FROM link_edge_events
            WHERE a_pubkey = :node AND b_pubkey > hi.k)
    FROM hi WHERE hi.k IS NOT NULL
  )
"""
EDGES_SQL = (
    EDGE_ENDS_CTE
    + """
SELECT peer, COUNT(rssi) AS rssi_n, AVG(rssi) AS rssi_avg,
       COUNT(snr) AS snr_n, AVG(snr) AS snr_avg, MAX(ts) AS last
FROM (
  SELECT e.a_pubkey AS peer, e.rssi, e.snr, e.ts
  FROM lo CROSS JOIN link_edge_events e INDEXED BY ix_link_edge_events_edge_signal
  WHERE e.a_pubkey = lo.k AND e.b_pubkey = :node AND e.ts >= :since
    AND (e.rssi IS NOT NULL OR e.snr IS NOT NULL)
  UNION ALL
  SELECT e.b_pubkey AS peer, e.rssi, e.snr, e.ts
  FROM hi CROSS JOIN link_edge_events e INDEXED BY ix_link_edge_events_edge_signal
  WHERE e.a_pubkey = :node AND e.b_pubkey = hi.k AND e.ts >= :since
    AND (e.rssi IS NOT NULL OR e.snr IS NOT NULL)
)
GROUP BY peer
"""
)
# link_signal (pruned after link_signal_retention_days, 30 by default): the OR
# is split into two halves, each on its own index: idx_link_signal_lookup
# (observer side), idx_link_signal_subject (subject side). Neighbour reports
# that name the node by a key prefix cannot be found by key, so that half reads
# the time window through idx_link_signal_observed_at.
TRAFFIC_SQL = (
    "SELECT peer, COUNT(rssi) AS rssi_n, AVG(rssi) AS rssi_avg, "
    "COUNT(snr) AS snr_n, AVG(snr) AS snr_avg, MAX(observed_at) AS last FROM ("
    "SELECT subject_pubkey AS peer, rssi, snr, observed_at FROM link_signal "
    "WHERE observer_pubkey = ? AND source = 'traffic' AND observed_at >= ? "
    "UNION ALL "
    "SELECT observer_pubkey AS peer, rssi, snr, observed_at FROM link_signal "
    "WHERE subject_pubkey = ? AND observer_pubkey != ? AND source = 'traffic' "
    "AND observed_at >= ?"
    ") GROUP BY peer"
)
REPORTED_SQL = (
    "SELECT observer_pubkey, subject_pubkey, COUNT(*) AS n, AVG(snr) AS snr_avg, "
    "MAX(observed_at) AS last, MAX(observed_at - COALESCE(secs_ago, 0)) AS heard FROM ("
    "SELECT observer_pubkey, subject_pubkey, snr, secs_ago, observed_at FROM link_signal "
    "WHERE observer_pubkey = ? AND source = 'repeater_query' AND observed_at >= ? "
    "UNION ALL "
    "SELECT observer_pubkey, subject_pubkey, snr, secs_ago, observed_at FROM link_signal "
    "INDEXED BY idx_link_signal_observed_at "
    "WHERE observed_at >= ? AND source = 'repeater_query' AND observer_pubkey != ? "
    "AND length(subject_pubkey) > 0 "
    "AND substr(?, 1, length(subject_pubkey)) = lower(subject_pubkey)"
    ") GROUP BY observer_pubkey, subject_pubkey"
)


class ReachCalibrationRepository:
    @staticmethod
    async def measured_links(node: str, since: int) -> list[dict[str, Any]]:
        """One row per peer of ``node`` (lowercase hex key) with measured signal
        at or after ``since`` (unix seconds).

        Keys of each row: ``peer``, ``peer_is_prefix``, ``source`` ('edges',
        'traffic' or None when only a neighbour report exists),
        ``rssi_samples``, ``rssi_mean``, ``snr_samples``, ``snr_mean``,
        ``neighbour_snr_samples``, ``neighbour_snr_mean``, ``last_seen``, and
        for Link walk ``signal_last_seen`` (newest level measured by our radio)
        and ``neighbour_last_heard`` (when a reporting repeater last heard the
        peer, not when its table was fetched).
        """
        async with db.readonly() as conn:
            async with conn.execute(EDGES_SQL, {"node": node, "since": since}) as cur:
                edges = [dict(r) for r in await cur.fetchall()]
            async with conn.execute(TRAFFIC_SQL, (node, since, node, node, since)) as cur:
                traffic = [dict(r) for r in await cur.fetchall()]
            async with conn.execute(REPORTED_SQL, (node, since, since, node, node)) as cur:
                reported = [dict(r) for r in await cur.fetchall()]

            # Neighbour reports by the node itself name the peer by a prefix.
            resolved: dict[str, str | None] = {}
            for r in reported:
                if r["observer_pubkey"] != node:
                    continue
                prefix = (r["subject_pubkey"] or "").lower()
                if prefix in resolved or not prefix:
                    continue
                async with conn.execute(
                    "SELECT public_key FROM contacts WHERE public_key LIKE ? LIMIT 2",
                    (prefix + "%",),
                ) as cur:
                    hits = [row["public_key"] for row in await cur.fetchall()]
                resolved[prefix] = hits[0].lower() if len(hits) == 1 else None

        links: dict[str, dict[str, Any]] = {}

        def row(peer: str, is_prefix: bool = False) -> dict[str, Any]:
            return links.setdefault(
                peer,
                {
                    "peer": peer,
                    "peer_is_prefix": is_prefix,
                    "source": None,
                    "rssi_samples": 0,
                    "rssi_mean": None,
                    "snr_samples": 0,
                    "snr_mean": None,
                    "neighbour_snr_samples": 0,
                    "neighbour_snr_mean": None,
                    "last_seen": 0,
                    "signal_last_seen": 0,
                    "neighbour_last_heard": 0,
                },
            )

        for source, rows in (("edges", edges), ("traffic", traffic)):
            for r in rows:
                peer = (r["peer"] or "").lower()
                if not peer or peer == node:
                    continue
                if peer in links and links[peer]["source"] == "edges":
                    for key in ("last_seen", "signal_last_seen"):
                        links[peer][key] = max(links[peer][key], r["last"] or 0)
                    continue
                out = row(peer)
                out.update(
                    source=source,
                    rssi_samples=r["rssi_n"],
                    rssi_mean=r["rssi_avg"],
                    snr_samples=r["snr_n"],
                    snr_mean=r["snr_avg"],
                    last_seen=max(out["last_seen"], r["last"] or 0),
                    signal_last_seen=max(out["signal_last_seen"], r["last"] or 0),
                )

        for r in reported:
            if r["observer_pubkey"] == node:
                prefix = (r["subject_pubkey"] or "").lower()
                full = resolved.get(prefix)
                out = row(full, False) if full else row(prefix, True)
            else:
                peer = (r["observer_pubkey"] or "").lower()
                if not peer or peer == node:
                    continue
                out = row(peer)
            if out["peer"] == node:
                continue
            n, mean = _merge_mean(
                out["neighbour_snr_samples"], out["neighbour_snr_mean"], r["n"], r["snr_avg"]
            )
            out["neighbour_snr_samples"] = n
            out["neighbour_snr_mean"] = mean
            out["last_seen"] = max(out["last_seen"], r["last"] or 0)
            out["neighbour_last_heard"] = max(out["neighbour_last_heard"], r["heard"] or 0)

        links.pop(node, None)
        return sorted(links.values(), key=lambda x: x["peer"])
