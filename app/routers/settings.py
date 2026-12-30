import asyncio  # noqa: F401 - tests patch app.routers.settings.asyncio
import logging
import re
from typing import Annotated, Literal

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.background_tasks import run_in_background
from app.channel_constants import is_public_channel_key
from app.malformed import MAX_CLOCK_AHEAD_MINUTES
from app.models import (
    BATTERY_CHEMISTRIES,
    CONTACT_GROUP_NAME_MAX_LENGTH,
    CONTACT_TYPE_REPEATER,
    MAX_WORDLIST_SYNC_URLS,
    RETENTION_DEFAULTS,
    AnalyzerSite,
    AppSettings,
    ContactGroup,
    HandyInfoCustomEntry,
    HandyInfoOverride,
    HandyInfoSettings,
    InterfaceSettings,
    LlmProvider,
    SidebarFavoriteSortOrders,
    SidebarHidden,
    SoundEvents,
    TeamBeaconSettings,
)
from app.name_filter import clean_patterns
from app.region_scope import normalize_region_scope
from app.repository import (
    AppSettingsRepository,
    ChannelRepository,
    ContactRepository,
    MentionSoundRepository,
)
from app.services import link_edges
from app.services.llm_client import (
    LlmConfigError,
    llm_settings_update,
    normalize_ollama_base_url,
)
from app.services.malformed_clock import rescan_clock_ahead, rescan_short_text
from app.services.name_filter import rescan_messages
from app.telemetry_interval import (
    DEFAULT_TELEMETRY_INTERVAL_HOURS,
    TELEMETRY_INTERVAL_OPTIONS_HOURS,
    TELEMETRY_SCHEDULE_MINUTE_AUTO,
    clamp_telemetry_interval,
    legal_interval_options,
    next_run_timestamp_utc,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/settings", tags=["settings"])

MAX_TRACKED_TELEMETRY_REPEATERS = 8
MAX_TRACKED_TELEMETRY_CONTACTS = 8

# Settings every open browser follows live (the `shared_settings` WebSocket event).
SHARED_BROWSER_SETTINGS = {
    "interface_settings",
    "sound_events",
    "mention_sound_volume",
    "mention_sound_custom",
}

MAX_BRAND_NAME_LEN = 64
MAX_BRAND_ICON_BYTES = 131072  # 128 KB, encoded data-URL length
ALLOWED_BRAND_ICON_MIMES = (
    "image/png",
    "image/svg+xml",
    "image/x-icon",
    "image/vnd.microsoft.icon",
    "image/jpeg",
)

MAX_MENTION_SOUND_BYTES = 256 * 1024  # 256 KB
ALLOWED_MENTION_SOUND_MIMES = (
    "audio/mpeg",
    "audio/mp3",
    "audio/wav",
    "audio/x-wav",
    "audio/ogg",
    "audio/mp4",
    "audio/x-m4a",
    "audio/aac",
)
ALLOWED_MENTION_SOUND_EXTS = (".mp3", ".wav", ".ogg", ".m4a", ".aac")


def _validate_brand_icon(value: str) -> str:
    """Return a cleaned brand-icon data URL, or raise HTTP 400.

    Empty clears the icon. Otherwise the value must be a data URL of an allowed
    image type and within the size cap.
    """
    cleaned = value.strip()
    if not cleaned:
        return ""
    if len(cleaned) > MAX_BRAND_ICON_BYTES:
        raise HTTPException(status_code=400, detail="brand_icon exceeds 128 KB")
    if not cleaned.startswith("data:"):
        raise HTTPException(status_code=400, detail="brand_icon must be a data URL")
    header = cleaned[5 : cleaned.find(",")] if "," in cleaned else ""
    mime = header.split(";", 1)[0].strip().lower()
    if mime not in ALLOWED_BRAND_ICON_MIMES:
        raise HTTPException(
            status_code=400,
            detail="brand_icon must be a PNG, SVG, ICO, or JPEG data URL",
        )
    return cleaned


def _is_valid_lookup_template(template: str, placeholder: str) -> bool:
    """A lookup template must be an http(s) URL carrying the required placeholder.

    Rejects ``javascript:`` and other non-web schemes (defense in depth against a
    user-supplied template later handed to ``window.open`` on the frontend), and
    templates missing the substitution placeholder (a configuration bug).
    """
    return template.startswith(("http://", "https://")) and placeholder in template


def _is_valid_http_url(value: str) -> bool:
    """A plain URL must use the http(s) scheme (rejects ``javascript:`` etc.)."""
    return value.startswith(("http://", "https://"))


def _valid_tile_template(template: str) -> bool:
    """An XYZ tile URL: http(s) with the ``{z}``, ``{x}`` and ``{y}`` placeholders."""
    return _is_valid_http_url(template) and all(p in template for p in ("{z}", "{x}", "{y}"))


def _is_valid_channel_template(template: str) -> bool:
    """A channel template must be http(s) and carry a {name} or {channel} placeholder.

    Channels are addressed by name on some analyzers and by key on others, so
    either placeholder is accepted; the frontend substitutes whichever is present.
    """
    return template.startswith(("http://", "https://")) and (
        "{name}" in template or "{channel}" in template
    )


CHANNEL_TEMPLATE_ERROR = (
    "channel_url_template must be an http(s) URL containing '{name}' or '{channel}'"
)
NODE_API_TEMPLATE_ERROR = "node_api_url_template must be an http(s) URL containing '{pubkey}'"


HANDY_GROUPS = ("analyzers", "sync", "links")
HANDY_LINK_CATEGORIES = ("community", "monitoring", "tools", "technical", "fun")


def _clean_handy_override(raw: HandyInfoOverride) -> HandyInfoOverride:
    """Validate and normalize a single built-in override, or raise HTTP 400."""
    url = raw.url.strip() if raw.url is not None else None
    if url and not _is_valid_http_url(url):
        raise HTTPException(
            status_code=400, detail="Handy Info override url must be an http(s) URL"
        )
    node_tpl = raw.node_url_template.strip() if raw.node_url_template else None
    if node_tpl and not _is_valid_lookup_template(node_tpl, "{pubkey}"):
        raise HTTPException(
            status_code=400,
            detail="node_url_template must be an http(s) URL containing '{pubkey}'",
        )
    packet_tpl = raw.packet_url_template.strip() if raw.packet_url_template else None
    if packet_tpl and not _is_valid_lookup_template(packet_tpl, "{hash}"):
        raise HTTPException(
            status_code=400,
            detail="packet_url_template must be an http(s) URL containing '{hash}'",
        )
    channel_tpl = raw.channel_url_template.strip() if raw.channel_url_template else None
    if channel_tpl and not _is_valid_channel_template(channel_tpl):
        raise HTTPException(status_code=400, detail=CHANNEL_TEMPLATE_ERROR)
    api_tpl = raw.node_api_url_template.strip() if raw.node_api_url_template else None
    if api_tpl and not _is_valid_lookup_template(api_tpl, "{pubkey}"):
        raise HTTPException(status_code=400, detail=NODE_API_TEMPLATE_ERROR)
    label = raw.label.strip() if raw.label is not None else None
    category = raw.category.strip() if raw.category else None
    if category and category not in HANDY_LINK_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Unknown Handy Info category '{category}'")
    return HandyInfoOverride(
        hidden=raw.hidden,
        label=label,
        url=url,
        category=category,
        node_url_template=node_tpl,
        packet_url_template=packet_tpl,
        channel_url_template=channel_tpl,
        node_api_url_template=api_tpl,
        kb=raw.kb,
    )


def _clean_handy_custom(raw: HandyInfoCustomEntry) -> HandyInfoCustomEntry:
    """Validate and normalize a single user-created entry, or raise HTTP 400."""
    entry_id = raw.id.strip()
    if not entry_id:
        raise HTTPException(status_code=400, detail="Handy Info entry id cannot be empty")
    label = raw.label.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Handy Info entry label cannot be empty")
    if raw.group not in HANDY_GROUPS:
        raise HTTPException(status_code=400, detail=f"Unknown Handy Info group '{raw.group}'")
    url = raw.url.strip()
    if not _is_valid_http_url(url):
        raise HTTPException(status_code=400, detail="Handy Info entry url must be an http(s) URL")

    apply_kind = raw.apply_kind
    node_tpl = raw.node_url_template.strip() if raw.node_url_template else None
    packet_tpl = raw.packet_url_template.strip() if raw.packet_url_template else None
    channel_tpl = raw.channel_url_template.strip() if raw.channel_url_template else None
    api_tpl = raw.node_api_url_template.strip() if raw.node_api_url_template else None
    category = raw.category.strip() if raw.category else None

    if raw.kb and raw.group != "links":
        raise HTTPException(
            status_code=400, detail="Only link entries can be shown in the Knowledge base"
        )

    if raw.group == "links":
        if apply_kind is not None:
            raise HTTPException(status_code=400, detail="Link entries cannot have an apply_kind")
        if not category or category not in HANDY_LINK_CATEGORIES:
            raise HTTPException(status_code=400, detail="Link entries require a valid category")
        node_tpl = None
        packet_tpl = None
        channel_tpl = None
        api_tpl = None
    elif raw.group == "analyzers":
        if apply_kind != "analyzer":
            raise HTTPException(
                status_code=400, detail="Analyzer entries must have apply_kind 'analyzer'"
            )
        if not node_tpl or not _is_valid_lookup_template(node_tpl, "{pubkey}"):
            raise HTTPException(
                status_code=400,
                detail="node_url_template must be an http(s) URL containing '{pubkey}'",
            )
        if packet_tpl and not _is_valid_lookup_template(packet_tpl, "{hash}"):
            raise HTTPException(
                status_code=400,
                detail="packet_url_template must be an http(s) URL containing '{hash}'",
            )
        if channel_tpl and not _is_valid_channel_template(channel_tpl):
            raise HTTPException(status_code=400, detail=CHANNEL_TEMPLATE_ERROR)
        if api_tpl and not _is_valid_lookup_template(api_tpl, "{pubkey}"):
            raise HTTPException(status_code=400, detail=NODE_API_TEMPLATE_ERROR)
        category = None
    else:  # sync
        if apply_kind not in ("region_sync", "registry_sync"):
            raise HTTPException(
                status_code=400,
                detail="Sync entries must have apply_kind 'region_sync' or 'registry_sync'",
            )
        node_tpl = None
        packet_tpl = None
        channel_tpl = None
        api_tpl = None
        category = None

    return HandyInfoCustomEntry(
        id=entry_id,
        group=raw.group,
        category=category,
        label=label,
        url=url,
        apply_kind=apply_kind,
        node_url_template=node_tpl,
        packet_url_template=packet_tpl,
        channel_url_template=channel_tpl,
        node_api_url_template=api_tpl,
        kb=raw.kb,
    )


async def _validate_team_beacon(raw: TeamBeaconSettings) -> TeamBeaconSettings:
    """Normalize the TEAM beacon settings; enabling needs a private channel.

    TEAM keeps tracking traffic off public and hashtag channels, and a periodic
    beacon there would flood every listener, so those are refused.
    """
    channel_key = raw.channel_key.strip().upper()
    if raw.enabled:
        if len(channel_key) != 32 or any(c not in "0123456789ABCDEF" for c in channel_key):
            raise HTTPException(status_code=400, detail="TEAM beacon needs a channel")
        channel = await ChannelRepository.get_by_key(channel_key)
        if channel is None:
            raise HTTPException(status_code=400, detail="TEAM beacon channel not found")
        if is_public_channel_key(channel_key) or channel.is_hashtag:
            raise HTTPException(
                status_code=400,
                detail="TEAM beacon cannot use the Public channel or a hashtag channel",
            )
    return TeamBeaconSettings(
        enabled=raw.enabled, channel_key=channel_key, interval_seconds=raw.interval_seconds
    )


def _validate_handy_info(raw: HandyInfoSettings) -> HandyInfoSettings:
    """Validate the whole Handy Info overlay, raising HTTP 400 on the first problem."""
    overrides = {key: _clean_handy_override(value) for key, value in raw.overrides.items()}
    seen_ids: set[str] = set()
    custom: list[HandyInfoCustomEntry] = []
    for entry in raw.custom:
        cleaned = _clean_handy_custom(entry)
        if cleaned.id in seen_ids:
            raise HTTPException(
                status_code=400, detail=f"Duplicate Handy Info entry id '{cleaned.id}'"
            )
        seen_ids.add(cleaned.id)
        custom.append(cleaned)
    return HandyInfoSettings(overrides=overrides, custom=custom)


# A favorites group ("channels") or a favorite menu entry ("tool:mesh-health").
# Which ids exist is the frontend's business (its page registry); an id it does
# not know is dropped there.
_FAVORITES_ORDER_ENTRY = re.compile(r"(?:tool:)?[a-z0-9][a-z0-9-]{0,63}")
_FAVORITES_ORDER_MAX = 200


def _validate_favorites_order(raw: list[str]) -> list[str]:
    """Plain ids only, each once and not too many; raises HTTP 400 otherwise."""
    if len(raw) > _FAVORITES_ORDER_MAX:
        raise HTTPException(
            status_code=400,
            detail=f"sidebar_favorites_order holds at most {_FAVORITES_ORDER_MAX} entries",
        )
    if not all(_FAVORITES_ORDER_ENTRY.fullmatch(entry) for entry in raw):
        raise HTTPException(
            status_code=400,
            detail="sidebar_favorites_order holds ids such as 'channels' or 'tool:map'",
        )
    return list(dict.fromkeys(raw))


class AppSettingsUpdate(BaseModel):
    max_radio_contacts: int | None = Field(
        default=None,
        ge=1,
        le=1000,
        description=(
            "Configured radio contact capacity used for maintenance thresholds and "
            "background refill behavior"
        ),
    )
    auto_decrypt_dm_on_advert: bool | None = Field(
        default=None,
        description="Whether to attempt historical DM decryption on new contact advertisement",
    )
    advert_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of advert history to keep; 0 = keep forever",
    )
    raw_packet_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of raw_packets history to keep; 0 = keep forever",
    )
    retention_prune_interval_hours: int | None = Field(
        default=None,
        ge=1,
        le=168,
        description="Hours between retention prune runs",
    )
    telemetry_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of repeater/contact telemetry history to keep; 0 = keep forever",
    )
    telemetry_max_rows_per_node: int | None = Field(
        default=None,
        ge=0,
        le=100000,
        description="Telemetry history rows kept per node; 0 = no cap",
    )
    link_signal_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of per-link signal history to keep; 0 = keep forever",
    )
    advert_paths_per_contact: int | None = Field(
        default=None,
        ge=1,
        le=100,
        description="Most recent unique advert paths kept per contact",
    )
    noise_floor_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of noise-floor samples to keep; 0 = keep forever",
    )
    battery_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of battery samples to keep; 0 = keep forever",
    )
    airtime_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of airtime samples to keep; 0 = keep forever",
    )
    message_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of messages (and their linked raw packets) to keep; 0 = keep forever",
    )
    link_edge_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of per-packet map link history to keep; 0 = keep forever",
    )
    packet_reception_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of per-copy relay reception rows to keep; 0 = keep forever",
    )
    device_history_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description=(
            "Days of device history (pane snapshots, contact positions by last seen) "
            "to keep; 0 = keep forever"
        ),
    )
    relay_history_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of hourly per-relay reception history to keep; 0 = keep forever",
    )
    wardrive_retention_days: int | None = Field(
        default=None,
        ge=0,
        le=3650,
        description="Days of wardrive receptions and listening intervals to keep; 0 = keep forever",
    )
    advert_interval: int | None = Field(
        default=None,
        ge=0,
        description="Periodic advertisement interval in seconds (0 = disabled, minimum 3600)",
    )
    flood_scope: str | None = Field(
        default=None,
        description="Outbound flood scope / region name (empty = disabled)",
    )
    known_regions: list[str] | None = Field(
        default=None,
        description=(
            "Region scope names used to decode incoming transport-scoped packets "
            "(stored without a leading '#')"
        ),
    )
    sidebar_hidden: SidebarHidden | None = Field(
        default=None,
        description="Customize-sidebar entries hidden from the sidebar (sections/tools/favorites)",
    )
    sidebar_section_order: list[str] | None = Field(
        default=None,
        description="User's Customize-sidebar section drag order (empty list = client default)",
    )
    sidebar_tool_order: list[str] | None = Field(
        default=None,
        description="User's Customize-sidebar tool drag order (empty list = client default)",
    )
    sidebar_favorites_order: list[str] | None = Field(
        default=None,
        description=(
            "User's Favorites group drag order (empty list = client default), then the "
            "favorite menu entries in their own order as 'tool:<menu key>'"
        ),
    )
    sidebar_favorite_sort_orders: SidebarFavoriteSortOrders | None = Field(
        default=None,
        description="Per-favorite-group sort order (recent/alpha) in the sidebar",
    )
    contact_groups: list[ContactGroup] | None = Field(
        default=None,
        description="User-defined contact/channel groups (full-list replace)",
    )
    packet_feed_sort: str | None = Field(
        default=None,
        description="Raw Packet Feed time-sort direction: 'oldest' or 'newest'",
    )
    packet_history_sort: str | None = Field(
        default=None,
        description="Packet History view time-sort direction: 'oldest' or 'newest'",
    )
    mesh_health_page_size: int | None = Field(
        default=None,
        description="Mesh Health contacts-table page size: 0 (all) or 10/25/50/100",
    )
    date_time_format: str | None = Field(
        default=None,
        description="UI date/time format: 'auto', '12h_mdy', or '24h_dmy'",
    )
    battery_chemistry: str | None = Field(
        default=None,
        description="Global default battery chemistry: 'lipo', 'lifepo4', 'lipo_hv', or 'nmc'",
    )
    packet_group_by_content: bool | None = Field(
        default=None,
        description="Last-selected 'Group repeats by content' packet-filter toggle",
    )
    map_home_mode: str | None = Field(
        default=None,
        description="Map startup camera mode: 'auto', 'home', or 'last'",
    )
    map_home_lat: float | None = Field(
        default=None,
        ge=-90,
        le=90,
        description="Home latitude for map_home_mode='home'",
    )
    map_home_lon: float | None = Field(
        default=None,
        ge=-180,
        le=180,
        description="Home longitude for map_home_mode='home'",
    )
    map_home_zoom: float | None = Field(
        default=None,
        ge=0,
        le=22,
        description="Home zoom level for map_home_mode='home'",
    )
    manual_location_first: bool | None = Field(
        default=None,
        description="Use a contact's hand-set location instead of the advertised one",
    )
    channels_kept: bool | None = Field(
        default=None,
        description="Leave the channels on the radio when connecting, from the next connect on",
    )
    channels_put_back: bool | None = Field(
        default=None,
        description="Put channels back on the radio before a planned disconnect",
    )
    channels_put_back_what: Literal["original", "loadout", "both"] | None = Field(
        default=None, description="What goes on the radio at a planned disconnect"
    )
    channels_put_back_set: str | None = Field(
        default=None, max_length=64, description="Id of the default loadout ('' = none)"
    )
    keyless_tracker_reports: bool | None = Field(
        default=None,
        description="Store MeshCoreNG Location packets (sent without a key) as tracker positions",
    )
    los_elevation_source: (
        Literal["global", "ahn_dtm", "ahn_dsm", "ahn_dtm_3dbag", "custom"] | None
    ) = Field(
        default=None,
        description="Line of sight elevation source (see AppSettings.los_elevation_source)",
    )
    los_custom_tiles_url: str | None = Field(
        default=None,
        description=(
            "Own elevation tile URL (http or https, with {z}, {x} and {y}); empty clears it"
        ),
    )
    los_custom_tiles_encoding: Literal["terrarium", "mapbox"] | None = Field(
        default=None,
        description="Height encoding of the custom tiles: 'terrarium' or 'mapbox'",
    )
    los_custom_tiles_max_zoom: int | None = Field(
        default=None,
        ge=1,
        le=20,
        description="Highest zoom the custom tiles have",
    )
    blocked_keys: list[str] | None = Field(
        default=None,
        description="Public keys whose messages are hidden from the UI",
    )
    blocked_names: list[str] | None = Field(
        default=None,
        description="Display names whose messages are hidden from the UI",
    )
    hidden_hop_widths: list[int] | None = Field(
        default=None,
        description=(
            "Per-hop path byte widths (1/2/3) whose incoming messages are hidden in chat "
            "and excluded from unread counts, mentions and Web Push. Invalid widths are dropped."
        ),
    )
    hidden_radio_sfs: list[int] | None = Field(
        default=None,
        description=(
            "Spreading factors (5-12; 0 = no stored settings) whose incoming messages are "
            "hidden in chat and excluded from unread counts, mentions and Web Push."
        ),
    )
    hide_malformed: bool | None = Field(
        default=None,
        description=(
            "Hide incoming channel messages flagged as malformed in chat and exclude them "
            "from unread counts, mentions and Web Push."
        ),
    )
    advert_new_contacts_per_hour: int | None = Field(
        default=None,
        ge=0,
        le=100000,
        description=(
            "Most new contacts made from received adverts per hour; further new nodes are "
            "added when a later advert of theirs arrives. 0 = no limit."
        ),
    )
    contact_cleanup_enabled: bool | None = Field(
        default=None,
        description=(
            "Remove contacts that were not heard for 30 days and that nobody used "
            "(no favourite, no messages, no notes or other settings)."
        ),
    )
    name_filter_patterns: list[str] | None = Field(
        default=None,
        description=(
            "Regular expressions for sender names. Replaces the list and re-checks stored "
            "messages. An invalid pattern is refused with a 400."
        ),
    )
    malformed_clock_ahead_minutes: int | None = Field(
        default=None,
        ge=0,
        le=MAX_CLOCK_AHEAD_MINUTES,
        description=(
            "Flag incoming channel messages stamped more than this many minutes after they "
            "were received as malformed (0 = off). Re-checks stored messages."
        ),
    )
    malformed_strict_text: bool | None = Field(
        default=None,
        description=(
            "Also flag short messages of random characters as malformed. Re-checks stored messages."
        ),
    )
    hide_name_filtered: bool | None = Field(
        default=None,
        description=(
            "Hide incoming channel messages whose sender matches a name pattern in chat and "
            "exclude them from unread counts, mentions and Web Push."
        ),
    )
    ollama_enabled: bool | None = Field(
        default=None, description="Enable unread summaries and Translate (any provider)"
    )
    ollama_base_url: str | None = Field(
        default=None, description="Base URL of the Ollama server (e.g. http://localhost:11434)"
    )
    ollama_model: str | None = Field(
        default=None, description="Ollama model for unread summaries (e.g. phi3:mini)"
    )
    llm_provider: LlmProvider | None = Field(
        default=None,
        description=(
            "Model provider. A new one clears llm_base_url, llm_model and llm_api_key and "
            "switches ollama_enabled off unless the same request sets it."
        ),
    )
    llm_base_url: str | None = Field(
        default=None,
        description="Provider base URL. Another scheme, host or port clears the stored key.",
    )
    llm_model: str | None = Field(default=None, description="Provider model name")
    llm_api_key: str | None = Field(
        default=None,
        repr=False,
        description="Provider API key. Write-only; an empty string removes it.",
    )
    spam_guard_enabled: bool | None = Field(
        default=None,
        description="Master switch for Spam Guard (channel spam detection).",
    )
    hide_spam: bool | None = Field(
        default=None,
        description=(
            "Hide incoming channel messages flagged as spam in chat and exclude them "
            "from unread counts, mentions and Web Push."
        ),
    )
    hide_duplicates: bool | None = Field(
        default=None,
        description="Hide incoming messages Spam Guard suppressed as a duplicate in chat.",
    )
    hide_bots: bool | None = Field(
        default=None,
        description=(
            "Hide incoming messages from senders on an enabled bot list in chat and "
            "exclude them from unread counts, mentions and Web Push."
        ),
    )
    discovery_blocked_types: list[int] | None = Field(
        default=None,
        description=(
            "Contact type codes (1=Client, 2=Repeater, 3=Room, 4=Sensor) whose "
            "advertisements should not create new contacts"
        ),
    )
    discovery_require_location_types: list[int] | None = Field(
        default=None,
        description=(
            "Contact type codes (1=Client, 2=Repeater, 3=Room, 4=Sensor) whose new nodes "
            "are only added when their advert carries a location (0,0 counts as none)"
        ),
    )
    auto_resend_channel: bool | None = Field(
        default=None,
        description="Auto-resend channel messages once if no echo heard within 6 seconds",
    )
    send_gap_seconds: int | None = Field(
        default=None,
        ge=0,
        le=30,
        description=(
            "Longest wait between two outgoing sends in seconds; the next send goes "
            "1 second after the previous one's first echo or ACK when that is sooner. "
            "0 = no spacing."
        ),
    )
    telemetry_interval_hours: int | None = Field(
        default=None,
        description=(
            "Preferred tracked-repeater telemetry interval in hours. "
            f"Must be one of {list(TELEMETRY_INTERVAL_OPTIONS_HOURS)}. "
            "Effective interval is clamped up to the shortest legal value "
            "based on the current tracked-repeater count."
        ),
    )
    telemetry_routed_hourly: bool | None = Field(
        default=None,
        description=(
            "When enabled, tracked repeaters with a direct or routed (non-flood) "
            "path are polled every hour instead of on the normal scheduled interval."
        ),
    )
    telemetry_schedule_minute: int | None = Field(
        default=None,
        ge=-1,
        le=59,
        description=(
            "Minute of the UTC hour at which scheduled telemetry collection runs. "
            "-1 = automatic (from the connected radio's public key), 0-59 = fixed."
        ),
    )
    auto_add_mentioned_channels: bool | None = Field(
        default=None,
        description="Auto-record #hashtag channels referenced in chat into the registry.",
    )
    show_mention_ticker: bool | None = Field(
        default=None,
        description=(
            "Show the scrolling mention ticker in the top bar when the user is "
            "@mentioned in a channel they are not currently viewing."
        ),
    )
    sound_events: SoundEvents | None = Field(
        default=None,
        description="Sound switch and choice per event, replaced as a whole.",
    )
    mention_sound_volume: int | None = Field(
        default=None, ge=0, le=100, description="Volume of all event sounds, 0..100."
    )
    interface_settings: InterfaceSettings | None = Field(
        default=None,
        description=(
            "Look settings shared by all browsers. Only the fields given change, "
            "also inside crt and winter; null clears one."
        ),
    )
    registry_sync_url: str | None = Field(
        default=None,
        description="URL of a remote {name: key} JSON channel list to sync into the registry",
    )
    chat_parse_pubkeys: bool | None = Field(
        default=None, description="Parse 64-hex pubkeys in chat"
    )
    chat_parse_coordinates: bool | None = Field(
        default=None, description="Parse GPS coordinates in chat"
    )
    chat_url_previews: bool | None = Field(default=None, description="Fetch link previews in chat")
    chat_linkify_urls: bool | None = Field(
        default=None, description="Render URLs as clickable links"
    )
    region_sync_url: str | None = Field(
        default=None,
        description=(
            "URL of a remote analyzer regions endpoint (bare JSON array of "
            "{code, name} objects) to sync region names into known_regions"
        ),
    )
    wordlist_sync_urls: list[str] | None = Field(
        default=None,
        description=(
            "URLs of remote JSON arrays of candidate channel names to merge into "
            f"the browser channel finder's wordlist (at most {MAX_WORDLIST_SYNC_URLS})"
        ),
    )
    wordlist_sync_url: str | None = Field(
        default=None,
        description=(
            "Deprecated single-URL form: replaces wordlist_sync_urls with this one "
            "URL (empty clears it). Ignored when wordlist_sync_urls is also given."
        ),
    )
    analyzer_sites: list[AnalyzerSite] | None = Field(
        default=None,
        description=(
            "External analyzer sites for client-side node/packet deep-link lookups. "
            "Each node_url_template must be an http(s) URL containing a {pubkey} placeholder."
        ),
    )
    team_beacon: TeamBeaconSettings | None = Field(
        default=None,
        description=(
            "Periodic MeshCore TEAM #TEL: beacon. Enabling it needs a known private "
            "channel (not Public, not a hashtag channel)."
        ),
    )
    handy_info: HandyInfoSettings | None = Field(
        default=None,
        description=(
            "User overlay for the Handy Info section: overrides of built-in entries "
            "plus user-created entries. Replaces the whole overlay when provided."
        ),
    )
    external_map_enabled: bool | None = Field(
        default=None,
        description="Show and sync the external analyzer node overlay on the map",
    )
    external_map_sync_url: str | None = Field(
        default=None,
        description="URL of an analyzer node directory, used when external_map_source is 'analyzer'",
    )
    analyzer_url: str | None = Field(
        default=None,
        description="MeshCore Analyzer asked for route checks and who-heard lookups",
    )
    external_map_sync_interval_hours: int | None = Field(
        default=None,
        description="Background sync cadence for the external-map overlay, in hours (0 = manual)",
    )
    external_map_source: Literal["meshcore_map", "analyzer"] | None = Field(
        default=None,
        description="External-map overlay node source: 'meshcore_map' or 'analyzer'",
    )
    backup_to_path_enabled: bool | None = Field(
        default=None,
        description="Allow writing database backups to a configured server-side directory",
    )
    backup_destination_path: str | None = Field(
        default=None,
        description="Absolute directory backups are written to when the toggle is on",
    )
    backup_schedule_enabled: bool | None = Field(
        default=None,
        description="Write automatic snapshots to the server-side backup directory",
    )
    backup_schedule_interval_hours: int | None = Field(
        default=None,
        ge=1,
        le=720,
        description="Hours between automatic snapshots (1-720)",
    )
    backup_schedule_keep: int | None = Field(
        default=None,
        ge=1,
        le=365,
        description="Number of automatic snapshots kept (1-365)",
    )
    brand_name: str | None = Field(
        default=None,
        description="Custom navbar wordmark (empty falls back to 'RTFM-EV')",
    )
    brand_hidden: bool | None = Field(
        default=None,
        description="Hide the navbar wordmark text (icon still shows)",
    )
    brand_icon: str | None = Field(
        default=None,
        description="Custom navbar icon as a data URL (empty falls back to the built-in SVG)",
    )
    openhop_api_url: str | None = Field(
        default=None,
        description="Base URL of the connected OpenHop node's REST API (empty clears it)",
    )
    openhop_api_token: str | None = Field(
        default=None,
        description="OpenHop REST API token, sent as X-API-Key (empty clears it)",
    )


