import aiosqlite

SETTINGS_COLUMNS = (
    # Whether the packets topic is read at all, and how long the packets stay.
    ("read_packets", "INTEGER NOT NULL DEFAULT 0"),
    ("packet_days", "INTEGER NOT NULL DEFAULT 3"),
    ("packet_max_rows", "INTEGER NOT NULL DEFAULT 100000"),
)


async def migrate(conn: aiosqlite.Connection) -> None:
    """Packets that LAN observers report (``app/lan_observer/``).

    ``lan_packets``: one row per packet identity, with the payload. ``hash`` is
    computed by us and equals ``raw_packets.payload_hash`` for the same packet;
    nothing in the database joins the two. ``lan_receptions``: who reported it,
    heard (``rx``) or sent (``tx``), with ``head``, the bytes before the payload
    (header, transport codes, path) as that observer had them: ``head || payload``
    is the frame it reported.

    No foreign keys to other tables, and nothing outside ``app/lan_observer`` reads
    these. Reading packets is off until the user turns it on.

    Idempotent: ``CREATE ... IF NOT EXISTS`` and columns only when missing.
    """
    cursor = await conn.execute("PRAGMA table_info(lan_observer_settings)")
    present = {row[1] for row in await cursor.fetchall()}
    for name, kind in SETTINGS_COLUMNS:
        if name not in present:
            await conn.execute(f"ALTER TABLE lan_observer_settings ADD COLUMN {name} {kind}")
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_packets (
            hash BLOB PRIMARY KEY,
            payload BLOB NOT NULL,
            payload_type INTEGER NOT NULL,
            first_seen INTEGER NOT NULL
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_receptions (
            id INTEGER PRIMARY KEY,
            hash BLOB NOT NULL,
            public_key TEXT NOT NULL,
            direction TEXT NOT NULL,
            head BLOB NOT NULL,
            snr REAL,
            rssi INTEGER,
            score INTEGER,
            received_at INTEGER NOT NULL,
            reported_at INTEGER,
            UNIQUE (hash, public_key, direction, head)
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_lan_receptions_received_at ON lan_receptions(received_at)"
    )
    await conn.commit()
