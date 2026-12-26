import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Keep the channels on the radio while RTFM-EV is connected (off for everybody).

    ``app_settings.channels_kept`` holds the choice. ``radio_hidden_channels``: channels
    deleted in RTFM-EV while the option was on. They are still on the radio, so without
    this list every connect would bring them back. ``radio_filled_slots.by_hand``: the
    channel came from a loadout, so it is the user's and never makes room for another.
    Which rows did is not known for those from before this column, so they all count as such.

    Safe to run again: guards the table and every column, and marks the rows on every run,
    so a run that stopped halfway is finished by the next. An older build ignores all of it.
    """
    await conn.execute(
        "CREATE TABLE IF NOT EXISTS radio_hidden_channels (channel_key TEXT PRIMARY KEY) "
        "WITHOUT ROWID"
    )

    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    for table, column in (("app_settings", "channels_kept"), ("radio_filled_slots", "by_hand")):
        if table not in tables:
            continue
        col_cursor = await conn.execute(f"PRAGMA table_info({table})")
        if column not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute(
                f"ALTER TABLE {table} ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0"
            )
    if "radio_filled_slots" in tables:
        await conn.execute("UPDATE radio_filled_slots SET by_hand = 1 WHERE by_hand = 0")

    await conn.commit()
