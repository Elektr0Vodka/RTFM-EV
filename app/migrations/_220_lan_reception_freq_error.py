import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """``lan_receptions.freq_error``: how far the transmitter was beside the observer's own
    frequency, in Hz, as the observer measured it.

    NULL in the rows there are, for what an observer sent itself, and from firmware or a
    radio that does not measure it: not reported, never 0.

    Idempotent: the column is only added when it is missing.
    """
    cursor = await conn.execute("PRAGMA table_info(lan_receptions)")
    present = {row[1] for row in await cursor.fetchall()}
    if present and "freq_error" not in present:  # none present: no table, so nothing to do
        await conn.execute("ALTER TABLE lan_receptions ADD COLUMN freq_error INTEGER")
    await conn.commit()
