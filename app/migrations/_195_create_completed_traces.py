import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``completed_traces`` for the Trace page's Records tab.

    One row per trace that came home. ``hops`` is the ordered hop list, out and
    back, as JSON: key or hash, name, the SNR that hop reported and the position
    it had then. ``radio_lat`` / ``radio_lon`` is where the radio was, ``home_snr``
    the SNR of the last leg. Scores are computed on read (``app.trace_scores``).

    Idempotent: ``CREATE ... IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS completed_traces (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            completed_at INTEGER NOT NULL,
            source TEXT NOT NULL,
            radio_public_key TEXT,
            radio_name TEXT,
            radio_lat REAL,
            radio_lon REAL,
            hop_hash_bytes INTEGER NOT NULL,
            hops TEXT NOT NULL,
            home_snr REAL
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_completed_traces_completed "
        "ON completed_traces (completed_at)"
    )
    await conn.commit()
