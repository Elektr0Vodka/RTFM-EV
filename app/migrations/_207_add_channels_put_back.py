import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Put the radio's channels back at a planned disconnect (off for everybody).

    ``radio_saved_channels``: per radio (its public key) the channels found on it before
    RTFM-EV cleared its slots, and those a loadout put there. A row stays until that
    channel is back on the radio or is deleted in RTFM-EV. ``slot`` is NULL when another
    channel took the slot since. ``radio_filled_slots``: per radio which channel RTFM-EV
    itself last wrote into a slot, so its own leftovers are not taken for the user's.

    Three ``app_settings`` columns hold the choice. Idempotent: guards the tables and
    every column. An older build ignores all of it.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS radio_saved_channels (
            radio_key TEXT NOT NULL,
            channel_key TEXT NOT NULL,
            name TEXT NOT NULL,
            slot INTEGER,
            source TEXT NOT NULL,
            PRIMARY KEY (radio_key, channel_key)
        ) WITHOUT ROWID
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS radio_filled_slots (
            radio_key TEXT NOT NULL,
            slot INTEGER NOT NULL,
            channel_key TEXT NOT NULL,
            PRIMARY KEY (radio_key, slot)
        ) WITHOUT ROWID
        """
    )

    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" in {row[0] for row in await tables_cursor.fetchall()}:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        columns = {row[1] for row in await col_cursor.fetchall()}
        for column, kind in (
            ("channels_put_back", "INTEGER NOT NULL DEFAULT 0"),
            ("channels_put_back_what", "TEXT NOT NULL DEFAULT 'original'"),
            ("channels_put_back_set", "TEXT NOT NULL DEFAULT ''"),
        ):
            if column not in columns:
                await conn.execute(f"ALTER TABLE app_settings ADD COLUMN {column} {kind}")

    await conn.commit()
