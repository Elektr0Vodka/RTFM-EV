import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Mark the messages this app sent itself.

    ``messages.sent_here`` (INTEGER, default 0) is 1 for a message stored by
    the app's own send path. ``outgoing`` does not say that for every row: the
    earlier scan of stored packets could set it too.

    Existing rows: an outgoing message with an acknowledgement is marked,
    because the ack count of a direct message is only raised for a send this
    app registered. One that was never acknowledged stays 0; the contact
    counts as written to again with the next message.

    Safe to run again: skips an absent table, adds the column only when it is
    missing, and marks the rows on every run. A run that stopped after adding
    the column is finished by the next one.
    """
    table_cursor = await conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'messages'"
    )
    if await table_cursor.fetchone() is None:
        await conn.commit()
        return

    cursor = await conn.execute("PRAGMA table_info(messages)")
    columns = {row[1] for row in await cursor.fetchall()}
    if "sent_here" not in columns:
        await conn.execute("ALTER TABLE messages ADD COLUMN sent_here INTEGER NOT NULL DEFAULT 0")
    if {"outgoing", "acked", "type"} <= columns:
        await conn.execute(
            "UPDATE messages SET sent_here = 1 "
            "WHERE type = 'PRIV' AND outgoing = 1 AND acked > 0 AND sent_here = 0"
        )
    await conn.commit()
