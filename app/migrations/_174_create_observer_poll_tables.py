import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create the tables for the observer poll reading ingest.

    ``observer_poll_observers``: one row per observer (node key) whose signed
    readings or polling-key binding were accepted. ``poll_key`` and
    ``binding_timestamp`` hold the newest binding that verified with both
    signatures (NULL until one arrives); ``readings_accepted`` and
    ``last_reading_at`` count stored readings.

    ``observer_poll_targets``: the newest accepted ``sampled_at`` per observer
    and polled repeater, for the replay rule (a reading not newer than this is
    dropped). ``sampled_at`` is the wire string, fixed width UTC, so string
    order is time order.

    Idempotent: ``CREATE ... IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS observer_poll_observers (
            origin_id TEXT PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '',
            poll_key TEXT,
            binding_timestamp TEXT,
            binding_received_at INTEGER,
            readings_accepted INTEGER NOT NULL DEFAULT 0,
            last_reading_at INTEGER
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS observer_poll_targets (
            origin_id TEXT NOT NULL,
            node_id TEXT NOT NULL,
            sampled_at TEXT NOT NULL,
            PRIMARY KEY (origin_id, node_id)
        )
        """
    )
    await conn.commit()
