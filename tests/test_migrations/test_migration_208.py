"""Migration _208: putting channels back, off for everybody, and its two tables."""

import aiosqlite

from app.migrations._208_add_channels_put_back import migrate


async def test_adds_the_settings_off_and_two_empty_tables_and_runs_twice():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)  # no settings table yet: only the new tables
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings VALUES (1)")
        await migrate(conn)
        await conn.execute("UPDATE app_settings SET channels_put_back = 1")
        await conn.execute("INSERT INTO radio_filled_slots VALUES ('aa', 0, 'BB')")
        await migrate(conn)
        cursor = await conn.execute(
            "SELECT channels_put_back, channels_put_back_what, channels_put_back_set "
            "FROM app_settings"
        )
        assert await cursor.fetchall() == [(1, "original", "")]
        cursor = await conn.execute("SELECT COUNT(*) FROM radio_saved_channels")
        assert await cursor.fetchone() == (0,)
        cursor = await conn.execute("SELECT * FROM radio_filled_slots")
        assert await cursor.fetchall() == [("aa", 0, "BB")]
