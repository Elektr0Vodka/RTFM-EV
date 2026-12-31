import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """``freq_error`` on ``raw_packets`` and ``packet_receptions``: how far the transmitter
    was beside the frequency of our own radio, in Hz, as the radio measured it.

    NULL in the rows there are, and from firmware or a radio that does not measure it: not
    known, never 0.

    ``packet_receptions.freq_radio`` is the radio that measured it, the start of its public
    key: values of two radios cannot be compared.

    Idempotent: a column is only added when it is missing.
    """
    for table, column, kind in (
        ("raw_packets", "freq_error", "INTEGER"),
        ("packet_receptions", "freq_error", "INTEGER"),
        ("packet_receptions", "freq_radio", "TEXT"),
    ):
        cursor = await conn.execute(f"PRAGMA table_info({table})")
        present = {row[1] for row in await cursor.fetchall()}
        if present and column not in present:  # none present: no table
            await conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
    await conn.commit()
