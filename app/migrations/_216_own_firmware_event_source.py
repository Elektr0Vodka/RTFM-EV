import json

import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Event log: the firmware of the connected radio is a source of its own.

    It was part of the ``firmware`` source, which keeps the repeaters. An install
    that had that one on gets the new one on too, with the version it last saw.
    The own radio's events, tombstones included, move along (their
    ``source_ref`` starts with ``own:``).

    Idempotent: an existing ``own_firmware`` row is left as it is.
    """
    async with conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' "
        "AND name IN ('event_sources', 'event_marks')"
    ) as cursor:
        tables = {row[0] for row in await cursor.fetchall()}
    if "event_sources" in tables:
        async with conn.execute(
            "SELECT since, lang, state FROM event_sources WHERE id = 'firmware' AND enabled = 1"
        ) as cursor:
            row = await cursor.fetchone()
        if row is not None:
            try:
                state = json.loads(row[2])
            except ValueError:
                state = None
            seen = state.get("seen") if isinstance(state, dict) else None
            await conn.execute(
                "INSERT OR IGNORE INTO event_sources (id, enabled, since, lang, state) "
                "VALUES ('own_firmware', 1, ?, ?, ?)",
                (row[0], row[1], json.dumps({"seen": seen if isinstance(seen, dict) else {}})),
            )
    if "event_marks" in tables:
        await conn.execute(
            "UPDATE event_marks SET source = 'auto:own_firmware' "
            "WHERE source = 'auto:firmware' AND source_ref LIKE 'own:%'"
        )
    await conn.commit()
