import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``message_translations``, the Translate cache.

    One row per (message, target language, model): ``text`` is the
    translation, ``same_language`` 1 when the model found the message already
    in the target language (``text`` is then empty). ``message_id`` is a
    foreign key to ``messages`` with ``ON DELETE CASCADE``, so deleting a
    message, by hand or by retention cleanup, also removes its translations.
    The primary key starts with ``message_id``, which covers the cascade.

    Idempotent: ``CREATE ... IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS message_translations (
            message_id INTEGER NOT NULL
                REFERENCES messages(id) ON DELETE CASCADE,
            target TEXT NOT NULL,
            model TEXT NOT NULL,
            text TEXT NOT NULL,
            same_language INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            PRIMARY KEY (message_id, target, model)
        )
        """
    )
    await conn.commit()
