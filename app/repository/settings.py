import base64
import json
import logging
import re
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal, get_args

import aiosqlite

from app.database import db
from app.malformed import DEFAULT_CLOCK_AHEAD_MINUTES, MalformedRule
from app.mesh_names import name_key
from app.models import (
    BATTERY_CHEMISTRIES,
    RETENTION_DEFAULTS,
    AnalyzerSite,
    AppSettings,
    ChannelSet,
    ContactGroup,
    HandyInfoSettings,
    InterfaceSettings,
    LlmProvider,
    MentionSoundMeta,
    SidebarFavoriteSortOrders,
    SidebarHidden,
    SoundEvents,
    TeamBeaconSettings,
)
from app.path_utils import (
    bucket_path_hash_widths,
    bucket_region_scope,
    is_scoped,
    parse_packet_envelope,
)
from app.telemetry_interval import DEFAULT_TELEMETRY_INTERVAL_HOURS

if TYPE_CHECKING:
    # Imported for type annotations only. The runtime import stays local to
    # get_radio_presets/set_radio_presets to avoid a circular import at module load.
    from app.models import RadioPresetsStore, TempRadioState

logger = logging.getLogger(__name__)

SECONDS_1H = 3600
SECONDS_24H = 86400
SECONDS_72H = 259200
SECONDS_7D = 604800

# In-memory copy of the AppSettings row so ``get()`` normally skips the database.
# Keyed by the writer connection object, so a new Database/connection (tests,
# reconnect) never sees an old entry. ``_cache_gen`` is bumped on every write; a
# read that started before a write finished must not store its (older) result.
# Only the columns the AppSettings model reads matter; other app_settings
# columns (distress_alerts, meshdeck_columns, node_watch, route_watch,
# full_capture_flags, vapid, push, radio presets, channel sets) are not in it.
_cache: tuple[object, AppSettings] | None = None
_cache_gen = 0


def invalidate_settings_cache() -> None:
    """Drop the cached settings. Call after any write that changes a model column."""
    global _cache, _cache_gen
    _cache = None
    _cache_gen += 1


def _parse_patterns(raw: str | None) -> list[str]:
    """The stored name patterns (a JSON list); nothing when it does not parse."""
    try:
        parsed = json.loads(raw or "[]")
    except (json.JSONDecodeError, TypeError):
        return []
    return [p for p in parsed if isinstance(p, str)] if isinstance(parsed, list) else []


def _parse_interface_settings(row: aiosqlite.Row) -> InterfaceSettings:
    """The stored shared look settings; nothing chosen when it does not parse."""
    try:
        return InterfaceSettings.model_validate_json(row["interface_settings"] or "{}")
    except (IndexError, KeyError, TypeError, ValueError):
        return InterfaceSettings()


def _merge_interface_settings(current: InterfaceSettings, patch: InterfaceSettings) -> str:
    """``current`` with only the fields ``patch`` was given, as JSON.

    Per field also inside ``crt`` and ``winter``, so two browsers that change
    different switches at the same time both keep their change. Null clears.
    """
    merged = current.model_dump()
    for name, value in patch.model_dump(exclude_unset=True).items():
        if isinstance(value, dict):
            merged[name].update(value)
        else:
            merged[name] = value
    return json.dumps(merged)


@asynccontextmanager
async def _settings_write_tx() -> AsyncIterator[aiosqlite.Connection]:
    """``db.tx()`` for writes to the cached columns.

    The cache is dropped after the transaction ends (commit or rollback), so an
    uncommitted write is never visible through it and a failed write leaves no
    stale entry.
    """
    try:
        async with db.tx() as conn:
            yield conn
    finally:
        invalidate_settings_cache()


