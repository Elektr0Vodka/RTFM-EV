import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Make the per-pair link edge index cover the signal columns.

    ``/api/reach/measured-links`` averages ``rssi`` and ``snr`` per node pair over
    up to a year. ix_link_edge_events_edge_ts (a_pubkey, b_pubkey, ts) finds the
    rows but needs a random table lookup for each one's signal. The new index holds
    the same columns plus ``rssi`` and ``snr`` and replaces the old one, so the
    number of indexes written per packet stays the same.

    The old index is dropped first, so its pages are reused and the file does not
    grow by a second copy. Idempotent, also after a stop between the two steps.
    """
    cur = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='link_edge_events'"
    )
    if await cur.fetchone() is None:
        return
    await conn.execute("DROP INDEX IF EXISTS ix_link_edge_events_edge_ts")
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS ix_link_edge_events_edge_signal ON link_edge_events"
        "(a_pubkey, b_pubkey, ts, rssi, snr)"
    )
    await conn.commit()
