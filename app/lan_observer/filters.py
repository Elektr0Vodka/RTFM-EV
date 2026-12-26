"""What the packet filter of an observer did, from its ``filter`` reports.

The newest report is kept whole (the fields of ``LanFilter``) with the observer, and a
few counters every few minutes in ``lan_filter_history``. Counters are stored as they
were reported: they start over when the observer restarts or its statistics are cleared,
and the browser works out what was dropped in between.
"""

from app.database import db
from app.lan_observer.models import LanFilter, LanFilterSample

# A report arrives every minute by default.
SPACING_SECONDS = 240
# Rows per observer. The longest history (90 days) at that spacing fits; this only
# counts when the clock of this server was set back, and the spacing does not hold.
MAX_ROWS = 33_000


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
            "INSERT OR REPLACE INTO lan_filter_history "
            "(public_key, received_at, uptime_secs, boot_id, dropped, forged, air_gate) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                public_key,
                now,
                report.uptime_secs,
                report.boot_id,
                report.totals.dropped(),
                report.totals.forged,
                report.totals.air_gate,
            ),
        )
        await conn.execute(
            "DELETE FROM lan_filter_history WHERE public_key = ? AND received_at <= "
            "(SELECT received_at FROM lan_filter_history WHERE public_key = ? "
            "ORDER BY received_at DESC LIMIT 1 OFFSET ?)",
            (public_key, public_key, MAX_ROWS),
        )


async def history(public_key: str, since: int) -> list[LanFilterSample]:
    """Oldest first."""
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT received_at, uptime_secs, boot_id, dropped, forged, air_gate "
            "FROM lan_filter_history WHERE public_key = ? AND received_at >= ? "
            "ORDER BY received_at",
            (public_key, since),
        ) as cursor:
            return [LanFilterSample(**dict(row)) for row in await cursor.fetchall()]


async def prune(before: int) -> None:
    async with db.tx() as conn:
        await conn.execute("DELETE FROM lan_filter_history WHERE received_at < ?", (before,))


async def forget_observer(public_key: str) -> None:
    async with db.tx() as conn:
        await conn.execute("DELETE FROM lan_filter_history WHERE public_key = ?", (public_key,))
