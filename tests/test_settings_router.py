"""Tests for settings router endpoints and validation behavior."""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from meshcore import EventType
from pydantic import ValidationError

from app.models import (
    CONTACT_TYPE_REPEATER,
    AnalyzerSite,
    AppSettings,
    ContactUpsert,
    HandyInfoCustomEntry,
    HandyInfoOverride,
    HandyInfoSettings,
)
from app.repository import AppSettingsRepository, ContactRepository
from app.routers.settings import (
    AppSettingsUpdate,
    FavoriteRequest,
    TrackedTelemetryRequest,
    get_telemetry_schedule,
    toggle_favorite,
    toggle_tracked_telemetry,
    toggle_tracked_telemetry_contact,
    update_settings,
)
from app.services.flood_scope import FORCE_UNSCOPED_FRAME


class TestUpdateSettings:
    @pytest.mark.asyncio
    async def test_forwards_only_provided_fields(self, test_db):
        result = await update_settings(
            AppSettingsUpdate(
                max_radio_contacts=321,
                advert_interval=3600,
            )
        )

        assert result.max_radio_contacts == 321
        assert result.advert_interval == 3600

    @pytest.mark.asyncio
    async def test_advert_interval_below_minimum_is_clamped_to_one_hour(self, test_db):
        result = await update_settings(AppSettingsUpdate(advert_interval=600))
        assert result.advert_interval == 3600

    @pytest.mark.asyncio
    async def test_advert_interval_zero_stays_disabled(self, test_db):
        result = await update_settings(AppSettingsUpdate(advert_interval=0))
        assert result.advert_interval == 0

    @pytest.mark.asyncio
    async def test_advert_interval_above_minimum_is_preserved(self, test_db):
        result = await update_settings(AppSettingsUpdate(advert_interval=86400))
        assert result.advert_interval == 86400

    @pytest.mark.asyncio
    async def test_empty_patch_returns_current_settings(self, test_db):
        result = await update_settings(AppSettingsUpdate())

        # Should return default settings without error
        assert isinstance(result, AppSettings)
        assert result.max_radio_contacts == 200  # default

    @pytest.mark.asyncio
    async def test_backup_settings_round_trip(self, test_db):
        result = await update_settings(
            AppSettingsUpdate(
                backup_to_path_enabled=True,
                backup_destination_path="  /mnt/backups  ",
            )
        )
        assert result.backup_to_path_enabled is True
        # path is trimmed
        assert result.backup_destination_path == "/mnt/backups"

    @pytest.mark.asyncio
    async def test_backup_schedule_settings_round_trip(self, test_db):
        """The PATCH path must forward the scheduled-backup fields to storage."""
        result = await update_settings(
            AppSettingsUpdate(
                backup_schedule_enabled=True,
                backup_schedule_interval_hours=12,
                backup_schedule_keep=5,
            )
        )
        assert result.backup_schedule_enabled is True
        assert result.backup_schedule_interval_hours == 12
        assert result.backup_schedule_keep == 5

    def test_backup_schedule_bounds_rejected(self):
        with pytest.raises(ValidationError):
            AppSettingsUpdate(backup_schedule_interval_hours=0)
        with pytest.raises(ValidationError):
            AppSettingsUpdate(backup_schedule_keep=0)

    @pytest.mark.asyncio
    async def test_backup_settings_default_off(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.backup_to_path_enabled is False
        assert result.backup_destination_path == ""

    @pytest.mark.asyncio
    async def test_persists_openhop_api_config(self, test_db):
        """The PATCH path must forward openhop url/token to storage."""
        result = await update_settings(
            AppSettingsUpdate(
                openhop_api_url="http://127.0.0.1:8010",
                openhop_api_token="tok123",
            )
        )
        assert result.openhop_api_url == "http://127.0.0.1:8010"
        assert result.openhop_api_token == "tok123"

        fresh = await AppSettingsRepository.get()
        assert fresh.openhop_api_url == "http://127.0.0.1:8010"
        assert fresh.openhop_api_token == "tok123"

    @pytest.mark.asyncio
    async def test_openhop_empty_token_kept_url_cleared(self, test_db):
        await update_settings(AppSettingsUpdate(openhop_api_url="http://x", openhop_api_token="t"))
        result = await update_settings(
            AppSettingsUpdate(openhop_api_url="  ", openhop_api_token="")
        )
        # URL still clears; the token is write-only and kept when blank.
        assert result.openhop_api_url == ""
        assert result.openhop_api_token == "t"

    @pytest.mark.asyncio
    async def test_openhop_token_updates_when_nonempty(self, test_db):
        await update_settings(AppSettingsUpdate(openhop_api_token="old"))
        result = await update_settings(AppSettingsUpdate(openhop_api_token="new"))
        assert result.openhop_api_token == "new"

    @pytest.mark.asyncio
    async def test_openhop_token_kept_when_only_url_patched(self, test_db):
        await update_settings(AppSettingsUpdate(openhop_api_token="keepme"))
        result = await update_settings(AppSettingsUpdate(openhop_api_url="http://y"))
        assert result.openhop_api_token == "keepme"
        assert result.openhop_api_url == "http://y"

    @pytest.mark.asyncio
    async def test_show_mention_ticker_defaults_enabled(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.show_mention_ticker is True

    @pytest.mark.asyncio
    async def test_show_mention_ticker_round_trip(self, test_db):
        """show_mention_ticker should be saved and retrieved correctly."""
        result = await update_settings(AppSettingsUpdate(show_mention_ticker=False))
        assert result.show_mention_ticker is False

        fresh = await AppSettingsRepository.get()
        assert fresh.show_mention_ticker is False

    @pytest.mark.asyncio
    async def test_date_time_format_defaults_auto(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.date_time_format == "auto"

    @pytest.mark.asyncio
    async def test_date_time_format_round_trip(self, test_db):
        """The UI date/time format is forwarded and persisted."""
        result = await update_settings(AppSettingsUpdate(date_time_format="24h_dmy"))
        assert result.date_time_format == "24h_dmy"

        fresh = await AppSettingsRepository.get()
        assert fresh.date_time_format == "24h_dmy"

    @pytest.mark.asyncio
    async def test_date_time_format_ignores_unknown_value(self, test_db):
        """A stale/rogue client value is ignored, leaving the default."""
        result = await update_settings(AppSettingsUpdate(date_time_format="nonsense"))
        assert result.date_time_format == "auto"

    async def test_battery_chemistry_defaults_lipo(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.battery_chemistry == "lipo"

    @pytest.mark.asyncio
    async def test_battery_chemistry_round_trip(self, test_db):
        """The global default battery chemistry is forwarded and persisted."""
        result = await update_settings(AppSettingsUpdate(battery_chemistry="lifepo4"))
        assert result.battery_chemistry == "lifepo4"

        fresh = await AppSettingsRepository.get()
        assert fresh.battery_chemistry == "lifepo4"

    @pytest.mark.asyncio
    async def test_battery_chemistry_ignores_unknown_value(self, test_db):
        """A stale/rogue client value is ignored, leaving the default."""
        result = await update_settings(AppSettingsUpdate(battery_chemistry="nonsense"))
        assert result.battery_chemistry == "lipo"

    async def test_packet_group_by_content_defaults_off(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.packet_group_by_content is False

    @pytest.mark.asyncio
    async def test_packet_group_by_content_round_trip(self, test_db):
        """The shared 'group repeats by content' toggle is forwarded and persisted."""
        result = await update_settings(AppSettingsUpdate(packet_group_by_content=True))
        assert result.packet_group_by_content is True

        fresh = await AppSettingsRepository.get()
        assert fresh.packet_group_by_content is True

    @pytest.mark.asyncio
    async def test_chat_entity_settings_defaults(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.chat_parse_pubkeys is False
        assert result.chat_parse_coordinates is False
        assert result.chat_url_previews is False
        assert result.chat_linkify_urls is True

    @pytest.mark.asyncio
    async def test_chat_entity_settings_round_trip(self, test_db):
        await update_settings(
            AppSettingsUpdate(
                chat_parse_pubkeys=True,
                chat_parse_coordinates=True,
                chat_url_previews=True,
                chat_linkify_urls=False,
            )
        )
        fresh = await AppSettingsRepository.get()
        assert fresh.chat_parse_pubkeys is True
        assert fresh.chat_parse_coordinates is True
        assert fresh.chat_url_previews is True
        assert fresh.chat_linkify_urls is False

    @pytest.mark.asyncio
    async def test_brand_name_and_hidden_round_trip(self, test_db):
        result = await update_settings(
            AppSettingsUpdate(brand_name="  MeshHQ  ", brand_hidden=True)
        )
        assert result.brand_name == "MeshHQ"  # trimmed
        assert result.brand_hidden is True

    @pytest.mark.asyncio
    async def test_brand_name_truncated_to_cap(self, test_db):
        result = await update_settings(AppSettingsUpdate(brand_name="x" * 200))
        assert len(result.brand_name) == 64

    @pytest.mark.asyncio
    async def test_valid_png_icon_is_stored(self, test_db):
        icon = "data:image/png;base64,iVBORw0KGgo="
        result = await update_settings(AppSettingsUpdate(brand_icon=icon))
        assert result.brand_icon == icon

    @pytest.mark.asyncio
    async def test_empty_icon_clears(self, test_db):
        await update_settings(AppSettingsUpdate(brand_icon="data:image/png;base64,iVBORw0KGgo="))
        result = await update_settings(AppSettingsUpdate(brand_icon=""))
        assert result.brand_icon == ""

    @pytest.mark.asyncio
    async def test_disallowed_icon_mime_rejected(self, test_db):
        with pytest.raises(HTTPException) as exc:
            await update_settings(
                AppSettingsUpdate(brand_icon="data:text/html;base64,PHNjcmlwdD4=")
            )
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_oversized_icon_rejected(self, test_db):
        big = "data:image/png;base64," + ("A" * 131073)
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(brand_icon=big))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_auto_add_mentioned_channels_defaults_disabled(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.auto_add_mentioned_channels is False

    @pytest.mark.asyncio
    async def test_auto_add_mentioned_channels_round_trip(self, test_db):
        result = await update_settings(AppSettingsUpdate(auto_add_mentioned_channels=True))
        assert result.auto_add_mentioned_channels is True
        fresh = await AppSettingsRepository.get()
        assert fresh.auto_add_mentioned_channels is True

    @pytest.mark.asyncio
    async def test_registry_sync_url_defaults_empty(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.registry_sync_url == ""

    @pytest.mark.asyncio
    async def test_registry_sync_url_round_trip(self, test_db):
        url = "https://example.com/channels.json"
        result = await update_settings(AppSettingsUpdate(registry_sync_url=url))
        assert result.registry_sync_url == url

        fresh = await AppSettingsRepository.get()
        assert fresh.registry_sync_url == url

    @pytest.mark.asyncio
    async def test_region_sync_url_defaults_empty(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.region_sync_url == ""

    @pytest.mark.asyncio
    async def test_region_sync_url_round_trip(self, test_db):
        url = "https://meshcore-analyzer.eu/api/regions/scopes"
        result = await update_settings(AppSettingsUpdate(region_sync_url=url))
        assert result.region_sync_url == url

        fresh = await AppSettingsRepository.get()
        assert fresh.region_sync_url == url

    @pytest.mark.asyncio
    async def test_wordlist_sync_url_defaults_empty(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.wordlist_sync_url == ""

    @pytest.mark.asyncio
    async def test_wordlist_sync_url_round_trip(self, test_db):
        url = "https://example.com/wordlist.json"
        result = await update_settings(AppSettingsUpdate(wordlist_sync_url=url))
        assert result.wordlist_sync_url == url

        fresh = await AppSettingsRepository.get()
        assert fresh.wordlist_sync_url == url
        assert fresh.wordlist_sync_urls == [url]

    @pytest.mark.asyncio
    async def test_wordlist_sync_urls_cleaned_and_mirrored(self, test_db):
        result = await update_settings(
            AppSettingsUpdate(
                wordlist_sync_urls=[
                    " https://a.example/w.json ",
                    "",
                    "https://b.example/w.json",
                    "https://a.example/w.json",
                ]
            )
        )
        assert result.wordlist_sync_urls == ["https://a.example/w.json", "https://b.example/w.json"]
        # The deprecated single-URL field mirrors the first entry.
        assert result.wordlist_sync_url == "https://a.example/w.json"

        fresh = await AppSettingsRepository.get()
        assert fresh.wordlist_sync_urls == ["https://a.example/w.json", "https://b.example/w.json"]

        cleared = await update_settings(AppSettingsUpdate(wordlist_sync_urls=[]))
        assert cleared.wordlist_sync_urls == []
        assert cleared.wordlist_sync_url == ""

    @pytest.mark.asyncio
    async def test_wordlist_sync_urls_cap(self, test_db):
        from app.models import MAX_WORDLIST_SYNC_URLS

        at_cap = [f"https://w{i}.example/w.json" for i in range(MAX_WORDLIST_SYNC_URLS)]
        result = await update_settings(AppSettingsUpdate(wordlist_sync_urls=at_cap))
        assert result.wordlist_sync_urls == at_cap

        with pytest.raises(HTTPException) as exc:
            await update_settings(
                AppSettingsUpdate(wordlist_sync_urls=[*at_cap, "https://one-more.example/w.json"])
            )
        assert exc.value.status_code == 400
        assert (await AppSettingsRepository.get()).wordlist_sync_urls == at_cap

    @pytest.mark.asyncio
    async def test_legacy_wordlist_sync_url_replaces_list_and_clears(self, test_db):
        await update_settings(
            AppSettingsUpdate(
                wordlist_sync_urls=["https://a.example/w.json", "https://b.example/w.json"]
            )
        )
        result = await update_settings(
            AppSettingsUpdate(wordlist_sync_url="https://c.example/w.json")
        )
        assert result.wordlist_sync_urls == ["https://c.example/w.json"]

        result = await update_settings(AppSettingsUpdate(wordlist_sync_url=""))
        assert result.wordlist_sync_urls == []
        assert result.wordlist_sync_url == ""

    @pytest.mark.asyncio
    async def test_list_wins_over_legacy_field_in_one_update(self, test_db):
        result = await update_settings(
            AppSettingsUpdate(
                wordlist_sync_url="https://legacy.example/w.json",
                wordlist_sync_urls=["https://a.example/w.json"],
            )
        )
        assert result.wordlist_sync_urls == ["https://a.example/w.json"]

    @pytest.mark.asyncio
    async def test_analyzer_sites_defaults_empty(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.analyzer_sites == []

    @pytest.mark.asyncio
    async def test_analyzer_sites_name_resolution_fields_round_trip(self, test_db):
        sites = [
            AnalyzerSite(
                name="Corn",
                node_url_template="https://corn.example/#node?id={pubkey}",
                node_api_url_template=" https://corn.example/api/nodes/{pubkey}/detail ",
                resolution_enabled=True,
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        site = result.analyzer_sites[0]
        assert site.node_api_url_template == "https://corn.example/api/nodes/{pubkey}/detail"
        assert site.resolution_enabled is True
        fresh = await AppSettingsRepository.get()
        assert fresh.analyzer_sites[0].resolution_enabled is True

    @pytest.mark.asyncio
    async def test_analyzer_sites_resolution_needs_an_api_template(self, test_db):
        sites = [
            AnalyzerSite(
                name="Radar",
                node_url_template="https://radar.example/node/{pubkey}",
                resolution_enabled=True,
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert result.analyzer_sites[0].node_api_url_template is None
        assert result.analyzer_sites[0].resolution_enabled is False

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_bad_api_template(self, test_db):
        sites = [
            AnalyzerSite(
                name="Corn",
                node_url_template="https://corn.example/#node?id={pubkey}",
                node_api_url_template="https://corn.example/api/nodes/detail",
            )
        ]
        with pytest.raises(HTTPException) as exc_info:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc_info.value.status_code == 400

    @pytest.mark.asyncio
    async def test_analyzer_sites_round_trip(self, test_db):
        sites = [
            AnalyzerSite(
                name="mc-radar",
                node_url_template="https://mc-radar.woodwar.com/node/{pubkey}",
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert len(result.analyzer_sites) == 1
        assert result.analyzer_sites[0].name == "mc-radar"
        assert result.analyzer_sites[0].node_url_template.endswith("/node/{pubkey}")
        assert result.analyzer_sites[0].packet_url_template is None

        fresh = await AppSettingsRepository.get()
        assert fresh.analyzer_sites == result.analyzer_sites

    @pytest.mark.asyncio
    async def test_analyzer_sites_packet_template_round_trip(self, test_db):
        sites = [
            AnalyzerSite(
                name="cornmeister",
                node_url_template="https://cornmeister.nl/#node?id={pubkey}",
                packet_url_template="https://cornmeister.nl/#packets?hash={hash}",
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert result.analyzer_sites[0].packet_url_template == (
            "https://cornmeister.nl/#packets?hash={hash}"
        )

    @pytest.mark.asyncio
    async def test_analyzer_sites_channel_template_round_trip(self, test_db):
        sites = [
            AnalyzerSite(
                name="meshcore-analyzer.eu",
                node_url_template="https://meshcore-analyzer.eu/#node?id={pubkey}",
                channel_url_template="https://meshcore-analyzer.eu/#channels?channel={name}",
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert result.analyzer_sites[0].channel_url_template == (
            "https://meshcore-analyzer.eu/#channels?channel={name}"
        )

        fresh = await AppSettingsRepository.get()
        assert fresh.analyzer_sites == result.analyzer_sites

    @pytest.mark.asyncio
    async def test_analyzer_sites_accepts_channel_key_placeholder(self, test_db):
        sites = [
            AnalyzerSite(
                name="custom",
                node_url_template="https://x.example/{pubkey}",
                channel_url_template="https://x.example/ch/{channel}",
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert result.analyzer_sites[0].channel_url_template == "https://x.example/ch/{channel}"

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_bad_channel_template(self, test_db):
        sites = [
            AnalyzerSite(
                name="bad",
                node_url_template="https://example.com/{pubkey}",
                channel_url_template="https://example.com/channels-no-placeholder",
            )
        ]
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_analyzer_sites_name_and_template_stripped(self, test_db):
        sites = [
            AnalyzerSite(
                name="  mc-radar  ",
                node_url_template="  https://mc-radar.woodwar.com/node/{pubkey}  ",
            )
        ]
        result = await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert result.analyzer_sites[0].name == "mc-radar"
        assert result.analyzer_sites[0].node_url_template == (
            "https://mc-radar.woodwar.com/node/{pubkey}"
        )

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_missing_pubkey_placeholder(self, test_db):
        sites = [AnalyzerSite(name="bad", node_url_template="https://example.com/node")]
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_non_http_template(self, test_db):
        sites = [AnalyzerSite(name="bad", node_url_template="javascript:alert('{pubkey}')")]
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_empty_name(self, test_db):
        sites = [AnalyzerSite(name="   ", node_url_template="https://example.com/{pubkey}")]
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_defaults_empty(self, test_db):
        result = await update_settings(AppSettingsUpdate())
        assert result.handy_info.overrides == {}
        assert result.handy_info.custom == []

    @pytest.mark.asyncio
    async def test_handy_info_link_round_trip(self, test_db):
        overlay = HandyInfoSettings(
            overrides={"link-meshwiki": HandyInfoOverride(hidden=True)},
            custom=[
                HandyInfoCustomEntry(
                    id="c1",
                    group="links",
                    category="tools",
                    label="  My Tool  ",
                    url="  https://example.com/tool  ",
                )
            ],
        )
        result = await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert result.handy_info.overrides["link-meshwiki"].hidden is True
        assert len(result.handy_info.custom) == 1
        entry = result.handy_info.custom[0]
        assert entry.label == "My Tool"
        assert entry.url == "https://example.com/tool"
        assert entry.category == "tools"
        assert entry.apply_kind is None

        fresh = await AppSettingsRepository.get()
        assert fresh.handy_info == result.handy_info

    @pytest.mark.asyncio
    async def test_handy_info_knowledge_base_flag_round_trip(self, test_db):
        overlay = HandyInfoSettings(
            overrides={"link-meshwiki": HandyInfoOverride(kb=True)},
            custom=[
                HandyInfoCustomEntry(
                    id="c1",
                    group="links",
                    category="tools",
                    label="KB link",
                    url="https://example.com/kb",
                    kb=True,
                ),
                HandyInfoCustomEntry(
                    id="c2",
                    group="links",
                    category="fun",
                    label="Plain link",
                    url="https://example.com/plain",
                ),
            ],
        )
        result = await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert result.handy_info.overrides["link-meshwiki"].kb is True
        assert result.handy_info.overrides["link-meshwiki"].hidden is False
        assert result.handy_info.custom[0].kb is True
        assert result.handy_info.custom[1].kb is False

        fresh = await AppSettingsRepository.get()
        assert fresh.handy_info == result.handy_info

    @pytest.mark.asyncio
    async def test_handy_info_rejects_knowledge_base_flag_on_non_link(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="s1",
                    group="sync",
                    label="bad",
                    url="https://example.com/api",
                    apply_kind="region_sync",
                    kb=True,
                )
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_custom_analyzer_round_trip(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="a1",
                    group="analyzers",
                    label="My Analyzer",
                    url="https://an.example.com",
                    apply_kind="analyzer",
                    node_url_template="https://an.example.com/#node?id={pubkey}",
                    packet_url_template="https://an.example.com/#packet?h={hash}",
                )
            ],
        )
        result = await update_settings(AppSettingsUpdate(handy_info=overlay))
        entry = result.handy_info.custom[0]
        assert entry.apply_kind == "analyzer"
        assert entry.node_url_template.endswith("{pubkey}")
        assert entry.packet_url_template.endswith("{hash}")

    @pytest.mark.asyncio
    async def test_handy_info_rejects_non_http_link_url(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="c1", group="links", category="tools", label="bad", url="javascript:alert(1)"
                )
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_rejects_link_with_apply_kind(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="c1",
                    group="links",
                    category="tools",
                    label="bad",
                    url="https://example.com",
                    apply_kind="analyzer",
                )
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_rejects_link_missing_category(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(id="c1", group="links", label="bad", url="https://example.com")
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_rejects_analyzer_without_pubkey(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="a1",
                    group="analyzers",
                    label="bad",
                    url="https://an.example.com",
                    apply_kind="analyzer",
                    node_url_template="https://an.example.com/node",
                )
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_rejects_duplicate_ids(self, test_db):
        overlay = HandyInfoSettings(
            custom=[
                HandyInfoCustomEntry(
                    id="dup", group="links", category="tools", label="a", url="https://a.example"
                ),
                HandyInfoCustomEntry(
                    id="dup", group="links", category="tools", label="b", url="https://b.example"
                ),
            ],
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_handy_info_override_rejects_bad_template(self, test_db):
        overlay = HandyInfoSettings(
            overrides={
                "analyzer-cornmeister": HandyInfoOverride(
                    node_url_template="https://x.example/node"
                )
            },
        )
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(handy_info=overlay))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_analyzer_sites_rejects_bad_packet_template(self, test_db):
        sites = [
            AnalyzerSite(
                name="ok",
                node_url_template="https://example.com/{pubkey}",
                packet_url_template="https://example.com/packet-no-placeholder",
            )
        ]
        with pytest.raises(HTTPException) as exc:
            await update_settings(AppSettingsUpdate(analyzer_sites=sites))
        assert exc.value.status_code == 400

    @pytest.mark.asyncio
    async def test_flood_scope_round_trip(self, test_db):
        """Flood scope should be saved and retrieved correctly."""
        result = await update_settings(AppSettingsUpdate(flood_scope="MyRegion"))
        assert result.flood_scope == "#MyRegion"

        fresh = await AppSettingsRepository.get()
        assert fresh.flood_scope == "#MyRegion"

    @pytest.mark.asyncio
    async def test_flood_scope_default_empty(self, test_db):
        """Fresh DB should have flood_scope as empty string."""
        settings = await AppSettingsRepository.get()
        assert settings.flood_scope == ""

    @pytest.mark.asyncio
    async def test_flood_scope_whitespace_stripped(self, test_db):
        """Flood scope should be stripped of whitespace."""
        result = await update_settings(AppSettingsUpdate(flood_scope="  MyRegion  "))
        assert result.flood_scope == "#MyRegion"

    @pytest.mark.asyncio
    async def test_flood_scope_existing_hash_is_not_doubled(self, test_db):
        """Existing leading hash should be preserved for backward compatibility."""
        result = await update_settings(AppSettingsUpdate(flood_scope="#MyRegion"))
        assert result.flood_scope == "#MyRegion"

    @pytest.mark.asyncio
    async def test_known_regions_round_trip(self, test_db):
        """Known regions should be saved and retrieved as a clean list."""
        result = await update_settings(AppSettingsUpdate(known_regions=["nl-gr", "de-by"]))
        assert result.known_regions == ["nl-gr", "de-by"]

        fresh = await AppSettingsRepository.get()
        assert fresh.known_regions == ["nl-gr", "de-by"]

    @pytest.mark.asyncio
    async def test_known_regions_default_empty(self, test_db):
        """Fresh DB should have known_regions as an empty list."""
        settings = await AppSettingsRepository.get()
        assert settings.known_regions == []

    @pytest.mark.asyncio
    async def test_known_regions_cleaned_and_deduped(self, test_db):
        """Leading hashes, whitespace, blanks, and case-insensitive dupes are normalized."""
        result = await update_settings(
            AppSettingsUpdate(known_regions=["  #nl-gr ", "", "nl-gr", "DE-BY", "de-by"])
        )
        assert result.known_regions == ["nl-gr", "DE-BY"]

    @pytest.mark.asyncio
    async def test_known_regions_change_triggers_backfill(self, test_db):
        """Changing the region list schedules a background message re-tag."""
        import asyncio

        with patch(
            "app.services.messages.backfill_message_regions", new_callable=AsyncMock
        ) as mock_backfill:
            await update_settings(AppSettingsUpdate(known_regions=["nl-gr", "de-by"]))
            await asyncio.sleep(0)  # let the scheduled task run

        mock_backfill.assert_awaited_once_with(["nl-gr", "de-by"])

    @pytest.mark.asyncio
    async def test_known_regions_unchanged_skips_backfill(self, test_db):
        """Saving the same region list does not re-run the backfill."""
        import asyncio

        await update_settings(AppSettingsUpdate(known_regions=["nl-gr"]))
        with patch(
            "app.services.messages.backfill_message_regions", new_callable=AsyncMock
        ) as mock_backfill:
            await update_settings(AppSettingsUpdate(known_regions=["#nl-gr"]))  # same after cleanup
            await asyncio.sleep(0)

        mock_backfill.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_flood_scope_applies_to_radio(self, test_db):
        """When radio is connected, setting flood_scope calls set_flood_scope on radio."""
        mock_mc = AsyncMock()
        mock_mc.commands.set_flood_scope = AsyncMock()

        mock_rm = AsyncMock()
        mock_rm.is_connected = True
        mock_rm.meshcore = mock_mc
        mock_rm.firmware_ver_code = 13  # supports mode-1 unscoped

        from contextlib import asynccontextmanager

        @asynccontextmanager
        async def mock_radio_op(name):
            yield mock_mc

        mock_rm.radio_operation = mock_radio_op

        with patch("app.radio.radio_manager", mock_rm):
            await update_settings(AppSettingsUpdate(flood_scope="TestRegion"))

        mock_mc.commands.set_flood_scope.assert_awaited_once_with("#TestRegion")

    @pytest.mark.asyncio
    async def test_flood_scope_empty_resets_radio(self, test_db):
        """Setting flood_scope to empty calls set_flood_scope("") on radio."""
        # First set a non-empty scope
        await update_settings(AppSettingsUpdate(flood_scope="#TestRegion"))

        mock_mc = AsyncMock()
        mock_mc.commands.set_flood_scope = AsyncMock()

        mock_rm = AsyncMock()
        mock_rm.is_connected = True
        mock_rm.meshcore = mock_mc
        mock_rm.firmware_ver_code = 13  # supports mode-1 unscoped

        from contextlib import asynccontextmanager

        @asynccontextmanager
        async def mock_radio_op(name):
            yield mock_mc

        mock_rm.radio_operation = mock_radio_op

        with patch("app.radio.radio_manager", mock_rm):
            await update_settings(AppSettingsUpdate(flood_scope=""))

        mock_mc.commands.send.assert_awaited_once_with(
            FORCE_UNSCOPED_FRAME, [EventType.OK, EventType.ERROR]
        )
        mock_mc.commands.set_flood_scope.assert_not_awaited()


class TestToggleFavorite:
    @pytest.mark.asyncio
    async def test_adds_when_not_favorited(self, test_db):
        await ContactRepository.upsert(ContactUpsert(public_key="aa" * 32, name="Alice"))
        request = FavoriteRequest(type="contact", id="aa" * 32)
        with (
            patch("app.radio_sync.ensure_contact_on_radio", new_callable=AsyncMock) as mock_sync,
            patch("app.routers.settings.asyncio.create_task") as mock_create_task,
        ):
            mock_create_task.side_effect = lambda coro: coro.close()
            result = await toggle_favorite(request)

        assert result.favorite is True
        assert result.type == "contact"
        assert result.id == "aa" * 32
        mock_sync.assert_called_once_with("aa" * 32, force=True)
        mock_create_task.assert_called_once()

    @pytest.mark.asyncio
    async def test_removes_when_already_favorited(self, test_db):
        await ContactRepository.upsert(ContactUpsert(public_key="aa" * 32, name="Alice"))
        await ContactRepository.set_favorite("aa" * 32, True)

        request = FavoriteRequest(type="contact", id="aa" * 32)
        with (
            patch("app.radio_sync.ensure_contact_on_radio", new_callable=AsyncMock) as mock_sync,
            patch("app.routers.settings.asyncio.create_task") as mock_create_task,
        ):
            mock_create_task.side_effect = lambda coro: coro.close()
            result = await toggle_favorite(request)

        assert result.favorite is False
        mock_sync.assert_not_called()
        mock_create_task.assert_not_called()


class TestToggleTrackedTelemetry:
    """Tests for POST /settings/tracked-telemetry/toggle."""

    async def _create_repeater(self, key: str, name: str = "TestRepeater") -> None:
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name=name, type=CONTACT_TYPE_REPEATER)
        )

    @pytest.mark.asyncio
    async def test_add_repeater_to_tracking(self, test_db):
        key = "aa" * 32
        await self._create_repeater(key)

        result = await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=key))

        assert key in result.tracked_telemetry_repeaters
        assert result.names[key] == "TestRepeater"

        # Verify persisted
        settings = await AppSettingsRepository.get()
        assert key in settings.tracked_telemetry_repeaters

    @pytest.mark.asyncio
    async def test_remove_repeater_from_tracking(self, test_db):
        key = "bb" * 32
        await self._create_repeater(key)
        await AppSettingsRepository.update(tracked_telemetry_repeaters=[key])

        result = await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=key))

        assert key not in result.tracked_telemetry_repeaters

    @pytest.mark.asyncio
    async def test_rejects_non_repeater_contact(self, test_db):
        key = "cc" * 32
        await ContactRepository.upsert(ContactUpsert(public_key=key, name="Client", type=1))

        with pytest.raises(HTTPException) as exc_info:
            await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=key))
        assert exc_info.value.status_code == 400

    @pytest.mark.asyncio
    async def test_rejects_unknown_contact(self, test_db):
        with pytest.raises(HTTPException) as exc_info:
            await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key="dd" * 32))
        assert exc_info.value.status_code == 404

    @pytest.mark.asyncio
    async def test_rejects_when_limit_reached(self, test_db):
        existing_keys = []
        for i in range(8):
            key = f"{i:02x}" * 32
            await self._create_repeater(key, name=f"Repeater{i}")
            existing_keys.append(key)
        await AppSettingsRepository.update(tracked_telemetry_repeaters=existing_keys)

        new_key = "ff" * 32
        await self._create_repeater(new_key, name="NewRepeater")

        with pytest.raises(HTTPException) as exc_info:
            await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=new_key))
        assert exc_info.value.status_code == 409
        detail = exc_info.value.detail
        assert len(detail["tracked_telemetry_repeaters"]) == 8

    @pytest.mark.asyncio
    async def test_remove_still_works_when_limit_reached(self, test_db):
        """Toggling OFF an already-tracked repeater should work even at max capacity."""
        keys = []
        for i in range(8):
            key = f"{i:02x}" * 32
            await self._create_repeater(key)
            keys.append(key)
        await AppSettingsRepository.update(tracked_telemetry_repeaters=keys)

        result = await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=keys[0]))
        assert keys[0] not in result.tracked_telemetry_repeaters
        assert len(result.tracked_telemetry_repeaters) == 7

    @pytest.mark.asyncio
    async def test_toggle_response_includes_schedule(self, test_db):
        """After toggle, response must carry the schedule derivation so the UI
        can update the interval dropdown without a follow-up fetch."""
        key = "aa" * 32
        await self._create_repeater(key)

        result = await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=key))

        assert result.schedule.tracked_count == 1
        # N=1 unlocks the full menu including 1h
        assert 1 in result.schedule.options
        assert result.schedule.max_tracked == 8


class TestToggleTrackedTelemetryContact:
    """Tests for POST /settings/tracked-telemetry-contacts/toggle (LPP tracking)."""

    @pytest.mark.asyncio
    async def test_add_client_contact(self, test_db):
        key = "aa" * 32
        await ContactRepository.upsert(ContactUpsert(public_key=key, name="Client", type=1))

        result = await toggle_tracked_telemetry_contact(TrackedTelemetryRequest(public_key=key))

        assert key in result.tracked_telemetry_contacts
        settings = await AppSettingsRepository.get()
        assert key in settings.tracked_telemetry_contacts

    @pytest.mark.asyncio
    async def test_add_repeater_for_lpp_tracking(self, test_db):
        """Repeaters answer LPP telemetry requests too; the contact info page
        offers LPP interval tracking for them, so the toggle must accept them."""
        key = "bb" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="Repeater", type=CONTACT_TYPE_REPEATER)
        )

        result = await toggle_tracked_telemetry_contact(TrackedTelemetryRequest(public_key=key))

        assert key in result.tracked_telemetry_contacts
        assert result.names[key] == "Repeater"
        settings = await AppSettingsRepository.get()
        assert key in settings.tracked_telemetry_contacts
        # LPP tracking is independent of the repeater status list
        assert key not in settings.tracked_telemetry_repeaters

    @pytest.mark.asyncio
    async def test_remove_contact(self, test_db):
        key = "cc" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="Repeater", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(tracked_telemetry_contacts=[key])

        result = await toggle_tracked_telemetry_contact(TrackedTelemetryRequest(public_key=key))

        assert key not in result.tracked_telemetry_contacts

    @pytest.mark.asyncio
    async def test_rejects_unknown_contact(self, test_db):
        with pytest.raises(HTTPException) as exc_info:
            await toggle_tracked_telemetry_contact(TrackedTelemetryRequest(public_key="dd" * 32))
        assert exc_info.value.status_code == 404


class TestTelemetryIntervalValidation:
    """PATCH /settings validation for telemetry_interval_hours."""

    @pytest.mark.asyncio
    async def test_accepts_valid_interval(self, test_db):
        result = await update_settings(AppSettingsUpdate(telemetry_interval_hours=4))
        assert result.telemetry_interval_hours == 4

    @pytest.mark.asyncio
    async def test_invalid_interval_falls_back_to_default(self, test_db):
        """Non-menu values are defaulted rather than 400-ing to keep stale
        clients from getting stuck on a save error."""
        result = await update_settings(AppSettingsUpdate(telemetry_interval_hours=99))
        assert result.telemetry_interval_hours == 8  # DEFAULT_TELEMETRY_INTERVAL_HOURS

    @pytest.mark.asyncio
    async def test_preference_is_preserved_even_when_illegal_for_count(self, test_db):
        """User picks 1h at N=5 tracked: stored pref must stay 1h. Scheduler
        handles the clamping at run time; storage is verbatim."""
        # Seed 5 tracked repeaters
        keys = [f"{i:02x}" * 32 for i in range(5)]
        for k in keys:
            await ContactRepository.upsert(
                ContactUpsert(public_key=k, name=f"R{k[:4]}", type=CONTACT_TYPE_REPEATER)
            )
        await AppSettingsRepository.update(tracked_telemetry_repeaters=keys)

        result = await update_settings(AppSettingsUpdate(telemetry_interval_hours=1))
        assert result.telemetry_interval_hours == 1

        # But the GET schedule endpoint should report the clamped effective value.
        schedule = await get_telemetry_schedule()
        assert schedule.preferred_hours == 1
        assert schedule.effective_hours == 6  # N=5 -> shortest legal = 6h


class TestTelemetryScheduleEndpoint:
    """GET /settings/tracked-telemetry/schedule."""

    @pytest.mark.asyncio
    async def test_schedule_with_no_tracked_repeaters(self, test_db):
        """No tracked repeaters means nothing to schedule; next_run_at is None.

        At N=0 the clamp helper returns the default 8h, which is a fine
        display value for an empty state. Options start at 8h for the same
        reason - any lower shortest-legal only makes sense once the user
        has at least one repeater tracked.
        """
        schedule = await get_telemetry_schedule()

        assert schedule.tracked_count == 0
        assert schedule.next_run_at is None
        # At N=0 shortest-legal defaults to 8h.
        assert schedule.options == [8, 12, 24]

    @pytest.mark.asyncio
    async def test_schedule_filters_options_by_tracked_count(self, test_db):
        keys = [f"{i:02x}" * 32 for i in range(5)]
        for k in keys:
            await ContactRepository.upsert(
                ContactUpsert(public_key=k, name=f"R{k[:4]}", type=CONTACT_TYPE_REPEATER)
            )
        await AppSettingsRepository.update(tracked_telemetry_repeaters=keys)

        schedule = await get_telemetry_schedule()

        assert schedule.tracked_count == 5
        assert schedule.options == [6, 8, 12, 24]
        assert schedule.next_run_at is not None

    @pytest.mark.asyncio
    async def test_schedule_next_run_is_at_this_radios_minute(self, test_db):
        """The scheduler wakes at a minute taken from the radio's key, not at
        the top of the hour, and the schedule must show that same time."""
        from datetime import UTC, datetime
        from unittest.mock import patch

        key = "aa" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="R1", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(tracked_telemetry_repeaters=[key])

        from unittest.mock import MagicMock

        mc = MagicMock()
        mc.self_info = {"public_key": "0025" + "ab" * 30}
        with patch("app.radio_sync.radio_manager", MagicMock(meshcore=mc)):
            schedule = await get_telemetry_schedule()

        assert schedule.next_run_at is not None
        assert datetime.fromtimestamp(schedule.next_run_at, UTC).minute == 37


class TestTelemetryScheduleMinuteSetting:
    """The minute of the hour at which telemetry is collected."""

    @pytest.mark.asyncio
    async def test_defaults_to_automatic(self, test_db):
        settings = await AppSettingsRepository.get()
        assert settings.telemetry_schedule_minute == -1

    @pytest.mark.asyncio
    async def test_round_trip_via_patch(self, test_db):
        result = await update_settings(AppSettingsUpdate(telemetry_schedule_minute=12))
        assert result.telemetry_schedule_minute == 12

        result = await update_settings(AppSettingsUpdate(telemetry_schedule_minute=0))
        assert result.telemetry_schedule_minute == 0

        result = await update_settings(AppSettingsUpdate(telemetry_schedule_minute=-1))
        assert result.telemetry_schedule_minute == -1

    @pytest.mark.parametrize("minute", [60, -2, 1440])
    def test_rejects_a_minute_outside_the_hour(self, minute):
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            AppSettingsUpdate(telemetry_schedule_minute=minute)

    @pytest.mark.asyncio
    async def test_another_setting_leaves_the_minute_alone(self, test_db):
        await update_settings(AppSettingsUpdate(telemetry_schedule_minute=12))
        result = await update_settings(AppSettingsUpdate(telemetry_routed_hourly=True))
        assert result.telemetry_schedule_minute == 12

    @pytest.mark.asyncio
    async def test_schedule_runs_at_the_chosen_minute(self, test_db):
        from datetime import UTC, datetime
        from unittest.mock import MagicMock, patch

        key = "aa" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="R1", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(
            tracked_telemetry_repeaters=[key],
            telemetry_routed_hourly=True,
            telemetry_schedule_minute=12,
        )

        # The connected radio's own minute would be 37.
        mc = MagicMock()
        mc.self_info = {"public_key": "0025" + "ab" * 30}
        with patch("app.radio_sync.radio_manager", MagicMock(meshcore=mc)):
            schedule = await get_telemetry_schedule()

        assert schedule.schedule_minute == 12
        assert schedule.schedule_minute_auto is False
        assert datetime.fromtimestamp(schedule.next_run_at, UTC).minute == 12
        assert datetime.fromtimestamp(schedule.next_routed_run_at, UTC).minute == 12

    @pytest.mark.asyncio
    async def test_schedule_reports_the_automatic_minute(self, test_db):
        from unittest.mock import MagicMock, patch

        mc = MagicMock()
        mc.self_info = {"public_key": "0025" + "ab" * 30}
        with patch("app.radio_sync.radio_manager", MagicMock(meshcore=mc)):
            schedule = await get_telemetry_schedule()

        assert schedule.schedule_minute == 37
        assert schedule.schedule_minute_auto is True


class TestRoutedHourlySetting:
    """Tests for the telemetry_routed_hourly setting."""

    @pytest.mark.asyncio
    async def test_defaults_to_false(self, test_db):
        settings = await AppSettingsRepository.get()
        assert settings.telemetry_routed_hourly is False

    @pytest.mark.asyncio
    async def test_round_trip_via_patch(self, test_db):
        result = await update_settings(AppSettingsUpdate(telemetry_routed_hourly=True))
        assert result.telemetry_routed_hourly is True

        result = await update_settings(AppSettingsUpdate(telemetry_routed_hourly=False))
        assert result.telemetry_routed_hourly is False

    @pytest.mark.asyncio
    async def test_schedule_includes_routed_fields_when_enabled(self, test_db):
        key = "aa" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="R1", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(
            tracked_telemetry_repeaters=[key],
            telemetry_routed_hourly=True,
        )

        schedule = await get_telemetry_schedule()

        assert schedule.routed_hourly is True
        assert schedule.next_routed_run_at is not None
        assert schedule.next_run_at is not None

    @pytest.mark.asyncio
    async def test_schedule_omits_routed_run_when_disabled(self, test_db):
        key = "aa" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="R1", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(
            tracked_telemetry_repeaters=[key],
            telemetry_routed_hourly=False,
        )

        schedule = await get_telemetry_schedule()

        assert schedule.routed_hourly is False
        assert schedule.next_routed_run_at is None

    @pytest.mark.asyncio
    async def test_toggle_response_carries_routed_hourly(self, test_db):
        key = "bb" * 32
        await ContactRepository.upsert(
            ContactUpsert(public_key=key, name="R2", type=CONTACT_TYPE_REPEATER)
        )
        await AppSettingsRepository.update(telemetry_routed_hourly=True)

        result = await toggle_tracked_telemetry(TrackedTelemetryRequest(public_key=key))

        assert result.schedule.routed_hourly is True
        assert result.schedule.next_routed_run_at is not None


class TestAdvertRetentionSetting:
    """PATCH /settings for advert_retention_days (mesh-health history)."""

    @pytest.mark.asyncio
    async def test_default_is_30(self, test_db):
        settings = await AppSettingsRepository.get()
        assert settings.advert_retention_days == 30

    @pytest.mark.asyncio
    async def test_update_persists(self, test_db):
        result = await update_settings(AppSettingsUpdate(advert_retention_days=7))
        assert result.advert_retention_days == 7
        again = await AppSettingsRepository.get()
        assert again.advert_retention_days == 7

    @pytest.mark.asyncio
    async def test_rejects_out_of_range(self):
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            AppSettingsUpdate(advert_retention_days=-1)
        with pytest.raises(ValidationError):
            AppSettingsUpdate(advert_retention_days=3651)

    @pytest.mark.asyncio
    async def test_zero_keeps_forever(self, test_db):
        result = await update_settings(AppSettingsUpdate(advert_retention_days=0))
        assert result.advert_retention_days == 0


class TestOpenHopTokenMasking:
    @pytest.mark.asyncio
    async def test_settings_serialization_masks_token_but_keeps_attribute(self, test_db):
        await update_settings(
            AppSettingsUpdate(openhop_api_url="http://n:8000", openhop_api_token="secret-tok")
        )
        settings = await AppSettingsRepository.get()
        # Attribute stays real for internal use.
        assert settings.openhop_api_token == "secret-tok"
        dumped = settings.model_dump()
        # Serialised output never carries the secret.
        assert dumped["openhop_api_token"] is None
        assert dumped["openhop_api_token_set"] is True
        assert "secret-tok" not in settings.model_dump_json()

    @pytest.mark.asyncio
    async def test_token_set_flag_false_when_unset(self, test_db):
        settings = await AppSettingsRepository.get()
        assert settings.model_dump()["openhop_api_token_set"] is False


class TestPacketHistorySortAndRetentionRouter:
    """PATCH /settings must forward the Packet History browser settings through
    the router's AppSettingsUpdate model + kwargs mapping (not just the repo)."""

    @pytest.mark.asyncio
    async def test_packet_history_sort_persists_via_router(self, test_db):
        result = await update_settings(AppSettingsUpdate(packet_history_sort="newest"))
        assert result.packet_history_sort == "newest"
        assert (await AppSettingsRepository.get()).packet_history_sort == "newest"

    @pytest.mark.asyncio
    async def test_packet_history_sort_invalid_is_ignored(self, test_db):
        result = await update_settings(AppSettingsUpdate(packet_history_sort="sideways"))
        assert result.packet_history_sort == "oldest"

    @pytest.mark.asyncio
    async def test_raw_packet_retention_persists_via_router(self, test_db):
        result = await update_settings(AppSettingsUpdate(raw_packet_retention_days=14))
        assert result.raw_packet_retention_days == 14
        # 0 = keep forever must be forwardable too.
        result = await update_settings(AppSettingsUpdate(raw_packet_retention_days=0))
        assert result.raw_packet_retention_days == 0

    @pytest.mark.asyncio
    async def test_mesh_health_page_size_persists_via_router(self, test_db):
        result = await update_settings(AppSettingsUpdate(mesh_health_page_size=25))
        assert result.mesh_health_page_size == 25
        assert (await AppSettingsRepository.get()).mesh_health_page_size == 25
        # 0 = show all must be forwardable too.
        result = await update_settings(AppSettingsUpdate(mesh_health_page_size=0))
        assert result.mesh_health_page_size == 0

    @pytest.mark.asyncio
    async def test_mesh_health_page_size_invalid_is_ignored(self, test_db):
        result = await update_settings(AppSettingsUpdate(mesh_health_page_size=999))
        assert result.mesh_health_page_size == 50