class BlockKeyRequest(BaseModel):
    key: str = Field(description="Public key to toggle block status")


class BlockNameRequest(BaseModel):
    name: str = Field(description="Display name to toggle block status")


class FavoriteRequest(BaseModel):
    type: Literal["channel", "contact"] = Field(description="'channel' or 'contact'")
    id: str = Field(description="Channel key or contact public key")


class FavoriteToggleResponse(BaseModel):
    type: Literal["channel", "contact"]
    id: str
    favorite: bool


class MuteChannelRequest(BaseModel):
    key: str = Field(description="Channel key to toggle mute status")


class MuteChannelToggleResponse(BaseModel):
    key: str
    muted: bool


class TrackedTelemetryRequest(BaseModel):
    public_key: str = Field(description="Public key of the repeater to toggle tracking")


class TelemetrySchedule(BaseModel):
    """Surface of telemetry scheduling derivations for the UI.

    ``preferred_hours`` is the stored user choice. ``effective_hours`` is the
    value the scheduler actually uses (preferred, clamped up to the shortest
    legal interval given the current tracked-repeater count). ``options``
    lists the subset of the menu that is legal at the current count; the UI
    should hide anything not in this list. ``next_run_at`` is the Unix
    timestamp (seconds, UTC) of the next scheduled cycle, or ``None`` when
    no repeaters are tracked (nothing to schedule).
    """

    preferred_hours: int = Field(description="User's saved telemetry interval preference")
    effective_hours: int = Field(description="Scheduler's clamped interval")
    options: list[int] = Field(description="Legal interval choices at the current count")
    tracked_count: int = Field(description="Number of repeaters currently tracked")
    max_tracked: int = Field(description="Maximum number of repeaters that can be tracked")
    next_run_at: int | None = Field(
        default=None,
        description="Unix timestamp (UTC seconds) of the next scheduled flood cycle",
    )
    routed_hourly: bool = Field(
        default=False,
        description="Whether hourly routed/direct-path telemetry is enabled",
    )
    next_routed_run_at: int | None = Field(
        default=None,
        description=(
            "Unix timestamp (UTC seconds) of the next hourly routed/direct check, "
            "or None when routed_hourly is off or no repeaters are tracked"
        ),
    )
    schedule_minute: int = Field(
        default=0,
        description="Minute of the UTC hour the scheduler wakes at (0-59)",
    )
    schedule_minute_auto: bool = Field(
        default=True,
        description=(
            "True when schedule_minute is derived from the connected radio's key, "
            "False when the operator chose it"
        ),
    )


