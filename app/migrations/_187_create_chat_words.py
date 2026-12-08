import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``chat_word_learner`` and ``chat_words`` (Learn from chat).

    ``chat_word_learner``: one row (``id`` 1) with the live learner's settings.
    ``enabled`` (off by default), ``mode`` (``review``: new words wait in
    ``chat_words``; ``auto``: new words go straight into the wordlist),
    ``wordlist_id`` (the channel finder wordlist that receives words; NULL
    until the first word makes a "From chat" list), ``exclude_channels`` (JSON
    list of channel names never learned from, default ``#coredrive`` and
    ``#wardrive``), ``cursor_id`` (the last ``messages.id`` read; switching the
    learner on moves it to the newest message, so only chat that arrives after
    that is learned), ``words_added`` and ``last_run_at`` (status).

    ``chat_words``: words waiting for review (``status`` ``pending``) or turned
    down (``rejected``, never offered again). ``mentions`` counts the messages
    that used the word, ``channel`` is the last channel it was heard on.

    ``chat_word_learner.mentions_enabled`` (on by default) and
    ``mentions_cursor_id``: the ``#channel`` mention tracker, which reads all
    stored channel chat once and then keeps up with new messages.

    ``chat_channel_mentions``: one row per mentioned hashtag-channel name
    (lowercase, without ``#``): how many messages mentioned it, first and last
    seen, the channel it was last mentioned on and that message (clipped).

    Idempotent: ``IF NOT EXISTS`` and ``INSERT OR IGNORE``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS chat_word_learner (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            enabled INTEGER NOT NULL DEFAULT 0,
            mode TEXT NOT NULL DEFAULT 'review',
            wordlist_id INTEGER,
            exclude_channels TEXT NOT NULL DEFAULT '["#coredrive", "#wardrive"]',
            cursor_id INTEGER NOT NULL DEFAULT 0,
            words_added INTEGER NOT NULL DEFAULT 0,
            last_run_at INTEGER,
            mentions_enabled INTEGER NOT NULL DEFAULT 1,
            mentions_cursor_id INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    await conn.execute("INSERT OR IGNORE INTO chat_word_learner (id) VALUES (1)")
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS chat_words (
            word TEXT PRIMARY KEY,
            status TEXT NOT NULL DEFAULT 'pending',
            mentions INTEGER NOT NULL DEFAULT 1,
            first_seen INTEGER NOT NULL,
            last_seen INTEGER NOT NULL,
            channel TEXT
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_chat_words_status ON chat_words (status, mentions)"
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS chat_channel_mentions (
            name TEXT PRIMARY KEY,
            mentions INTEGER NOT NULL DEFAULT 1,
            first_seen INTEGER NOT NULL,
            last_seen INTEGER NOT NULL,
            source_channel TEXT,
            last_message TEXT
        )
        """
    )
    await conn.commit()
