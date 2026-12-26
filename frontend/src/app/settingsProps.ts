/**
 * Props that only pass an app setting on, with the default for the time before
 * the settings are loaded. Shared fallbacks keep one reference, so a missing
 * setting does not defeat a memo boundary (see frontend/AGENTS.md).
 */
import type { AnalyzerSite, AppSettings, ContactGroup } from '../types';
import { llmReady } from '../utils/llmProvider';

const NO_STRINGS: string[] = [];
const NO_CONTACT_GROUPS: ContactGroup[] = [];
export const NO_ANALYZER_SITES: AnalyzerSite[] = [];

export const brandingProps = (appSettings: AppSettings | null) => ({
  brandName: appSettings?.brand_name || undefined,
  brandHidden: appSettings?.brand_hidden ?? false,
  brandIcon: appSettings?.brand_icon || undefined,
});

export const sidebarSettingsProps = (appSettings: AppSettings | null) => ({
  blockedKeys: appSettings?.blocked_keys ?? NO_STRINGS,
  blockedNames: appSettings?.blocked_names ?? NO_STRINGS,
  sidebarSectionOrder: appSettings?.sidebar_section_order ?? NO_STRINGS,
  sidebarToolOrder: appSettings?.sidebar_tool_order ?? NO_STRINGS,
  sidebarFavoritesOrder: appSettings?.sidebar_favorites_order ?? NO_STRINGS,
  sidebarFavoriteSortOrders: appSettings?.sidebar_favorite_sort_orders,
  sidebarHidden: appSettings?.sidebar_hidden,
  contactGroups: appSettings?.contact_groups ?? NO_CONTACT_GROUPS,
});

export const conversationSettingsProps = (appSettings: AppSettings | null) => ({
  translateEnabled: llmReady(appSettings),
  packetFeedSort: appSettings?.packet_feed_sort ?? 'oldest',
  packetHistorySort: appSettings?.packet_history_sort ?? 'oldest',
  packetGroupByContent: appSettings?.packet_group_by_content ?? false,
  meshHealthPageSize: appSettings?.mesh_health_page_size ?? 50,
  mapHomeMode: appSettings?.map_home_mode ?? 'auto',
  mapHomeLat: appSettings?.map_home_lat ?? null,
  mapHomeLon: appSettings?.map_home_lon ?? null,
  mapHomeZoom: appSettings?.map_home_zoom ?? null,
  keylessTrackers: appSettings?.keyless_tracker_reports ?? false,
  handyInfo: appSettings?.handy_info ?? null,
  autoAddMentionedChannels: appSettings?.auto_add_mentioned_channels ?? false,
  parsePubkeys: appSettings?.chat_parse_pubkeys ?? false,
  parseCoordinates: appSettings?.chat_parse_coordinates ?? false,
  linkifyUrls: appSettings?.chat_linkify_urls ?? true,
  showUrlPreviews: appSettings?.chat_url_previews ?? false,
  analyzerSites: appSettings?.analyzer_sites ?? NO_ANALYZER_SITES,
  trackedTelemetryRepeaters: appSettings?.tracked_telemetry_repeaters ?? [],
  blockedKeys: appSettings?.blocked_keys,
  blockedNames: appSettings?.blocked_names,
});