class TrackedTelemetryResponse(BaseModel):
    tracked_telemetry_repeaters: list[str] = Field(
        description="Current list of tracked repeater public keys"
    )
    names: dict[str, str] = Field(
        description="Map of public key to display name for tracked repeaters"
    )
    schedule: TelemetrySchedule = Field(description="Current scheduling state")
    clock_sync_repeaters: list[str] = Field(
        default_factory=list,
        description="Tracked repeaters whose clock may be set (a subset of the tracked list)",
    )


class ClockSyncRepeatersResponse(BaseModel):
    clock_sync_repeaters: list[str] = Field(
        description="Tracked repeaters whose clock may be set during a telemetry cycle"
    )


def _build_schedule(
    tracked_count: int,
    preferred_hours: int | None,
    routed_hourly: bool = False,
    schedule_minute_setting: int = TELEMETRY_SCHEDULE_MINUTE_AUTO,
) -> TelemetrySchedule:
    from app.radio_sync import current_telemetry_schedule_minute

    schedule_minute = current_telemetry_schedule_minute(schedule_minute_setting)
    pref = (
        preferred_hours
        if preferred_hours in TELEMETRY_INTERVAL_OPTIONS_HOURS
        else DEFAULT_TELEMETRY_INTERVAL_HOURS
    )
    effective = clamp_telemetry_interval(pref, tracked_count)
    has_tracked = tracked_count > 0
    return TelemetrySchedule(
        preferred_hours=pref,
        effective_hours=effective,
        options=legal_interval_options(tracked_count),
        tracked_count=tracked_count,
        max_tracked=MAX_TRACKED_TELEMETRY_REPEATERS,
        next_run_at=(
            next_run_timestamp_utc(effective, minute=schedule_minute) if has_tracked else None
        ),
        routed_hourly=routed_hourly,
        next_routed_run_at=(
            next_run_timestamp_utc(1, minute=schedule_minute)
            if has_tracked and routed_hourly
            else None
        ),
        schedule_minute=schedule_minute,
        schedule_minute_auto=not 0 <= schedule_minute_setting <= 59,
    )


