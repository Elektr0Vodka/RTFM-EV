import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Tables for LAN observers (``app/lan_observer/``).

    ``lan_observer_settings``: one row, the broker on the user's own network that
    RTFM-EV reads from. ``lan_observers``: the nodes whose reports are read, each
    with its newest status and settings report as JSON. ``lan_status_history``: a
    few numbers of a status every few minutes.

    ``received_at`` is our clock, ``*_reported_at`` the time the node put in the
    message (NULL when it had no clock). No foreign keys to other tables, and
    nothing outside ``app/lan_observer`` reads these.

    Idempotent: ``CREATE ... IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_observer_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            enabled INTEGER NOT NULL DEFAULT 0,
            broker_host TEXT NOT NULL DEFAULT '',
            broker_port INTEGER NOT NULL DEFAULT 1883,
            transport TEXT NOT NULL DEFAULT 'tcp',
            websocket_path TEXT NOT NULL DEFAULT '/mqtt',
            username TEXT NOT NULL DEFAULT '',
            password TEXT NOT NULL DEFAULT '',
            use_tls INTEGER NOT NULL DEFAULT 0,
            tls_insecure INTEGER NOT NULL DEFAULT 0,
            topic_prefix TEXT NOT NULL DEFAULT 'meshcore',
            history_days INTEGER NOT NULL DEFAULT 7
        )
        """
    )
    await conn.execute("INSERT OR IGNORE INTO lan_observer_settings (id) VALUES (1)")
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_observers (
            public_key TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            color TEXT,
            enabled INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL,
            last_seen INTEGER,
            reported_name TEXT,
            status TEXT,
            status_received_at INTEGER,
            status_reported_at INTEGER,
            config TEXT,
            config_received_at INTEGER,
            config_reported_at INTEGER
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_status_history (
            public_key TEXT NOT NULL,
            received_at INTEGER NOT NULL,
            battery_mv INTEGER,
            noise_floor INTEGER,
            tx_air_secs INTEGER,
            rx_air_secs INTEGER,
            PRIMARY KEY (public_key, received_at)
        ) WITHOUT ROWID
        """
    )
    await conn.commit()
