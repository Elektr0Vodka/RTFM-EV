import pytest

from app.models import SoundEvents
from app.repository import AppSettingsRepository


@pytest.mark.asyncio
async def test_sound_settings_defaults_and_roundtrip(test_db):
    settings = await AppSettingsRepository.get()
    assert settings.sound_events == SoundEvents()
    assert settings.sound_events.tick.choice == "tick"
    assert settings.mention_sound_volume == 80
    assert settings.mention_sound_custom is None

    events = SoundEvents()
    events.channel.enabled = True
    events.channel.choice = "bingbong"
    events.mention.mode = "always"
    await AppSettingsRepository.update(sound_events=events, mention_sound_volume=55)
    updated = await AppSettingsRepository.get()
    assert updated.sound_events == events
    assert updated.mention_sound_volume == 55


@pytest.mark.asyncio
async def test_sound_settings_patch(test_db, client):
    body = SoundEvents().model_dump()
    body["battery"] = {"enabled": True, "choice": "bong"}
    r = await client.patch("/api/settings", json={"sound_events": body})
    assert r.status_code == 200
    assert r.json()["sound_events"]["battery"] == {"enabled": True, "choice": "bong"}

    body["mention"]["mode"] = "sometimes"
    r = await client.patch("/api/settings", json={"sound_events": body})
    assert r.status_code == 422


@pytest.mark.asyncio
async def test_mention_sound_volume_is_clamped(test_db):
    await AppSettingsRepository.update(mention_sound_volume=999)
    assert (await AppSettingsRepository.get()).mention_sound_volume == 100
    await AppSettingsRepository.update(mention_sound_volume=-10)
    assert (await AppSettingsRepository.get()).mention_sound_volume == 0
