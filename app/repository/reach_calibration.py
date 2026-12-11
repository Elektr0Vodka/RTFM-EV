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


class ReachCalibrationRepository:
    @staticmethod
    async def measured_links(node: str) -> list[dict[str, Any]]:
        """One row per peer of ``node`` (lowercase hex key) with measured signal.

        Keys of each row: ``peer``, ``peer_is_prefix``, ``source`` ('edges',
        'traffic' or None when only a neighbour report exists),
        ``rssi_samples``, ``rssi_mean``, ``snr_samples``, ``snr_mean``,
        ``neighbour_snr_samples``, ``neighbour_snr_mean``, ``last_seen``.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT CASE WHEN a_pubkey = ? THEN b_pubkey ELSE a_pubkey END AS peer, "
                "COUNT(rssi) AS rssi_n, AVG(rssi) AS rssi_avg, "
                "COUNT(snr) AS snr_n, AVG(snr) AS snr_avg, MAX(ts) AS last "
                "FROM link_edge_events "
                "WHERE (a_pubkey = ? OR b_pubkey = ?) "
                "AND (rssi IS NOT NULL OR snr IS NOT NULL) "
                "GROUP BY peer",
                (node, node, node),
            ) as cur:
                edges = [dict(r) for r in await cur.fetchall()]
            async with conn.execute(
                "SELECT CASE WHEN observer_pubkey = ? THEN subject_pubkey "
                "ELSE observer_pubkey END AS peer, "
                "COUNT(rssi) AS rssi_n, AVG(rssi) AS rssi_avg, "
                "COUNT(snr) AS snr_n, AVG(snr) AS snr_avg, MAX(observed_at) AS last "
                "FROM link_signal "
                "WHERE source = 'traffic' AND (observer_pubkey = ? OR subject_pubkey = ?) "
                "GROUP BY peer",
                (node, node, node),
            ) as cur:
                traffic = [dict(r) for r in await cur.fetchall()]
            async with conn.execute(
                "SELECT observer_pubkey, subject_pubkey, COUNT(*) AS n, AVG(snr) AS snr_avg, "
                "MAX(observed_at) AS last FROM link_signal "
                "WHERE source = 'repeater_query' AND (observer_pubkey = ? "
                "OR (length(subject_pubkey) > 0 "
                "AND substr(?, 1, length(subject_pubkey)) = lower(subject_pubkey))) "
                "GROUP BY observer_pubkey, subject_pubkey",
                (node, node),
            ) as cur:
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
                },
            )

        for source, rows in (("edges", edges), ("traffic", traffic)):
            for r in rows:
                peer = (r["peer"] or "").lower()
                if not peer or peer == node:
                    continue
                if peer in links and links[peer]["source"] == "edges":
                    links[peer]["last_seen"] = max(links[peer]["last_seen"], r["last"] or 0)
                    continue
                out = row(peer)
                out.update(
                    source=source,
                    rssi_samples=r["rssi_n"],
                    rssi_mean=r["rssi_avg"],
                    snr_samples=r["snr_n"],
                    snr_mean=r["snr_avg"],
                    last_seen=max(out["last_seen"], r["last"] or 0),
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

        links.pop(node, None)
        return sorted(links.values(), key=lambda x: x["peer"])
