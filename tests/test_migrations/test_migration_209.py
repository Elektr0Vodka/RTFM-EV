"""Migration _209: keeping channels on the radio, off for everybody."""

import aiosqlite

from app.migrations._208_add_channels_put_back import migrate as migrate_208
from app.migrations._209_add_channels_kept import migrate


async def test_adds_the_setting_off_and_runs_twice():
    async with aiosqlite.connect(":memory:") as conn:
        await migrate(conn)  # neither table is there yet
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
        await migrate_208(conn)
        await conn.execute(
            "INSERT INTO radio_filled_slots (radio_key, slot, channel_key) VALUES ('aa', 0, 'BB')"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT channels_kept FROM app_settings")
        assert await cursor.fetchall() == [(0,)]
        # Possibly from a loadout, so it never makes room for a send.
        cursor = await conn.execute("SELECT by_hand FROM radio_filled_slots")
        assert await cursor.fetchall() == [(1,)]
        await conn.execute("UPDATE app_settings SET channels_kept = 1")
        await conn.execute("INSERT INTO radio_hidden_channels VALUES ('CC')")
        await migrate(conn)
        cursor = await conn.execute("SELECT channels_kept FROM app_settings")
        assert await cursor.fetchall() == [(1,)]
        cursor = await conn.execute("SELECT channel_key FROM radio_hidden_channels")
        assert await cursor.fetchall() == [("CC",)]


async def test_a_run_that_stopped_halfway_is_finished_by_the_next():
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
        await migrate_208(conn)
        await conn.execute(
            "INSERT INTO radio_filled_slots (radio_key, slot, channel_key) VALUES ('aa', 0, 'BB')"
        )
        await conn.execute(
            "ALTER TABLE radio_filled_slots ADD COLUMN by_hand INTEGER NOT NULL DEFAULT 0"
        )
        await migrate(conn)
        cursor = await conn.execute("SELECT by_hand FROM radio_filled_slots")
        assert await cursor.fetchall() == [(1,)]
