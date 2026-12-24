import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``dm_outbox``: direct messages waiting to be sent later.

    One row per waiting message. ``mode`` is ``when_heard`` (send when the
    contact is heard again) or ``at_time`` (send at ``send_at``). ``state`` is
    ``waiting``, ``sending`` (a try is on air and waits for its ACK) or
    ``failed`` (every try used up). ``heard_after`` is the moment from which a
    reception of the contact counts for ``when_heard``; ``forced`` is set by
    "Send now". ``message_id`` points at the chat row of the latest try.
    Deleting the contact removes its waiting messages.

    Idempotent: ``IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS dm_outbox (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            contact_key TEXT NOT NULL
                REFERENCES contacts(public_key) ON DELETE CASCADE,
            text TEXT NOT NULL,
            smaz INTEGER NOT NULL DEFAULT 0,
            mode TEXT NOT NULL,
            send_at INTEGER,
            state TEXT NOT NULL DEFAULT 'waiting',
            attempt_count INTEGER NOT NULL DEFAULT 0,
            next_attempt_at INTEGER,
            heard_after INTEGER NOT NULL,
            forced INTEGER NOT NULL DEFAULT 0,
            last_attempt_at INTEGER,
            last_error TEXT,
            message_id INTEGER,
            created_at INTEGER NOT NULL
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_dm_outbox_contact ON dm_outbox (contact_key, state)"
    )
    await conn.commit()
