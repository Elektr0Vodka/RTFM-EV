import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``node_watches``, ``node_watch_events`` and ``app_settings.node_watch``.

    ``node_watches``: one row per watched contact (Node watch, plan 35).
    ``rules`` is a JSON object (silent hours, battery % and volts, SNR drop and
    minimum samples, each with an on/off switch); missing keys take the
    defaults in ``app/node_watch.py``. Deleting the contact removes the watch.

    ``node_watch_events``: one row per raised condition (``kind``: silent,
    battery, snr). ``cleared_at`` NULL means it is still open; an open row is
    the re-alert guard (the same condition never raises again while it is
    open). ``notified`` 0 means it was stored without push or Buddy (raised
    again too soon after the previous one). ``detail`` is a JSON object with
    the measurements. Rows outlive the watch (history), not the contact.

    ``app_settings.node_watch`` (TEXT, JSON object, default ``'{}'``): the
    push switch.

    Idempotent: ``IF NOT EXISTS`` and a column check; skips a missing
    ``app_settings`` table.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS node_watches (
            public_key TEXT PRIMARY KEY
                REFERENCES contacts(public_key) ON DELETE CASCADE,
            rules TEXT NOT NULL DEFAULT '{}',
            created_at INTEGER NOT NULL
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS node_watch_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            public_key TEXT NOT NULL
                REFERENCES contacts(public_key) ON DELETE CASCADE,
            kind TEXT NOT NULL,
            value REAL,
            detail TEXT NOT NULL DEFAULT '{}',
            notified INTEGER NOT NULL DEFAULT 1,
            fired_at INTEGER NOT NULL,
            cleared_at INTEGER,
            clear_value REAL
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_node_watch_events_key "
        "ON node_watch_events (public_key, kind, cleared_at)"
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_node_watch_events_fired ON node_watch_events (fired_at)"
    )
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "app_settings" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        if "node_watch" not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute(
                "ALTER TABLE app_settings ADD COLUMN node_watch TEXT NOT NULL DEFAULT '{}'"
            )
    await conn.commit()
