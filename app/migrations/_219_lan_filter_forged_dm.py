import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """``lan_filter_history.forged_dm``: direct messages dropped by the made-up hops rule.

    NULL in the rows there are, and for firmware without that option: not reported, never
    0. The newest report holds it in its JSON already.

    Idempotent: the column is only added when it is missing.
    """
    cursor = await conn.execute("PRAGMA table_info(lan_filter_history)")
    present = {row[1] for row in await cursor.fetchall()}
    if present and "forged_dm" not in present:  # none present: no table, so nothing to do
        await conn.execute("ALTER TABLE lan_filter_history ADD COLUMN forged_dm INTEGER")
    await conn.commit()