def broadcast_shared_settings(settings: AppSettings) -> None:
    """Tell every open browser the settings they share, so they follow at once."""
    from app.websocket import broadcast_event

    broadcast_event(
        "shared_settings", settings.model_dump(mode="json", include=SHARED_BROWSER_SETTINGS)
    )


@router.get("", response_model=AppSettings)
async def get_settings() -> AppSettings:
    """Get current application settings."""
    return await AppSettingsRepository.get()


@router.patch("", response_model=AppSettings)
async def update_settings(update: AppSettingsUpdate) -> AppSettings:
    """Update application settings.

    Settings are persisted to the database and survive restarts.
    """
    kwargs = {}
    if update.max_radio_contacts is not None:
        logger.info("Updating max_radio_contacts to %d", update.max_radio_contacts)
        kwargs["max_radio_contacts"] = update.max_radio_contacts

    if update.auto_decrypt_dm_on_advert is not None:
        logger.info("Updating auto_decrypt_dm_on_advert to %s", update.auto_decrypt_dm_on_advert)
        kwargs["auto_decrypt_dm_on_advert"] = update.auto_decrypt_dm_on_advert

    if update.advert_retention_days is not None:
        kwargs["advert_retention_days"] = update.advert_retention_days
    if update.raw_packet_retention_days is not None:
        kwargs["raw_packet_retention_days"] = update.raw_packet_retention_days
    for name in RETENTION_DEFAULTS:
        value = getattr(update, name)
        if value is not None:
            kwargs[name] = value

    if update.advert_interval is not None:
        # Enforce minimum 1-hour interval; 0 means disabled
        interval = update.advert_interval
        if 0 < interval < 3600:
            interval = 3600
        logger.info("Updating advert_interval to %d", interval)
        kwargs["advert_interval"] = interval

    # Known regions for scope decoding. Normalize to user-facing form (no leading
    # '#'), trim blanks, and dedupe case-insensitively while preserving order.
    known_regions_changed = False
    if update.known_regions is not None:
        cleaned_regions: list[str] = []
        seen_regions: set[str] = set()
        for raw_name in update.known_regions:
            name = (raw_name or "").strip()
            if name.startswith("#"):
                name = name[1:].strip()
            if name and name.lower() not in seen_regions:
                seen_regions.add(name.lower())
                cleaned_regions.append(name)
        current = await AppSettingsRepository.get()
        known_regions_changed = cleaned_regions != current.known_regions
        kwargs["known_regions"] = cleaned_regions

    # Block lists
    if update.blocked_keys is not None:
        kwargs["blocked_keys"] = [k.lower() for k in update.blocked_keys]
    if update.blocked_names is not None:
        kwargs["blocked_names"] = update.blocked_names

    # Hide-by-hop-size filter: only 1/2/3-byte widths are meaningful.
    if update.hidden_hop_widths is not None:
        kwargs["hidden_hop_widths"] = sorted(
            {w for w in update.hidden_hop_widths if w in (1, 2, 3)}
        )

    # SF filter (migration _160): 5-12, plus 0 for messages without a stamp.
    if update.hidden_radio_sfs is not None:
        from app.radio_stamp import clean_hidden_sfs

        kwargs["hidden_radio_sfs"] = clean_hidden_sfs(update.hidden_radio_sfs)

    if update.hide_malformed is not None:
        kwargs["hide_malformed"] = update.hide_malformed

    if update.advert_new_contacts_per_hour is not None:
        kwargs["advert_new_contacts_per_hour"] = update.advert_new_contacts_per_hour

    if update.contact_cleanup_enabled is not None:
        logger.info("Updating contact_cleanup_enabled to %s", update.contact_cleanup_enabled)
        kwargs["contact_cleanup_enabled"] = update.contact_cleanup_enabled

    if update.name_filter_patterns is not None:
        try:
            kwargs["name_filter_patterns"] = clean_patterns(update.name_filter_patterns)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    if update.hide_name_filtered is not None:
        kwargs["hide_name_filtered"] = update.hide_name_filtered

    if update.malformed_clock_ahead_minutes is not None:
        kwargs["malformed_clock_ahead_minutes"] = update.malformed_clock_ahead_minutes
    if update.malformed_strict_text is not None:
        kwargs["malformed_strict_text"] = update.malformed_strict_text

    if update.ollama_enabled is not None:
        logger.info("Updating ollama_enabled to %s", update.ollama_enabled)
        kwargs["ollama_enabled"] = update.ollama_enabled

    if update.ollama_base_url is not None:
        # The server POSTs channel text to this URL, so it is validated on write.
        try:
            kwargs["ollama_base_url"] = normalize_ollama_base_url(update.ollama_base_url)
        except LlmConfigError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        logger.info("Updating ollama_base_url to %s", kwargs["ollama_base_url"])

    if update.ollama_model is not None:
        kwargs["ollama_model"] = update.ollama_model.strip()
        logger.info("Updating ollama_model to %r", kwargs["ollama_model"])

    llm_fields = (update.llm_provider, update.llm_base_url, update.llm_model, update.llm_api_key)
    if any(value is not None for value in llm_fields):
        try:
            llm_kwargs = llm_settings_update(
                await AppSettingsRepository.get(),
                provider=update.llm_provider,
                base_url=update.llm_base_url,
                model=update.llm_model,
                api_key=update.llm_api_key,
                enabled=update.ollama_enabled,
            )
        except LlmConfigError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        kwargs.update(llm_kwargs)
        # Neither the key nor the address: the log is served by /api/debug.
        logger.info("Updating the model provider settings (%s)", kwargs["llm_provider"])

    if update.spam_guard_enabled is not None:
        kwargs["spam_guard_enabled"] = update.spam_guard_enabled

    if update.hide_spam is not None:
        kwargs["hide_spam"] = update.hide_spam

    if update.hide_duplicates is not None:
        kwargs["hide_duplicates"] = update.hide_duplicates

    if update.hide_bots is not None:
        kwargs["hide_bots"] = update.hide_bots

    # Discovery blocked types
    if update.discovery_blocked_types is not None:
        # Only allow valid contact type codes (1-4)
        valid = [t for t in update.discovery_blocked_types if t in (1, 2, 3, 4)]
        kwargs["discovery_blocked_types"] = sorted(set(valid))

    # Skip new nodes without a location, per type
    if update.discovery_require_location_types is not None:
        valid = [t for t in update.discovery_require_location_types if t in (1, 2, 3, 4)]
        kwargs["discovery_require_location_types"] = sorted(set(valid))

    # Auto-resend channel
    if update.auto_resend_channel is not None:
        kwargs["auto_resend_channel"] = update.auto_resend_channel

    # Telemetry interval preference. Invalid values fall back to default
    # rather than 400-ing so a stale client can't brick settings saves.
    if update.telemetry_interval_hours is not None:
        raw_interval = update.telemetry_interval_hours
        if raw_interval not in TELEMETRY_INTERVAL_OPTIONS_HOURS:
            logger.warning(
                "telemetry_interval_hours=%r is not in the menu; defaulting to %d",
                raw_interval,
                DEFAULT_TELEMETRY_INTERVAL_HOURS,
            )
            raw_interval = DEFAULT_TELEMETRY_INTERVAL_HOURS
        logger.info("Updating telemetry_interval_hours to %d", raw_interval)
        kwargs["telemetry_interval_hours"] = raw_interval

    # Telemetry routed hourly
    if update.telemetry_routed_hourly is not None:
        logger.info("Updating telemetry_routed_hourly to %s", update.telemetry_routed_hourly)
        kwargs["telemetry_routed_hourly"] = update.telemetry_routed_hourly

    # Telemetry schedule minute (-1 = automatic)
    if update.telemetry_schedule_minute is not None:
        logger.info("Updating telemetry_schedule_minute to %d", update.telemetry_schedule_minute)
        kwargs["telemetry_schedule_minute"] = update.telemetry_schedule_minute

    # Spacing between outgoing sends (0 = off)
    if update.send_gap_seconds is not None:
        logger.info("Updating send_gap_seconds to %d", update.send_gap_seconds)
        kwargs["send_gap_seconds"] = update.send_gap_seconds

    # Mention ticker
    if update.show_mention_ticker is not None:
        kwargs["show_mention_ticker"] = update.show_mention_ticker

    # Mention/DM notification sound
    if update.sound_events is not None:
        kwargs["sound_events"] = update.sound_events
    if update.mention_sound_volume is not None:
        kwargs["mention_sound_volume"] = update.mention_sound_volume

    if update.interface_settings is not None:
        kwargs["interface_settings"] = update.interface_settings

    # Sidebar drag orders (server-persisted so they sync across devices). Unknown
    # keys are tolerated - the client reconciles against its canonical key lists.
    if update.sidebar_section_order is not None:
        kwargs["sidebar_section_order"] = [str(k) for k in update.sidebar_section_order]
    if update.sidebar_tool_order is not None:
        kwargs["sidebar_tool_order"] = [str(k) for k in update.sidebar_tool_order]
    if update.sidebar_favorites_order is not None:
        kwargs["sidebar_favorites_order"] = _validate_favorites_order(
            update.sidebar_favorites_order
        )
    if update.sidebar_hidden is not None:
        kwargs["sidebar_hidden"] = update.sidebar_hidden
    if update.sidebar_favorite_sort_orders is not None:
        kwargs["sidebar_favorite_sort_orders"] = update.sidebar_favorite_sort_orders

    # User-defined contact/channel groups (full-list replace, same convention as
    # the other sidebar arrays above). Normalize ids/names and lowercase contact
    # keys; drop entries with a blank id or name rather than 400-ing so a stale
    # client can't brick the settings save.
    if update.contact_groups is not None:
        cleaned_groups: list[ContactGroup] = []
        seen_group_ids: set[str] = set()
        for group in update.contact_groups:
            group_id = group.id.strip()
            name = group.name.strip()[:CONTACT_GROUP_NAME_MAX_LENGTH].strip()
            if not group_id or not name or group_id in seen_group_ids:
                continue
            seen_group_ids.add(group_id)
            cleaned_groups.append(
                ContactGroup(
                    id=group_id,
                    name=name,
                    contact_keys=sorted({k.lower() for k in group.contact_keys if k}),
                    channel_keys=sorted({k for k in group.channel_keys if k}),
                    sort_order=group.sort_order,
                )
            )
        kwargs["contact_groups"] = cleaned_groups

    # Packet-feed sort direction. Ignore unknown values so a stale client can't
    # corrupt the setting (matches the telemetry-interval convention).
    if update.packet_feed_sort is not None and update.packet_feed_sort in ("oldest", "newest"):
        kwargs["packet_feed_sort"] = update.packet_feed_sort
    if update.packet_history_sort is not None and update.packet_history_sort in (
        "oldest",
        "newest",
    ):
        kwargs["packet_history_sort"] = update.packet_history_sort
    # Mesh Health page size. Ignore unknown values so a stale client can't
    # corrupt the setting (0 = show all).
    if update.mesh_health_page_size is not None and update.mesh_health_page_size in (
        0,
        10,
        25,
        50,
        100,
    ):
        kwargs["mesh_health_page_size"] = update.mesh_health_page_size
    # UI date/time format. Ignore unknown values so a stale client can't corrupt it.
    if update.date_time_format is not None and update.date_time_format in (
        "auto",
        "12h_mdy",
        "24h_dmy",
    ):
        kwargs["date_time_format"] = update.date_time_format
    # Global default battery chemistry. Ignore an unknown value so a stale client
    # can't corrupt it; a contact's own battery_chemistry overrides this per-node.
    if update.battery_chemistry is not None and update.battery_chemistry in BATTERY_CHEMISTRIES:
        kwargs["battery_chemistry"] = update.battery_chemistry
    # Packet-filter 'Group repeats by content' toggle (shared by both packet views).
    if update.packet_group_by_content is not None:
        kwargs["packet_group_by_content"] = update.packet_group_by_content

    # Map "home view" startup preference. Ignore an unknown mode so a stale
    # client cannot corrupt the setting; lat/lon/zoom bounds are enforced by the
    # AppSettingsUpdate field validators above.
    if update.map_home_mode is not None and update.map_home_mode in ("auto", "home", "last"):
        kwargs["map_home_mode"] = update.map_home_mode
    if update.map_home_lat is not None:
        kwargs["map_home_lat"] = update.map_home_lat
    if update.map_home_lon is not None:
        kwargs["map_home_lon"] = update.map_home_lon
    if update.map_home_zoom is not None:
        kwargs["map_home_zoom"] = update.map_home_zoom

    # Line of sight elevation source. The custom URL must be http(s) with the
    # three tile placeholders, so the browser can build tile addresses from it.
    if update.manual_location_first is not None:
        kwargs["manual_location_first"] = update.manual_location_first
    if update.channels_kept is not None:
        kwargs["channels_kept"] = update.channels_kept
    if update.channels_put_back is not None:
        kwargs["channels_put_back"] = update.channels_put_back
    if update.channels_put_back_what is not None:
        kwargs["channels_put_back_what"] = update.channels_put_back_what
    if update.channels_put_back_set is not None:
        kwargs["channels_put_back_set"] = update.channels_put_back_set
    if update.keyless_tracker_reports is not None:
        kwargs["keyless_tracker_reports"] = update.keyless_tracker_reports

    if update.los_elevation_source is not None:
        kwargs["los_elevation_source"] = update.los_elevation_source
    if update.los_custom_tiles_url is not None:
        url = update.los_custom_tiles_url.strip()
        if url and not _valid_tile_template(url):
            raise HTTPException(
                status_code=400,
                detail="Tile URL must start with http:// or https:// and contain {z}, {x} and {y}",
            )
        kwargs["los_custom_tiles_url"] = url
    if update.los_custom_tiles_encoding is not None:
        kwargs["los_custom_tiles_encoding"] = update.los_custom_tiles_encoding
    if update.los_custom_tiles_max_zoom is not None:
        kwargs["los_custom_tiles_max_zoom"] = update.los_custom_tiles_max_zoom

    # Auto-add mentioned channels to the registry
    if update.auto_add_mentioned_channels is not None:
        kwargs["auto_add_mentioned_channels"] = update.auto_add_mentioned_channels

    # Chat entity-parsing toggles
    if update.chat_parse_pubkeys is not None:
        kwargs["chat_parse_pubkeys"] = update.chat_parse_pubkeys
    if update.chat_parse_coordinates is not None:
        kwargs["chat_parse_coordinates"] = update.chat_parse_coordinates
    if update.chat_url_previews is not None:
        kwargs["chat_url_previews"] = update.chat_url_previews
    if update.chat_linkify_urls is not None:
        kwargs["chat_linkify_urls"] = update.chat_linkify_urls

    # Channel registry sync URL
    if update.registry_sync_url is not None:
        kwargs["registry_sync_url"] = update.registry_sync_url

    # Region sync URL (analyzer regions endpoint)
    if update.region_sync_url is not None:
        kwargs["region_sync_url"] = update.region_sync_url

    # Wordlist sync URLs (channel finder candidate names). Trim, drop blanks and
    # exact duplicates, keep order, and cap the count. The legacy single-URL
    # field still works when no list is sent (the repository maps it).
    if update.wordlist_sync_urls is not None:
        cleaned_wordlist_urls: list[str] = []
        for raw_url in update.wordlist_sync_urls:
            url = (raw_url or "").strip()
            if url and url not in cleaned_wordlist_urls:
                cleaned_wordlist_urls.append(url)
        if len(cleaned_wordlist_urls) > MAX_WORDLIST_SYNC_URLS:
            raise HTTPException(
                status_code=400,
                detail=f"At most {MAX_WORDLIST_SYNC_URLS} wordlist sync URLs are allowed",
            )
        kwargs["wordlist_sync_urls"] = cleaned_wordlist_urls
    elif update.wordlist_sync_url is not None:
        kwargs["wordlist_sync_url"] = update.wordlist_sync_url

    # External-map overlay settings
    if update.external_map_enabled is not None:
        kwargs["external_map_enabled"] = update.external_map_enabled
    if update.external_map_sync_url is not None:
        kwargs["external_map_sync_url"] = update.external_map_sync_url.strip()
    if update.analyzer_url is not None:
        kwargs["analyzer_url"] = update.analyzer_url.strip()
    if update.external_map_sync_interval_hours is not None:
        kwargs["external_map_sync_interval_hours"] = max(
            0, min(168, update.external_map_sync_interval_hours)
        )
    if update.external_map_source is not None:
        kwargs["external_map_source"] = update.external_map_source

    # Server-side backup settings
    if update.backup_to_path_enabled is not None:
        kwargs["backup_to_path_enabled"] = update.backup_to_path_enabled
    if update.backup_destination_path is not None:
        kwargs["backup_destination_path"] = update.backup_destination_path.strip()
    if update.backup_schedule_enabled is not None:
        kwargs["backup_schedule_enabled"] = update.backup_schedule_enabled
    if update.backup_schedule_interval_hours is not None:
        kwargs["backup_schedule_interval_hours"] = update.backup_schedule_interval_hours
    if update.backup_schedule_keep is not None:
        kwargs["backup_schedule_keep"] = update.backup_schedule_keep
    # OpenHop REST management config (empty string clears the field; the gate
    # treats an empty url/token as "not configured", same as unset).
    if update.openhop_api_url is not None:
        kwargs["openhop_api_url"] = update.openhop_api_url.strip()
    # Write-only: only update the token when a non-empty value is provided; a
    # blank value means "keep the current token".
    if update.openhop_api_token is not None and update.openhop_api_token.strip():
        kwargs["openhop_api_token"] = update.openhop_api_token.strip()

    # Analyzer sites (client-side deep-link lookup). Validate each template is an
    # http(s) URL carrying the required placeholder before persisting; reject the
    # whole update on the first invalid entry rather than silently dropping it.
    if update.analyzer_sites is not None:
        cleaned_sites: list[AnalyzerSite] = []
        for site in update.analyzer_sites:
            name = site.name.strip()
            node_tpl = site.node_url_template.strip()
            if not name:
                raise HTTPException(status_code=400, detail="Analyzer site name cannot be empty")
            if not _is_valid_lookup_template(node_tpl, "{pubkey}"):
                raise HTTPException(
                    status_code=400,
                    detail="node_url_template must be an http(s) URL containing '{pubkey}'",
                )
            packet_tpl = site.packet_url_template.strip() if site.packet_url_template else None
            if packet_tpl and not _is_valid_lookup_template(packet_tpl, "{hash}"):
                raise HTTPException(
                    status_code=400,
                    detail="packet_url_template must be an http(s) URL containing '{hash}'",
                )
            channel_tpl = site.channel_url_template.strip() if site.channel_url_template else None
            if channel_tpl and not _is_valid_channel_template(channel_tpl):
                raise HTTPException(status_code=400, detail=CHANNEL_TEMPLATE_ERROR)
            api_tpl = site.node_api_url_template.strip() if site.node_api_url_template else None
            if api_tpl and not _is_valid_lookup_template(api_tpl, "{pubkey}"):
                raise HTTPException(status_code=400, detail=NODE_API_TEMPLATE_ERROR)
            cleaned_sites.append(
                AnalyzerSite(
                    name=name,
                    node_url_template=node_tpl,
                    packet_url_template=packet_tpl,
                    channel_url_template=channel_tpl,
                    node_api_url_template=api_tpl,
                    # Name resolution needs an endpoint to ask; never persist the
                    # opt-in without one.
                    resolution_enabled=bool(site.resolution_enabled) and api_tpl is not None,
                )
            )
        kwargs["analyzer_sites"] = cleaned_sites

    # Handy Info overlay (built-in overrides + user-created entries). Validated
    # and normalized; the whole overlay is replaced on each update.
    if update.handy_info is not None:
        kwargs["handy_info"] = _validate_handy_info(update.handy_info)

    if update.team_beacon is not None:
        kwargs["team_beacon"] = await _validate_team_beacon(update.team_beacon)

    # Branding
    if update.brand_name is not None:
        kwargs["brand_name"] = update.brand_name.strip()[:MAX_BRAND_NAME_LEN]
    if update.brand_hidden is not None:
        kwargs["brand_hidden"] = update.brand_hidden
    if update.brand_icon is not None:
        kwargs["brand_icon"] = _validate_brand_icon(update.brand_icon)

    # Flood scope
    flood_scope_changed = False
    if update.flood_scope is not None:
        kwargs["flood_scope"] = normalize_region_scope(update.flood_scope)
        flood_scope_changed = True

    if kwargs:
        result = await AppSettingsRepository.update(**kwargs)

        if "manual_location_first" in kwargs:
            # The link resolver caches node positions for a minute.
            link_edges.reset_context()

        # Apply flood scope to radio immediately if changed
        if flood_scope_changed:
            from app.services.flood_scope import set_radio_flood_scope
            from app.services.radio_runtime import radio_runtime as radio_manager
            from app.services.temp_radio import temp_radio

            # During a temporary radio session with its own region the radio keeps
            # that region; the saved scope goes back on when the session ends.
            if radio_manager.is_connected and temp_radio.session_region() is None:
                try:
                    scope = result.flood_scope
                    async with radio_manager.radio_operation("set_flood_scope") as mc:
                        await set_radio_flood_scope(
                            mc, scope, fw_ver=radio_manager.firmware_ver_code
                        )
                        logger.info("Applied flood_scope=%r to radio", scope or "(disabled)")
                except Exception as e:
                    logger.warning("Failed to apply flood_scope to radio: %s", e)

        # Retroactively tag stored messages when the region list changed. Runs in
        # the background since it walks every channel message with a retained raw
        # packet; clients refetch conversations to see updated badges.
        if known_regions_changed:
            from app.services.messages import backfill_message_regions

            logger.info("known_regions changed; scheduling region backfill")
            run_in_background(backfill_message_regions(result.known_regions))

        # The Spam Guard master switch takes effect at once: off clears its
        # forwarding rules, on starts analysing new channel messages.
        if "spam_guard_enabled" in kwargs:
            from app.services.spam_guard import spam_guard

            await spam_guard.ensure_loaded()
            await spam_guard.set_enabled(result.spam_guard_enabled)

        # Stored messages follow the new list before the answer goes out.
        if "name_filter_patterns" in kwargs:
            await rescan_messages()
        if "malformed_clock_ahead_minutes" in kwargs:
            await rescan_clock_ahead()
        if "malformed_strict_text" in kwargs:
            await rescan_short_text()

        if SHARED_BROWSER_SETTINGS & kwargs.keys():
            broadcast_shared_settings(result)

        return result

    return await AppSettingsRepository.get()


