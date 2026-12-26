import aiosqlite

SETTINGS = ("add_contacts", "reply")


async def migrate(conn: aiosqlite.Connection) -> None:
    """Chat as LAN observers heard it (``app/lan_observer/chat.py``).

    ``lan_messages``: per observer the channel messages it heard, opened with the keys of
    the user's own channels. ``own_radio`` is 1 for one our own radio has too.
    ``lan_channels``: per channel how far the stored reports were read, as an id of
    ``lan_receptions``.

    Nothing outside ``app/lan_observer`` reads these, and nothing is written until the
    user turns viewpoints on. ``lan_observer_settings`` gets a switch per kind of thing a
    user may do with what only an observer heard, all off.

    Idempotent: ``CREATE ... IF NOT EXISTS``, and a column is only added when it is
    missing. An older build does not know the tables, and writes the settings row without
    the columns, which then are off again.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_messages (
            hash BLOB NOT NULL,
            public_key TEXT NOT NULL,
            channel_key TEXT NOT NULL,
            sender TEXT,
            text TEXT NOT NULL,
            sent_at INTEGER NOT NULL,
            received_at INTEGER NOT NULL,
            hops INTEGER,
            snr REAL,
            rssi INTEGER,
            own_radio INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (hash, public_key)
        ) WITHOUT ROWID
        """
    )
    # The oldest rows go every minute, while the write lock of the whole app is held.
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_lan_messages_received_at ON lan_messages(received_at)"
    )
    # A page of one channel, and a channel the user removed.
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_lan_messages_channel "
        "ON lan_messages(channel_key, received_at)"
    )
    # An observer the user removed.
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_lan_messages_observer ON lan_messages(public_key)"
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS lan_channels (
            channel_key TEXT PRIMARY KEY,
            read_to INTEGER NOT NULL
        ) WITHOUT ROWID
        """
    )
    cursor = await conn.execute("PRAGMA table_info(lan_observer_settings)")
    columns = {row[1] for row in await cursor.fetchall()}
    for name in SETTINGS:
        if columns and name not in columns:  # no columns: no table, so nothing to do
            await conn.execute(
                f"ALTER TABLE lan_observer_settings ADD COLUMN {name} INTEGER NOT NULL DEFAULT 0"
            )
    await conn.commit()
