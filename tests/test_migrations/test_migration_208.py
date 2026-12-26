"""Migration _208: keeping channels on the radio, off for everybody."""

import aiosqlite

from app.migrations._207_add_channels_put_back import migrate as migrate_207
from app.migrations._208_add_channels_kept import migrate


async def test_adds_the_setting_off_and_runs_twice():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)  # neither table is there yet
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
        await migrate_207(conn)
        await conn.execute(
            "INSERT INTO radio_filled_slots (radio_key, slot, channel_key) VALUES ('aa', 0, 'BB')"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT channels_kept FROM app_settings")
        assert await cursor.fetchall() == [(0,)]
        cursor = await conn.execute("SELECT by_hand FROM radio_filled_slots")
        assert await cursor.fetchall() == [(0,)]
        await conn.execute("UPDATE app_settings SET channels_kept = 1")
        await conn.execute("INSERT INTO radio_hidden_channels VALUES ('CC')")
        await migrate(conn)
        cursor = await conn.execute("SELECT channels_kept FROM app_settings")
        assert await cursor.fetchall() == [(1,)]
        cursor = await conn.execute("SELECT channel_key FROM radio_hidden_channels")
        assert await cursor.fetchall() == [("CC",)]