@router.post("/favorites/toggle", response_model=FavoriteToggleResponse)
async def toggle_favorite(request: FavoriteRequest) -> FavoriteToggleResponse:
    """Toggle a conversation's favorite status."""
    if request.type == "contact":
        contact = await ContactRepository.get_by_key(request.id)
        if not contact:
            raise HTTPException(status_code=404, detail="Contact not found")
        new_value = not contact.favorite
        await ContactRepository.set_favorite(request.id, new_value)
        logger.info("%s contact favorite: %s", "Added" if new_value else "Removed", request.id[:12])
        # When newly favorited, load to radio immediately for DM ACK support
        if new_value:
            from app.radio_sync import ensure_contact_on_radio

            run_in_background(ensure_contact_on_radio(request.id, force=True))
        from app.services.spam_guard import spam_guard

        await spam_guard.contact_marked()
    else:
        channel = await ChannelRepository.get_by_key(request.id)
        if not channel:
            raise HTTPException(status_code=404, detail="Channel not found")
        new_value = not channel.favorite
        await ChannelRepository.set_favorite(request.id, new_value)
        logger.info("%s channel favorite: %s", "Added" if new_value else "Removed", request.id[:12])

    return FavoriteToggleResponse(type=request.type, id=request.id, favorite=new_value)


