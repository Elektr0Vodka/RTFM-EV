"""What the packet filter of an observer did, from its ``filter`` reports.

The newest report is kept whole (the fields of ``LanFilter``) with the observer, and a
few counters every few minutes in ``lan_filter_history``, as they were reported. They
start over when the observer restarts or its statistics are cleared, so ``rates`` works
out what was dropped only between two reports that compare.
"""

from app.database import db
from app.lan_observer.models import LanFilter, LanFilterRate

# A report arrives every minute by default.
SPACING_SECONDS = 240
# Rows per observer. The longest history (90 days) at that spacing fits; this only
# counts when the clock of this server was set back, and the spacing does not hold.
MAX_ROWS = 33_000
# Points in a graph, more or less, however long the period.
RATE_POINTS = 360

# Two reports compare when nothing started over in between, neither the observer nor its
# statistics, both have the same counters, and both are a dry run or both are not. ``IS``
# also holds for two times unknown; counters that are unknown (a row from before they were
# stored) do not compare. ``reset`` keeps a restart visible inside a bucket of a long period.
# ``switched`` tells of drops that no point has: the dry run changed between the two reports.
_RATES = """
WITH lan_pairs AS (
    SELECT received_at AS at, LAG(received_at) OVER w AS since,
        boot_id, LAG(boot_id) OVER w AS boot_id_was,
        uptime_secs, LAG(uptime_secs) OVER w AS uptime_was,
        dryrun, LAG(dryrun) OVER w AS dryrun_was,
        COALESCE(counters = LAG(counters) OVER w, 0) AS same_counters,
        dropped - LAG(dropped) OVER w AS dropped,
        forged - LAG(forged) OVER w AS forged,
        forged_dm - LAG(forged_dm) OVER w AS forged_dm,
        air_gate - LAG(air_gate) OVER w AS air_gate
    FROM lan_filter_history
    WHERE public_key = :key AND received_at >= COALESCE(
        (SELECT MAX(received_at) FROM lan_filter_history
         WHERE public_key = :key AND received_at < :start), :start)
    WINDOW w AS (ORDER BY received_at)
), lan_started AS (
    SELECT *,
        COALESCE(boot_id <> boot_id_was, 0) OR COALESCE(uptime_secs < uptime_was, 0)
        OR (same_counters AND COALESCE(dropped < 0, 0))
        OR COALESCE(forged < 0, 0) OR COALESCE(forged_dm < 0, 0)
        OR COALESCE(air_gate < 0, 0) AS over_again
    FROM lan_pairs
), lan_resets AS (
    SELECT *, MAX(CASE WHEN over_again THEN at END) OVER (ORDER BY at) AS reset,
        MAX(CASE WHEN NOT over_again AND same_counters AND dryrun <> dryrun_was AND dropped > 0
            THEN at END) OVER (ORDER BY at) AS switched
    FROM lan_started
)
SELECT at / :bucket * :bucket AS bucket, MIN(since) AS start, MAX(at) AS time,
    MAX(reset) AS reset, MAX(switched) AS switched, dryrun AS dry_run,
    ROUND(3600.0 * SUM(dropped)
        / SUM(at - since) FILTER (WHERE dropped IS NOT NULL), 2) AS dropped,
    ROUND(3600.0 * SUM(forged)
        / SUM(at - since) FILTER (WHERE forged IS NOT NULL), 2) AS forged,
    ROUND(3600.0 * SUM(forged_dm)
        / SUM(at - since) FILTER (WHERE forged_dm IS NOT NULL), 2) AS forged_dm,
    ROUND(3600.0 * SUM(air_gate)
        / SUM(at - since) FILTER (WHERE air_gate IS NOT NULL), 2) AS air_gate
FROM lan_resets
WHERE at >= :start AND since IS NOT NULL
    AND NOT over_again AND same_counters AND boot_id IS boot_id_was AND dryrun IS dryrun_was
GROUP BY 1, dryrun
ORDER BY time
"""


async def save(
    public_key: str,
    report: LanFilter,
    *,
    name: str | None,
    reported_at: int | None,
    now: int,
) -> None:
    """Replace the newest report; add a history row when the last one is old enough."""
    async with db.tx() as conn:
        await conn.execute(
            "UPDATE lan_observers SET last_seen = ?, reported_name = COALESCE(?, reported_name), "
            "filter_stats = ?, filter_received_at = ?, filter_reported_at = ? "
            "WHERE public_key = ?",
            (now, name, report.model_dump_json(exclude_none=True), now, reported_at, public_key),
        )
        async with conn.execute(
            "SELECT MAX(received_at) FROM lan_filter_history WHERE public_key = ?", (public_key,)
        ) as cursor:
            row = await cursor.fetchone()
        newest = row[0] if row else None
        # A newest row in the future (our clock was set back) does not block new ones.
        if newest is not None and 0 <= now - newest < SPACING_SECONDS:
            return
        await conn.execute(
            "INSERT OR REPLACE INTO lan_filter_history (public_key, received_at, uptime_secs, "
            "boot_id, dropped, forged, forged_dm, air_gate, dryrun, counters) "
            # Not for an observer that was removed meanwhile: ``prune`` goes by the list.
            "SELECT public_key, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM lan_observers WHERE public_key = ?",
            (
                now,
                report.uptime_secs,
                report.boot_id,
                report.totals.dropped(),
                report.totals.forged,
                report.totals.forged_dm,
                report.totals.air_gate,
                report.dryrun,
                report.totals.reported(),
                public_key,
            ),
        )
        await conn.execute(
            "DELETE FROM lan_filter_history WHERE public_key = ? AND received_at <= "
            "(SELECT received_at FROM lan_filter_history WHERE public_key = ? "
            "ORDER BY received_at DESC LIMIT 1 OFFSET ?)",
            (public_key, public_key, MAX_ROWS),
        )


def bucket_seconds(hours: int) -> int:
    return max(SPACING_SECONDS, hours * 3600 // RATE_POINTS)


async def rates(
    public_key: str, *, now: int, hours: int, after: int | None = None
) -> list[LanFilterRate]:
    """Drops per hour, oldest first; with ``after`` only from the bucket it is in."""
    bucket = bucket_seconds(hours)
    start = max(now - hours * 3600, after or 0) // bucket * bucket
    async with db.heavy_readonly() as conn:
        async with conn.execute(
            _RATES, {"key": public_key, "bucket": bucket, "start": start}
        ) as cursor:
            return [LanFilterRate.model_validate(dict(row)) for row in await cursor.fetchall()]


async def prune(before: int) -> None:
    """The newest report too: it stays when the switch goes off, but not for ever."""
    async with db.tx() as conn:
        # With the observers named the primary key finds the rows, without going over all.
        await conn.execute(
            "DELETE FROM lan_filter_history "
            "WHERE public_key IN (SELECT public_key FROM lan_observers) AND received_at < ?",
            (before,),
        )
        await conn.execute(
            "UPDATE lan_observers SET filter_stats = NULL, filter_received_at = NULL, "
            "filter_reported_at = NULL WHERE filter_received_at < ?",
            (before,),
        )


async def forget_observer(public_key: str) -> None:
    async with db.tx() as conn:
        await conn.execute("DELETE FROM lan_filter_history WHERE public_key = ?", (public_key,))