class AppSettingsRepository:
    """Repository for app_settings table (single-row pattern).

    Public methods acquire the DB lock exactly once. ``toggle_*`` helpers that
    need a read-modify-write do so inside a single ``db.tx()`` - the internal
    ``_get_in_conn`` / ``_apply_updates`` helpers run under the caller's
    already-held lock and must NEVER call ``db.tx()`` or ``db.readonly()``.
    """

    @staticmethod
    async def _get_in_conn(conn: aiosqlite.Connection) -> AppSettings:
        """Load settings using an already-acquired connection.

        Used by the public ``get()`` and by multi-step operations
        (``toggle_blocked_key``, ``toggle_blocked_name``) to avoid re-entering
        the non-reentrant DB lock.
        """
        async with conn.execute(
            """
            SELECT max_radio_contacts, auto_decrypt_dm_on_advert,
                   advert_new_contacts_per_hour, contact_cleanup_enabled,
                   advert_retention_days,
                   last_message_times,
                   advert_interval, last_advert_time, flood_scope, known_regions,
                   blocked_keys, blocked_names, hidden_hop_widths, hidden_radio_sfs, hide_malformed,
                   name_filter_patterns, hide_name_filtered, malformed_clock_ahead_minutes, malformed_strict_text,
                   ollama_enabled, ollama_base_url, ollama_model,
                   llm_provider, llm_base_url, llm_model, llm_api_key,
                   spam_guard_enabled, hide_spam, hide_duplicates, hide_bots,
                   discovery_blocked_types, discovery_require_location_types,
                   tracked_telemetry_repeaters, tracked_telemetry_contacts,
                   clock_sync_repeaters,
                   auto_resend_channel,
                   telemetry_interval_hours, telemetry_routed_hourly,
                   telemetry_schedule_minute, send_gap_seconds,
                   show_mention_ticker, auto_add_mentioned_channels,
                   chat_parse_pubkeys, chat_parse_coordinates,
                   chat_url_previews, chat_linkify_urls,
                   registry_sync_url, region_sync_url,
                   wordlist_sync_url, wordlist_sync_urls,
                   analyzer_sites, handy_info, team_beacon,
                   external_map_enabled, external_map_sync_url,
                   external_map_sync_interval_hours, external_map_source, analyzer_url,
                   backup_to_path_enabled, backup_destination_path,
                   backup_schedule_enabled, backup_schedule_interval_hours,
                   backup_schedule_keep,
                   brand_name, brand_hidden, brand_icon,
                   openhop_api_url, openhop_api_token,
                   sound_events, mention_sound_volume, interface_settings,
                   sidebar_section_order, sidebar_tool_order, sidebar_favorites_order,
                   sidebar_hidden, sidebar_favorite_sort_orders, contact_groups,
                   packet_feed_sort, packet_history_sort,
                   mesh_health_page_size, date_time_format, packet_group_by_content,
                   battery_chemistry,
                   raw_packet_retention_days,
                   retention_prune_interval_hours,
                   telemetry_retention_days,
                   telemetry_max_rows_per_node,
                   link_signal_retention_days,
                   advert_paths_per_contact,
                   noise_floor_retention_days,
                   battery_retention_days,
                   airtime_retention_days,
                   message_retention_days,
                   link_edge_retention_days,
                   packet_reception_retention_days,
                   device_history_retention_days,
                   relay_history_retention_days,
                   wardrive_retention_days,
                   map_home_mode, map_home_lat, map_home_lon, map_home_zoom,
                   manual_location_first,
                   channels_kept,
                   channels_put_back, channels_put_back_what, channels_put_back_set,
                   keyless_tracker_reports,
                   los_elevation_source, los_custom_tiles_url,
                   los_custom_tiles_encoding, los_custom_tiles_max_zoom
            FROM app_settings WHERE id = 1
            """
        ) as cursor:
            row = await cursor.fetchone()

        if not row:
            # Should not happen after migration, but handle gracefully
            return AppSettings()

        # Parse last_message_times JSON
        last_message_times: dict[str, int] = {}
        if row["last_message_times"]:
            try:
                last_message_times = json.loads(row["last_message_times"])
            except (json.JSONDecodeError, TypeError) as e:
                logger.warning(
                    "Failed to parse last_message_times JSON, using empty dict: %s",
                    e,
                )
                last_message_times = {}

        # Parse blocked_keys JSON
        blocked_keys: list[str] = []
        if row["blocked_keys"]:
            try:
                blocked_keys = json.loads(row["blocked_keys"])
            except (json.JSONDecodeError, TypeError):
                blocked_keys = []

        # Parse blocked_names JSON
        blocked_names: list[str] = []
        if row["blocked_names"]:
            try:
                blocked_names = json.loads(row["blocked_names"])
            except (json.JSONDecodeError, TypeError):
                blocked_names = []

        # Parse known_regions JSON
        known_regions: list[str] = []
        try:
            raw_regions = row["known_regions"]
            if raw_regions:
                known_regions = json.loads(raw_regions)
        except (json.JSONDecodeError, TypeError, KeyError):
            known_regions = []

        # Parse sidebar order columns (JSON array string; "" or invalid -> []).
        def _parse_order(column: str) -> list[str]:
            try:
                raw = row[column]
            except (KeyError, IndexError):
                return []
            if not raw:
                return []
            try:
                value = json.loads(raw)
            except (json.JSONDecodeError, TypeError):
                return []
            return [str(x) for x in value] if isinstance(value, list) else []

        sidebar_section_order = _parse_order("sidebar_section_order")
        sidebar_tool_order = _parse_order("sidebar_tool_order")
        sidebar_favorites_order = _parse_order("sidebar_favorites_order")

        # Parse sidebar_hidden JSON object ({} or invalid -> empty overlay).
        sidebar_hidden = SidebarHidden()
        try:
            raw_hidden = row["sidebar_hidden"]
            if raw_hidden:
                sidebar_hidden = SidebarHidden.model_validate(json.loads(raw_hidden))
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            sidebar_hidden = SidebarHidden()

        # Parse sidebar_favorite_sort_orders JSON object ({} or invalid -> defaults).
        sidebar_favorite_sort_orders = SidebarFavoriteSortOrders()
        try:
            raw_sort_orders = row["sidebar_favorite_sort_orders"]
            if raw_sort_orders:
                sidebar_favorite_sort_orders = SidebarFavoriteSortOrders.model_validate(
                    json.loads(raw_sort_orders)
                )
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            sidebar_favorite_sort_orders = SidebarFavoriteSortOrders()

        # Parse contact_groups JSON array ([] or invalid -> no groups). Tolerate a
        # missing column (partial migration snapshot).
        contact_groups: list[ContactGroup] = []
        try:
            raw_groups = row["contact_groups"]
            if raw_groups:
                contact_groups = [ContactGroup.model_validate(g) for g in json.loads(raw_groups)]
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            contact_groups = []

        # Packet-feed sort direction; tolerate a missing column (partial migration
        # snapshot) and coerce anything unexpected to the default.
        try:
            packet_feed_sort = row["packet_feed_sort"]
        except (KeyError, IndexError):
            packet_feed_sort = "oldest"
        if packet_feed_sort not in ("oldest", "newest"):
            packet_feed_sort = "oldest"

        try:
            packet_history_sort = row["packet_history_sort"]
        except (KeyError, IndexError):
            packet_history_sort = "oldest"
        if packet_history_sort not in ("oldest", "newest"):
            packet_history_sort = "oldest"

        # Mesh Health contacts-table page size; tolerate a missing column and
        # coerce anything outside the allowed set (0=all, 10/25/50/100) to 50.
        try:
            mesh_health_page_size = row["mesh_health_page_size"]
        except (KeyError, IndexError):
            mesh_health_page_size = 50
        if mesh_health_page_size not in (0, 10, 25, 50, 100):
            mesh_health_page_size = 50

        # UI date/time format; tolerate a missing column and coerce unknowns to auto.
        try:
            date_time_format = row["date_time_format"]
        except (KeyError, IndexError):
            date_time_format = "auto"
        if date_time_format not in ("auto", "12h_mdy", "24h_dmy"):
            date_time_format = "auto"

        # Global default battery chemistry; tolerate a missing column and coerce
        # an unknown value back to 'lipo' (migration _108).
        try:
            battery_chemistry = row["battery_chemistry"]
        except (KeyError, IndexError):
            battery_chemistry = "lipo"
        if battery_chemistry not in BATTERY_CHEMISTRIES:
            battery_chemistry = "lipo"
        # Packet-filter 'Group repeats by content' toggle; tolerate a missing column.
        try:
            packet_group_by_content = bool(row["packet_group_by_content"])
        except (KeyError, IndexError):
            packet_group_by_content = False

        # Map "home view" startup preference (migration _104). Tolerate a missing
        # column and coerce an unknown mode back to 'auto'. Coordinates/zoom are
        # nullable and left as None when unset or unparseable.
        try:
            map_home_mode = row["map_home_mode"]
        except (KeyError, IndexError):
            map_home_mode = "auto"
        if map_home_mode not in ("auto", "home", "last"):
            map_home_mode = "auto"

        def _parse_optional_float(column: str) -> float | None:
            try:
                raw = row[column]
            except (KeyError, IndexError):
                return None
            if raw is None:
                return None
            try:
                return float(raw)
            except (TypeError, ValueError):
                return None

        map_home_lat = _parse_optional_float("map_home_lat")
        map_home_lon = _parse_optional_float("map_home_lon")
        map_home_zoom = _parse_optional_float("map_home_zoom")

        # Line of sight elevation source (migration _186). Tolerate missing
        # columns; an unknown value falls back to the defaults.
        def _col(column: str, default: Any) -> Any:
            try:
                value = row[column]
            except (KeyError, IndexError):
                return default
            return default if value is None else value

        manual_location_first = bool(_col("manual_location_first", 0))
        channels_kept = bool(_col("channels_kept", 0))
        channels_put_back = bool(_col("channels_put_back", 0))
        channels_put_back_what = _col("channels_put_back_what", "original")
        if channels_put_back_what not in ("original", "loadout", "both"):
            channels_put_back_what = "original"
        channels_put_back_set = _col("channels_put_back_set", "")
        keyless_tracker_reports = bool(_col("keyless_tracker_reports", 0))
        los_elevation_source = _col("los_elevation_source", "global")
        if los_elevation_source not in ("global", "ahn_dtm", "ahn_dsm", "ahn_dtm_3dbag", "custom"):
            los_elevation_source = "global"
        los_custom_tiles_url = str(_col("los_custom_tiles_url", ""))
        los_custom_tiles_encoding = _col("los_custom_tiles_encoding", "terrarium")
        if los_custom_tiles_encoding not in ("terrarium", "mapbox"):
            los_custom_tiles_encoding = "terrarium"
        try:
            los_custom_tiles_max_zoom = min(20, max(1, int(_col("los_custom_tiles_max_zoom", 14))))
        except (TypeError, ValueError):
            los_custom_tiles_max_zoom = 14

        # Parse hidden_hop_widths JSON (migration _121); keep only valid widths.
        hidden_hop_widths: list[int] = []
        try:
            raw_widths = row["hidden_hop_widths"]
            if raw_widths:
                parsed_widths = json.loads(raw_widths)
                if isinstance(parsed_widths, list):
                    hidden_hop_widths = sorted(
                        {w for w in parsed_widths if isinstance(w, int) and w in (1, 2, 3)}
                    )
        except (json.JSONDecodeError, TypeError, KeyError, IndexError):
            hidden_hop_widths = []

        # Parse hidden_radio_sfs JSON (migration _160); keep only valid SFs.
        from app.radio_stamp import clean_hidden_sfs

        hidden_radio_sfs: list[int] = []
        try:
            raw_sfs = row["hidden_radio_sfs"]
            if raw_sfs:
                parsed_sfs = json.loads(raw_sfs)
                if isinstance(parsed_sfs, list):
                    hidden_radio_sfs = clean_hidden_sfs(parsed_sfs)
        except (json.JSONDecodeError, TypeError, KeyError, IndexError):
            hidden_radio_sfs = []

        # Limits on new contacts and the unused-contact cleanup (migration _198)
        try:
            raw_new_contacts = row["advert_new_contacts_per_hour"]
            advert_new_contacts_per_hour = (
                max(0, int(raw_new_contacts)) if raw_new_contacts is not None else 500
            )
        except (KeyError, TypeError, ValueError, IndexError):
            advert_new_contacts_per_hour = 500
        try:
            contact_cleanup_enabled = bool(row["contact_cleanup_enabled"])
        except (KeyError, TypeError, IndexError):
            contact_cleanup_enabled = False

        # Parse hide_malformed boolean (migration _129)
        try:
            hide_malformed = bool(row["hide_malformed"])
        except (KeyError, TypeError, IndexError):
            hide_malformed = False

        # Parse the name filter (migration _167)
        try:
            name_filter_patterns = _parse_patterns(row["name_filter_patterns"])
            hide_name_filtered = bool(row["hide_name_filtered"])
        except (KeyError, TypeError, IndexError):
            name_filter_patterns = []
            hide_name_filtered = False

        # Clock-ahead limit of the malformed flag (migration _169)
        try:
            malformed_clock_ahead_minutes = int(row["malformed_clock_ahead_minutes"])
        except (KeyError, TypeError, IndexError, ValueError):
            malformed_clock_ahead_minutes = DEFAULT_CLOCK_AHEAD_MINUTES

        # Stricter text check of the malformed flag (migration _218)
        try:
            malformed_strict_text = bool(row["malformed_strict_text"])
        except (KeyError, TypeError, IndexError):
            malformed_strict_text = False

        # Ollama unread-summary settings (migration _136)
        try:
            ollama_enabled = bool(row["ollama_enabled"])
            ollama_base_url = row["ollama_base_url"] or "http://localhost:11434"
            ollama_model = row["ollama_model"] or ""
        except (KeyError, TypeError, IndexError):
            ollama_enabled = False
            ollama_base_url = "http://localhost:11434"
            ollama_model = ""

        # Model provider for summaries and Translate (migration _192)
        llm_provider: LlmProvider = "ollama"
        llm_base_url = llm_model = llm_api_key = ""
        try:
            if row["llm_provider"] in get_args(LlmProvider):
                llm_provider = row["llm_provider"]
                llm_base_url = row["llm_base_url"] or ""
                llm_model = row["llm_model"] or ""
                llm_api_key = row["llm_api_key"] or ""
        except (KeyError, TypeError, IndexError):
            pass
        # Parse the Spam Guard switches (migration _137)
        try:
            spam_guard_enabled = bool(row["spam_guard_enabled"])
            hide_spam = bool(row["hide_spam"])
            hide_duplicates = bool(row["hide_duplicates"])
        except (KeyError, TypeError, IndexError):
            spam_guard_enabled = False
            hide_spam = False
            hide_duplicates = False
        # Parse the Hide bots switch (migration _142)
        try:
            hide_bots = bool(row["hide_bots"])
        except (KeyError, TypeError, IndexError):
            hide_bots = False

        # Parse discovery_blocked_types JSON
        discovery_blocked_types: list[int] = []
        if row["discovery_blocked_types"]:
            try:
                discovery_blocked_types = json.loads(row["discovery_blocked_types"])
            except (json.JSONDecodeError, TypeError):
                discovery_blocked_types = []

        # Parse discovery_require_location_types JSON (migration _175)
        discovery_require_location_types: list[int] = []
        try:
            raw_require_location = row["discovery_require_location_types"]
        except (KeyError, IndexError):
            raw_require_location = None
        if raw_require_location:
            try:
                discovery_require_location_types = json.loads(raw_require_location)
            except (json.JSONDecodeError, TypeError):
                discovery_require_location_types = []

        # Parse tracked_telemetry_repeaters JSON
        tracked_telemetry_repeaters: list[str] = []
        try:
            raw_tracked = row["tracked_telemetry_repeaters"]
            if raw_tracked:
                tracked_telemetry_repeaters = json.loads(raw_tracked)
        except (json.JSONDecodeError, TypeError, KeyError):
            tracked_telemetry_repeaters = []

        # Parse tracked_telemetry_contacts JSON
        tracked_telemetry_contacts: list[str] = []
        try:
            raw_tracked_contacts = row["tracked_telemetry_contacts"]
            if raw_tracked_contacts:
                tracked_telemetry_contacts = json.loads(raw_tracked_contacts)
        except (json.JSONDecodeError, TypeError, KeyError):
            tracked_telemetry_contacts = []

        # Parse clock_sync_repeaters JSON
        clock_sync_repeaters: list[str] = []
        try:
            raw_clock_sync = row["clock_sync_repeaters"]
            if raw_clock_sync:
                clock_sync_repeaters = json.loads(raw_clock_sync)
        except (json.JSONDecodeError, TypeError, KeyError):
            clock_sync_repeaters = []

        # Parse auto_resend_channel boolean
        try:
            auto_resend_channel = bool(row["auto_resend_channel"])
        except (KeyError, TypeError):
            auto_resend_channel = False

        # Parse telemetry_interval_hours (migration adds the column with
        # default=8, but guard against older rows / partial migrations).
        try:
            raw_interval = row["telemetry_interval_hours"]
            telemetry_interval_hours = (
                int(raw_interval) if raw_interval is not None else DEFAULT_TELEMETRY_INTERVAL_HOURS
            )
        except (KeyError, TypeError, ValueError):
            telemetry_interval_hours = DEFAULT_TELEMETRY_INTERVAL_HOURS

        # Parse telemetry_routed_hourly boolean
        try:
            telemetry_routed_hourly = bool(row["telemetry_routed_hourly"])
        except (KeyError, TypeError):
            telemetry_routed_hourly = False

        # Parse telemetry_schedule_minute (-1 = automatic, 0-59 = fixed)
        try:
            telemetry_schedule_minute = int(row["telemetry_schedule_minute"])
        except (KeyError, TypeError, ValueError):
            telemetry_schedule_minute = -1

        # Parse send_gap_seconds (0 = no spacing between sends)
        try:
            send_gap_seconds = int(row["send_gap_seconds"])
        except (KeyError, TypeError, ValueError):
            send_gap_seconds = 5

        # Parse show_mention_ticker boolean (migration adds it with default=1)
        try:
            show_mention_ticker = bool(row["show_mention_ticker"])
        except (KeyError, TypeError):
            show_mention_ticker = True

        # Parse auto_add_mentioned_channels boolean (migration adds it default=0)
        try:
            auto_add_mentioned_channels = bool(row["auto_add_mentioned_channels"])
        except (KeyError, TypeError):
            auto_add_mentioned_channels = False

        # Parse chat entity-parsing booleans (migration _082 adds these columns).
        try:
            chat_parse_pubkeys = bool(row["chat_parse_pubkeys"])
        except (KeyError, TypeError):
            chat_parse_pubkeys = False
        try:
            chat_parse_coordinates = bool(row["chat_parse_coordinates"])
        except (KeyError, TypeError):
            chat_parse_coordinates = False
        try:
            chat_url_previews = bool(row["chat_url_previews"])
        except (KeyError, TypeError):
            chat_url_previews = False
        try:
            chat_linkify_urls = bool(row["chat_linkify_urls"])
        except (KeyError, TypeError):
            chat_linkify_urls = True

        # Parse registry_sync_url (migration adds the column with default='')
        try:
            registry_sync_url = row["registry_sync_url"] or ""
        except (KeyError, TypeError):
            registry_sync_url = ""

        # Parse region_sync_url (migration adds the column with default='')
        try:
            region_sync_url = row["region_sync_url"] or ""
        except (KeyError, TypeError):
            region_sync_url = ""

        # Parse wordlist_sync_urls (JSON list, migration _182). The legacy single
        # wordlist_sync_url column is only a fallback for a list that cannot be
        # read; the API's wordlist_sync_url mirrors the first list entry.
        try:
            legacy_wordlist_url = (row["wordlist_sync_url"] or "").strip()
        except (KeyError, TypeError):
            legacy_wordlist_url = ""
        wordlist_sync_urls: list[str] = []
        try:
            raw_wordlist_urls = json.loads(row["wordlist_sync_urls"] or "[]")
            if isinstance(raw_wordlist_urls, list):
                wordlist_sync_urls = [
                    url.strip() for url in raw_wordlist_urls if isinstance(url, str) and url.strip()
                ]
        except (json.JSONDecodeError, TypeError, KeyError, IndexError):
            wordlist_sync_urls = [legacy_wordlist_url] if legacy_wordlist_url else []

        # Parse analyzer_sites JSON (migration adds the column with default='[]').
        # Malformed or non-conforming entries are dropped rather than failing the
        # whole settings load.
        analyzer_sites: list[AnalyzerSite] = []
        try:
            raw_sites = row["analyzer_sites"]
            if raw_sites:
                analyzer_sites = [
                    AnalyzerSite.model_validate(item) for item in json.loads(raw_sites)
                ]
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            analyzer_sites = []

        # Parse handy_info JSON overlay (migration _092 adds the column with
        # default='{}'). Malformed content degrades to an empty overlay rather
        # than failing the whole settings load.
        handy_info = HandyInfoSettings()
        try:
            raw_handy = row["handy_info"]
            if raw_handy:
                handy_info = HandyInfoSettings.model_validate(json.loads(raw_handy))
        except (json.JSONDecodeError, TypeError, KeyError, ValueError):
            handy_info = HandyInfoSettings()

        # Parse team_beacon JSON (migration _128 adds the column with default
        # '{}'). Malformed content degrades to the default: beacon off.
        team_beacon = TeamBeaconSettings()
        try:
            raw_team_beacon = row["team_beacon"]
            if raw_team_beacon:
                team_beacon = TeamBeaconSettings.model_validate(json.loads(raw_team_beacon))
        except (json.JSONDecodeError, TypeError, KeyError, IndexError, ValueError):
            team_beacon = TeamBeaconSettings()

        # External-map overlay settings (migration _076 adds the columns).
        try:
            external_map_enabled = bool(row["external_map_enabled"])
        except (KeyError, TypeError):
            external_map_enabled = False
        try:
            external_map_sync_url = row["external_map_sync_url"] or ""
        except (KeyError, TypeError):
            external_map_sync_url = ""
        # Analyzer for route checks and who-heard (migration _190 adds the column).
        try:
            analyzer_url = row["analyzer_url"]
        except (KeyError, TypeError):
            analyzer_url = None
        if analyzer_url is None:
            analyzer_url = "https://meshcore-analyzer.eu"
        try:
            external_map_sync_interval_hours = row["external_map_sync_interval_hours"] or 0
        except (KeyError, TypeError):
            external_map_sync_interval_hours = 0
        # Node source for the overlay (migration _155 adds the column).
        try:
            raw_external_map_source = row["external_map_source"]
        except (KeyError, TypeError):
            raw_external_map_source = None
        external_map_source: Literal["meshcore_map", "analyzer"] = (
            "analyzer" if raw_external_map_source == "analyzer" else "meshcore_map"
        )

        # Server-side backup settings (migration _084 adds the columns).
        try:
            backup_to_path_enabled = bool(row["backup_to_path_enabled"])
        except (KeyError, TypeError):
            backup_to_path_enabled = False
        try:
            backup_destination_path = row["backup_destination_path"] or ""
        except (KeyError, TypeError):
            backup_destination_path = ""

        # Scheduled backups (migration _113 adds the columns).
        try:
            backup_schedule_enabled = bool(row["backup_schedule_enabled"])
        except (KeyError, TypeError):
            backup_schedule_enabled = False
        try:
            backup_schedule_interval_hours = max(1, int(row["backup_schedule_interval_hours"]))
        except (KeyError, TypeError, ValueError):
            backup_schedule_interval_hours = 24
        try:
            backup_schedule_keep = max(1, int(row["backup_schedule_keep"]))
        except (KeyError, TypeError, ValueError):
            backup_schedule_keep = 7

        # Parse advert_retention_days (migration adds the column with default=30)
        try:
            raw_retention = row["advert_retention_days"]
            advert_retention_days = int(raw_retention) if raw_retention is not None else 30
        except (KeyError, TypeError, ValueError):
            advert_retention_days = 30

        # Parse raw_packet_retention_days (migration _097; 0 = keep forever)
        try:
            raw_rp_retention = row["raw_packet_retention_days"]
            raw_packet_retention_days = int(raw_rp_retention) if raw_rp_retention is not None else 0
        except (KeyError, TypeError, ValueError):
            raw_packet_retention_days = 0

        # Per-class retention settings (migration _105; 0 = keep forever / no cap).
        retention: dict[str, int] = {}
        for name, default in RETENTION_DEFAULTS.items():
            try:
                value = row[name]
                retention[name] = int(value) if value is not None else default
            except (IndexError, KeyError, TypeError, ValueError):
                retention[name] = default

        # Branding (migration _082). Guard against older/partial rows.
        try:
            brand_name = row["brand_name"] or ""
        except (KeyError, TypeError):
            brand_name = ""
        try:
            brand_hidden = bool(row["brand_hidden"])
        except (KeyError, TypeError):
            brand_hidden = False
        try:
            brand_icon = row["brand_icon"] or ""
        except (KeyError, TypeError):
            brand_icon = ""

        # OpenHop REST API settings (migration adds the columns; None when unset).
        try:
            openhop_api_url = row["openhop_api_url"]
        except (KeyError, TypeError):
            openhop_api_url = None
        try:
            openhop_api_token = row["openhop_api_token"]
        except (KeyError, TypeError):
            openhop_api_token = None

        # Mention/DM notification sound (migration _090 adds the columns).
        try:
            sound_events = SoundEvents.model_validate_json(row["sound_events"] or "{}")
        except (KeyError, TypeError, ValueError):
            sound_events = SoundEvents()
        try:
            raw_vol = row["mention_sound_volume"]
            mention_sound_volume = int(raw_vol) if raw_vol is not None else 80
        except (KeyError, TypeError, ValueError):
            mention_sound_volume = 80

        interface_settings = _parse_interface_settings(row)

        # Custom-sound metadata (NOT the blob) - small, safe to include in GET.
        # Tolerates a missing table (partial migration) or a partial snapshot
        # row, degrading to "no custom sound" rather than failing the load.
        mention_sound_custom = None
        try:
            async with conn.execute(
                "SELECT filename, content_type, size_bytes, updated_at "
                "FROM mention_sound WHERE id = 1"
            ) as ms_cursor:
                ms_row = await ms_cursor.fetchone()
            if ms_row is not None:
                mention_sound_custom = MentionSoundMeta(
                    filename=ms_row["filename"],
                    content_type=ms_row["content_type"],
                    size_bytes=ms_row["size_bytes"],
                    updated_at=ms_row["updated_at"],
                )
        except (aiosqlite.Error, KeyError, TypeError, ValueError):
            mention_sound_custom = None

        return AppSettings(
            max_radio_contacts=row["max_radio_contacts"],
            auto_decrypt_dm_on_advert=bool(row["auto_decrypt_dm_on_advert"]),
            advert_new_contacts_per_hour=advert_new_contacts_per_hour,
            contact_cleanup_enabled=contact_cleanup_enabled,
            advert_retention_days=advert_retention_days,
            raw_packet_retention_days=raw_packet_retention_days,
            **retention,
            last_message_times=last_message_times,
            advert_interval=row["advert_interval"] or 0,
            last_advert_time=row["last_advert_time"] or 0,
            flood_scope=row["flood_scope"] or "",
            known_regions=known_regions,
            blocked_keys=blocked_keys,
            blocked_names=blocked_names,
            hidden_hop_widths=hidden_hop_widths,
            hidden_radio_sfs=hidden_radio_sfs,
            hide_malformed=hide_malformed,
            name_filter_patterns=name_filter_patterns,
            hide_name_filtered=hide_name_filtered,
            malformed_clock_ahead_minutes=malformed_clock_ahead_minutes,
            malformed_strict_text=malformed_strict_text,
            ollama_enabled=ollama_enabled,
            ollama_base_url=ollama_base_url,
            ollama_model=ollama_model,
            llm_provider=llm_provider,
            llm_base_url=llm_base_url,
            llm_model=llm_model,
            llm_api_key=llm_api_key,
            spam_guard_enabled=spam_guard_enabled,
            hide_spam=hide_spam,
            hide_duplicates=hide_duplicates,
            hide_bots=hide_bots,
            discovery_blocked_types=discovery_blocked_types,
            discovery_require_location_types=discovery_require_location_types,
            tracked_telemetry_repeaters=tracked_telemetry_repeaters,
            tracked_telemetry_contacts=tracked_telemetry_contacts,
            clock_sync_repeaters=clock_sync_repeaters,
            auto_resend_channel=auto_resend_channel,
            telemetry_interval_hours=telemetry_interval_hours,
            telemetry_routed_hourly=telemetry_routed_hourly,
            telemetry_schedule_minute=telemetry_schedule_minute,
            send_gap_seconds=send_gap_seconds,
            show_mention_ticker=show_mention_ticker,
            auto_add_mentioned_channels=auto_add_mentioned_channels,
            chat_parse_pubkeys=chat_parse_pubkeys,
            chat_parse_coordinates=chat_parse_coordinates,
            chat_url_previews=chat_url_previews,
            chat_linkify_urls=chat_linkify_urls,
            registry_sync_url=registry_sync_url,
            region_sync_url=region_sync_url,
            wordlist_sync_urls=wordlist_sync_urls,
            wordlist_sync_url=wordlist_sync_urls[0] if wordlist_sync_urls else "",
            analyzer_sites=analyzer_sites,
            handy_info=handy_info,
            team_beacon=team_beacon,
            external_map_enabled=external_map_enabled,
            external_map_sync_url=external_map_sync_url,
            analyzer_url=analyzer_url,
            external_map_sync_interval_hours=external_map_sync_interval_hours,
            external_map_source=external_map_source,
            backup_to_path_enabled=backup_to_path_enabled,
            backup_destination_path=backup_destination_path,
            backup_schedule_enabled=backup_schedule_enabled,
            backup_schedule_interval_hours=backup_schedule_interval_hours,
            backup_schedule_keep=backup_schedule_keep,
            brand_name=brand_name,
            brand_hidden=brand_hidden,
            brand_icon=brand_icon,
            openhop_api_url=openhop_api_url,
            openhop_api_token=openhop_api_token,
            sound_events=sound_events,
            mention_sound_volume=mention_sound_volume,
            interface_settings=interface_settings,
            mention_sound_custom=mention_sound_custom,
            sidebar_section_order=sidebar_section_order,
            sidebar_tool_order=sidebar_tool_order,
            sidebar_favorites_order=sidebar_favorites_order,
            sidebar_hidden=sidebar_hidden,
            sidebar_favorite_sort_orders=sidebar_favorite_sort_orders,
            contact_groups=contact_groups,
            packet_feed_sort=packet_feed_sort,
            packet_history_sort=packet_history_sort,
            mesh_health_page_size=mesh_health_page_size,
            date_time_format=date_time_format,
            battery_chemistry=battery_chemistry,
            packet_group_by_content=packet_group_by_content,
            map_home_mode=map_home_mode,
            map_home_lat=map_home_lat,
            map_home_lon=map_home_lon,
            map_home_zoom=map_home_zoom,
            manual_location_first=manual_location_first,
            channels_kept=channels_kept,
            channels_put_back=channels_put_back,
            channels_put_back_what=channels_put_back_what,
            channels_put_back_set=channels_put_back_set,
            keyless_tracker_reports=keyless_tracker_reports,
            los_elevation_source=los_elevation_source,
            los_custom_tiles_url=los_custom_tiles_url,
            los_custom_tiles_encoding=los_custom_tiles_encoding,
            los_custom_tiles_max_zoom=los_custom_tiles_max_zoom,
        )

    @staticmethod
    async def _apply_updates(
        conn: aiosqlite.Connection,
        *,
        max_radio_contacts: int | None = None,
        auto_decrypt_dm_on_advert: bool | None = None,
        advert_retention_days: int | None = None,
        raw_packet_retention_days: int | None = None,
        retention_prune_interval_hours: int | None = None,
        telemetry_retention_days: int | None = None,
        telemetry_max_rows_per_node: int | None = None,
        link_signal_retention_days: int | None = None,
        advert_paths_per_contact: int | None = None,
        noise_floor_retention_days: int | None = None,
        battery_retention_days: int | None = None,
        airtime_retention_days: int | None = None,
        message_retention_days: int | None = None,
        link_edge_retention_days: int | None = None,
        packet_reception_retention_days: int | None = None,
        device_history_retention_days: int | None = None,
        relay_history_retention_days: int | None = None,
        wardrive_retention_days: int | None = None,
        last_message_times: dict[str, int] | None = None,
        advert_interval: int | None = None,
        last_advert_time: int | None = None,
        flood_scope: str | None = None,
        known_regions: list[str] | None = None,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hidden_radio_sfs: list[int] | None = None,
        hide_malformed: bool | None = None,
        advert_new_contacts_per_hour: int | None = None,
        contact_cleanup_enabled: bool | None = None,
        name_filter_patterns: list[str] | None = None,
        hide_name_filtered: bool | None = None,
        malformed_clock_ahead_minutes: int | None = None,
        malformed_strict_text: bool | None = None,
        ollama_enabled: bool | None = None,
        ollama_base_url: str | None = None,
        ollama_model: str | None = None,
        llm_provider: LlmProvider | None = None,
        llm_base_url: str | None = None,
        llm_model: str | None = None,
        llm_api_key: str | None = None,
        spam_guard_enabled: bool | None = None,
        hide_spam: bool | None = None,
        hide_duplicates: bool | None = None,
        hide_bots: bool | None = None,
        discovery_blocked_types: list[int] | None = None,
        discovery_require_location_types: list[int] | None = None,
        tracked_telemetry_repeaters: list[str] | None = None,
        tracked_telemetry_contacts: list[str] | None = None,
        clock_sync_repeaters: list[str] | None = None,
        auto_resend_channel: bool | None = None,
        telemetry_interval_hours: int | None = None,
        telemetry_routed_hourly: bool | None = None,
        telemetry_schedule_minute: int | None = None,
        send_gap_seconds: int | None = None,
        show_mention_ticker: bool | None = None,
        auto_add_mentioned_channels: bool | None = None,
        chat_parse_pubkeys: bool | None = None,
        chat_parse_coordinates: bool | None = None,
        chat_url_previews: bool | None = None,
        chat_linkify_urls: bool | None = None,
        registry_sync_url: str | None = None,
        region_sync_url: str | None = None,
        wordlist_sync_url: str | None = None,
        wordlist_sync_urls: list[str] | None = None,
        analyzer_sites: list[AnalyzerSite] | None = None,
        handy_info: HandyInfoSettings | None = None,
        team_beacon: TeamBeaconSettings | None = None,
        external_map_enabled: bool | None = None,
        external_map_sync_url: str | None = None,
        analyzer_url: str | None = None,
        external_map_sync_interval_hours: int | None = None,
        external_map_source: str | None = None,
        backup_to_path_enabled: bool | None = None,
        backup_destination_path: str | None = None,
        backup_schedule_enabled: bool | None = None,
        backup_schedule_interval_hours: int | None = None,
        backup_schedule_keep: int | None = None,
        brand_name: str | None = None,
        brand_hidden: bool | None = None,
        brand_icon: str | None = None,
        openhop_api_url: str | None = None,
        openhop_api_token: str | None = None,
        sound_events: SoundEvents | None = None,
        mention_sound_volume: int | None = None,
        interface_settings: InterfaceSettings | None = None,
        sidebar_section_order: list[str] | None = None,
        sidebar_tool_order: list[str] | None = None,
        sidebar_favorites_order: list[str] | None = None,
        sidebar_hidden: SidebarHidden | None = None,
        sidebar_favorite_sort_orders: SidebarFavoriteSortOrders | None = None,
        contact_groups: list[ContactGroup] | None = None,
        packet_feed_sort: str | None = None,
        packet_history_sort: str | None = None,
        mesh_health_page_size: int | None = None,
        date_time_format: str | None = None,
        battery_chemistry: str | None = None,
        packet_group_by_content: bool | None = None,
        map_home_mode: str | None = None,
        map_home_lat: float | None = None,
        map_home_lon: float | None = None,
        map_home_zoom: float | None = None,
        manual_location_first: bool | None = None,
        channels_kept: bool | None = None,
        channels_put_back: bool | None = None,
        channels_put_back_what: str | None = None,
        channels_put_back_set: str | None = None,
        keyless_tracker_reports: bool | None = None,
        los_elevation_source: str | None = None,
        los_custom_tiles_url: str | None = None,
        los_custom_tiles_encoding: str | None = None,
        los_custom_tiles_max_zoom: int | None = None,
    ) -> None:
        """Apply field updates using an already-acquired connection.

        Emits a single UPDATE statement inside the caller's transaction. Does
        NOT commit - the caller's ``db.tx()`` handles that.
        """
        updates: list[str] = []
        params: list[Any] = []

        if max_radio_contacts is not None:
            updates.append("max_radio_contacts = ?")
            params.append(max_radio_contacts)

        if auto_decrypt_dm_on_advert is not None:
            updates.append("auto_decrypt_dm_on_advert = ?")
            params.append(1 if auto_decrypt_dm_on_advert else 0)

        if advert_retention_days is not None:
            updates.append("advert_retention_days = ?")
            params.append(advert_retention_days)

        if raw_packet_retention_days is not None:
            updates.append("raw_packet_retention_days = ?")
            params.append(raw_packet_retention_days)

        for name, value in (
            ("retention_prune_interval_hours", retention_prune_interval_hours),
            ("telemetry_retention_days", telemetry_retention_days),
            ("telemetry_max_rows_per_node", telemetry_max_rows_per_node),
            ("link_signal_retention_days", link_signal_retention_days),
            ("advert_paths_per_contact", advert_paths_per_contact),
            ("noise_floor_retention_days", noise_floor_retention_days),
            ("battery_retention_days", battery_retention_days),
            ("airtime_retention_days", airtime_retention_days),
            ("message_retention_days", message_retention_days),
            ("link_edge_retention_days", link_edge_retention_days),
            ("packet_reception_retention_days", packet_reception_retention_days),
            ("device_history_retention_days", device_history_retention_days),
            ("relay_history_retention_days", relay_history_retention_days),
            ("wardrive_retention_days", wardrive_retention_days),
        ):
            if value is not None:
                updates.append(f"{name} = ?")
                params.append(value)

        if last_message_times is not None:
            updates.append("last_message_times = ?")
            params.append(json.dumps(last_message_times))

        if advert_interval is not None:
            updates.append("advert_interval = ?")
            params.append(advert_interval)

        if last_advert_time is not None:
            updates.append("last_advert_time = ?")
            params.append(last_advert_time)

        if flood_scope is not None:
            updates.append("flood_scope = ?")
            params.append(flood_scope)

        if known_regions is not None:
            updates.append("known_regions = ?")
            params.append(json.dumps(known_regions))

        if sidebar_section_order is not None:
            updates.append("sidebar_section_order = ?")
            params.append(json.dumps(sidebar_section_order))

        if sidebar_tool_order is not None:
            updates.append("sidebar_tool_order = ?")
            params.append(json.dumps(sidebar_tool_order))

        if sidebar_favorites_order is not None:
            updates.append("sidebar_favorites_order = ?")
            params.append(json.dumps(sidebar_favorites_order))

        if sidebar_hidden is not None:
            updates.append("sidebar_hidden = ?")
            params.append(json.dumps(sidebar_hidden.model_dump()))

        if sidebar_favorite_sort_orders is not None:
            updates.append("sidebar_favorite_sort_orders = ?")
            params.append(json.dumps(sidebar_favorite_sort_orders.model_dump()))

        if contact_groups is not None:
            updates.append("contact_groups = ?")
            params.append(json.dumps([g.model_dump() for g in contact_groups]))

        if packet_feed_sort is not None:
            updates.append("packet_feed_sort = ?")
            params.append(packet_feed_sort)

        if packet_history_sort is not None:
            updates.append("packet_history_sort = ?")
            params.append(packet_history_sort)

        if mesh_health_page_size is not None:
            updates.append("mesh_health_page_size = ?")
            params.append(mesh_health_page_size)

        if date_time_format is not None:
            updates.append("date_time_format = ?")
            params.append(date_time_format)

        if battery_chemistry is not None:
            updates.append("battery_chemistry = ?")
            params.append(battery_chemistry)

        if packet_group_by_content is not None:
            updates.append("packet_group_by_content = ?")
            params.append(1 if packet_group_by_content else 0)

        if map_home_mode is not None:
            updates.append("map_home_mode = ?")
            params.append(map_home_mode)
        if map_home_lat is not None:
            updates.append("map_home_lat = ?")
            params.append(map_home_lat)
        if map_home_lon is not None:
            updates.append("map_home_lon = ?")
            params.append(map_home_lon)
        if map_home_zoom is not None:
            updates.append("map_home_zoom = ?")
            params.append(map_home_zoom)

        if manual_location_first is not None:
            updates.append("manual_location_first = ?")
            params.append(1 if manual_location_first else 0)
        if channels_kept is not None:
            updates.append("channels_kept = ?")
            params.append(1 if channels_kept else 0)
        if channels_put_back is not None:
            updates.append("channels_put_back = ?")
            params.append(1 if channels_put_back else 0)
        if channels_put_back_what is not None:
            updates.append("channels_put_back_what = ?")
            params.append(channels_put_back_what)
        if channels_put_back_set is not None:
            updates.append("channels_put_back_set = ?")
            params.append(channels_put_back_set)
        if keyless_tracker_reports is not None:
            updates.append("keyless_tracker_reports = ?")
            params.append(1 if keyless_tracker_reports else 0)
        if los_elevation_source is not None:
            updates.append("los_elevation_source = ?")
            params.append(los_elevation_source)
        if los_custom_tiles_url is not None:
            updates.append("los_custom_tiles_url = ?")
            params.append(los_custom_tiles_url)
        if los_custom_tiles_encoding is not None:
            updates.append("los_custom_tiles_encoding = ?")
            params.append(los_custom_tiles_encoding)
        if los_custom_tiles_max_zoom is not None:
            updates.append("los_custom_tiles_max_zoom = ?")
            params.append(los_custom_tiles_max_zoom)

        if blocked_keys is not None:
            updates.append("blocked_keys = ?")
            params.append(json.dumps(blocked_keys))

        if blocked_names is not None:
            updates.append("blocked_names = ?")
            params.append(json.dumps(blocked_names))

        if hidden_hop_widths is not None:
            updates.append("hidden_hop_widths = ?")
            params.append(json.dumps(sorted({w for w in hidden_hop_widths if w in (1, 2, 3)})))

        if hidden_radio_sfs is not None:
            from app.radio_stamp import clean_hidden_sfs

            updates.append("hidden_radio_sfs = ?")
            params.append(json.dumps(clean_hidden_sfs(hidden_radio_sfs)))

        if hide_malformed is not None:
            updates.append("hide_malformed = ?")
            params.append(1 if hide_malformed else 0)

        if advert_new_contacts_per_hour is not None:
            updates.append("advert_new_contacts_per_hour = ?")
            params.append(max(0, advert_new_contacts_per_hour))

        if contact_cleanup_enabled is not None:
            updates.append("contact_cleanup_enabled = ?")
            params.append(1 if contact_cleanup_enabled else 0)

        if name_filter_patterns is not None:
            updates.append("name_filter_patterns = ?")
            params.append(json.dumps(name_filter_patterns))

        if hide_name_filtered is not None:
            updates.append("hide_name_filtered = ?")
            params.append(1 if hide_name_filtered else 0)

        if malformed_clock_ahead_minutes is not None:
            updates.append("malformed_clock_ahead_minutes = ?")
            params.append(malformed_clock_ahead_minutes)

        if malformed_strict_text is not None:
            updates.append("malformed_strict_text = ?")
            params.append(1 if malformed_strict_text else 0)

        if ollama_enabled is not None:
            updates.append("ollama_enabled = ?")
            params.append(1 if ollama_enabled else 0)

        if ollama_base_url is not None:
            updates.append("ollama_base_url = ?")
            params.append(ollama_base_url)

        if ollama_model is not None:
            updates.append("ollama_model = ?")
            params.append(ollama_model)

        for llm_column, llm_value in (
            ("llm_provider", llm_provider),
            ("llm_base_url", llm_base_url),
            ("llm_model", llm_model),
            ("llm_api_key", llm_api_key),
        ):
            if llm_value is not None:
                updates.append(f"{llm_column} = ?")
                params.append(llm_value)

        if spam_guard_enabled is not None:
            updates.append("spam_guard_enabled = ?")
            params.append(1 if spam_guard_enabled else 0)

        if hide_spam is not None:
            updates.append("hide_spam = ?")
            params.append(1 if hide_spam else 0)

        if hide_duplicates is not None:
            updates.append("hide_duplicates = ?")
            params.append(1 if hide_duplicates else 0)

        if hide_bots is not None:
            updates.append("hide_bots = ?")
            params.append(1 if hide_bots else 0)

        if discovery_blocked_types is not None:
            updates.append("discovery_blocked_types = ?")
            params.append(json.dumps(discovery_blocked_types))

        if discovery_require_location_types is not None:
            updates.append("discovery_require_location_types = ?")
            params.append(json.dumps(discovery_require_location_types))

        if tracked_telemetry_repeaters is not None:
            updates.append("tracked_telemetry_repeaters = ?")
            params.append(json.dumps(tracked_telemetry_repeaters))

        if tracked_telemetry_contacts is not None:
            updates.append("tracked_telemetry_contacts = ?")
            params.append(json.dumps(tracked_telemetry_contacts))

        if clock_sync_repeaters is not None:
            updates.append("clock_sync_repeaters = ?")
            params.append(json.dumps(clock_sync_repeaters))

        if auto_resend_channel is not None:
            updates.append("auto_resend_channel = ?")
            params.append(1 if auto_resend_channel else 0)

        if telemetry_interval_hours is not None:
            updates.append("telemetry_interval_hours = ?")
            params.append(telemetry_interval_hours)

        if telemetry_routed_hourly is not None:
            updates.append("telemetry_routed_hourly = ?")
            params.append(1 if telemetry_routed_hourly else 0)

        if telemetry_schedule_minute is not None:
            updates.append("telemetry_schedule_minute = ?")
            params.append(telemetry_schedule_minute)

        if send_gap_seconds is not None:
            updates.append("send_gap_seconds = ?")
            params.append(send_gap_seconds)

        if show_mention_ticker is not None:
            updates.append("show_mention_ticker = ?")
            params.append(1 if show_mention_ticker else 0)

        if auto_add_mentioned_channels is not None:
            updates.append("auto_add_mentioned_channels = ?")
            params.append(1 if auto_add_mentioned_channels else 0)

        if chat_parse_pubkeys is not None:
            updates.append("chat_parse_pubkeys = ?")
            params.append(1 if chat_parse_pubkeys else 0)

        if chat_parse_coordinates is not None:
            updates.append("chat_parse_coordinates = ?")
            params.append(1 if chat_parse_coordinates else 0)

        if chat_url_previews is not None:
            updates.append("chat_url_previews = ?")
            params.append(1 if chat_url_previews else 0)

        if chat_linkify_urls is not None:
            updates.append("chat_linkify_urls = ?")
            params.append(1 if chat_linkify_urls else 0)

        if registry_sync_url is not None:
            updates.append("registry_sync_url = ?")
            params.append(registry_sync_url)

        if region_sync_url is not None:
            updates.append("region_sync_url = ?")
            params.append(region_sync_url)

        # wordlist_sync_url is the legacy single-URL form: it replaces the list
        # with that one URL (or clears it) unless a list is given as well.
        if wordlist_sync_urls is None and wordlist_sync_url is not None:
            legacy_url = wordlist_sync_url.strip()
            wordlist_sync_urls = [legacy_url] if legacy_url else []
        if wordlist_sync_urls is not None:
            updates.append("wordlist_sync_urls = ?")
            params.append(json.dumps(wordlist_sync_urls))
            # Keep the legacy column on the first entry so a rollback to a build
            # before migration _182 still syncs from a configured URL.
            updates.append("wordlist_sync_url = ?")
            params.append(wordlist_sync_urls[0] if wordlist_sync_urls else "")

        if analyzer_sites is not None:
            updates.append("analyzer_sites = ?")
            params.append(json.dumps([site.model_dump() for site in analyzer_sites]))

        if handy_info is not None:
            updates.append("handy_info = ?")
            params.append(json.dumps(handy_info.model_dump()))

        if team_beacon is not None:
            updates.append("team_beacon = ?")
            params.append(json.dumps(team_beacon.model_dump()))

        if external_map_enabled is not None:
            updates.append("external_map_enabled = ?")
            params.append(1 if external_map_enabled else 0)

        if analyzer_url is not None:
            updates.append("analyzer_url = ?")
            params.append(analyzer_url)

        if external_map_sync_url is not None:
            updates.append("external_map_sync_url = ?")
            params.append(external_map_sync_url)

        if external_map_sync_interval_hours is not None:
            updates.append("external_map_sync_interval_hours = ?")
            params.append(external_map_sync_interval_hours)

        if external_map_source is not None:
            updates.append("external_map_source = ?")
            params.append(external_map_source)

        if backup_to_path_enabled is not None:
            updates.append("backup_to_path_enabled = ?")
            params.append(1 if backup_to_path_enabled else 0)

        if backup_destination_path is not None:
            updates.append("backup_destination_path = ?")
            params.append(backup_destination_path)

        if backup_schedule_enabled is not None:
            updates.append("backup_schedule_enabled = ?")
            params.append(1 if backup_schedule_enabled else 0)

        if backup_schedule_interval_hours is not None:
            updates.append("backup_schedule_interval_hours = ?")
            params.append(backup_schedule_interval_hours)

        if backup_schedule_keep is not None:
            updates.append("backup_schedule_keep = ?")
            params.append(backup_schedule_keep)

        if brand_name is not None:
            updates.append("brand_name = ?")
            params.append(brand_name)

        if brand_hidden is not None:
            updates.append("brand_hidden = ?")
            params.append(1 if brand_hidden else 0)

        if brand_icon is not None:
            updates.append("brand_icon = ?")
            params.append(brand_icon)

        if openhop_api_url is not None:
            updates.append("openhop_api_url = ?")
            params.append(openhop_api_url)

        if openhop_api_token is not None:
            updates.append("openhop_api_token = ?")
            params.append(openhop_api_token)

        if sound_events is not None:
            updates.append("sound_events = ?")
            params.append(sound_events.model_dump_json())

        if mention_sound_volume is not None:
            updates.append("mention_sound_volume = ?")
            params.append(max(0, min(100, mention_sound_volume)))

        if interface_settings is not None:
            async with conn.execute(
                "SELECT interface_settings FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
            if row is not None:
                current = _parse_interface_settings(row)
                updates.append("interface_settings = ?")
                params.append(_merge_interface_settings(current, interface_settings))

        if updates:
            query = f"UPDATE app_settings SET {', '.join(updates)} WHERE id = 1"
            async with conn.execute(query, params):
                pass

    @staticmethod
    async def get() -> AppSettings:
        """Get the current app settings.

        Always returns settings - creates default row if needed (migration handles initial row).
        """
        global _cache
        key = db._connection
        cached = _cache
        if key is not None and cached is not None and cached[0] is key:
            # Deep copy: callers get a private object, nested lists included.
            return cached[1].model_copy(deep=True)
        gen = _cache_gen
        async with db.readonly() as conn:
            result = await AppSettingsRepository._get_in_conn(conn)
        if key is not None and gen == _cache_gen and db._connection is key:
            _cache = (key, result.model_copy(deep=True))
        return result

    @staticmethod
    async def update(
        max_radio_contacts: int | None = None,
        auto_decrypt_dm_on_advert: bool | None = None,
        advert_retention_days: int | None = None,
        raw_packet_retention_days: int | None = None,
        retention_prune_interval_hours: int | None = None,
        telemetry_retention_days: int | None = None,
        telemetry_max_rows_per_node: int | None = None,
        link_signal_retention_days: int | None = None,
        advert_paths_per_contact: int | None = None,
        noise_floor_retention_days: int | None = None,
        battery_retention_days: int | None = None,
        airtime_retention_days: int | None = None,
        message_retention_days: int | None = None,
        link_edge_retention_days: int | None = None,
        packet_reception_retention_days: int | None = None,
        device_history_retention_days: int | None = None,
        relay_history_retention_days: int | None = None,
        wardrive_retention_days: int | None = None,
        last_message_times: dict[str, int] | None = None,
        advert_interval: int | None = None,
        last_advert_time: int | None = None,
        flood_scope: str | None = None,
        known_regions: list[str] | None = None,
        blocked_keys: list[str] | None = None,
        blocked_names: list[str] | None = None,
        hidden_hop_widths: list[int] | None = None,
        hidden_radio_sfs: list[int] | None = None,
        hide_malformed: bool | None = None,
        advert_new_contacts_per_hour: int | None = None,
        contact_cleanup_enabled: bool | None = None,
        name_filter_patterns: list[str] | None = None,
        hide_name_filtered: bool | None = None,
        malformed_clock_ahead_minutes: int | None = None,
        malformed_strict_text: bool | None = None,
        ollama_enabled: bool | None = None,
        ollama_base_url: str | None = None,
        ollama_model: str | None = None,
        llm_provider: LlmProvider | None = None,
        llm_base_url: str | None = None,
        llm_model: str | None = None,
        llm_api_key: str | None = None,
        spam_guard_enabled: bool | None = None,
        hide_spam: bool | None = None,
        hide_duplicates: bool | None = None,
        hide_bots: bool | None = None,
        discovery_blocked_types: list[int] | None = None,
        discovery_require_location_types: list[int] | None = None,
        tracked_telemetry_repeaters: list[str] | None = None,
        tracked_telemetry_contacts: list[str] | None = None,
        clock_sync_repeaters: list[str] | None = None,
        auto_resend_channel: bool | None = None,
        telemetry_interval_hours: int | None = None,
        telemetry_routed_hourly: bool | None = None,
        telemetry_schedule_minute: int | None = None,
        send_gap_seconds: int | None = None,
        show_mention_ticker: bool | None = None,
        auto_add_mentioned_channels: bool | None = None,
        chat_parse_pubkeys: bool | None = None,
        chat_parse_coordinates: bool | None = None,
        chat_url_previews: bool | None = None,
        chat_linkify_urls: bool | None = None,
        registry_sync_url: str | None = None,
        region_sync_url: str | None = None,
        wordlist_sync_url: str | None = None,
        wordlist_sync_urls: list[str] | None = None,
        analyzer_sites: list[AnalyzerSite] | None = None,
        handy_info: HandyInfoSettings | None = None,
        team_beacon: TeamBeaconSettings | None = None,
        external_map_enabled: bool | None = None,
        external_map_sync_url: str | None = None,
        analyzer_url: str | None = None,
        external_map_sync_interval_hours: int | None = None,
        external_map_source: str | None = None,
        backup_to_path_enabled: bool | None = None,
        backup_destination_path: str | None = None,
        backup_schedule_enabled: bool | None = None,
        backup_schedule_interval_hours: int | None = None,
        backup_schedule_keep: int | None = None,
        brand_name: str | None = None,
        brand_hidden: bool | None = None,
        brand_icon: str | None = None,
        openhop_api_url: str | None = None,
        openhop_api_token: str | None = None,
        sound_events: SoundEvents | None = None,
        mention_sound_volume: int | None = None,
        interface_settings: InterfaceSettings | None = None,
        sidebar_section_order: list[str] | None = None,
        sidebar_tool_order: list[str] | None = None,
        sidebar_favorites_order: list[str] | None = None,
        sidebar_hidden: SidebarHidden | None = None,
        sidebar_favorite_sort_orders: SidebarFavoriteSortOrders | None = None,
        contact_groups: list[ContactGroup] | None = None,
        packet_feed_sort: str | None = None,
        packet_history_sort: str | None = None,
        mesh_health_page_size: int | None = None,
        date_time_format: str | None = None,
        battery_chemistry: str | None = None,
        packet_group_by_content: bool | None = None,
        map_home_mode: str | None = None,
        map_home_lat: float | None = None,
        map_home_lon: float | None = None,
        map_home_zoom: float | None = None,
        manual_location_first: bool | None = None,
        channels_kept: bool | None = None,
        channels_put_back: bool | None = None,
        channels_put_back_what: str | None = None,
        channels_put_back_set: str | None = None,
        keyless_tracker_reports: bool | None = None,
        los_elevation_source: str | None = None,
        los_custom_tiles_url: str | None = None,
        los_custom_tiles_encoding: str | None = None,
        los_custom_tiles_max_zoom: int | None = None,
    ) -> AppSettings:
        """Update app settings. Only provided fields are updated."""
        async with _settings_write_tx() as conn:
            await AppSettingsRepository._apply_updates(
                conn,
                max_radio_contacts=max_radio_contacts,
                auto_decrypt_dm_on_advert=auto_decrypt_dm_on_advert,
                advert_retention_days=advert_retention_days,
                raw_packet_retention_days=raw_packet_retention_days,
                retention_prune_interval_hours=retention_prune_interval_hours,
                telemetry_retention_days=telemetry_retention_days,
                telemetry_max_rows_per_node=telemetry_max_rows_per_node,
                link_signal_retention_days=link_signal_retention_days,
                advert_paths_per_contact=advert_paths_per_contact,
                noise_floor_retention_days=noise_floor_retention_days,
                battery_retention_days=battery_retention_days,
                airtime_retention_days=airtime_retention_days,
                message_retention_days=message_retention_days,
                link_edge_retention_days=link_edge_retention_days,
                packet_reception_retention_days=packet_reception_retention_days,
                device_history_retention_days=device_history_retention_days,
                relay_history_retention_days=relay_history_retention_days,
                wardrive_retention_days=wardrive_retention_days,
                last_message_times=last_message_times,
                advert_interval=advert_interval,
                last_advert_time=last_advert_time,
                flood_scope=flood_scope,
                known_regions=known_regions,
                blocked_keys=blocked_keys,
                blocked_names=blocked_names,
                hidden_hop_widths=hidden_hop_widths,
                hidden_radio_sfs=hidden_radio_sfs,
                hide_malformed=hide_malformed,
                advert_new_contacts_per_hour=advert_new_contacts_per_hour,
                contact_cleanup_enabled=contact_cleanup_enabled,
                name_filter_patterns=name_filter_patterns,
                hide_name_filtered=hide_name_filtered,
                malformed_clock_ahead_minutes=malformed_clock_ahead_minutes,
                malformed_strict_text=malformed_strict_text,
                ollama_enabled=ollama_enabled,
                ollama_base_url=ollama_base_url,
                ollama_model=ollama_model,
                llm_provider=llm_provider,
                llm_base_url=llm_base_url,
                llm_model=llm_model,
                llm_api_key=llm_api_key,
                spam_guard_enabled=spam_guard_enabled,
                hide_spam=hide_spam,
                hide_duplicates=hide_duplicates,
                hide_bots=hide_bots,
                discovery_blocked_types=discovery_blocked_types,
                discovery_require_location_types=discovery_require_location_types,
                tracked_telemetry_repeaters=tracked_telemetry_repeaters,
                tracked_telemetry_contacts=tracked_telemetry_contacts,
                clock_sync_repeaters=clock_sync_repeaters,
                auto_resend_channel=auto_resend_channel,
                telemetry_interval_hours=telemetry_interval_hours,
                telemetry_routed_hourly=telemetry_routed_hourly,
                telemetry_schedule_minute=telemetry_schedule_minute,
                send_gap_seconds=send_gap_seconds,
                show_mention_ticker=show_mention_ticker,
                auto_add_mentioned_channels=auto_add_mentioned_channels,
                chat_parse_pubkeys=chat_parse_pubkeys,
                chat_parse_coordinates=chat_parse_coordinates,
                chat_url_previews=chat_url_previews,
                chat_linkify_urls=chat_linkify_urls,
                registry_sync_url=registry_sync_url,
                region_sync_url=region_sync_url,
                wordlist_sync_url=wordlist_sync_url,
                wordlist_sync_urls=wordlist_sync_urls,
                analyzer_sites=analyzer_sites,
                handy_info=handy_info,
                team_beacon=team_beacon,
                external_map_enabled=external_map_enabled,
                external_map_sync_url=external_map_sync_url,
                analyzer_url=analyzer_url,
                external_map_sync_interval_hours=external_map_sync_interval_hours,
                external_map_source=external_map_source,
                backup_to_path_enabled=backup_to_path_enabled,
                backup_destination_path=backup_destination_path,
                backup_schedule_enabled=backup_schedule_enabled,
                backup_schedule_interval_hours=backup_schedule_interval_hours,
                backup_schedule_keep=backup_schedule_keep,
                brand_name=brand_name,
                brand_hidden=brand_hidden,
                brand_icon=brand_icon,
                openhop_api_url=openhop_api_url,
                openhop_api_token=openhop_api_token,
                sound_events=sound_events,
                mention_sound_volume=mention_sound_volume,
                interface_settings=interface_settings,
                sidebar_section_order=sidebar_section_order,
                sidebar_tool_order=sidebar_tool_order,
                sidebar_favorites_order=sidebar_favorites_order,
                sidebar_hidden=sidebar_hidden,
                sidebar_favorite_sort_orders=sidebar_favorite_sort_orders,
                contact_groups=contact_groups,
                packet_feed_sort=packet_feed_sort,
                packet_history_sort=packet_history_sort,
                mesh_health_page_size=mesh_health_page_size,
                date_time_format=date_time_format,
                battery_chemistry=battery_chemistry,
                packet_group_by_content=packet_group_by_content,
                map_home_mode=map_home_mode,
                map_home_lat=map_home_lat,
                map_home_lon=map_home_lon,
                map_home_zoom=map_home_zoom,
                manual_location_first=manual_location_first,
                channels_kept=channels_kept,
                channels_put_back=channels_put_back,
                channels_put_back_what=channels_put_back_what,
                channels_put_back_set=channels_put_back_set,
                keyless_tracker_reports=keyless_tracker_reports,
                los_elevation_source=los_elevation_source,
                los_custom_tiles_url=los_custom_tiles_url,
                los_custom_tiles_encoding=los_custom_tiles_encoding,
                los_custom_tiles_max_zoom=los_custom_tiles_max_zoom,
            )
            return await AppSettingsRepository._get_in_conn(conn)

    @staticmethod
    async def toggle_blocked_key(key: str) -> AppSettings:
        """Toggle a public key in the blocked list. Keys are normalized to lowercase.

        Read-modify-write is atomic under a single ``db.tx()`` lock - two
        concurrent toggles for the same key cannot produce an inconsistent
        intermediate state.
        """
        normalized = key.lower()
        async with _settings_write_tx() as conn:
            settings = await AppSettingsRepository._get_in_conn(conn)
            if normalized in settings.blocked_keys:
                new_keys = [k for k in settings.blocked_keys if k != normalized]
            else:
                new_keys = settings.blocked_keys + [normalized]
            await AppSettingsRepository._apply_updates(conn, blocked_keys=new_keys)
            return await AppSettingsRepository._get_in_conn(conn)

    @staticmethod
    async def toggle_blocked_name(name: str) -> AppSettings:
        """Toggle a display name in the blocked list.

        A name is blocked when an entry reads like it (``name_key``), however
        either was written: unblocking takes out every such entry, so the
        block is really lifted. Same atomicity guarantee as
        ``toggle_blocked_key``.
        """
        key = name_key(name)
        async with _settings_write_tx() as conn:
            settings = await AppSettingsRepository._get_in_conn(conn)
            same = [n for n in settings.blocked_names if n == name or (key and name_key(n) == key)]
            if same:
                new_names = [n for n in settings.blocked_names if n not in same]
            else:
                new_names = settings.blocked_names + [name]
            await AppSettingsRepository._apply_updates(conn, blocked_names=new_names)
            return await AppSettingsRepository._get_in_conn(conn)

    @staticmethod
    async def get_vapid_keys() -> tuple[str, str]:
        """Return (private_key_pem, public_key_b64url) from app_settings.

        These are internal-only columns not exposed via the AppSettings model.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT vapid_private_key, vapid_public_key FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if row and row["vapid_private_key"] and row["vapid_public_key"]:
            return row["vapid_private_key"], row["vapid_public_key"]
        return "", ""

    @staticmethod
    async def set_vapid_keys(private_key: str, public_key: str) -> None:
        """Persist auto-generated VAPID key pair to app_settings."""
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE app_settings SET vapid_private_key = ?, vapid_public_key = ? WHERE id = 1",
                (private_key, public_key),
            )

    @staticmethod
    async def get_malformed_rule() -> MalformedRule:
        """The malformed settings alone: read for every arriving channel message."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT malformed_clock_ahead_minutes, malformed_strict_text "
                "FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if row is None:
            return MalformedRule()
        return MalformedRule(
            clock_ahead_minutes=int(row["malformed_clock_ahead_minutes"]),
            strict_text=bool(row["malformed_strict_text"]),
        )

    @staticmethod
    async def get_name_filter_patterns() -> list[str]:
        """The name patterns alone: read for every arriving channel message."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT name_filter_patterns FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        return _parse_patterns(row["name_filter_patterns"]) if row else []

    @staticmethod
    async def get_push_conversations() -> list[str]:
        """Return the global list of push-enabled conversation state keys.

        Internal-only column, not exposed via the AppSettings model.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT push_conversations FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if row and row["push_conversations"]:
            try:
                return json.loads(row["push_conversations"])
            except (json.JSONDecodeError, TypeError):
                return []
        return []

    @staticmethod
    async def set_push_conversations(conversations: list[str]) -> list[str]:
        """Replace the global push-enabled conversation list."""
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE app_settings SET push_conversations = ? WHERE id = 1",
                (json.dumps(conversations),),
            )
        return conversations

    @staticmethod
    async def toggle_push_conversation(key: str) -> list[str]:
        """Add or remove a conversation state key from the global push list.

        Atomic read-modify-write under a single ``db.tx()`` lock.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT push_conversations FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
            current: list[str] = []
            if row and row["push_conversations"]:
                try:
                    current = json.loads(row["push_conversations"])
                except (json.JSONDecodeError, TypeError):
                    current = []
            if key in current:
                current = [k for k in current if k != key]
            else:
                current.append(key)
            await conn.execute(
                "UPDATE app_settings SET push_conversations = ? WHERE id = 1",
                (json.dumps(current),),
            )
        return current

    @staticmethod
    async def get_radio_presets() -> "RadioPresetsStore | None":
        """Return the last synced radio-preset list, or None if never synced.

        Internal-only column, not exposed via the AppSettings model. An empty
        or unparseable value is treated as "never synced".
        """
        from app.models import RadioPresetsStore

        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT radio_presets FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if not row or not row["radio_presets"]:
            return None
        try:
            return RadioPresetsStore.model_validate_json(row["radio_presets"])
        except (ValueError, TypeError, KeyError):
            logger.warning("Failed to parse stored radio_presets, treating as unset")
            return None

    @staticmethod
    async def set_radio_presets(store: "RadioPresetsStore") -> "RadioPresetsStore":
        """Replace the persisted radio-preset list with ``store``."""
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE app_settings SET radio_presets = ? WHERE id = 1",
                (store.model_dump_json(),),
            )
        return store

    @staticmethod
    async def get_temp_radio_state() -> "TempRadioState | None":
        """The stored temporary radio session (migration _160), or None.

        Internal-only column, not exposed via the AppSettings model. An
        unparseable value is treated as no session.
        """
        from app.models import TempRadioState

        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT temp_radio_state FROM app_settings WHERE id = 1"
            ) as cursor:
                row = await cursor.fetchone()
        if not row or not row["temp_radio_state"]:
            return None
        try:
            return TempRadioState.model_validate_json(row["temp_radio_state"])
        except (ValueError, TypeError, KeyError):
            logger.warning("Failed to parse stored temp_radio_state, treating as unset")
            return None

    @staticmethod
    async def set_temp_radio_state(state: "TempRadioState | None") -> None:
        """Store the session, or clear it with None."""
        value = state.model_dump_json() if state is not None and state.active else None
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE app_settings SET temp_radio_state = ? WHERE id = 1", (value,)
            )

    @staticmethod
    async def clear_radio_presets() -> None:
        """Clear the persisted radio-preset list (reset to built-in)."""
        async with db.tx() as conn:
            await conn.execute("UPDATE app_settings SET radio_presets = '' WHERE id = 1")

    @staticmethod
    async def get_channel_sets() -> list[ChannelSet]:
        """Return the saved channel sets (plan 08), oldest first.

        Internal-only column (migration ``_122``), not exposed via the
        AppSettings model. An unparseable value is treated as no sets.
        """
        async with db.readonly() as conn:
            async with conn.execute("SELECT channel_sets FROM app_settings WHERE id = 1") as cursor:
                row = await cursor.fetchone()
        if not row or not row["channel_sets"]:
            return []
        try:
            raw = json.loads(row["channel_sets"])
            return [ChannelSet.model_validate(item) for item in raw]
        except (ValueError, TypeError):
            logger.warning("Failed to parse stored channel_sets, treating as empty")
            return []

    @staticmethod
    async def set_channel_sets(sets: list[ChannelSet]) -> list[ChannelSet]:
        """Replace the saved channel sets with ``sets``."""
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE app_settings SET channel_sets = ? WHERE id = 1",
                (json.dumps([s.model_dump() for s in sets]),),
            )
        return sets


_SECRET_COLUMN_RE = re.compile(r"api_key|token|private_key|password|secret", re.IGNORECASE)


@dataclass
class DiagnosticsPrivateValues:
    """What the log masker has to recognise by value."""

    names: list[str]
    secrets: list[str]
    channel_keys: list[str]


class StatisticsRepository:
    @staticmethod
    async def get_diagnostics_private_values() -> DiagnosticsPrivateValues:
        """Contact, nickname, channel and blocked names, and stored key material."""
        names: list[str] = []
        secrets: list[str] = []
        channel_keys: list[str] = []
        async with db.readonly() as conn:

            async def rows(sql: str) -> list[aiosqlite.Row]:
                async with conn.execute(sql) as cursor:
                    return list(await cursor.fetchall())

            for row in await rows("SELECT name, nickname FROM contacts"):
                names.extend(value for value in (row["name"], row["nickname"]) if value)
            for row in await rows("SELECT key, name FROM channels"):
                channel_keys.append(row["key"])
                names.append(row["name"])
            for row in await rows("SELECT name, secret FROM communities"):
                names.append(row["name"])
                secret = bytes(row["secret"])
                secrets.extend([secret.hex(), base64.b64encode(secret).decode().rstrip("=")])
            for table in ("contact_snmp", "snmp_agent"):
                for row in await rows(f"SELECT community FROM {table}"):
                    # The two default community strings are ordinary words.
                    if row["community"] not in ("public", "private"):
                        secrets.append(row["community"])
            for row in await rows("SELECT * FROM app_settings"):
                for column, value in dict(row).items():
                    if isinstance(value, str) and value and _SECRET_COLUMN_RE.search(column):
                        secrets.append(value)
                try:
                    names.extend(str(n) for n in json.loads(row["blocked_names"] or "[]"))
                except (ValueError, TypeError):
                    pass
        return DiagnosticsPrivateValues(names=names, secrets=secrets, channel_keys=channel_keys)

    @staticmethod
    async def get_stored_counts() -> dict:
        """Row counts for the metrics endpoint.

        ``contacts`` maps contact type to a count and ``messages`` maps
        ``CHAN``/``PRIV`` to a count; ``channels`` and ``raw_packets`` are totals.
        """
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT type, COUNT(*) AS n FROM contacts GROUP BY type"
            ) as cur:
                contacts = {row["type"]: row["n"] for row in await cur.fetchall()}
            async with conn.execute(
                "SELECT type, COUNT(*) AS n FROM messages GROUP BY type"
            ) as cur:
                messages = {row["type"]: row["n"] for row in await cur.fetchall()}
            async with conn.execute("SELECT COUNT(*) AS n FROM channels") as cur:
                channels_row = await cur.fetchone()
            async with conn.execute("SELECT COUNT(*) AS n FROM raw_packets") as cur:
                packets_row = await cur.fetchone()
        return {
            "contacts": contacts,
            "messages": messages,
            "channels": channels_row["n"] if channels_row else 0,
            "raw_packets": packets_row["n"] if packets_row else 0,
        }

    @staticmethod
    async def get_diagnostics_counts() -> dict[str, Any]:
        """Row counts, stored history span and schema version for bug reports."""
        tables = ("contacts", "channels", "messages", "raw_packets", "advert_events")
        rows: dict[str, int] = {}
        async with db.readonly() as conn:
            for table in tables:
                async with conn.execute(f"SELECT COUNT(*) FROM {table}") as cursor:
                    row = await cursor.fetchone()
                rows[table] = row[0] if row else 0
            async with conn.execute(
                """
                SELECT MIN(first), MAX(last) FROM (
                    SELECT MIN(received_at) AS first, MAX(received_at) AS last FROM messages
                    UNION ALL
                    SELECT MIN(timestamp), MAX(timestamp) FROM raw_packets
                )
                """
            ) as cursor:
                span = await cursor.fetchone()
            async with conn.execute("PRAGMA user_version") as cursor:
                version = await cursor.fetchone()
        return {
            "rows": rows,
            "oldest": span[0] if span else None,
            "newest": span[1] if span else None,
            "schema_version": version[0] if version else 0,
        }

    @staticmethod
    async def get_database_message_totals() -> dict[str, int]:
        """Return message totals needed by lightweight debug surfaces."""
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT
                    SUM(CASE WHEN type = 'PRIV' THEN 1 ELSE 0 END) AS total_dms,
                    SUM(CASE WHEN type = 'CHAN' THEN 1 ELSE 0 END) AS total_channel_messages,
                    SUM(CASE WHEN outgoing = 1 THEN 1 ELSE 0 END) AS total_outgoing
                FROM messages
                """
            ) as cursor:
                row = await cursor.fetchone()
        assert row is not None
        return {
            "total_dms": row["total_dms"] or 0,
            "total_channel_messages": row["total_channel_messages"] or 0,
            "total_outgoing": row["total_outgoing"] or 0,
        }

    @staticmethod
    async def _activity_counts(*, contact_type: int, exclude: bool = False) -> dict[str, int]:
        """Get time-windowed counts for contacts/repeaters heard."""
        now = int(time.time())
        op = "!=" if exclude else "="
        async with db.readonly() as conn:
            async with conn.execute(
                f"""
                SELECT
                    SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS last_hour,
                    SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS last_24_hours,
                    SUM(CASE WHEN last_seen >= ? THEN 1 ELSE 0 END) AS last_week
                FROM contacts
                WHERE type {op} ? AND last_seen IS NOT NULL
                """,
                (now - SECONDS_1H, now - SECONDS_24H, now - SECONDS_7D, contact_type),
            ) as cursor:
                row = await cursor.fetchone()
        assert row is not None  # Aggregate query always returns a row
        return {
            "last_hour": row["last_hour"] or 0,
            "last_24_hours": row["last_24_hours"] or 0,
            "last_week": row["last_week"] or 0,
        }

    @staticmethod
    async def _known_channels_active() -> dict[str, int]:
        """Count known channel keys with any traffic in each time window.

        Channel keys are stored canonically as uppercase hex, so we can avoid
        the old UPPER(...) join and aggregate per known channel directly.
        """
        now = int(time.time())
        async with db.readonly() as conn:
            async with conn.execute(
                """
                WITH known AS (
                    SELECT conversation_key, MAX(received_at) AS last_received_at
                    FROM messages
                    WHERE type = 'CHAN'
                      AND conversation_key IN (SELECT key FROM channels)
                    GROUP BY conversation_key
                )
                SELECT
                    SUM(CASE WHEN last_received_at >= ? THEN 1 ELSE 0 END) AS last_hour,
                    SUM(CASE WHEN last_received_at >= ? THEN 1 ELSE 0 END) AS last_24_hours,
                    SUM(CASE WHEN last_received_at >= ? THEN 1 ELSE 0 END) AS last_week
                FROM known
                """,
                (now - SECONDS_1H, now - SECONDS_24H, now - SECONDS_7D),
            ) as cursor:
                row = await cursor.fetchone()
        assert row is not None
        return {
            "last_hour": row["last_hour"] or 0,
            "last_24_hours": row["last_24_hours"] or 0,
            "last_week": row["last_week"] or 0,
        }

    @staticmethod
    async def _packets_per_hour_72h() -> list[dict[str, int]]:
        """Return packet counts bucketed by hour for the last 72 hours."""
        now = int(time.time())
        cutoff = now - SECONDS_72H
        # Bucket timestamps to the start of each hour
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT (timestamp / 3600) * 3600 AS hour_ts, COUNT(*) AS count
                FROM raw_packets
                WHERE timestamp >= ?
                GROUP BY hour_ts
                ORDER BY hour_ts
                """,
                (cutoff,),
            ) as cursor:
                rows = await cursor.fetchall()
        return [{"timestamp": row["hour_ts"], "count": row["count"]} for row in rows]

    @staticmethod
    async def _packet_shape_24h() -> tuple[dict[str, int | float], dict[str, int | float]]:
        """Bucket the last 24h of raw packets by hop hash width and region scope.

        Both buckets come from one fetch so the snapshot only scans the packet
        table once. Returns ``(path_hash_width, region_scope)``.
        """
        now = int(time.time())
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT data FROM raw_packets WHERE timestamp >= ?",
                (now - SECONDS_24H,),
            ) as cursor:
                rows = await cursor.fetchall()
        return bucket_path_hash_widths(rows), bucket_region_scope(rows)

    @staticmethod
    async def _region_scope_senders_24h() -> dict[str, int | float]:
        """Count distinct channel-message senders who scoped at least one send.

        Sender attribution requires having decrypted the message, so this only
        covers channels we hold keys for - a narrower population than the
        packet-level count, but a self-validating one: a message we decrypted is
        provably not a corrupt capture, so this number needs no noise floor.

        Scoping is read from ``messages.transport_code`` where present, falling
        back to the linked raw packet for rows stored before region tagging
        existed. Senders are keyed by ``sender_key`` where resolved, falling back
        to ``sender_name`` - one physical operator may run several nodes, hence
        "senders" rather than "users".
        """
        now = int(time.time())
        async with db.readonly() as conn:
            async with conn.execute(
                """
                SELECT m.id, m.sender_key, m.sender_name, m.transport_code, p.data
                FROM messages m
                LEFT JOIN raw_packets p ON p.message_id = m.id
                WHERE m.type = 'CHAN' AND m.outgoing = 0 AND m.received_at >= ?
                """,
                (now - SECONDS_24H,),
            ) as cursor:
                rows = await cursor.fetchall()

        senders: set[str] = set()
        scoped_senders: set[str] = set()
        for row in rows:
            identity = row["sender_key"] or row["sender_name"]
            if not identity:
                continue
            senders.add(identity)

            if row["transport_code"] is not None:
                scoped_senders.add(identity)
                continue
            raw = row["data"]
            if raw is None:
                continue
            envelope = parse_packet_envelope(bytes(raw))
            if envelope is not None and is_scoped(envelope.transport_codes):
                scoped_senders.add(identity)

        total = len(senders)
        scoped = len(scoped_senders)
        return {
            "total_senders": total,
            "scoped_senders": scoped,
            "scoped_senders_pct": (scoped / total) * 100 if total else 0.0,
        }

    @staticmethod
    async def get_all() -> dict:
        """Aggregate all statistics from existing tables.

        Each helper acquires its own lock; there's no requirement that the
        whole snapshot be atomic. If we ever wanted a consistent snapshot
        we'd batch all queries into a single ``db.readonly()`` and use
        ``_in_conn`` helpers, but statistics are intentionally approximate.
        """
        now = int(time.time())

        async with db.readonly() as conn:
            # Top 5 busiest channels in last 24h
            async with conn.execute(
                """
                SELECT m.conversation_key, COALESCE(c.name, m.conversation_key) AS channel_name,
                       COUNT(*) AS message_count
                FROM messages m
                LEFT JOIN channels c ON m.conversation_key = c.key
                WHERE m.type = 'CHAN' AND m.received_at >= ?
                GROUP BY m.conversation_key
                ORDER BY COUNT(*) DESC
                LIMIT 5
                """,
                (now - SECONDS_24H,),
            ) as cursor:
                rows = await cursor.fetchall()
            busiest_channels_24h = [
                {
                    "channel_key": row["conversation_key"],
                    "channel_name": row["channel_name"],
                    "message_count": row["message_count"],
                }
                for row in rows
            ]

            # Entity counts
            async with conn.execute(
                "SELECT COUNT(*) AS cnt FROM contacts WHERE type != 2"
            ) as cursor:
                row = await cursor.fetchone()
            assert row is not None
            contact_count: int = row["cnt"]

            async with conn.execute(
                "SELECT COUNT(*) AS cnt FROM contacts WHERE type = 2"
            ) as cursor:
                row = await cursor.fetchone()
            assert row is not None
            repeater_count: int = row["cnt"]

            async with conn.execute("SELECT COUNT(*) AS cnt FROM channels") as cursor:
                row = await cursor.fetchone()
            assert row is not None
            channel_count: int = row["cnt"]

            # Packet split
            async with conn.execute(
                """
                SELECT COUNT(*) AS total,
                       SUM(CASE WHEN message_id IS NOT NULL THEN 1 ELSE 0 END) AS decrypted
                FROM raw_packets
                """
            ) as cursor:
                pkt_row = await cursor.fetchone()
            assert pkt_row is not None
            total_packets = pkt_row["total"] or 0
            decrypted_packets = pkt_row["decrypted"] or 0
            undecrypted_packets = total_packets - decrypted_packets

        # These each acquire their own lock. The snapshot isn't atomic across
        # them - fine for stats, which are approximate by nature.
        message_totals = await StatisticsRepository.get_database_message_totals()
        contacts_heard = await StatisticsRepository._activity_counts(contact_type=2, exclude=True)
        repeaters_heard = await StatisticsRepository._activity_counts(contact_type=2)
        known_channels_active = await StatisticsRepository._known_channels_active()
        path_hash_width_24h, region_scope = await StatisticsRepository._packet_shape_24h()
        region_scope.update(await StatisticsRepository._region_scope_senders_24h())
        packets_per_hour_72h = await StatisticsRepository._packets_per_hour_72h()

        return {
            "busiest_channels_24h": busiest_channels_24h,
            "contact_count": contact_count,
            "repeater_count": repeater_count,
            "channel_count": channel_count,
            "total_packets": total_packets,
            "decrypted_packets": decrypted_packets,
            "undecrypted_packets": undecrypted_packets,
            "total_dms": message_totals["total_dms"],
            "total_channel_messages": message_totals["total_channel_messages"],
            "total_outgoing": message_totals["total_outgoing"],
            "contacts_heard": contacts_heard,
            "repeaters_heard": repeaters_heard,
            "known_channels_active": known_channels_active,
            "path_hash_width_24h": path_hash_width_24h,
            "region_scope_24h": region_scope,
            "packets_per_hour_72h": packets_per_hour_72h,
        }