@router.post("/muted-channels/toggle", response_model=MuteChannelToggleResponse)
async def toggle_muted_channel(request: MuteChannelRequest) -> MuteChannelToggleResponse:
    """Toggle a channel's muted status."""
    channel = await ChannelRepository.get_by_key(request.key)
    if not channel:
        raise HTTPException(status_code=404, detail="Channel not found")
    new_value = not channel.muted
    await ChannelRepository.set_muted(request.key, new_value)
    logger.info("%s channel mute: %s", "Muted" if new_value else "Unmuted", request.key[:12])

    refreshed = await ChannelRepository.get_by_key(request.key)
    if refreshed:
        from app.websocket import broadcast_event

        broadcast_event("channel", refreshed.model_dump())

    return MuteChannelToggleResponse(key=request.key, muted=new_value)


@router.post("/blocked-keys/toggle", response_model=AppSettings)
async def toggle_blocked_key(request: BlockKeyRequest) -> AppSettings:
    """Toggle a public key's blocked status."""
    logger.info("Toggling blocked key: %s", request.key[:12])
    return await AppSettingsRepository.toggle_blocked_key(request.key)


@router.post("/blocked-names/toggle", response_model=AppSettings)
async def toggle_blocked_name(request: BlockNameRequest) -> AppSettings:
    """Toggle a display name's blocked status."""
    logger.info("Toggling blocked name: %s", request.name)
    return await AppSettingsRepository.toggle_blocked_name(request.name)


