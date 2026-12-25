import aiosqlite

COLUMNS = {
    "lan_observer_settings": (
        ("viewpoints", "INTEGER NOT NULL DEFAULT 0"),
        # When it was last asked which packets our own radio has.
        ("rechecked_at", "INTEGER NOT NULL DEFAULT 0"),
    ),
    "lan_packets": (
        # Whether our own radio has this packet too, as last asked.
        ("own_radio", "INTEGER NOT NULL DEFAULT 0"),
        # The observers it is counted for, and the kind, route and path hash size it
        # is counted under: those of the first report that was counted.
        ("heard_by", "TEXT NOT NULL DEFAULT ''"),
        ("counted_kind", "INTEGER"),
        ("counted_route", "INTEGER"),
        ("counted_hash_size", "INTEGER"),
    ),
    "lan_receptions": (("counted", "INTEGER NOT NULL DEFAULT 0"),),
}


async def migrate(conn: aiosqlite.Connection) -> None:
    """Viewpoints: looking through a LAN observer (``app/lan_observer/counts.py``).

    ``lan_hourly_packets``: how many different packets were heard in an hour, per
    set of observers that heard them. ``heard_by`` is that set, so a view of any
    choice of observers adds up without counting a packet twice; ``own_radio`` is
    1 for packets our own radio has too. ``lan_hourly_receptions``: how many
    reports each observer sent of packets it heard.

    Nothing outside ``app/lan_observer`` reads these, and nothing is counted until
    the user turns viewpoints on. Packets that are already stored are counted then.

    Idempotent: ``CREATE ... IF NOT EXISTS`` and columns only when missing.
    """
    for table, columns in COLUMNS.items():
        cursor = await conn.execute(f"PRAGMA table_info({table})")
        present = {row[1] for row in await cursor.fetchall()}
        for name, kind in columns:
            if name not in present:
                await conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {kind}")
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_hourly_packets (
            hour INTEGER NOT NULL,
            heard_by TEXT NOT NULL,
            own_radio INTEGER NOT NULL,
            kind INTEGER NOT NULL,
            route INTEGER NOT NULL,
            hash_size INTEGER NOT NULL,
            packets INTEGER NOT NULL,
            PRIMARY KEY (hour, heard_by, own_radio, kind, route, hash_size)
        ) WITHOUT ROWID
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_hourly_receptions (
            public_key TEXT NOT NULL,
            hour INTEGER NOT NULL,
            receptions INTEGER NOT NULL,
            PRIMARY KEY (public_key, hour)
        ) WITHOUT ROWID
        """
    )
    await conn.commit()
