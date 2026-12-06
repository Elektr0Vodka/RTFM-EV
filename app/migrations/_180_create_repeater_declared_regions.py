import json

import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``repeater_declared_regions``, the Scope audit's declared lists (plan 37).

    One row per repeater: the last region answer it gave to a request the user
    started (repeater dashboard Regions pane, the ``region`` CLI command, or the
    radio-wide region discovery). ``regions`` is a JSON list of
    ``{name, depth, flood_allowed, is_home}``; ``source`` is ``cli`` (full
    hierarchy with blocked regions) or ``anon`` (flood-allowed names only).
    ``fetched_at`` is when that answer arrived. Nothing here asks a repeater
    for its regions.

    Seeded from the newest ``regions`` snapshot in ``device_config_history``
    (plan 14), which the Regions pane already stored on change. Such a row's
    ``fetched_at`` is the time that snapshot was taken (the first fetch that
    returned this list), so it can be older than the latest fetch.

    Idempotent: ``CREATE ... IF NOT EXISTS`` and ``INSERT OR IGNORE``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS repeater_declared_regions (
            public_key TEXT PRIMARY KEY
                REFERENCES contacts(public_key) ON DELETE CASCADE,
            source TEXT NOT NULL,
            regions TEXT NOT NULL,
            truncated INTEGER NOT NULL DEFAULT 0,
            fetched_at INTEGER NOT NULL
        )
        """
    )

    cursor = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'device_config_history'"
    )
    if await cursor.fetchone() is not None:
        cursor = await conn.execute(
            """
            SELECT h.public_key, h.timestamp, h.data FROM device_config_history h
             WHERE h.kind = 'regions'
               AND h.id = (SELECT n.id FROM device_config_history n
                            WHERE n.public_key = h.public_key AND n.kind = 'regions'
                            ORDER BY n.timestamp DESC, n.id DESC LIMIT 1)
            """
        )
        for public_key, timestamp, data in await cursor.fetchall():
            seed = _seed_row(data)
            if seed is None:
                continue
            source, regions, truncated = seed
            await conn.execute(
                "INSERT OR IGNORE INTO repeater_declared_regions "
                "(public_key, source, regions, truncated, fetched_at) VALUES (?, ?, ?, ?, ?)",
                (public_key, source, regions, truncated, int(timestamp)),
            )
    await conn.commit()


def _seed_row(data: str) -> tuple[str, str, int] | None:
    """``(source, regions_json, truncated)`` from a stored Regions pane snapshot, or None."""
    try:
        snapshot = json.loads(data)
    except (TypeError, ValueError):
        return None
    if not isinstance(snapshot, dict):
        return None
    entries = []
    for entry in snapshot.get("regions") or []:
        if not isinstance(entry, dict) or not isinstance(entry.get("name"), str):
            continue
        entries.append(
            {
                "name": entry["name"],
                "depth": int(entry.get("depth") or 0),
                "flood_allowed": bool(entry.get("flood_allowed")),
                "is_home": bool(entry.get("is_home")),
            }
        )
    if not entries:
        return None
    source = "anon" if snapshot.get("source") == "anon" else "cli"
    return source, json.dumps(entries), 1 if snapshot.get("truncated") else 0
