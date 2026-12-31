import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """``freq_error`` on ``raw_packets`` and ``packet_receptions``: how far the transmitter
    was beside the frequency of our own radio, in Hz, as the radio measured it.

    NULL in the rows there are, and from firmware or a radio that does not measure it: not
    known, never 0.

    Idempotent: a column is only added when it is missing.
    """
    for table in ("raw_packets", "packet_receptions"):
        cursor = await conn.execute(f"PRAGMA table_info({table})")
        present = {row[1] for row in await cursor.fetchall()}
        if present and "freq_error" not in present:  # none present: no table
            await conn.execute(f"ALTER TABLE {table} ADD COLUMN freq_error INTEGER")
    await conn.commit()
