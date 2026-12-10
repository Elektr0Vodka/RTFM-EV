"""In-memory cache for ``AppSettingsRepository.get()``."""

import pytest

from app.database import Database
from app.repository import settings as settings_mod
from app.repository.settings import AppSettingsRepository


class _CountingReader:
    """Wrap db.readonly to count how often get() reaches the database."""

    def __init__(self, db):
        self.db = db
        self.calls = 0
        self._orig = db.readonly

    def __enter__(self):
        def counted():
            self.calls += 1
            return self._orig()

        self.db.readonly = counted
        return self

    def __exit__(self, *exc):
        del self.db.readonly


@pytest.mark.asyncio
async def test_second_get_does_not_hit_db(test_db):
    await AppSettingsRepository.get()
    with _CountingReader(test_db) as counter:
        await AppSettingsRepository.get()
        await AppSettingsRepository.get()
    assert counter.calls == 0


@pytest.mark.asyncio
async def test_update_visible_on_next_get(test_db):
    before = await AppSettingsRepository.get()
    await AppSettingsRepository.update(max_radio_contacts=before.max_radio_contacts + 7)
    after = await AppSettingsRepository.get()
    assert after.max_radio_contacts == before.max_radio_contacts + 7


@pytest.mark.asyncio
async def test_toggles_invalidate(test_db):
    await AppSettingsRepository.get()
    await AppSettingsRepository.toggle_blocked_key("AABB")
    assert "aabb" in (await AppSettingsRepository.get()).blocked_keys
    await AppSettingsRepository.toggle_blocked_name("spammer")
    assert "spammer" in (await AppSettingsRepository.get()).blocked_names
    await AppSettingsRepository.toggle_blocked_key("AABB")
    assert "aabb" not in (await AppSettingsRepository.get()).blocked_keys


@pytest.mark.asyncio
async def test_mutating_returned_object_does_not_leak(test_db):
    await AppSettingsRepository.update(blocked_keys=["aa"])
    first = await AppSettingsRepository.get()
    first.blocked_keys.append("zz")
    first.max_radio_contacts = 12345
    second = await AppSettingsRepository.get()
    assert second.blocked_keys == ["aa"]
    assert second.max_radio_contacts != 12345
    second.blocked_keys.append("yy")
    assert (await AppSettingsRepository.get()).blocked_keys == ["aa"]


@pytest.mark.asyncio
async def test_failed_update_leaves_no_stale_cache(test_db):
    before = await AppSettingsRepository.get()

    real_apply = AppSettingsRepository._apply_updates

    async def boom(conn, **kwargs):
        await real_apply(conn, **kwargs)  # written inside the tx, then it rolls back
        raise RuntimeError("boom")

    AppSettingsRepository._apply_updates = staticmethod(boom)
    try:
        with pytest.raises(RuntimeError):
            await AppSettingsRepository.update(max_radio_contacts=before.max_radio_contacts + 5)
    finally:
        AppSettingsRepository._apply_updates = staticmethod(real_apply)
    after = await AppSettingsRepository.get()
    assert after.max_radio_contacts == before.max_radio_contacts


@pytest.mark.asyncio
async def test_read_racing_a_write_does_not_store_stale(test_db):
    """A write that lands while get() awaits the DB must not leave the old value cached."""
    await AppSettingsRepository.get()
    settings_mod.invalidate_settings_cache()
    real_get_in_conn = AppSettingsRepository._get_in_conn

    async def slow(conn):
        value = await real_get_in_conn(conn)  # reads the old row
        settings_mod.invalidate_settings_cache()  # a write commits and invalidates meanwhile
        return value

    AppSettingsRepository._get_in_conn = staticmethod(slow)
    try:
        await AppSettingsRepository.get()
    finally:
        AppSettingsRepository._get_in_conn = staticmethod(real_get_in_conn)
    assert settings_mod._cache is None


@pytest.mark.asyncio
async def test_cache_does_not_survive_reconnect(tmp_path):
    path = str(tmp_path / "a.db")
    database = Database(path)
    original = settings_mod.db
    settings_mod.db = database
    try:
        await database.connect()
        await AppSettingsRepository.update(max_radio_contacts=111)
        assert (await AppSettingsRepository.get()).max_radio_contacts == 111
        await database.disconnect()
        # Change the file behind the cache's back, then reconnect.
        import sqlite3

        raw = sqlite3.connect(path)
        raw.execute("UPDATE app_settings SET max_radio_contacts = 222 WHERE id = 1")
        raw.commit()
        raw.close()
        await database.connect()
        assert (await AppSettingsRepository.get()).max_radio_contacts == 222
    finally:
        await database.disconnect()
        settings_mod.db = original


@pytest.mark.asyncio
async def test_other_column_writers_do_not_touch_model_fields(test_db):
    """Writers of columns outside AppSettings (distress, meshdeck, ...) need no invalidation."""
    from app.models import AppSettings

    for col in ("distress_alerts", "meshdeck_columns", "node_watch", "route_watch"):
        assert col not in AppSettings.model_fields
