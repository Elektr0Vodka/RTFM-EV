import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``route_watches``, ``route_watch_days``, ``route_watch_events`` and
    ``app_settings.route_watch`` (Route watch, plan 46).

    ``route_watches``: one row per user-defined route. ``nodes`` is a JSON list
    of two or more lowercase hex strings (a full public key or a prefix of at
    least ``match_width`` bytes), in route order. The knobs are described in
    ``app/route_watch.py``. ``state``, ``quality``, ``matched`` and
    ``judged_at`` hold the last judged result; ``state`` is what an alert
    compares against (NULL: never judged).

    ``route_watch_days``: one row per route and UTC day (``YYYY-MM-DD``) with
    the distinct packets that matched that day and the worst state and quality
    judged that day. Kept after ``packet_receptions`` is pruned, so the day
    strip outlives the 48 h reception retention.

    ``route_watch_events``: one row per alert (``state``: unhealthy or
    no_coverage). ``cleared_at`` NULL means open; an open row blocks a second
    alert for the same route. ``notified`` 0 means it was stored without push
    or Buddy (raised again too soon after the previous one).

    Days and events go with their route (``ON DELETE CASCADE``).

    ``app_settings.route_watch`` (TEXT, JSON object, default ``'{}'``): the
    push switch.

    Idempotent: ``IF NOT EXISTS`` and a column check; skips a missing
    ``app_settings`` table.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS route_watches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            nodes TEXT NOT NULL,
            match_width INTEGER NOT NULL DEFAULT 2,
            window_hours INTEGER NOT NULL DEFAULT 6,
            threshold INTEGER NOT NULL DEFAULT 5,
            clear_threshold INTEGER NOT NULL DEFAULT 15,
            max_hop_span INTEGER NOT NULL DEFAULT 8,
            max_path_length INTEGER,
            reversible INTEGER NOT NULL DEFAULT 1,
            enabled INTEGER NOT NULL DEFAULT 1,
            state TEXT,
            quality TEXT,
            matched INTEGER,
            judged_at INTEGER,
            created_at INTEGER NOT NULL
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS route_watch_days (
            route_id INTEGER NOT NULL REFERENCES route_watches(id) ON DELETE CASCADE,
            day TEXT NOT NULL,
            matched INTEGER NOT NULL DEFAULT 0,
            state TEXT,
            quality TEXT,
            PRIMARY KEY (route_id, day)
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS route_watch_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            route_id INTEGER NOT NULL REFERENCES route_watches(id) ON DELETE CASCADE,
            state TEXT NOT NULL,
            matched INTEGER,
            detail TEXT NOT NULL DEFAULT '{}',
            notified INTEGER NOT NULL DEFAULT 1,
            fired_at INTEGER NOT NULL,
            cleared_at INTEGER,
            clear_matched INTEGER
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_route_watch_events_route "
        "ON route_watch_events (route_id, cleared_at)"
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_route_watch_events_fired ON route_watch_events (fired_at)"
    )
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "app_settings" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        if "route_watch" not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute(
                "ALTER TABLE app_settings ADD COLUMN route_watch TEXT NOT NULL DEFAULT '{}'"
            )
    await conn.commit()
