import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Mark the messages this app sent itself.

    ``messages.sent_here`` (INTEGER, default 0) is 1 for a message stored by
    the app's own send path. ``outgoing`` cannot say that: it is also set for
    one of our own messages heard on air, which the received packet decides.

    Existing rows: an outgoing message with an acknowledgement is marked,
    because the ack count of a direct message is only raised for a send this
    app registered. One that was never acknowledged stays 0; the contact
    counts as written to again with the next message.

    Idempotent: skips an absent table, and the backfill runs only when the
    column is added.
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
                "WHERE type = 'PRIV' AND outgoing = 1 AND acked > 0"
            )
    await conn.commit()
