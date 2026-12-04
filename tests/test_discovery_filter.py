"""Skip new nodes whose advert has no location (discovery_require_location_types)."""

from unittest.mock import MagicMock, patch

import aiosqlite
import pytest

from app.decoder import ParsedAdvertisement
from app.migrations import get_version, run_migrations, set_version
from app.migrations._175_add_discovery_require_location_types import migrate
from app.models import AppSettings
from app.repository import AppSettingsRepository, ContactRepository
from app.services.discovery_filter import should_skip_new_contact
from tests.test_migrations.conftest import LATEST_SCHEMA_VERSION

KEY = "1234567890abcdef" * 4


def _settings(**kwargs) -> AppSettings:
    return AppSettings(**kwargs)


class TestShouldSkipNewContact:
    def test_no_location_on_required_type(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(1, None, None, s) == "no_location"

    def test_zero_zero_counts_as_no_location(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(1, 0.0, 0.0, s) == "no_location"

    def test_one_missing_coordinate_counts_as_no_location(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(1, 52.1, None, s) == "no_location"

    def test_location_present_is_kept(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(1, 52.1, 5.1, s) is None

    def test_only_zero_lat_is_a_location(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(1, 0.0, 5.1, s) is None

    def test_other_type_without_location_is_kept(self):
        s = _settings(discovery_require_location_types=[1])
        assert should_skip_new_contact(2, None, None, s) is None

    def test_blocked_type_wins(self):
        s = _settings(discovery_blocked_types=[1])
        assert should_skip_new_contact(1, None, None, s) == "type_blocked"

    def test_default_settings_skip_nothing(self):
        assert should_skip_new_contact(1, None, None, _settings()) is None


def _packet_info() -> MagicMock:
    info = MagicMock()
    info.path_length = 0
    info.path = b""
    info.path_hash_size = 1
    info.payload = b""
    return info


async def _advert(lat: float | None, lon: float | None, ts: int, captured) -> None:
    from app.packet_processor import _process_advertisement

    _, mock_broadcast = captured
    with (
        patch("app.packet_processor.broadcast_event", mock_broadcast),
        patch("app.packet_processor.parse_advertisement") as mock_parse,
        patch("app.packet_processor.verify_advert_signature", return_value=True),
    ):
        mock_parse.return_value = ParsedAdvertisement(
            public_key=KEY, name="NoFix", timestamp=ts, lat=lat, lon=lon, device_role=1
        )
        await _process_advertisement(b"", timestamp=ts, packet_info=_packet_info())


class TestAdvertIngest:
    @pytest.mark.asyncio
    async def test_new_client_without_location_is_skipped(self, test_db, captured_broadcasts):
        await AppSettingsRepository.update(discovery_require_location_types=[1])
        await _advert(None, None, 1000, captured_broadcasts)
        assert await ContactRepository.get_by_key(KEY) is None

    @pytest.mark.asyncio
    async def test_new_client_with_location_is_added(self, test_db, captured_broadcasts):
        await AppSettingsRepository.update(discovery_require_location_types=[1])
        await _advert(52.1, 5.1, 1000, captured_broadcasts)
        assert await ContactRepository.get_by_key(KEY) is not None

    @pytest.mark.asyncio
    async def test_existing_client_without_location_still_updates(
        self, test_db, captured_broadcasts
    ):
        await ContactRepository.upsert(
            {"public_key": KEY, "name": "Old", "type": 1, "last_advert": 900, "last_seen": 900}
        )
        await AppSettingsRepository.update(discovery_require_location_types=[1])
        await _advert(None, None, 1000, captured_broadcasts)
        contact = await ContactRepository.get_by_key(KEY)
        assert contact is not None
        assert contact.name == "NoFix"


class TestNewContactEvent:
    @pytest.mark.asyncio
    async def test_radio_new_contact_at_zero_zero_is_skipped(self, test_db):
        from app.event_handlers import on_new_contact

        await AppSettingsRepository.update(discovery_require_location_types=[1])

        class MockEvent:
            payload = {
                "public_key": "dd" * 32,
                "adv_name": "NoFix",
                "type": 1,
                "flags": 0,
                "adv_lat": 0.0,
                "adv_lon": 0.0,
            }

        with patch("app.event_handlers.broadcast_event") as mock_broadcast:
            await on_new_contact(MockEvent())

        assert await ContactRepository.get_by_key("dd" * 32) is None
        mock_broadcast.assert_not_called()

    @pytest.mark.asyncio
    async def test_radio_new_contact_with_location_is_added(self, test_db):
        from app.event_handlers import on_new_contact

        await AppSettingsRepository.update(discovery_require_location_types=[1])

        class MockEvent:
            payload = {
                "public_key": "ee" * 32,
                "adv_name": "HasFix",
                "type": 1,
                "flags": 0,
                "adv_lat": 52.1,
                "adv_lon": 5.1,
            }

        with patch("app.event_handlers.broadcast_event"):
            await on_new_contact(MockEvent())

        assert await ContactRepository.get_by_key("ee" * 32) is not None


class TestSettingsRouter:
    @pytest.mark.asyncio
    async def test_patch_keeps_valid_unique_types(self, test_db, client):
        response = await client.patch(
            "/api/settings", json={"discovery_require_location_types": [1, 9, 1, 3]}
        )
        assert response.status_code == 200
        assert response.json()["discovery_require_location_types"] == [1, 3]
        settings = await AppSettingsRepository.get()
        assert settings.discovery_require_location_types == [1, 3]


class TestMigration175:
    @pytest.mark.asyncio
    async def test_adds_column_default_empty_and_is_idempotent(self):
        conn = await aiosqlite.connect(":memory:")
        conn.row_factory = aiosqlite.Row
        try:
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.execute("INSERT INTO app_settings (id) VALUES (1)")
            await migrate(conn)
            await migrate(conn)
            cursor = await conn.execute("SELECT discovery_require_location_types FROM app_settings")
            assert (await cursor.fetchone())["discovery_require_location_types"] == "[]"
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_no_app_settings_table_is_a_noop(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await migrate(conn)
        finally:
            await conn.close()

    @pytest.mark.asyncio
    async def test_run_migrations_reaches_latest(self):
        conn = await aiosqlite.connect(":memory:")
        try:
            await set_version(conn, 174)
            await conn.execute("CREATE TABLE app_settings (id INTEGER PRIMARY KEY)")
            await conn.commit()
            await run_migrations(conn)
            assert await get_version(conn) == LATEST_SCHEMA_VERSION == 175
        finally:
            await conn.close()