@router.post("/tracked-telemetry/toggle", response_model=TrackedTelemetryResponse)
async def toggle_tracked_telemetry(request: TrackedTelemetryRequest) -> TrackedTelemetryResponse:
    """Toggle periodic telemetry collection for a repeater.

    Max 8 repeaters may be tracked. Returns 409 if the limit is reached and
    the requested repeater is not already tracked.
    """
    key = request.public_key.lower()
    settings = await AppSettingsRepository.get()
    current = settings.tracked_telemetry_repeaters

    async def _resolve_names(keys: list[str]) -> dict[str, str]:
        names: dict[str, str] = {}
        for k in keys:
            contact = await ContactRepository.get_by_key(k)
            names[k] = contact.name if contact and contact.name else k[:12]
        return names

    if key in current:
        # Remove
        new_list = [k for k in current if k != key]
        logger.info("Removing repeater %s from tracked telemetry", key[:12])
        # Clock sync rides on the telemetry cycle, so it ends with the tracking.
        clock_sync = [k for k in settings.clock_sync_repeaters if k != key]
        await AppSettingsRepository.update(
            tracked_telemetry_repeaters=new_list, clock_sync_repeaters=clock_sync
        )
        return TrackedTelemetryResponse(
            tracked_telemetry_repeaters=new_list,
            names=await _resolve_names(new_list),
            schedule=_build_schedule(
                len(new_list),
                settings.telemetry_interval_hours,
                settings.telemetry_routed_hourly,
                settings.telemetry_schedule_minute,
            ),
            clock_sync_repeaters=clock_sync,
        )

    # Validate it's a repeater
    contact = await ContactRepository.get_by_key(key)
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")
    if contact.type != CONTACT_TYPE_REPEATER:
        raise HTTPException(status_code=400, detail="Contact is not a repeater")

    if len(current) >= MAX_TRACKED_TELEMETRY_REPEATERS:
        names = await _resolve_names(current)
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Limit of {MAX_TRACKED_TELEMETRY_REPEATERS} tracked repeaters reached",
                "tracked_telemetry_repeaters": current,
                "names": names,
            },
        )

    new_list = current + [key]
    logger.info("Adding repeater %s to tracked telemetry", key[:12])
    await AppSettingsRepository.update(tracked_telemetry_repeaters=new_list)
    return TrackedTelemetryResponse(
        tracked_telemetry_repeaters=new_list,
        names=await _resolve_names(new_list),
        schedule=_build_schedule(
            len(new_list),
            settings.telemetry_interval_hours,
            settings.telemetry_routed_hourly,
            settings.telemetry_schedule_minute,
        ),
        clock_sync_repeaters=settings.clock_sync_repeaters,
    )


