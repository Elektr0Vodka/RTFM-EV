import aiosqlite

OBSERVER_COLUMNS = {
    "filter_stats": "TEXT",
    "filter_received_at": "INTEGER",
    "filter_reported_at": "INTEGER",
}


async def migrate(conn: aiosqlite.Connection) -> None:
    """Packet filter statistics of LAN observers (``app/lan_observer/filters.py``).

    ``lan_observers`` gets the newest report as JSON, next to status and settings.
    ``lan_filter_history``: a few counters every few minutes, as the observer reported
    them. NULL is "not reported", never 0. ``lan_observer_settings.read_filter`` is the
    switch, off.

    Nothing outside ``app/lan_observer`` reads these.

    Idempotent: ``CREATE ... IF NOT EXISTS``, and a column is only added when it is
    missing. An older build writes the settings row without the switch, which then is off
    again.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_filter_history (
            public_key TEXT NOT NULL,
            received_at INTEGER NOT NULL,
            uptime_secs INTEGER,
            boot_id INTEGER,
            dropped INTEGER,
            forged INTEGER,
            air_gate INTEGER,
            PRIMARY KEY (public_key, received_at)
        ) WITHOUT ROWID
        """
    )
    await _add_missing(conn, "lan_observers", OBSERVER_COLUMNS)
    await _add_missing(conn, "lan_observer_settings", {"read_filter": "INTEGER NOT NULL DEFAULT 0"})
    await conn.commit()


async def _add_missing(conn: aiosqlite.Connection, table: str, columns: dict[str, str]) -> None:
    cursor = await conn.execute(f"PRAGMA table_info({table})")
    present = {row[1] for row in await cursor.fetchall()}
    for name, kind in columns.items():
        if present and name not in present:  # none present: no table, so nothing to do
            await conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {kind}")
