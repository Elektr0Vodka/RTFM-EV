"""Tests for migration 207: messages this app sent itself."""

import aiosqlite

from app.migrations._207_message_sent_here import migrate

_TABLE = (
    "CREATE TABLE messages (id INTEGER PRIMARY KEY, type TEXT, conversation_key TEXT, "
    "text TEXT, outgoing INTEGER DEFAULT 0, acked INTEGER DEFAULT 0)"
)


async def _rows(conn) -> dict[str, int]:
    cursor = await conn.execute("SELECT text, sent_here FROM messages")
    return dict(await cursor.fetchall())


async def test_only_an_acknowledged_direct_message_of_ours_is_marked():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute(_TABLE)
        await conn.executemany(
            "INSERT INTO messages (type, conversation_key, text, outgoing, acked) "
            "VALUES (?, 'k', ?, ?, ?)",
            [
                ("PRIV", "acknowledged", 1, 2),
                ("PRIV", "never acknowledged", 1, 0),
                ("PRIV", "received", 0, 0),
                ("CHAN", "channel, heard back", 1, 3),
            ],
        )
        await migrate(conn)
        assert await _rows(conn) == {
            "acknowledged": 1,
            "never acknowledged": 0,
            "received": 0,
            "channel, heard back": 0,
        }


async def test_a_run_that_stopped_after_adding_the_column_is_finished_by_the_next():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute(_TABLE)
        await conn.executemany(
            "INSERT INTO messages (type, conversation_key, text, outgoing, acked) "
            "VALUES ('PRIV', 'k', ?, 1, ?)",
            [("acknowledged", 1), ("never acknowledged", 0)],
        )
        # What a stop between the two steps leaves: the column, and no marks.
        await conn.execute("ALTER TABLE messages ADD COLUMN sent_here INTEGER NOT NULL DEFAULT 0")
        await conn.commit()

        await migrate(conn)

        assert await _rows(conn) == {"acknowledged": 1, "never acknowledged": 0}


async def test_a_second_run_gives_the_same_result():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute(_TABLE)
        await conn.executemany(
            "INSERT INTO messages (type, conversation_key, text, outgoing, acked) "
            "VALUES ('PRIV', 'k', ?, 1, ?)",
            [("acknowledged", 1), ("never acknowledged", 0)],
        )
        await migrate(conn)
        await migrate(conn)
        assert await _rows(conn) == {"acknowledged": 1, "never acknowledged": 0}


async def test_without_the_table_nothing_happens():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)
        cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
        assert await cursor.fetchall() == []