@router.post("/clock-sync-repeaters/toggle", response_model=ClockSyncRepeatersResponse)
async def toggle_clock_sync_repeater(
    request: TrackedTelemetryRequest,
) -> ClockSyncRepeatersResponse:
    """Toggle clock sync for a tracked repeater.

    When on, a telemetry cycle that reaches the repeater also sends ``time
    <now>`` if the repeater's adverts show its clock running behind (see
    ``app/services/clock_drift.py``). Only a repeater with telemetry tracking on
    can be opted in: 400 otherwise.
    """
    key = request.public_key.lower()
    settings = await AppSettingsRepository.get()
    current = settings.clock_sync_repeaters

    if key in current:
        new_list = [k for k in current if k != key]
        logger.info("Turning clock sync off for repeater %s", key[:12])
    else:
        if key not in settings.tracked_telemetry_repeaters:
            raise HTTPException(
                status_code=400,
                detail="Turn on telemetry tracking for this repeater first",
            )
        new_list = current + [key]
        logger.info("Turning clock sync on for repeater %s", key[:12])

    await AppSettingsRepository.update(clock_sync_repeaters=new_list)
    return ClockSyncRepeatersResponse(clock_sync_repeaters=new_list)


@router.get("/tracked-telemetry/schedule", response_model=TelemetrySchedule)
async def get_telemetry_schedule() -> TelemetrySchedule:
    """Return the current telemetry scheduling derivation.

    The UI uses this to render the interval dropdown (legal options),
    surface saved-vs-effective when they differ, and show the next-run-at
    timestamp so users know when the next cycle will fire.

    """
    app_settings = await AppSettingsRepository.get()
    return _build_schedule(
        len(app_settings.tracked_telemetry_repeaters),
        app_settings.telemetry_interval_hours,
        app_settings.telemetry_routed_hourly,
        app_settings.telemetry_schedule_minute,
    )


# ---------------------------------------------------------------------------
# Tracked contact telemetry (non-repeater LPP telemetry collection)
# ---------------------------------------------------------------------------


class TrackedTelemetryContactsResponse(BaseModel):
    tracked_telemetry_contacts: list[str] = Field(
        description="Current list of tracked contact public keys"
    )
    names: dict[str, str] = Field(
        description="Map of public key to display name for tracked contacts"
    )
    schedule: TelemetrySchedule = Field(description="Current scheduling state")


@router.post("/tracked-telemetry-contacts/toggle", response_model=TrackedTelemetryContactsResponse)
async def toggle_tracked_telemetry_contact(
    request: TrackedTelemetryRequest,
) -> TrackedTelemetryContactsResponse:
    """Toggle periodic LPP telemetry collection for any contact.

    Max 8 contacts may be tracked. The daily check ceiling is shared with
    tracked repeaters.
    """
    key = request.public_key.lower()
    settings = await AppSettingsRepository.get()
    current = settings.tracked_telemetry_contacts

    async def _resolve_names(keys: list[str]) -> dict[str, str]:
        names: dict[str, str] = {}
        for k in keys:
            contact = await ContactRepository.get_by_key(k)
            names[k] = contact.name if contact and contact.name else k[:12]
        return names

    if key in current:
        # Remove
        new_list = [k for k in current if k != key]
        logger.info("Removing contact %s from tracked telemetry", key[:12])
        await AppSettingsRepository.update(tracked_telemetry_contacts=new_list)
        return TrackedTelemetryContactsResponse(
            tracked_telemetry_contacts=new_list,
            names=await _resolve_names(new_list),
            schedule=_build_schedule(
                len(new_list),
                settings.telemetry_interval_hours,
                settings.telemetry_routed_hourly,
                settings.telemetry_schedule_minute,
            ),
        )

    # Any contact type may be tracked here, repeaters included: this list
    # collects LPP telemetry, independent of the repeater status list.
    contact = await ContactRepository.get_by_key(key)
    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    if len(current) >= MAX_TRACKED_TELEMETRY_CONTACTS:
        names = await _resolve_names(current)
        raise HTTPException(
            status_code=409,
            detail={
                "message": f"Limit of {MAX_TRACKED_TELEMETRY_CONTACTS} tracked contacts reached",
                "tracked_telemetry_contacts": current,
                "names": names,
            },
        )

    new_list = current + [key]
    logger.info("Adding contact %s to tracked telemetry", key[:12])
    await AppSettingsRepository.update(tracked_telemetry_contacts=new_list)
    return TrackedTelemetryContactsResponse(
        tracked_telemetry_contacts=new_list,
        names=await _resolve_names(new_list),
        schedule=_build_schedule(
            len(new_list),
            settings.telemetry_interval_hours,
            settings.telemetry_routed_hourly,
            settings.telemetry_schedule_minute,
        ),
    )


@router.get("/tracked-telemetry-contacts/schedule", response_model=TelemetrySchedule)
async def get_contact_telemetry_schedule() -> TelemetrySchedule:
    """Return the current telemetry scheduling derivation for contacts."""
    app_settings = await AppSettingsRepository.get()
    return _build_schedule(
        len(app_settings.tracked_telemetry_contacts),
        app_settings.telemetry_interval_hours,
        app_settings.telemetry_routed_hourly,
        app_settings.telemetry_schedule_minute,
    )


@router.post("/mention-sound")
async def upload_mention_sound(file: Annotated[UploadFile, File()]) -> dict:
    """Store a custom mention sound and switch the choice to 'custom'.

    Validates type (by MIME or extension) and enforces a 256 KB size cap.
    """
    data = await file.read()
    if len(data) > MAX_MENTION_SOUND_BYTES:
        raise HTTPException(status_code=413, detail="Sound file exceeds the 256 KB limit.")
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Empty file.")

    filename = (file.filename or "custom").strip()
    ext_ok = filename.lower().endswith(ALLOWED_MENTION_SOUND_EXTS)
    mime = (file.content_type or "").lower()
    mime_ok = mime in ALLOWED_MENTION_SOUND_MIMES
    if not (ext_ok or mime_ok):
        raise HTTPException(
            status_code=415,
            detail="Unsupported audio type. Use mp3, wav, ogg, m4a, or aac.",
        )

    stored_mime = mime if mime_ok else "audio/mpeg"
    meta = await MentionSoundRepository.set(data, stored_mime, filename)
    # The events the one sound covered before take the upload at once.
    events = (await AppSettingsRepository.get()).sound_events
    events.dm.choice = events.mention.choice = events.room.choice = "custom"
    broadcast_shared_settings(await AppSettingsRepository.update(sound_events=events))
    return meta


@router.get("/mention-sound")
async def get_mention_sound() -> Response:
    """Stream the custom mention sound, or 404 when none is set."""
    row = await MentionSoundRepository.get()
    if row is None:
        raise HTTPException(status_code=404, detail="No custom mention sound set.")
    return Response(
        content=row["data"],
        media_type=row["content_type"],
        headers={
            "Cache-Control": "private, max-age=31536000",
            "ETag": f'"{row["updated_at"]}"',
        },
    )


@router.delete("/mention-sound", status_code=204)
async def delete_mention_sound() -> Response:
    """Delete the custom sound; events that used it go back to their default sound."""
    await MentionSoundRepository.delete()
    events = (await AppSettingsRepository.get()).sound_events
    defaults = SoundEvents()
    changed = False
    for name in SoundEvents.model_fields:
        event = getattr(events, name)
        if event.choice == "custom":
            event.choice = getattr(defaults, name).choice
            changed = True
    if changed:
        broadcast_shared_settings(await AppSettingsRepository.update(sound_events=events))
    return Response(status_code=204)
