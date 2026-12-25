import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """The mesh as LAN observers hear it (``app/lan_observer/mesh.py``).

    ``lan_nodes``: per observer the nodes whose adverts it heard. ``lan_links``: per
    observer the links in the paths of the packets it heard, between its neighbours
    and itself, and from its own neighbour report. An end of a link is what the path
    held: the first one to three bytes of a key, or a whole key where that is known.

    Nothing outside ``app/lan_observer`` reads these, and nothing is written until the
    user turns viewpoints on. ``lan_receptions.counted`` is 2 from now on for a report
    that is in the counts and in these tables; the 1 of before is read once more for
    these tables only, in the background.

    Idempotent: ``CREATE ... IF NOT EXISTS``. An older build does not know the tables
    and reads a 2 as counted, so going back needs nothing.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_nodes (
            public_key TEXT NOT NULL,
            node_key TEXT NOT NULL,
            name TEXT,
            role INTEGER NOT NULL,
            lat REAL,
            lon REAL,
            advert_at INTEGER NOT NULL,
            clock_offset INTEGER NOT NULL,
            hops INTEGER,
            snr REAL,
            rssi INTEGER,
            first_seen INTEGER NOT NULL,
            last_seen INTEGER NOT NULL,
            reports INTEGER NOT NULL,
            PRIMARY KEY (public_key, node_key)
        ) WITHOUT ROWID
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_links (
            public_key TEXT NOT NULL,
            kind TEXT NOT NULL,
            from_id TEXT NOT NULL,
            to_id TEXT NOT NULL,
            snr REAL,
            rssi INTEGER,
            first_seen INTEGER NOT NULL,
            last_seen INTEGER NOT NULL,
            reports INTEGER NOT NULL,
            PRIMARY KEY (public_key, kind, from_id, to_id)
        ) WITHOUT ROWID
        """
    )
    # The oldest rows go every minute, while the write lock of the whole app is held.
    for table in ("lan_nodes", "lan_links"):
        await conn.execute(
            f"CREATE INDEX IF NOT EXISTS idx_{table}_last_seen ON {table}(last_seen)"
        )
    await conn.commit()
