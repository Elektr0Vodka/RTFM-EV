import json

import aiosqlite
import pytest

from app.migrations._197_add_sound_events import migrate
from app.models import SoundEvents


async def _run(enabled: int, choice: str) -> SoundEvents:
    async with aiosqlite.connect(":memory:") as conn:
        await conn.execute(
            "CREATE TABLE app_settings (id INTEGER PRIMARY KEY, "
            "mention_sound_enabled INTEGER, mention_sound_choice TEXT)"
        )
        await conn.execute("INSERT INTO app_settings VALUES (1, ?, ?)", (enabled, choice))
        await migrate(conn)
        # Idempotent: a second run keeps what the first one wrote.
        await conn.execute("UPDATE app_settings SET mention_sound_choice = 'bong'")
        await migrate(conn)
        row = await (await conn.execute("SELECT sound_events FROM app_settings")).fetchone()
        return SoundEvents.model_validate(json.loads(row[0]))


@pytest.mark.asyncio
async def test_existing_enabled_sound_keeps_dm_mention_and_room_posts():
    events = await _run(1, "tuduludu")
    for event in (events.dm, events.mention, events.room):
        assert (event.enabled, event.choice) == (True, "tuduludu")
    assert events.mention.mode == "on"
    assert not events.channel.enabled
    assert not events.battery.enabled
    assert not events.tick.enabled


@pytest.mark.asyncio
async def test_existing_disabled_sound_stays_silent():
    events = await _run(0, "custom")
    for name in ("dm", "mention", "channel", "room", "battery", "tick"):
        assert not getattr(events, name).enabled
    assert events.dm.choice == "custom"
