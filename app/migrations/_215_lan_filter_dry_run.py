import aiosqlite

# NULL in both: a row from before this migration, about which it is not known.
COLUMNS = {"dryrun": "INTEGER", "counters": "INTEGER"}


async def migrate(conn: aiosqlite.Connection) -> None:
    """``lan_filter_history``: was it a dry run, and which counters were in the report.

    A graph of drops per hour needs both. In a dry run nothing is dropped, and a report
    that lacks a counter has a lower total than the one before without a restart.
    ``counters`` is a bit per rule (``LanFilterTotals.reported``).

    Idempotent: a column is only added when it is missing.
    """
    cursor = await conn.execute("PRAGMA table_info(lan_filter_history)")
    present = {row[1] for row in await cursor.fetchall()}
    for name, kind in COLUMNS.items():
        if present and name not in present:  # none present: no table, so nothing to do
            await conn.execute(f"ALTER TABLE lan_filter_history ADD COLUMN {name} {kind}")
    await conn.commit()
