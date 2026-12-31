interface RadioSettings {
  freq: number;
  bw: number;
  sf: number;
  cr: number;
}

/** Line of sight elevation source (app setting `los_elevation_source`). */
export type LosElevationSource = 'global' | 'ahn_dtm' | 'ahn_dsm' | 'ahn_dtm_3dbag' | 'custom';

export interface RadioConfig {
  public_key: string;
  name: string;
  lat: number;
  lon: number;
  tx_power: number;
  max_tx_power: number;
  radio: RadioSettings;
  path_hash_mode: number;
  path_hash_mode_supported: boolean;
  advert_location_source?: 'off' | 'current';
  multi_acks_enabled?: boolean;
  telemetry_mode_base?: number;
  telemetry_mode_loc?: number;
  telemetry_mode_env?: number;
}

export interface RadioConfigUpdate {
  /** End a running temporary radio session: these settings become the new normal. */
  end_temp_session?: boolean;
  name?: string;
  lat?: number;
  lon?: number;
  tx_power?: number;
  radio?: RadioSettings;
  path_hash_mode?: number;
  advert_location_source?: 'off' | 'current';
  multi_acks_enabled?: boolean;
  telemetry_mode_base?: number;
  telemetry_mode_loc?: number;
  telemetry_mode_env?: number;
}

/** LoRa settings something was heard or sent on (backend migration _160). */
export interface RadioStamp {
  freq: number;
  bw: number;
  sf: number;
  cr: number;
}

/** What keeps running while the companion is on temporary settings (all off by default). */
export interface TempRadioOptIns {
  adverts: boolean;
  team_beacon: boolean;
  telemetry: boolean;
  client_repeat: boolean;
  /** Sensor push renewals and host repeater neighbour polls. */
  polls: boolean;
  fanout_ids: string[];
}

export interface TempRadioSource {
  kind: 'manual' | 'contact' | 'scan';
  contact_key: string | null;
}

export interface TempRadioScanProgress {
  list_id: number;
  list_name: string;
  entry_index: number;
  round: number;
  entry_ends_at: number;
  on_normal: boolean;
}

/** The temporary radio settings session; `active: false` = none. */
export interface TempRadioState {
  active: boolean;
  companion_key: string | null;
  original: RadioStamp | null;
  temp: RadioStamp | null;
  /** Session region ('#name', '*' = unscoped); null = region left alone. */
  region: string | null;
  original_repeat: boolean | null;
  opt_ins: TempRadioOptIns;
  source: TempRadioSource;
  started_at: number | null;
  expires_at: number | null;
  restore_pending: boolean;
  scan: TempRadioScanProgress | null;
}

export interface TempRadioStartRequest {
  radio: RadioStamp;
  duration_secs: number;
  region?: string | null;
  opt_ins?: TempRadioOptIns;
}

export interface ContactRadioSighting {
  freq: number;
  bw: number;
  sf: number;
  cr: number;
  first_seen: number;
  last_seen: number;
}

export interface ContactRadioProfile {
  public_key: string;
  radio: RadioStamp;
  region: string | null;
  duration_secs: number;
  auto_switch: boolean;
  updated_at: number;
}

export interface ContactRadioProfileRequest {
  radio: RadioStamp;
  region: string | null;
  duration_secs: number;
  auto_switch: boolean;
}

export interface RadioScanEntry {
  radio: RadioStamp;
  region: string | null;
  dwell_secs: number;
}

export interface RadioScanListRequest {
  name: string;
  entries: RadioScanEntry[];
  rounds: number;
  normal_between_secs: number;
  hold_on_activity_secs: number;
  opt_ins: TempRadioOptIns;
}

export interface RadioScanList extends RadioScanListRequest {
  id: number;
  created_at: number;
  updated_at: number;
}

export interface RadioScanState {
  running: boolean;
  list_id: number | null;
  list_name: string | null;
  entry_index: number | null;
  entry_count: number | null;
  round: number | null;
  rounds: number | null;
  entry_ends_at: number | null;
  on_normal: boolean;
}

export interface RadioPresetEntry {
  name: string;
  freq: number;
  bw: number;
  sf: number;
  cr: number;
}

export interface RadioPresetsStore {
  entries: RadioPresetEntry[];
  info_message: string;
  /** Unix seconds of the last successful sync, or null if never synced. */
  synced_at: number | null;
  source_url: string;
}

export interface MeshcomodConfig {
  cad_supported: boolean;
  cad_enabled: boolean | null;
  gps_supported: boolean;
  gps_enabled: boolean | null;
  gps_interval: number | null;
  /** Full capture (meshcomod 0xE0): the radio can pass on frames it drops. */
  full_capture_supported?: boolean;
  /** Bits: 1 over-long frames, 2 damaged frames, 4 count lost frames. */
  full_capture_flags?: number;
  /** Frames the radio lost to a full receive queue since connect. */
  rx_ring_drops?: number;
}

export interface MeshcomodConfigUpdate {
  cad_enabled?: boolean;
  gps_enabled?: boolean;
  gps_interval?: number;
  full_capture_flags?: number;
}

/** meshcomod companion receive filter (`filter` CLI on the radio). */
export type CompanionFilterCounterKey = 'malformed' | 'age' | 'path' | 'sender' | 'text';
export type CompanionFilterRuleKind = 'sender' | 'text';

export interface CompanionFilterRule {
  pattern: string;
  /** 0 hides every match; otherwise one match per `secs` is shown. */
  secs: number;
  /** Share of matches (1-100) the rule decides. */
  prob: number;
}

export interface CompanionFilterConfig {
  enabled: boolean;
  malformed: boolean;
  /** 0 = off */
  age_mins: number;
  paths: string[];
  sender_rules: CompanionFilterRule[];
  text_rules: CompanionFilterRule[];
}

export interface CompanionFilterRuleStats extends CompanionFilterRule {
  hidden: number | null;
  passes: number | null;
}

export interface CompanionFilterState {
  config: CompanionFilterConfig;
  counters: Record<CompanionFilterCounterKey, number>;
  malformed_reasons: Record<string, number>;
  age_clock_set: boolean | null;
  path_hits: { prefix: string; hidden: number | null }[];
  sender_rules: CompanionFilterRuleStats[];
  text_rules: CompanionFilterRuleStats[];
  /** A list that did not fit in the radio's reply; entries may be missing. */
  truncated: Record<'path' | CompanionFilterRuleKind, boolean>;
  backup: { saved_at: number; truncated: boolean; config: CompanionFilterConfig } | null;
}

export interface CompanionFilterSettingsUpdate {
  enabled?: boolean;
  malformed?: boolean;
  age_mins?: number;
}

export type CompanionFilterHistoryBin = Record<CompanionFilterCounterKey | 'timestamp', number>;

export interface CompanionFilterHistory {
  bins: CompanionFilterHistoryBin[];
  totals: Record<CompanionFilterCounterKey, number>;
}

/**
 * GPS state via the generic custom-vars protocol. Unlike MeshcomodConfig this
 * is not specific to the meshcomod DMC/DMC-EV fork: any radio (stock firmware
 * included) that reports the `gps` custom var can use it.
 */
export interface GpsConfig {
  gps_supported: boolean;
  gps_enabled: boolean | null;
  gps_interval: number | null;
}

/** GET /radio/default-flood-scope: the radio's own configured default region (firmware setting). */
export interface RadioDefaultFloodScope {
  supported: boolean;
  scope_name: string | null;
  scope_key: string | null;
}

export interface GpsConfigUpdate {
  gps_enabled?: boolean;
  gps_interval?: number;
}

export type RadioDiscoveryTarget = 'repeaters' | 'sensors' | 'all';

export interface RadioDiscoveryResult {
  public_key: string;
  name: string | null;
  node_type: 'repeater' | 'sensor';
  heard_count: number;
  local_snr: number | null;
  local_rssi: number | null;
  remote_snr: number | null;
}

export interface RadioDiscoveryResponse {
  target: RadioDiscoveryTarget;
  duration_seconds: number;
  results: RadioDiscoveryResult[];
}

export interface RadioRegionDiscoveryRepeater {
  public_key: string;
  name: string | null;
  answered: boolean;
  regions: string[];
}

export interface RadioRegionDiscoveryResponse {
  repeaters_queried: number;
  repeaters_answered: number;
  /** Deduplicated union of flood-allowed region names across all repeaters. */
  regions: string[];
  results: RadioRegionDiscoveryRepeater[];
}

export type RadioAdvertMode = 'flood' | 'zero_hop';

export interface FanoutStatusEntry {
  name: string;
  type: string;
  status: string;
  last_error?: string | null;
}

export interface AppInfo {
  version: string;
  commit_hash: string | null;
}

export interface DiagnosticsLine {
  label: string;
  value: string;
}

/** The short bug report block from GET /api/debug/summary. */
export interface DiagnosticsSummary {
  anonymized: boolean;
  lines: DiagnosticsLine[];
}

export interface UpdateStatus {
  check_enabled: boolean;
  update_available: boolean;
  current_commit: string | null;
  latest_commit: string | null;
  commits_behind: number;
  compare_url: string | null;
  checked_at: number;
}

export interface RadioStatsSnapshot {
  timestamp: number | null;
  battery_mv: number | null;
  uptime_secs: number | null;
  queue_len: number | null;
  errors: number | null;
  noise_floor: number | null;
  last_rssi: number | null;
  last_snr: number | null;
  tx_air_secs: number | null;
  rx_air_secs: number | null;
  packets_recv: number | null;
  packets_sent: number | null;
  flood_tx: number | null;
  direct_tx: number | null;
  flood_rx: number | null;
  direct_rx: number | null;
}

export interface HealthStatus {
  status: string;
  radio_connected: boolean;
  radio_initializing: boolean;
  radio_state?: 'connected' | 'initializing' | 'connecting' | 'disconnected' | 'paused';
  connection_info: string | null;
  app_info?: AppInfo | null;
  radio_device_info?: {
    model: string | null;
    firmware_build: string | null;
    firmware_version: string | null;
    max_contacts: number | null;
    max_channels: number | null;
    is_meshcomod: boolean;
    is_openhop: boolean;
    /** Companion firmware 1.18+ command line (CMD_RUN_CLI_COMMAND); meshcomod from v1.18, never OpenHop. */
    cli_supported?: boolean;
    /** meshcomod companion receive filter (`filter` CLI) answered at connect. */
    companion_filter_supported?: boolean;
  } | null;
  radio_stats?: RadioStatsSnapshot | null;
  database_size_mb: number;
  oldest_undecrypted_timestamp: number | null;
  fanout_statuses: Record<string, FanoutStatusEntry>;
  basic_auth_enabled?: boolean;
  wardrive_enabled?: boolean;
  wardrive_unprotected?: boolean;
  /** Running as a Home Assistant add-on (MESHCORE_HA_ADDON). */
  ha_addon?: boolean;
  /** The active radio (plan 18); status "pending" means the connect-time question is open. */
  radio_identity?: RadioIdentityHealth | null;
}

export type RadioIdentityStatus = 'pending' | 'confirmed';
export type RadioIdentityPendingReason = 'new_key' | 'legacy_history';

export interface RadioIdentityHealth {
  id: number;
  public_key: string;
  name: string | null;
  status: RadioIdentityStatus;
  pending_reason: RadioIdentityPendingReason | null;
  /** Keys whose owned nodes count as this radio's (itself plus predecessors carrying "owned"). */
  owned_keys: string[];
}

/** A radio that has fed this install (plan 18 `radio_identities`). */
export interface RadioIdentity {
  id: number;
  public_key: string;
  name: string | null;
  notes: string | null;
  first_connected: number;
  last_connected: number;
  status: RadioIdentityStatus;
  pending_reason: RadioIdentityPendingReason | null;
  /** Id of the radio that replaced this one. */
  replaced_by: number | null;
  carry_stats: boolean;
  carry_owned: boolean;
  is_active: boolean;
}

export interface RadioIdentityList {
  radios: RadioIdentity[];
  has_unassigned_history: boolean;
}

/** Whose samples a My Node chart reads: default (omit) = the active radio and its lineage. */
export type RadioStatFilter = { radioId: number } | { unassigned: true } | null;

export interface FanoutConfig {
  id: string;
  type: string;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  scope: Record<string, unknown>;
  sort_order: number;
  created_at: number;
}

/** An observer whose signed poll readings or polling-key binding were accepted. */
export interface ObserverPollObserver {
  origin_id: string;
  name: string;
  poll_key: string | null;
  binding_timestamp: string | null;
  binding_received_at: number | null;
  readings_accepted: number;
  last_reading_at: number | null;
  target_count: number;
}

export interface MaintenanceResult {
  packets_deleted: number;
  vacuumed: boolean;
}

export interface RetentionClassStats {
  key: string;
  rows: number;
  oldest_ts: number | null;
}

export interface RetentionStats {
  classes: RetentionClassStats[];
  interval_hours: number;
  last_run_at: number | null;
  next_run_at: number | null;
  last_result: Record<string, number>;
  messages_would_delete: number | null;
}

export interface RetentionPruneResult {
  deleted: Record<string, number>;
  ran_at: number;
}

export interface Contact {
  public_key: string;
  name: string | null;
  type: number;
  flags: number;
  direct_path: string | null;
  direct_path_len: number;
  direct_path_hash_mode: number;
  direct_path_updated_at?: number | null;
  route_override_path?: string | null;
  route_override_len?: number | null;
  route_override_hash_mode?: number | null;
  /** Write the routing override back when the radio replaced it. */
  route_keep?: boolean;
  route_override_set_at?: number | null;
  /** When the radio last had another route than the override, and when it was written back. */
  route_replaced_at?: number | null;
  route_written_back_at?: number | null;
  /** Where the learned route came from; null = not known. */
  direct_path_source?: 'reply' | 'discovery' | null;
  effective_route?: ContactRoute | null;
  effective_route_source?: 'override' | 'direct' | 'flood';
  direct_route?: ContactRoute | null;
  route_override?: ContactRoute | null;
  last_advert: number | null;
  lat: number | null;
  lon: number | null;
  last_seen: number | null;
  on_radio: boolean;
  favorite: boolean;
  radio_policy: RadioPolicy;
  /** App-set telemetry sharing bits (1 base, 2 location, 4 environment); null = never set in the app. */
  telemetry_perms?: number | null;
  /** App-set Remote CLI permission (flags bit 0x10, firmware 1.18); null = never set in the app. */
  remote_cli?: boolean | null;
  last_contacted: number | null;
  last_read_at: number | null;
  first_seen: number | null;
  /** The node's own clock in the newest advert taken from it; null = the next one is taken. */
  advert_timestamp?: number | null;
  /** Adverts left out because their clock was older: when the last one came, its clock, how many. */
  advert_stale_at?: number | null;
  advert_stale_timestamp?: number | null;
  advert_stale_count?: number;
  /**
   * Per-contact flood-scope override for direct messages: null/absent inherits
   * the global region, '*' forces unscoped, a region name scopes flood-routed DMs.
   */
  flood_scope_override?: string | null;
  /** Local name set in this app; never sent over the air. null = use the advertised name. */
  nickname?: string | null;
  notes?: string | null;
  owner_info?: string | null;
  owner_key?: string | null;
  manual_lat?: number | null;
  manual_lon?: number | null;
  /** Browser only: the advertised position, set while `withManualLocation` has put
   *  the hand-set one in `lat`/`lon`. Never sent by the server. */
  advert_lat?: number | null;
  advert_lon?: number | null;
  /** Per-node battery chemistry override; null = use the global default (Settings). */
  battery_chemistry?: BatteryChemistry | null;
  /** Per-node power source override; null = auto (detected from the name, utils/powerSource.ts). */
  power_source?: PowerSourceOverride | null;
  /** Hand-set vessel type; picks the icon of this contact's MeshCore TEAM beacons on the map. */
  vessel_type?: VesselType | null;
}

/** Stored per-contact vessel type (contacts.vessel_type). Never detected: beacons carry none. */
export type VesselType =
  'sailing' | 'motor' | 'fishing' | 'cargo' | 'passenger' | 'tug' | 'sar' | 'other';

export type RadioPolicy = 'auto' | 'pinned' | 'excluded';

/** Battery chemistry used to convert millivolts to a percentage (see utils/batteryDisplay.ts). */
export type BatteryChemistry = 'lipo' | 'lifepo4' | 'lipo_hv' | 'nmc';

/** Stored per-contact power source override (contacts.power_source, see utils/powerSource.ts). */
export type PowerSourceOverride = 'mains' | 'battery' | 'solar' | 'solar_battery' | 'unknown';

export interface ContactTelemetryPermissions {
  base: boolean;
  location: boolean;
  environment: boolean;
}

/** POST /contacts/{key}/resolve-name (plan 16 case (a)). */
export interface ResolveNameResponse {
  status: 'resolved' | 'already_named' | 'not_found' | 'no_sources';
  name?: string | null;
  /** 'external_map' or the analyzer site that answered. */
  source?: string | null;
  cached?: boolean;
}

/** POST /contacts/resolve-names. */
export interface ResolveNamesBulkResponse {
  checked: number;
  resolved: number;
  not_found: number;
  no_sources: boolean;
}

export interface ContactAnnotationsUpdate {
  nickname?: string | null;
  notes?: string | null;
  owner_info?: string | null;
  owner_key?: string | null;
  manual_lat?: number | null;
  manual_lon?: number | null;
  battery_chemistry?: BatteryChemistry | null;
  power_source?: PowerSourceOverride | null;
  vessel_type?: VesselType | null;
}

/** A direct message waiting in the DM outbox ("Send later"). */
export interface DmOutboxItem {
  id: number;
  contact_key: string;
  contact_name: string | null;
  text: string;
  smaz: boolean;
  mode: 'when_heard' | 'at_time';
  /** Unix seconds to send at (`at_time`). */
  send_at: number | null;
  state: 'waiting' | 'sending' | 'failed';
  attempt_count: number;
  max_attempts: number;
  /** Earliest Unix time of the next try after a failed one. */
  next_attempt_at: number | null;
  /** "Send now" was asked. */
  forced: boolean;
  last_attempt_at: number | null;
  last_error: string | null;
  message_id: number | null;
  created_at: number;
}

export type RadioResidencyReason =
  'pinned' | 'loadout' | 'favorite' | 'outbox' | 'recent-dm' | 'recent-advert';

export interface ContactRadioResidency {
  public_key: string;
  reason: RadioResidencyReason;
}

export interface RadioContactOccupancy {
  configured: number;
  hardware_limit: number | null;
  effective_capacity: number;
  refill_target: number;
  full_sync_trigger: number;
  selected_count: number;
}

export interface ContactRoute {
  path: string;
  path_len: number;
  path_hash_mode: number;
}

export interface ContactAdvertPath {
  path: string;
  path_len: number;
  next_hop: string | null;
  first_seen: number;
  last_seen: number;
  heard_count: number;
}

/** One route our direct messages used, with its meshcore-open path score (plan 28 item 1.15). */
export interface ContactPathScore {
  path: string;
  /** -1 = flood, 0 = direct neighbour, > 0 hops. */
  path_len: number;
  next_hop: string | null;
  attempt_count: number;
  success_count: number;
  failure_count: number;
  route_weight: number;
  last_trip_ms: number | null;
  best_trip_ms: number | null;
  first_used: number;
  last_used: number;
  last_success: number | null;
  score: number;
  reliability: number;
  latency: number;
  freshness: number;
  weight: number;
}

export interface ContactAdvertPathSummary {
  public_key: string;
  paths: ContactAdvertPath[];
}

/** What the analyzer's observed link graph says about one suggested route. */
export interface ContactRouteValidation {
  status: 'confirmed' | 'partial' | 'unconfirmed' | 'not_checked';
  chain: 'observed' | 'speculative' | 'unknown' | 'not_checked';
  last_hop: 'two_way' | 'contact_hears_hop' | 'hop_hears_contact' | 'not_seen' | 'not_checked';
  hop_names: string[];
  ambiguous_hops: number;
}

/** A DM route built from a path the contact was heard on (suggest only). */
export interface ContactRouteSuggestion {
  /** Route in send order; empty for direct. */
  path: string;
  path_len: number;
  path_hash_mode: number;
  /** The same route as routing-override text ("0" for direct). */
  route: string;
  sources: ('advert' | 'dm')[];
  heard_count: number;
  last_seen: number;
  attempt_count: number;
  success_count: number;
  failure_count: number;
  score: number;
  freshness: number;
  heard: number;
  hops: number;
  delivery: number;
  is_current: boolean;
  validation: ContactRouteValidation | null;
}

export interface ContactRouteSuggestions {
  public_key: string;
  suggestions: ContactRouteSuggestion[];
  /** Analyzer host a validation request goes to. */
  analyzer_url: string;
  validated: boolean;
  validation_error: string | null;
}

export interface ContactNameHistory {
  name: string;
  first_seen: number;
  last_seen: number;
}

/** A position a contact advertised (plan 14; rounded to 4 decimals, newest first). */
export interface ContactLocationHistoryEntry {
  lat: number;
  lon: number;
  first_seen: number;
  last_seen: number;
}

/** Repeater or room dashboard pane stored in `device_config_history` (plan 14). */
export type DeviceConfigKind =
  'node_info' | 'radio_settings' | 'advert_intervals' | 'owner_info' | 'regions' | 'acl';

/** One stored repeater or room pane snapshot (JSON of the pane response). */
export interface DeviceConfigHistoryEntry {
  kind: DeviceConfigKind;
  timestamp: number;
  data: Record<string, unknown>;
}

export interface ContactActiveRoom {
  channel_key: string;
  channel_name: string;
  message_count: number;
}

export interface NearestRepeater {
  public_key: string;
  name: string | null;
  path_len: number;
  last_seen: number;
  heard_count: number;
}

export interface ContactAnalyticsHourlyBucket {
  bucket_start: number;
  last_24h_count: number;
  last_week_average: number;
  all_time_average: number;
}

export interface ContactAnalyticsWeeklyBucket {
  bucket_start: number;
  message_count: number;
}

/** A node's clock offset, read from the timestamp in its newest advert. */
export interface ContactClockReading {
  /** Advert timestamp minus our receive time; positive = the node runs ahead. */
  offset_seconds: number;
  /** When that advert was first heard (Unix seconds). */
  measured_at: number;
  state: 'in_sync' | 'ahead' | 'behind';
}

export interface ContactAnalytics {
  lookup_type: 'contact' | 'name';
  name: string;
  contact: Contact | null;
  name_first_seen_at: number | null;
  name_history: ContactNameHistory[];
  dm_message_count: number;
  channel_message_count: number;
  includes_direct_messages: boolean;
  most_active_rooms: ContactActiveRoom[];
  advert_paths: ContactAdvertPath[];
  advert_frequency: number | null;
  /** Null until an advert from the node is heard on a build that keeps its timestamp. */
  clock?: ContactClockReading | null;
  nearest_repeaters: NearestRepeater[];
  /** Routes our DMs used, ranked by score (display only; routing is unchanged). */
  path_scores: ContactPathScore[];
  hourly_activity: ContactAnalyticsHourlyBucket[];
  weekly_activity: ContactAnalyticsWeeklyBucket[];
}

export interface Channel {
  key: string;
  name: string;
  is_hashtag: boolean;
  on_radio: boolean;
  flood_scope_override?: string | null;
  path_hash_mode_override?: number | null;
  last_read_at: number | null;
  favorite: boolean;
  muted: boolean;
}

export interface ChannelMessageCounts {
  last_1h: number;
  last_24h: number;
  last_48h: number;
  last_7d: number;
  all_time: number;
}

export interface ChannelTopSender {
  sender_name: string;
  sender_key: string | null;
  message_count: number;
}

export interface BulkCreateHashtagChannelsResult {
  created_channels: Channel[];
  existing_count: number;
  invalid_names: string[];
  decrypt_started: boolean;
  decrypt_total_packets: number;
  message: string;
}

/** Community channel catalog (GET /api/catalog/channels*). */
export interface CatalogCountry {
  code: string;
  count: number;
}

export interface CatalogCountriesResponse {
  countries: CatalogCountry[];
  generated_at: string | null;
  license: string | null;
  source_url: string;
}

export interface CatalogChannel {
  name: string;
  description: string;
  /** 32 uppercase hex chars: derived from the name for hashtag channels. */
  key: string;
  hashtag: boolean;
}

export interface CatalogListResponse {
  channels: CatalogChannel[];
  skipped: number;
  source_url: string;
}

export interface CatalogChannelsResponse {
  country: string;
  channels: CatalogChannel[];
  skipped: number;
  generated_at: string | null;
  license: string | null;
  source_url: string;
}

/** Community region catalog (GET /api/catalog/regions*). */
export interface CatalogRegion {
  /** The region name for known_regions, e.g. nl-nh-ams. */
  code: string;
  /** Display label only, e.g. Noord-Holland or ams. */
  name: string;
  regions: CatalogRegion[];
}

export interface CatalogRegionCountry {
  code: string;
  name: string;
  /** Region codes in the tree, the country's own code included. */
  count: number;
}

export interface CatalogRegionCountriesResponse {
  countries: CatalogRegionCountry[];
  generated_at: string | null;
  source_url: string;
}

export interface CatalogRegionsResponse {
  country: string;
  tree: CatalogRegion;
  count: number;
  skipped: number;
  generated_at: string | null;
  source_url: string;
}

export interface ChannelImportResult {
  imported_channels: Channel[];
  duplicate_count: number;
  invalid_lines: string[];
  decrypt_started: boolean;
  decrypt_total_packets: number;
  message: string;
}

export interface CommunityChannel {
  key: string;
  name: string;
  kind: 'public' | 'hashtag';
}

/** A joined meshcore-open community. Never carries the secret (see CommunityExport). */
export interface ChannelSetEntry {
  key: string;
  name: string;
}

export interface ChannelSetContact {
  public_key: string;
  name: string | null;
}

/**
 * A named set of channels and contacts loaded onto the radio in one action
 * (plan 08). Shown as a "loadout" in the UI.
 */
export interface ChannelSet {
  id: string;
  name: string;
  channels: ChannelSetEntry[];
  contacts: ChannelSetContact[];
  created_at: number;
  updated_at: number;
}

export interface ChannelSetApplyItem {
  key: string;
  name: string;
  status: 'loaded' | 'already_loaded' | 'failed';
  slot: number | null;
  error: 'no_free_slot' | 'radio_error' | null;
}

export interface ChannelSetContactApplyItem {
  public_key: string;
  name: string | null;
  status: 'loaded' | 'already_loaded' | 'failed';
  error: 'table_full' | 'unknown_contact' | 'excluded' | 'radio_error' | null;
}

/** Counts cover channels and contacts together. */
export interface ChannelSetApplyResult {
  set_id: string;
  items: ChannelSetApplyItem[];
  contact_items: ChannelSetContactApplyItem[];
  loaded: number;
  already_loaded: number;
  failed: number;
}

/** What putting channels back on the radio before a disconnect did. */
export interface ChannelPutBackResult {
  restored: number;
  failed: {
    name: string;
    reason: 'no_free_slot' | 'radio_error' | 'no_answer' | 'no_time';
  }[];
  timed_out: boolean;
}

export type ChannelsPutBackWhat = 'original' | 'loadout' | 'both';

export interface Community {
  id: string;
  short_id: string;
  name: string;
  created_at: number;
  public_channel_key: string;
  channels: CommunityChannel[];
}

export interface CommunityJoinResult {
  community: Community;
  already_joined: boolean;
  created_channels: Channel[];
  decrypt_started: boolean;
  decrypt_total_packets: number;
}

export interface CommunityHashtagResult {
  channel: Channel;
  created: boolean;
  community: Community;
  decrypt_started: boolean;
  decrypt_total_packets: number;
}

/** QR JSON payload including the community secret. Treat like a password. */
export interface CommunityExport {
  id: string;
  name: string;
  payload: string;
}

export interface PathHashWidthStats {
  total_packets: number;
  single_byte: number;
  double_byte: number;
  triple_byte: number;
  single_byte_pct: number;
  double_byte_pct: number;
  triple_byte_pct: number;
}

export interface ChannelDetail {
  channel: Channel;
  message_counts: ChannelMessageCounts;
  first_message_at: number | null;
  unique_sender_count: number;
  top_senders_24h: ChannelTopSender[];
  path_hash_width_24h: PathHashWidthStats;
}

/** A single path that a message took to reach us */
export interface MessagePath {
  /** Hex-encoded routing path */
  path: string;
  /** Unix timestamp when this path was received */
  received_at: number;
  /** Hop count (number of intermediate nodes). Null for legacy data (infer as len(path)/2). */
  path_len?: number | null;
  /** Last-hop RSSI in dBm (null if not available, e.g. older data) */
  rssi?: number | null;
  /** Last-hop SNR in dB (null if not available, e.g. older data) */
  snr?: number | null;
}

export interface Message {
  id: number;
  type: 'PRIV' | 'CHAN';
  /** For PRIV: sender's PublicKey (or prefix). For CHAN: ChannelKey */
  conversation_key: string;
  text: string;
  sender_timestamp: number | null;
  received_at: number;
  /** List of routing paths this message arrived via. Null for outgoing messages. */
  paths: MessagePath[] | null;
  txt_type: number;
  signature: string | null;
  sender_key: string | null;
  outgoing: boolean;
  /** ACK count: 0 = not acked, 1+ = number of acks/flood echoes received */
  acked: number;
  /**
   * Radio command outcome for an outgoing message. 'unknown' = the radio never
   * answered, so the message may or may not be on air. Absent means confirmed.
   */
  send_status?: 'pending' | 'confirmed' | 'unknown';
  sender_name: string | null;
  channel_name?: string | null;
  packet_id?: number | null;
  /** Region scope transport code (uint16) when this arrived via a transport-routed packet. */
  transport_code?: number | null;
  /** Resolved region name for the transport code, if it matched a known region. */
  region?: string | null;
  /** LoRa settings this message was heard or sent on; null for older rows. */
  radio_stamp?: RadioStamp | null;
  /** True when the operator bookmarked this message. */
  bookmarked?: boolean;
  /** Optional note on the bookmark. */
  bookmark_note?: string | null;
  /** Message this one replies to (MCMP v3 reply anchor, resolved at ingest). */
  reply_to_id?: number | null;
  /** Stored text of the reply_to_id message (channel rows keep "Sender: "); null once it is gone. */
  reply_to_text?: string | null;
  /**
   * MCMP v3 signature check of an incoming channel message, made at ingest
   * (migration _179). Null for every other message. A signature proves a key,
   * not a name.
   */
  signature_status?: 'unsigned' | 'valid' | 'invalid' | 'unverifiable' | null;
  /** Full public key that verified the signature; only with 'valid'. */
  signer_key?: string | null;
  /** Unix time an outgoing DM was marked failed (retries ran out, no ACK). Null when not failed. */
  failed_at?: number | null;
  /**
   * True when the server flagged this incoming channel message as malformed at
   * ingest (gibberish mixed-script text, or a sender clock still at the
   * firmware default). Hidden by the chat "Hide malformed" filter.
   */
  malformed?: boolean;
  /**
   * True when the sender of this incoming channel message matches a name
   * pattern. Hidden by the chat "Hide by name pattern" filter.
   */
  name_filtered?: boolean;
  /**
   * True when this message body travelled SMAZ-compressed (`s:<base64>`): decoded
   * by the server at ingest, or compressed when we sent it. `text` is always the
   * readable text. Rows stored before migration 171 are never flagged.
   */
  smaz?: boolean;
  /**
   * True when RichGuard flagged this incoming channel message as spam, at
   * ingest or afterwards (earlier copies of a campaign arrive in a
   * `message_spam` event). Hidden by the chat "Hide spam" filter.
   */
  spam?: boolean;
  /**
   * True when RichGuard's duplicate suppression caught this incoming channel
   * message: a repeat of a message seen shortly before. A marker only.
   */
  duplicate?: boolean;
  /**
   * Incoming remote CLI command (txt_type 3) only: true when our radio had
   * given the sender Remote CLI permission (so it ran the command), false when
   * it ignored it. Null/absent for every other message.
   */
  cli_permitted?: boolean | null;
  /**
   * MCOimg picture (v3 issue #391, v4): decoded by the backend from a GRP_DATA
   * 0x0120 datagram or from `im3:`/`im4:` text. Null/absent otherwise.
   */
  mcoimg?: MessageImage | null;
}

/** A picture carried by a chat message, rendered by the backend. */
export interface MessageImage {
  format: 'mcoimg_v3' | 'mcoimg_v4';
  source: 'datagram' | 'text';
  /** False when the payload did not decode: show a placeholder, never the bytes. */
  ok: boolean;
  width?: number | null;
  height?: number | null;
  profile?: string | null;
  algorithm?: string | null;
  container?: string | null;
  /** Body length in bytes. */
  byte_length: number;
  /** MD5 of `0x13|body` with the nonce zeroed: the same picture keeps its id across resends. */
  image_id?: string | null;
  /** v3: RGBA PNG at native size, base64. */
  png_base64?: string | null;
  /** v4: SVG, base64. Show it only through an `<img>`, never as markup. */
  svg_base64?: string | null;
  /** v4: name the picture replies to. */
  reply_to?: string | null;
}

/** DELETE /contacts/{key}: the row is always removed; the radio may refuse. */
export interface ContactDeleteResult {
  status: 'ok' | 'partial';
  database_deleted: boolean;
  /** null when the radio was not asked (disconnected, or the contact is not on it). */
  radio_deleted: boolean | null;
  radio_error: string | null;
  scope: ContactDeleteScope;
  messages_deleted: boolean;
}

/** 'contact' removes the contact row only; 'all' also removes everything observed about the node. */
export type ContactDeleteScope = 'contact' | 'all';

export interface ContactDeleteOptions {
  scope: ContactDeleteScope;
  /** Also delete its DMs and channel posts (only with scope 'all'). */
  messages: boolean;
}

export interface BulkDeleteContactsResult {
  deleted: number;
  radio_deleted: number;
  radio_failed: number;
  radio_failures: Array<{ public_key: string; error: string }>;
  scope: ContactDeleteScope;
  messages_deleted: boolean;
}

/** POST /contacts/bulk-favorite and /contacts/bulk-radio-policy */
export interface ContactBulkResult {
  updated: string[];
  failed: Array<{ public_key: string; error: string }>;
}

/** POST /channels/{key}/summarize-unread */
export type LlmProvider = 'ollama' | 'openai' | 'anthropic';

export interface ChannelUnreadSummary {
  summary: string | null;
  message_count: number;
  reason: string | null;
  /** Set when a provider other than Ollama failed (`LLM_ERROR_KEYS`). */
  error_code?: string | null;
}

/** One local day of a conversation that has messages. */
export interface MessageDay {
  first_id: number;
  /** When its first message was received (unix seconds). */
  first_at: number;
  count: number;
}

/** What the overview chart of the Event log draws of an event. */
export type TimelineEvent = Pick<
  EventMark,
  | 'id'
  | 'category_id'
  | 'title'
  | 'starts_at'
  | 'ends_at'
  | 'ongoing'
  | 'hidden'
  | 'subject_type'
  | 'subject_key'
  | 'subject_name'
>;

/** GET /event-marks/timeline: every event of the range, oldest first. */
export interface EventTimeline {
  events: TimelineEvent[];
}

/** One local day with events; `first_at` is the start of its earliest one. */
export interface EventDay {
  first_at: number;
  count: number;
}

/** GET /event-marks/days: oldest day first, days without events left out. */
export interface EventDaysResponse {
  days: EventDay[];
}

/** GET /messages/days: oldest day first, days without messages left out. */
export interface MessageDaysResponse {
  days: MessageDay[];
  /** Highest message id counted; a later message has a higher one. */
  last_id: number;
}

export interface MessagesAroundResponse {
  messages: Message[];
  has_older: boolean;
  has_newer: boolean;
}

/** GET /messages/{id}/reaction-target: the message a reaction points at. */
export interface ReactionTargetResponse {
  dialect?: 'hash' | 'open_v3' | 'open_v1';
  /** null for meshcore-open r:<hash>:<index> (the client decodes the index). */
  emoji: string | null;
  /** null for meshcore-open v1, which hashes fields instead. */
  target_hash: string | null;
  target_sender: string | null;
  /** null when the target message was never received here. */
  target: Message | null;
}

/** GET /messages/locations: a location shared in a chat message. */
export interface SharedLocation {
  message_id: number;
  type: 'PRIV' | 'CHAN';
  conversation_key: string;
  /** Channel name or contact name, when known. */
  conversation_name: string | null;
  sender_key: string | null;
  sender_name: string | null;
  outgoing: boolean;
  received_at: number;
  sender_timestamp: number | null;
  lat: number;
  lon: number;
  /** marker: meshcore-open m: payload; mgrs: MGRS reference; decimal: lat, lon pair. */
  format: 'marker' | 'mgrs' | 'decimal' | 'sar';
  /** The matched text. */
  raw: string;
  label: string;
  flags: string;
  /** MGRS grid-square size in metres; null for exact points. */
  precision_m: number | null;
  paths: MessagePath[] | null;
}

export interface SharedLocationsResponse {
  /** Newest first. */
  locations: SharedLocation[];
  scanned: number;
  /** True when the window held more messages than the server scans. */
  truncated: boolean;
}

/** Periodic MeshCore TEAM #TEL: beacon sent by this radio (app_settings.team_beacon). */
export interface TeamBeaconSettings {
  /** Master toggle; off by default. */
  enabled: boolean;
  /** Key of the private channel to send on. */
  channel_key: string;
  /** 60 to 3600. */
  interval_seconds: number;
}

/** GET /messages/beacons: a MeshCore TEAM position beacon (#TEL: / #T:) from a channel. */
export interface TeamBeaconPoint {
  message_id: number;
  conversation_key: string;
  /** Channel name, when known. */
  conversation_name: string | null;
  sender_key: string | null;
  sender_name: string | null;
  outgoing: boolean;
  received_at: number;
  sender_timestamp: number | null;
  /** tel: #TEL: beacon; topology: #T: beacon. */
  kind: 'tel' | 'topology';
  /** signalk: a #TEL: with forwarding status 0, as signalk-meshcore sends. */
  source: 'team' | 'signalk';
  lat: number;
  lon: number;
  radio_battery_mv: number | null;
  phone_battery_mv: number | null;
  /** signalk-meshcore only. */
  phone_battery_pct: number | null;
  autonomous: boolean;
  needs_forwarding: boolean | null;
  max_path_observed: number | null;
  node_count: number | null;
  neighbor_count: number | null;
  paths: MessagePath[] | null;
}

/** GET /messages/beacons: a MeshCore TEAM waypoint or route (#WAY:) from a channel. */
export interface TeamWaypointPin {
  message_id: number;
  conversation_key: string;
  conversation_name: string | null;
  sender_key: string | null;
  sender_name: string | null;
  outgoing: boolean;
  received_at: number;
  sender_timestamp: number | null;
  mesh_id: string | null;
  name: string;
  description: string;
  /** As sent, e.g. CAMP, WATER, ROUTE. */
  waypoint_type: string;
  /** Route colour as #rrggbb. */
  color: string | null;
  lat: number;
  lon: number;
  /** [lat, lon] points; empty unless every part arrived. */
  route: [number, number][];
  /** False when a multi-part route is missing parts. */
  route_complete: boolean;
  paths: MessagePath[] | null;
}

export type TrackerSource = 'atak' | 'sar_fast_gps' | 'meshcoreng';

/** A position fix from an ATAK user (TAK-MESHCORE), a MeshCore SAR fast-GPS beacon or a MeshCoreNG tracker. */
export interface TrackerPosition {
  id: number | null;
  source: TrackerSource;
  /** ATAK callsign, the SAR sender's 6-byte key prefix, or the MeshCoreNG 4-byte node id (hex). */
  identity: string;
  display_name: string | null;
  /** ATAK team colour name. */
  team: string | null;
  lat: number;
  lon: number;
  alt_m: number | null;
  speed_mps: number | null;
  course_deg: number | null;
  battery_pct: number | null;
  /** The uid ATAK knows this user by, when it was heard (full callsign or CoT). */
  cot_uid: string | null;
  channel_key: string | null;
  packet_id: number | null;
  path_len: number | null;
  received_at: number;
}

/** A map object (CoT event) an ATAK user shared, newest version per uid. */
export interface TrackerObject {
  uid: string;
  cot_type: string;
  callsign: string | null;
  lat: number;
  lon: number;
  remarks: string | null;
  stale_at: number | null;
  sender: string | null;
  channel_key: string | null;
  received_at: number;
}

/** GET /companion-bridge/status: companion apps connected over TCP (env-switched). */
export interface CompanionBridgeStatusResponse {
  enabled: boolean;
  host: string | null;
  port: number | null;
  allow_send: boolean;
  clients: { address: string; app_name: string; connected_at: number }[];
}

/** GET /tak-stream/status: the env-switched CoT feed for ATAK / WinTAK. */
export interface TakStreamStatusResponse {
  enabled: boolean;
  host: string | null;
  port: number | null;
  clients: number;
}

export interface TrackersResponse {
  /** Newest first. */
  positions: TrackerPosition[];
  /** Not yet stale, newest first. */
  objects: TrackerObject[];
  truncated: boolean;
  /** ATAK frames recognised but not stored since the server started, per kind (e.g. encrypted). */
  counts: Record<string, number>;
}

export interface TeamBeaconsResponse {
  /** Newest first. */
  beacons: TeamBeaconPoint[];
  /** Newest first, one per waypoint. */
  waypoints: TeamWaypointPin[];
  scanned: number;
  /** True when the window held more beacon messages than the server scans. */
  truncated: boolean;
}

export interface ResendChannelMessageResponse {
  status: string;
  message_id: number;
  message?: Message;
}

export interface ResendDirectMessageResponse {
  status: string;
  /** ID of the new message that was sent. */
  message_id: number;
  message: Message;
  /** ID of the failed message that was removed. */
  replaced_message_id: number;
}

type ConversationType =
  | 'contact'
  | 'contact-info'
  | 'channel'
  | 'raw'
  | 'map'
  | 'visualizer'
  | 'search'
  | 'mentions'
  | 'bookmarks'
  | 'meshdeck'
  | 'dashboard'
  | 'trace'
  | 'channel-registry'
  | 'contacts'
  | 'node'
  | 'mesh-health'
  | 'watches'
  | 'event-log'
  | 'mesh-discovery'
  | 'snmp'
  | 'lan-scan'
  | 'lan-observers'
  | 'fleet'
  | 'spam-guard'
  | 'wardrive'
  | 'performance'
  | 'soundscape'
  | 'cockpit'
  | 'manual'
  | 'knowledge-base'
  | 'link';

export interface Conversation {
  type: ConversationType;
  /** PublicKey for contacts, ChannelKey for channels, 'raw'/'map' for special views */
  id: string;
  name: string;
  /** For map view: public key prefix to focus on */
  mapFocusKey?: string;
  /** For map view: public key whose Link walk is open over the map */
  mapWalkKey?: string;
  /** For map view: an arbitrary point to focus on */
  mapFocusLatLon?: [number, number];
  /** For map view: label to show on the focused point's popup */
  mapFocusLabel?: string;
  /** For channel-registry view: channel key whose registry entry opens in edit mode */
  registryEditKey?: string;
}

export interface RawPacket {
  id: number;
  /** Per-observation WS identity (unique per RF arrival, may be absent in older payloads) */
  observation_id?: number;
  timestamp: number;
  data: string; // hex
  payload_type: string;
  snr: number | null; // Signal-to-noise ratio in dB
  rssi: number | null; // Received signal strength in dBm
  /** Our own frequency minus that of the last transmitter, in Hz. Null or absent: not measured. */
  freq_error?: number | null;
  decrypted: boolean;
  decrypted_info: {
    channel_name: string | null;
    sender: string | null;
    channel_key: string | null;
    contact_key: string | null;
    sender_timestamp: number | null;
    message: string | null;
  } | null;
  /** Region scope transport code (uint16) for TransportFlood/TransportDirect packets. */
  transport_code?: number | null;
  /** Resolved region name for the transport code, if it matched a known region. */
  region?: string | null;
  /** True when this copy was stored for Mesh Health "Relay reception" (flood-routed). */
  relay_reception?: boolean;
  /** Relay that delivered this copy (last path hop); null = heard from the origin. */
  last_hop_hex?: string | null;
  /**
   * The decoded channel message is malformed by the chat filter's rule (random
   * characters, or a sender clock that was never set). Live feed only.
   */
  malformed?: boolean;
  /**
   * On an OpenHop node: the policy rule that decides this packet, worked out by
   * the backend from a copy of the node's policy when the packet arrived. An
   * indication only. `rule` is null for a drop by the default action. Stored
   * with the packet (the verdict of its first reception), so Packet History
   * and the seeded feed carry it too.
   */
  policy?: RawPacketPolicyVerdict | null;
  /** LoRa settings this copy was heard on; null for older rows. */
  radio_stamp?: RadioStamp | null;
  /**
   * Full capture damaged frame (1 CRC error, 2 header damaged, 3 read error).
   * Set only on rows from the damaged frame store; their bytes are never decoded.
   */
  damaged_status?: number;
}

export interface RawPacketPolicyVerdict {
  action: 'allow' | 'drop' | 'log_only';
  rule: string | null;
}

/** One reception of a packet by an observer of the external analyzer. */
export interface PacketObserver {
  observer_id: string | null;
  observer_name: string | null;
  /** Observer region code (IATA), as the analyzer reports it. */
  region: string | null;
  /** Epoch seconds. */
  heard_at: number | null;
  rssi: number | null;
  snr: number | null;
}

/** Response of POST /packets/who-heard. */
export interface PacketWhoHeard {
  /** Firmware packet hash, 16 hex characters. Computed locally. */
  packet_hash: string;
  /** scheme://host that is, or would be, asked. */
  analyzer_url: string;
  /** Packet pages on the configured analyzer sites that have a packet template. */
  links: { name: string; url: string }[];
  /** False when only the hash and links were computed and nothing was asked. */
  looked_up: boolean;
  found: boolean;
  observation_count: number;
  observer_count: number;
  truncated: boolean;
  observers: PacketObserver[];
}

/** Response of GET /packets/history: a newest-first page plus a backward cursor. */
export interface PacketHistoryResponse {
  packets: RawPacket[];
  /** Smallest id in this page; pass as before_id to load the next older page, or null at end. */
  next_cursor: number | null;
}

/** OpenGraph-style link preview returned by the /unfurl endpoint. */
export interface UrlPreview {
  url: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  site_name?: string | null;
}

/** One upstream basemap source known to the backend tile cache (/tiles/config). */
export interface TileCacheSource {
  id: string;
  label: string;
  /** Upstream URL prefixes the map rewrites to /api/tiles/proxy/{id}/... */
  client_prefixes: string[];
  /** False when the source's terms forbid caching: it is always fetched directly. */
  proxy: boolean;
  /** True only when the source's tile policy allows bulk (area) download. */
  predownload: boolean;
  max_zoom: number;
  policy_url: string;
}

export interface TileCacheConfig {
  enabled: boolean;
  max_size_mb: number;
  max_age_days: number;
  limits: {
    min_size_mb: number;
    max_size_mb: number;
    min_age_days: number;
    max_age_days: number;
    predownload_min_zoom: number;
    predownload_max_zoom: number;
    predownload_max_tiles: number;
    predownload_concurrency: number;
  };
  sources: TileCacheSource[];
}

export interface TileCacheConfigUpdate {
  enabled?: boolean;
  max_size_mb?: number;
  max_age_days?: number;
}

export interface TileCacheStats {
  entries: number;
  bytes: number;
  max_bytes: number;
  per_source: Record<string, { entries: number; bytes: number }>;
}

export interface TileAreaRequest {
  source: string;
  west: number;
  south: number;
  east: number;
  north: number;
  min_zoom: number;
  max_zoom: number;
}

export interface TileAreaEstimate {
  tiles: number;
  max_tiles: number;
  allowed: boolean;
  reason?: string | null;
}

export interface TileDownloadStatus {
  state: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  source: string | null;
  total: number;
  done: number;
  failed: number;
  started_at: number | null;
  finished_at: number | null;
  error: string | null;
}

/** A user-configured external analyzer site for client-side node/packet lookups. */
/** Outcome of one URL in GET /api/registry/wordlist-sync. */
export interface WordlistSyncSource {
  url: string;
  ok: boolean;
  /** Strings the source delivered (before the merge dedupe). */
  count: number;
  error: string | null;
}

export interface WordlistSyncResult {
  words: string[];
  sources?: WordlistSyncSource[];
}

export interface AnalyzerSite {
  name: string;
  /** URL template with a {pubkey} placeholder. */
  node_url_template: string;
  /** Optional URL template with a {hash} placeholder for packet lookups. */
  packet_url_template?: string | null;
  /**
   * Optional URL template for channel lookups. Supports a {name} placeholder
   * (channel display name, incl. leading # for hashtag channels) and/or a
   * {channel} placeholder (channel key). Every built-in analyzer uses {name}.
   */
  channel_url_template?: string | null;
  /** Optional JSON node endpoint with a {pubkey} placeholder, read server-side for name resolution. */
  node_api_url_template?: string | null;
  /** Opt-in: RTFM-EV may ask this site's node API for the name of an unnamed full-key contact. */
  resolution_enabled?: boolean;
}

export interface SoundEventSetting {
  enabled: boolean;
  /** A preset id, 'custom', or 'tick' for the packet tick. */
  choice: string;
}

export interface SoundEvents {
  dm: SoundEventSetting;
  mention: SoundEventSetting & { mode: 'always' | 'on' | 'as_channel' };
  channel: SoundEventSetting;
  room: SoundEventSetting;
  battery: SoundEventSetting;
  tick: SoundEventSetting;
}

export interface MentionSoundMeta {
  filename: string;
  content_type: string;
  size_bytes: number;
  updated_at: number;
}

/** Group of a Handy Info entry; decides its tab (links => Links, else Configure). */
export type HandyGroup = 'analyzers' | 'sync' | 'links';
/** Sub-heading category for open-only link entries in the Links tab. */
export type HandyLinkCategory = 'community' | 'monitoring' | 'tools' | 'technical' | 'fun';
/** Apply action of an apply-capable entry. */
export type HandyApplyKind = 'analyzer' | 'region_sync' | 'registry_sync';

/** Per-user override of a built-in Handy Info entry, keyed by the built-in id. */
export interface HandyInfoOverride {
  hidden?: boolean;
  label?: string | null;
  url?: string | null;
  category?: string | null;
  node_url_template?: string | null;
  packet_url_template?: string | null;
  channel_url_template?: string | null;
  node_api_url_template?: string | null;
  /** Show this link in Tools > Knowledge base (unset = off). */
  kb?: boolean | null;
}

/** A user-created Handy Info entry (link or apply-capable preset). */
export interface HandyInfoCustomEntry {
  id: string;
  group: HandyGroup;
  category?: string | null;
  label: string;
  url: string;
  apply_kind?: HandyApplyKind | null;
  node_url_template?: string | null;
  packet_url_template?: string | null;
  channel_url_template?: string | null;
  node_api_url_template?: string | null;
  /** Show this link in Tools > Knowledge base (links only). */
  kb?: boolean;
}

/** Persisted overlay for the Handy Info section. */
export interface HandyInfoSettings {
  overrides: Record<string, HandyInfoOverride>;
  custom: HandyInfoCustomEntry[];
}

export interface SidebarHidden {
  sections: string[];
  tools: string[];
  favorites: string[];
}

export type FavoriteSortOrder = 'recent' | 'alpha';

export interface SidebarFavoriteSortOrders {
  channels: FavoriteSortOrder;
  companions: FavoriteSortOrder;
  repeaters: FavoriteSortOrder;
  rooms: FavoriteSortOrder;
  sensors: FavoriteSortOrder;
}

/**
 * A user-defined group of contacts and/or channels. Rendered as its own
 * collapsible sidebar section (see utils/sidebarLayout groupSectionKey).
 * A contact/channel can belong to several groups; server-persisted so all
 * browsers agree. Local only - never sent over RF.
 */
export interface ContactGroup {
  id: string;
  name: string;
  contact_keys: string[];
  channel_keys: string[];
  /** Member order in the section; absent on groups saved before this field = 'alpha'. */
  sort_order?: FavoriteSortOrder;
}

/** Node source for the external-map overlay: map.meshcore.io or the analyzer URL. */
export type ExternalMapSource = 'meshcore_map' | 'analyzer';

/** Look settings shared by all browsers of the install. Null or missing: not chosen. */
export interface InterfaceSettings {
  /** May name a theme this version does not know. */
  theme?: string | null;
  crt?: Partial<Record<'scanlines' | 'glow' | 'curvature' | 'flicker', boolean | null>>;
  map_tint?: boolean | null;
  winter?: Partial<
    Record<
      'winter' | 'fall' | 'pile' | 'snowman' | 'talk' | 'passers' | 'swearing' | 'gentle' | 'sound',
      boolean | null
    > &
      Record<'intensity' | 'buildup' | 'frost' | 'pace', string | null>
  >;
  /** A buddy id, or 'off'. */
  buddy?: string | null;
  /** Event marks on graphs; `graphs` is keyed by graph kind. */
  event_marks?: {
    enabled?: boolean | null;
    all_graphs?: boolean | null;
    graphs?: Record<string, GraphMarksChoice> | null;
  };
}

/** Event marks on one kind of graph; null = not chosen. */
export interface GraphMarksChoice {
  on?: boolean | null;
  /** Ids of categories drawn here although they are not shown by default. */
  show?: number[] | null;
  /** Ids of categories not drawn here although they are shown by default. */
  hide?: number[] | null;
}

/** What an event is about. */
export type EventSubjectType = 'install' | 'contact' | 'channel' | 'radio' | 'region';

/** One entry of the Event log: a moment, or a period when `ends_at` is set. */
export type EventSourceId =
  | 'own_firmware'
  | 'firmware'
  | 'radio_settings'
  | 'app_update'
  | 'radio_identity'
  | 'spam_new_nodes'
  | 'spam_packet_flood'
  | 'spam_direct_flood'
  | 'spam_copies'
  | 'spam_chatter'
  | 'spam_forged_path'
  | 'spam_lockdown'
  | 'host_repeater'
  | 'spam_site';

export interface EventSourceLevel {
  multiple: number;
  minimum: number;
}

/** An automatic source of the Event log. */
export interface EventSource {
  id: EventSourceId;
  enabled: boolean;
  history: boolean;
  level: EventSourceLevel | null;
  events: number;
  /** Key of its built-in category. */
  standard_category: string;
  /** The category of the user it writes into; null for the standard one. */
  category_id: number | null;
  /** Its events that are in the category it writes into now. */
  events_in_category: number;
  last_run_at: number | null;
  last_error: string | null;
  last_error_at: number | null;
  /** The daily limit left events out today. */
  capped?: boolean;
  /** Holds as many events as it may; new ones are left out. */
  full?: boolean;
  /** The spam site importer only. */
  site?: SpamSiteChoice | null;
}

export type SpamSiteKind = 'packet_flood' | 'direct_flood' | 'copies' | 'chatter' | 'new_nodes';

export interface SpamSiteChoice {
  url: string;
  kinds: SpamSiteKind[];
  from_day: string | null;
}

export interface SpamSiteImportResult {
  added: number;
  updated: number;
  unchanged: number;
  refused: number;
}

export interface EventSourcePreview {
  count: number;
  items: { title: string; starts_at: number; ends_at: number | null }[];
}

export interface EventMark {
  id: number;
  category_id: number;
  title: string;
  note: string | null;
  starts_at: number;
  ends_at: number | null;
  /** A period that is still going on: it has no end yet. */
  ongoing?: boolean;
  subject_type: EventSubjectType;
  subject_key: string | null;
  /** Name of the contact, channel or radio as known now. */
  subject_name: string | null;
  kind: string | null;
  /** 'manual', 'import:<id>' (from a file) or 'auto:<source>'. */
  source: string;
  edited: boolean;
  /** `note` was cut short for a graph; read the event for the whole of it. */
  note_truncated?: boolean;
  hidden: boolean;
  created_at: number;
  updated_at: number;
  attachments?: EventAttachment[];
}

/** An uploaded file, or a web address or path the user typed. */
export interface EventAttachment {
  id: number;
  kind: 'file' | 'location';
  name: string;
  /** Bytes; null for a location. */
  size: number | null;
  /** The file is not on the server's disk any more. */
  missing?: boolean;
}

/** For the whole install. */
export interface EventAttachmentSettings {
  max_file_mb: number;
  max_per_event: number;
  /** A file goes with its event or attachment. */
  delete_files: boolean;
}

export interface EventAttachmentStatus extends EventAttachmentSettings {
  /** Uploaded files that belong to an event, and their size together. */
  files: number;
  bytes: number;
  /** Where the server keeps them. */
  folder: string;
}

export type ImpactSource =
  'own' | 'channel' | 'link' | 'repeater_telemetry' | 'contact_telemetry' | 'snmp';

/** A value that is stored for what an event is about, in its windows. */
export interface ImpactMetric {
  id: string;
  source: ImpactSource;
  key: string;
  /** LPP channel of a sensor value. */
  channel: number | null;
  /** What one point is. */
  kind: 'hour' | 'reading' | 'rate';
}

export interface ImpactSide {
  start: number;
  end: number;
  count: number;
  median: number | null;
  /** 25th and 75th percentile. */
  q1: number | null;
  q3: number | null;
  /** [unix seconds, value], for the graph. */
  points: [number, number][];
}

export interface ImpactResult {
  metric: string;
  min_points: number;
  before: ImpactSide | null;
  /** The event's own period, in neither side. */
  during: ImpactSide | null;
  after: ImpactSide | null;
  /** Median after minus median before; null: no comparison. */
  difference: number | null;
  reason: 'running' | 'not_over' | 'no_window' | 'too_few' | null;
  cut: ('future' | 'retention')[];
}

export interface EventImpact {
  event: EventMark;
  days: number;
  now: number;
  metrics: ImpactMetric[];
  results: ImpactResult[];
  other_events: EventMark[];
  other_total: number;
  radios_differ: boolean;
}

export interface EventMarkPage {
  items: EventMark[];
  total: number;
}

export interface EventMarkInput {
  category_id: number;
  title: string;
  note: string | null;
  starts_at: number;
  ends_at: number | null;
  subject_type: EventSubjectType;
  subject_key: string | null;
  hidden?: boolean;
}

export type EventShape =
  'flag' | 'circle' | 'square' | 'diamond' | 'triangle' | 'arrow' | 'star' | 'cross' | 'hexagon';

/** One import of a file that still has events in the log. */
export interface EventImport {
  id: number;
  imported_at: number;
  events: number;
}

export interface EventImportResult {
  added: number;
  /** Events that were already there. */
  skipped: number;
  categories_added: number;
  /** Rows whose category could not be created, imported as Note. */
  moved_to_note: number;
  moved_categories: string[];
  /** Rows that were not imported: the first of them, and how many in all. */
  errors: string[];
  errors_total: number;
  /** Readable rows with a time the chosen time zone was not used for. */
  zone_unused: number;
}

export interface EventCategory {
  id: number;
  /** Key of a built-in category, whose name the app translates; null for an own one. */
  builtin: string | null;
  name: string;
  /** A colour token name (`--cat-<name>`) or `#rrggbb`. */
  colour: string;
  shape: EventShape;
  shown_by_default: boolean;
  hidden: boolean;
  sort: number;
  event_count: number;
}

export type EventCategoryInput = Pick<EventCategory, 'name' | 'colour' | 'shape'> &
  Partial<Pick<EventCategory, 'shown_by_default' | 'hidden'>>;

/** The `shared_settings` WebSocket event: what every open browser follows live. */
export type SharedSettingsPayload = Pick<
  AppSettings,
  'interface_settings' | 'sound_events' | 'mention_sound_volume' | 'mention_sound_custom'
>;

export interface AppSettings {
  max_radio_contacts: number;
  auto_decrypt_dm_on_advert: boolean;
  /** Most new contacts made from adverts per hour; 0 = no limit. */
  advert_new_contacts_per_hour?: number;
  /** Remove contacts not heard for 30 days that nobody used. */
  contact_cleanup_enabled?: boolean;
  advert_retention_days: number;
  /** Days of raw_packets history to keep; 0 = keep forever. */
  raw_packet_retention_days: number;
  /** Per-class retention (migration _105). Days/rows: 0 = keep forever / no cap. */
  retention_prune_interval_hours: number;
  telemetry_retention_days: number;
  telemetry_max_rows_per_node: number;
  link_signal_retention_days: number;
  advert_paths_per_contact: number;
  noise_floor_retention_days: number;
  battery_retention_days: number;
  airtime_retention_days: number;
  message_retention_days: number;
  link_edge_retention_days: number;
  packet_reception_retention_days: number;
  device_history_retention_days: number;
  wardrive_retention_days?: number;
  relay_history_retention_days: number;
  last_message_times: Record<string, number>;
  advert_interval: number;
  last_advert_time: number;
  flood_scope: string;
  known_regions: string[];
  blocked_keys: string[];
  blocked_names: string[];
  /** Per-hop path byte widths (1/2/3) hidden by the chat "Hide by hop size" filter. */
  hidden_hop_widths: number[];
  /** SFs (5-12; 0 = no stored settings) hidden by the chat SF filter. Absent on older backends. */
  hidden_radio_sfs?: number[];
  /**
   * Chat "Hide malformed" filter: hide incoming channel messages the server
   * flagged as malformed, and keep them out of unread counts, mentions and
   * Web Push.
   */
  hide_malformed: boolean;
  /** Regular expressions for sender names; each has to match the whole name. */
  name_filter_patterns?: string[];
  /** Hide messages from matching names in chat, unread counts, mentions and Web Push. */
  hide_name_filtered?: boolean;
  /**
   * An incoming channel message stamped more than this many minutes after it
   * was received is flagged malformed (sender clock running fast). 0 = off.
   */
  malformed_clock_ahead_minutes?: number;
  /** Also flag short random text as malformed. */
  malformed_strict_text?: boolean;
  /** Unread summaries and Translate, any provider: off until enabled and a model is named. */
  ollama_enabled: boolean;
  ollama_base_url: string;
  ollama_model: string;
  llm_provider?: LlmProvider;
  llm_base_url?: string;
  llm_model?: string;
  /** The key itself is write-only and never in a response. */
  llm_api_key_set?: boolean;
  /** Master switch for RichGuard (channel spam detection). */
  spam_guard_enabled?: boolean;
  /**
   * Chat "Hide spam" filter: hide incoming channel messages RichGuard flagged
   * as spam, and keep them out of unread counts, mentions and Web Push.
   */
  hide_spam?: boolean;
  /** Chat "Hide duplicates" filter: hide messages RichGuard suppressed as a duplicate (display only). */
  hide_duplicates?: boolean;
  /** Hide senders on an enabled bot list in chat, unread counts, mentions and Web Push. */
  hide_bots?: boolean;
  sidebar_section_order: string[];
  sidebar_tool_order: string[];
  sidebar_favorites_order: string[];
  sidebar_hidden: SidebarHidden;
  sidebar_favorite_sort_orders: SidebarFavoriteSortOrders;
  contact_groups: ContactGroup[];
  packet_feed_sort: 'oldest' | 'newest';
  packet_history_sort: 'oldest' | 'newest';
  /** Mesh Health contacts-table page size; 0 = show all. */
  mesh_health_page_size: number;
  /** UI date/time format: follow the UI language, or force 12h/24h + date order. */
  date_time_format: 'auto' | '12h_mdy' | '24h_dmy';
  /** Global default battery chemistry; a contact's own battery_chemistry overrides this. */
  battery_chemistry: BatteryChemistry;
  /** Last-selected 'Group repeats by content' packet-filter toggle (shared by both packet views). */
  packet_group_by_content: boolean;
  /** How the map picks its initial camera on load. */
  map_home_mode: 'auto' | 'home' | 'last';
  /** Home latitude for map_home_mode='home' (null = unset). */
  map_home_lat: number | null;
  /** Home longitude for map_home_mode='home' (null = unset). */
  map_home_lon: number | null;
  /** Home zoom level for map_home_mode='home' (null = unset). */
  map_home_zoom: number | null;
  /** Use a contact's hand-set location instead of the advertised one (migration _193).
   *  Optional: older servers lack it. */
  manual_location_first?: boolean;
  /** Leave the channels on the radio when connecting (migration _213). Optional: older
   *  servers lack it. */
  channels_kept?: boolean;
  /** Put channels back on the radio at a planned disconnect (migration _208).
   *  Optional: older servers lack these three. */
  channels_put_back?: boolean;
  channels_put_back_what?: ChannelsPutBackWhat;
  /** Id of the default loadout ('' = none). */
  channels_put_back_set?: string;
  /** Show MeshCoreNG Location packets (sent without a key) as trackers (migration _206).
   *  Optional: older servers lack it. */
  keyless_tracker_reports?: boolean;
  /** Where Line of sight reads elevation (migration _186). Optional: older servers lack it. */
  los_elevation_source?: LosElevationSource;
  /** Own elevation tile URL with {z}, {x}, {y} for los_elevation_source 'custom'. */
  los_custom_tiles_url?: string;
  los_custom_tiles_encoding?: 'terrarium' | 'mapbox';
  los_custom_tiles_max_zoom?: number;
  discovery_blocked_types: number[];
  /** Contact types whose new nodes are only added when their advert has a location (0,0 = none). */
  discovery_require_location_types?: number[];
  tracked_telemetry_repeaters: string[];
  /** Tracked repeaters whose clock may be set during a telemetry cycle. */
  clock_sync_repeaters?: string[];
  tracked_telemetry_contacts: string[];
  auto_resend_channel: boolean;
  telemetry_interval_hours: number;
  telemetry_routed_hourly: boolean;
  /** -1 = automatic (from the radio's key), 0-59 = a chosen minute. */
  telemetry_schedule_minute: number;
  /** Longest wait between two sends in seconds (0-30, 0 = off). */
  send_gap_seconds: number;
  show_mention_ticker: boolean;
  sound_events: SoundEvents;
  mention_sound_volume: number;
  mention_sound_custom: MentionSoundMeta | null;
  /** Look settings every browser follows; missing on an older server. */
  interface_settings?: InterfaceSettings;
  auto_add_mentioned_channels: boolean;
  chat_parse_pubkeys: boolean;
  chat_parse_coordinates: boolean;
  chat_url_previews: boolean;
  chat_linkify_urls: boolean;
  registry_sync_url: string;
  region_sync_url: string;
  /** Wordlist sync sources whose words are merged (case-insensitive dedupe). */
  wordlist_sync_urls?: string[];
  /** Deprecated: read-only mirror of the first wordlist_sync_urls entry. */
  wordlist_sync_url: string;
  analyzer_sites: AnalyzerSite[];
  handy_info: HandyInfoSettings;
  team_beacon: TeamBeaconSettings;
  external_map_enabled: boolean;
  /** Node list to import when external_map_source is 'analyzer'. Empty by default. */
  external_map_sync_url: string;
  /** Analyzer asked for route checks and who-heard lookups. */
  analyzer_url: string;
  external_map_sync_interval_hours: number;
  /** Where the "Analyzer nodes" overlay syncs from (backend default 'meshcore_map'). */
  external_map_source: ExternalMapSource;
  backup_to_path_enabled: boolean;
  backup_destination_path: string;
  backup_schedule_enabled: boolean;
  backup_schedule_interval_hours: number;
  backup_schedule_keep: number;
  brand_name: string;
  brand_hidden: boolean;
  brand_icon: string;
  openhop_api_url: string | null;
  openhop_api_token: string | null;
  openhop_api_token_set?: boolean;
}

/** Availability of the opt-in OpenHop REST management surface (never carries the token). */
export interface OpenHopStatus {
  configured: boolean;
  is_openhop: boolean;
  base_url: string | null;
}

export type OpenHopAction = 'allow' | 'drop' | 'log_only';
export type OpenHopOperator =
  | 'equals'
  | 'not_equals'
  | 'greater_than'
  | 'greater_or_equal'
  | 'less_than'
  | 'less_or_equal'
  | 'contains'
  | 'in'
  | 'intersects'
  | 'starts_with'
  | 'ends_with'
  | 'matches';
/** Which matched stream shares a throttled rule's budget (host repeater only). */
export type PolicyThrottleKey = 'rule' | 'sender' | 'channel' | 'path_first';
export type OpenHopGroupKind = 'channel_hashes' | 'pubkeys';

/** OpenHop compares with plain `==`, so numeric/boolean fields need JSON numbers/booleans. */
export type OpenHopConditionValue = string | number | boolean | (string | number | boolean)[];
export interface OpenHopSimpleCondition {
  field: string;
  op: OpenHopOperator;
  value: OpenHopConditionValue;
}
export type OpenHopCondition =
  | OpenHopSimpleCondition
  | { all: OpenHopCondition[] }
  | { any: OpenHopCondition[] }
  | Record<string, never>;

export interface OpenHopRule {
  id: string;
  name: string;
  enabled: boolean;
  if: OpenHopCondition;
  then: {
    action: OpenHopAction;
    /** Host repeater only: decide this percentage of matches (1-100), rest falls through. */
    prob?: number;
    /** Host repeater only: one match per window slips past, the excess gets the action. */
    throttle_seconds?: number;
    throttle_key?: PolicyThrottleKey;
  };
}
export interface OpenHopPolicyEngine {
  enabled: boolean;
  default_action: OpenHopAction;
  rules: OpenHopRule[];
  objects: {
    channel_hash_groups: Record<string, string[]>;
    pubkey_groups: Record<string, string[]>;
  };
}
export interface OpenHopGroupEntry {
  id: string;
  friendly_name: string;
  value: string;
}
export interface OpenHopGroup {
  id: string;
  friendly_name: string;
  description: string;
  entries: OpenHopGroupEntry[];
}
export interface OpenHopPolicyDoc {
  policy_file: string;
  exists: boolean;
  policy_engine: OpenHopPolicyEngine;
  groups: {
    channel_hashes: OpenHopGroup[];
    pubkeys: OpenHopGroup[];
  };
}
/** Loose envelope for OpenHop replies: validate ({valid, normalized, effective}) or generic {success}. */
export interface OpenHopEnvelope<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

/** An installed OpenHop plugin. Fields are permissive; the pane reads only what it renders. */
export interface OpenHopPlugin {
  id: string;
  name?: string;
  version?: string;
  enabled?: boolean;
  state?: string;
  running?: boolean;
  update_available?: boolean;
  latest_version?: string;
  [k: string]: unknown;
}

/** A curated catalogue entry available to install. */
export interface OpenHopCatalogueEntry {
  id: string;
  name?: string;
  description?: string;
  repository?: string;
  category?: string;
  version?: string;
  installed?: boolean;
  update_available?: boolean;
  [k: string]: unknown;
}

/** An event from the plugin install/update progress SSE stream. */
export type OpenHopPluginProgressEvent =
  | { type: 'connected'; id: string }
  | { type: 'line'; line: string }
  | { type: 'status'; state: string; operation?: string | null; started?: number | null }
  | { type: 'done'; state: string; error?: string | null; started?: number | null }
  | { type: 'keepalive' };

/** A located node synced from an external map/analyzer directory. */
export interface WordlistMeta {
  id: number;
  name: string;
  entry_count: number;
  size_bytes: number;
  created_at: number;
}

/** Channel finder historical scan: stored undecrypted group messages, sampled per channel hash. */
export interface HistoricalGroupSamples {
  samples: { id: number; timestamp: number; data: string; channel_hash: string }[];
  total_packets: number;
  /** Of those, not handed out by an earlier round. */
  remaining: number;
  groups: {
    channel_hash: string;
    packets: number;
    newest: number;
    oldest: number;
    sampled: number;
  }[];
}

/** Learn from chat: the live learner's settings and status. */
export interface ChatWordsConfig {
  enabled: boolean;
  mode: 'review' | 'auto';
  wordlist_id: number | null;
  exclude_channels: string[];
  mentions_enabled: boolean;
  words_added: number;
  pending_count: number;
  last_run_at: number | null;
}

export interface ChatWordsConfigUpdate {
  enabled?: boolean;
  mode?: 'review' | 'auto';
  wordlist_id?: number;
  clear_wordlist?: boolean;
  exclude_channels?: string[];
  mentions_enabled?: boolean;
}

/** A word from channel chat that no custom wordlist holds yet. */
export interface ChatWordCandidate {
  word: string;
  mentions: number;
  last_seen: number;
  channel: string | null;
}

export interface ChatWordsScanResult {
  words: ChatWordCandidate[];
  total: number;
  messages_scanned: number;
}

/** A #channel name mentioned in channel chat. */
export interface ChannelMention {
  name: string;
  mentions: number;
  first_seen: number;
  last_seen: number;
  source_channel: string | null;
  last_message: string | null;
  known: boolean;
}

export interface ChannelMentionsResult {
  mentions: ChannelMention[];
  total_names: number;
  total_mentions: number;
  known: number;
  not_found: number;
}

export interface ExternalMapNode {
  pubkey: string;
  name: string;
  role: string;
  lat: number;
  lon: number;
  last_seen: number | null;
  advert_count: number;
  mobile: boolean;
}

/** Antenna site summary from the Dutch Antenneregister cache (map marker). */
export interface AntennaRegisterSiteSummary {
  id: number;
  lat: number;
  lon: number;
  /** MHz band labels present on the site: "700", "800", "900". */
  bands: string[];
  max_power_dbw: number | null;
  /** Highest antenna, metres from ground level to its centre. */
  max_height_m: number | null;
}

/** One system + frequency on an antenna site, all sectors folded in. */
export interface AntennaRegisterTransmitter {
  system: string;
  band: string;
  frequency: string;
  sectors: number;
  bearings_deg: number[];
  omni: boolean;
  height_m: number | null;
  power_dbw: number | null;
}

export interface AntennaRegisterSite extends AntennaRegisterSiteSummary {
  municipality: string;
  postcode: string;
  place: string;
  kinds: string;
  transmitters: AntennaRegisterTransmitter[];
}

export interface AntennaRegisterStatus {
  count: number;
  last_synced_at: number | null;
  running: boolean;
  phase: 'antennas' | 'sites' | null;
  fetched: number;
  error: string | null;
}

export interface AdvertLinkNode {
  pubkey: string;
  lat: number;
  lon: number;
  kind: 'self' | 'contact' | 'external';
}

export interface AdvertLinkEdge {
  a: AdvertLinkNode;
  b: AdvertLinkNode;
  hop_width: number;
  count: number;
  last_seen: number;
  ambiguous: boolean;
}

/** Link from the per-packet edge log, aggregated over the requested window. */
export interface TrafficLinkEdge extends AdvertLinkEdge {
  first_seen: number;
}

export interface LinkEndpoint {
  pubkey: string;
  name: string | null;
  kind: 'self' | 'contact' | 'external' | 'unknown';
  lat: number | null;
  lon: number | null;
}

/** A link of our own data between two nodes, by their public keys (`a` < `b`). */
export interface LinkPair {
  a: string;
  b: string;
  last_seen: number;
  first_seen: number;
  /** Distinct packets that used it in the window. */
  count: number;
  /** false: it rests on a guess about whose a repeater code is. */
  confident: boolean;
}

/** What of the last hours can be played back: `start` up to `end`, in unix seconds. */
export interface PlaybackSpan {
  start: number;
  end: number;
  /** Oldest stored flood copy; null when there is none. */
  oldest: number | null;
  /** false: no radio statistics, so in a gap there may just have been nothing to hear. */
  sampled: boolean;
  /** Times without a sign that the app was listening. */
  gaps: { start: number; end: number }[];
}

export interface PlaybackFloods {
  /** Public keys. */
  nodes: string[];
  /** `links`: positions in `nodes`, in travel order. */
  floods: { at: number; packet: number; type: string; links: [number, number][] }[];
  /** Start of the next part; null when this was the last. */
  next: number | null;
}

export interface LinkSummary {
  a: LinkEndpoint;
  b: LinkEndpoint;
  distance_km: number | null;
  involves_self: boolean;
  total_packets: number;
  first_seen: number | null;
  last_seen: number | null;
  by_hop_width: Record<string, number>;
  by_confidence: Record<string, number>;
  by_payload_type: Record<string, number>;
}

export interface LinkTrafficPoint {
  bucket: number;
  payload_type: string;
  count: number;
}

export interface LinkSignalPoint {
  bucket: number;
  samples: number;
  snr_avg: number | null;
  snr_min: number | null;
  snr_max: number | null;
  rssi_avg: number | null;
  rssi_min: number | null;
  rssi_max: number | null;
}

export interface LinkTimeseries {
  bucket_seconds: number;
  traffic: LinkTrafficPoint[];
  signal: LinkSignalPoint[];
}

export interface LinkPacketRow {
  raw_packet_id: number;
  ts: number;
  payload_type: string | null;
  route_type: string | null;
  hop_width: number;
  confidence: 'unique' | 'confirmed' | 'nearest';
  snr: number | null;
  rssi: number | null;
}

export interface ExternalMapStatus {
  enabled: boolean;
  count: number;
  last_synced_at: number | null;
  interval_hours: number;
  /** URL the cached nodes were fetched from; null when nothing is cached. */
  source_url: string | null;
}

// Partial-node resolution: soft links from a pubkey prefix to a full pubkey,
// matched against the external-map cache. Display-only; never writes contacts.
export type PartialResolutionSeenAs = 'placeholder' | 'path' | 'both';

export interface PartialResolutionCandidate {
  pubkey: string;
  name: string | null;
  lat: number | null;
  lon: number | null;
  confidence: number;
  distance_km: number | null;
}

export interface PartialResolutionProposal {
  prefix_hex: string;
  seen_as: PartialResolutionSeenAs;
  candidate_count: number;
  candidates: PartialResolutionCandidate[];
}

export interface PartialResolutionPreview {
  external_count: number;
  reason: string | null;
  resolutions: PartialResolutionProposal[];
  unmatched: string[];
}

export interface PartialResolutionApplyItem {
  prefix_hex: string;
  resolved_pubkey: string;
  resolved_name: string | null;
  confidence: number;
  candidate_count: number;
}

export interface PartialNodeResolution {
  prefix_hex: string;
  resolved_pubkey: string;
  resolved_name: string | null;
  source: string;
  confidence: number;
  candidate_count: number;
  resolved_by: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface AppSettingsUpdate {
  max_radio_contacts?: number;
  auto_decrypt_dm_on_advert?: boolean;
  advert_new_contacts_per_hour?: number;
  contact_cleanup_enabled?: boolean;
  advert_retention_days?: number;
  raw_packet_retention_days?: number;
  retention_prune_interval_hours?: number;
  telemetry_retention_days?: number;
  telemetry_max_rows_per_node?: number;
  link_signal_retention_days?: number;
  advert_paths_per_contact?: number;
  noise_floor_retention_days?: number;
  battery_retention_days?: number;
  airtime_retention_days?: number;
  message_retention_days?: number;
  link_edge_retention_days?: number;
  packet_reception_retention_days?: number;
  device_history_retention_days?: number;
  wardrive_retention_days?: number;
  relay_history_retention_days?: number;
  advert_interval?: number;
  auto_resend_channel?: boolean;
  flood_scope?: string;
  known_regions?: string[];
  blocked_keys?: string[];
  blocked_names?: string[];
  hidden_hop_widths?: number[];
  hidden_radio_sfs?: number[];
  hide_malformed?: boolean;
  name_filter_patterns?: string[];
  hide_name_filtered?: boolean;
  malformed_clock_ahead_minutes?: number;
  /** Also flag short random text as malformed. */
  malformed_strict_text?: boolean;
  ollama_enabled?: boolean;
  ollama_base_url?: string;
  ollama_model?: string;
  llm_provider?: LlmProvider;
  llm_base_url?: string;
  llm_model?: string;
  llm_api_key?: string;
  spam_guard_enabled?: boolean;
  hide_spam?: boolean;
  hide_duplicates?: boolean;
  hide_bots?: boolean;
  sidebar_section_order?: string[];
  sidebar_tool_order?: string[];
  sidebar_favorites_order?: string[];
  sidebar_hidden?: SidebarHidden;
  sidebar_favorite_sort_orders?: Partial<SidebarFavoriteSortOrders>;
  contact_groups?: ContactGroup[];
  packet_feed_sort?: 'oldest' | 'newest';
  packet_history_sort?: 'oldest' | 'newest';
  mesh_health_page_size?: number;
  date_time_format?: 'auto' | '12h_mdy' | '24h_dmy';
  battery_chemistry?: BatteryChemistry;
  packet_group_by_content?: boolean;
  map_home_mode?: 'auto' | 'home' | 'last';
  map_home_lat?: number | null;
  map_home_lon?: number | null;
  map_home_zoom?: number | null;
  manual_location_first?: boolean;
  channels_kept?: boolean;
  channels_put_back?: boolean;
  channels_put_back_what?: ChannelsPutBackWhat;
  channels_put_back_set?: string;
  keyless_tracker_reports?: boolean;
  los_elevation_source?: LosElevationSource;
  los_custom_tiles_url?: string;
  los_custom_tiles_encoding?: 'terrarium' | 'mapbox';
  los_custom_tiles_max_zoom?: number;
  discovery_blocked_types?: number[];
  discovery_require_location_types?: number[];
  telemetry_interval_hours?: number;
  telemetry_routed_hourly?: boolean;
  telemetry_schedule_minute?: number;
  send_gap_seconds?: number;
  show_mention_ticker?: boolean;
  sound_events?: SoundEvents;
  mention_sound_volume?: number;
  /** Only the fields given change, also inside crt and winter; null clears one. */
  interface_settings?: InterfaceSettings;
  auto_add_mentioned_channels?: boolean;
  chat_parse_pubkeys?: boolean;
  chat_parse_coordinates?: boolean;
  chat_url_previews?: boolean;
  chat_linkify_urls?: boolean;
  registry_sync_url?: string;
  region_sync_url?: string;
  /** Replaces the wordlist sync URL list (backend cap MAX_WORDLIST_SYNC_URLS). */
  wordlist_sync_urls?: string[];
  /** Deprecated single-URL form; prefer wordlist_sync_urls. */
  wordlist_sync_url?: string;
  analyzer_sites?: AnalyzerSite[];
  handy_info?: HandyInfoSettings;
  team_beacon?: TeamBeaconSettings;
  external_map_enabled?: boolean;
  external_map_sync_url?: string;
  analyzer_url?: string;
  external_map_sync_interval_hours?: number;
  external_map_source?: ExternalMapSource;
  backup_to_path_enabled?: boolean;
  backup_destination_path?: string;
  backup_schedule_enabled?: boolean;
  backup_schedule_interval_hours?: number;
  backup_schedule_keep?: number;
  brand_name?: string;
  brand_hidden?: boolean;
  brand_icon?: string;
  openhop_api_url?: string | null;
  openhop_api_token?: string | null;
}

export interface TelemetrySchedule {
  preferred_hours: number;
  effective_hours: number;
  options: number[];
  tracked_count: number;
  max_tracked: number;
  next_run_at: number | null;
  routed_hourly: boolean;
  next_routed_run_at: number | null;
  /** Minute of the UTC hour the scheduler wakes at. */
  schedule_minute: number;
  /** True when that minute comes from the radio's key, false when it was chosen. */
  schedule_minute_auto: boolean;
}

export interface TrackedTelemetryResponse {
  tracked_telemetry_repeaters: string[];
  names: Record<string, string>;
  schedule: TelemetrySchedule;
}

/** Contact type constants (canonical table in AGENTS.md "Contact Types") */
export const CONTACT_TYPE_CLIENT = 1;
export const CONTACT_TYPE_REPEATER = 2;
export const CONTACT_TYPE_ROOM = 3;
export const CONTACT_TYPE_SENSOR = 4;

/**
 * `txt_type` of a stored GRP_DATA (channel datagram) placeholder row. The
 * backend never decodes the blob; the row's text carries chunk metadata only
 * (`[image] id=.. chunks=..` or `[data] type=.. len=.. sha=..`).
 */
export const TXT_TYPE_GROUP_DATA = 0x40;

/**
 * `txt_type` of a command another companion sent to our radio (MeshCore 1.18
 * TXT_TYPE_CLI_COMMAND). Not chat: shown as a compact line, never notified.
 */
export const TXT_TYPE_CLI_COMMAND = 3;

export interface NeighborInfo {
  pubkey_prefix: string;
  name: string | null;
  snr: number;
  last_heard_seconds: number;
}

export interface AclEntry {
  pubkey_prefix: string;
  name: string | null;
  permission: number;
  permission_name: string;
}

export interface CommandResponse {
  command: string;
  response: string;
  sender_timestamp: number | null;
}

// --- Granular repeater endpoint types ---

export interface RepeaterLoginResponse {
  status: string;
  authenticated: boolean;
  message: string | null;
}

export interface RoomClockStatus {
  behind: boolean;
  newest_post_timestamp: number | null;
  advert_timestamp: number | null;
  advert_heard_at: number | null;
}

export interface RepeaterStatusResponse {
  battery_volts: number;
  tx_queue_len: number;
  noise_floor_dbm: number;
  last_rssi_dbm: number;
  last_snr_db: number;
  packets_received: number;
  packets_sent: number;
  airtime_seconds: number;
  /** null for room firmware, which reports post counters instead. */
  rx_airtime_seconds: number | null;
  uptime_seconds: number;
  sent_flood: number;
  sent_direct: number;
  recv_flood: number;
  recv_direct: number;
  flood_dups: number;
  direct_dups: number;
  full_events: number;
  recv_errors: number | null;
  /** Room firmware only: messages posted / posts pushed to members. */
  room_posted?: number | null;
  room_post_pushes?: number | null;
  telemetry_history: TelemetryHistoryEntry[];
}

export interface RepeaterNeighborsResponse {
  neighbors: NeighborInfo[];
  // Total neighbor count reported by the repeater firmware, independent of how many
  // entries were actually returned. Exceeds neighbors.length when a multi-chunk fetch
  // is incomplete. Null on older firmware / failed fetches.
  reported_count?: number | null;
}

export interface RepeaterSignalSample {
  observed_at: number;
  snr: number;
  secs_ago: number | null;
}

export interface SelfSignalSample {
  observed_at: number;
  snr: number;
  rssi: number | null;
}

export interface NeighborHistoryEntry {
  neighbor_pubkey: string;
  repeater_samples: RepeaterSignalSample[];
  self_samples: SelfSignalSample[];
}

export interface RepeaterNeighborHistoryResponse {
  neighbors: NeighborHistoryEntry[];
}

export interface RepeaterAclResponse {
  acl: AclEntry[];
}

export interface RepeaterNodeInfoResponse {
  name: string | null;
  lat: string | null;
  lon: string | null;
  clock_utc: string | null;
  /** Raw reply to `power` (repeater firmware 1.18+). */
  power?: string | null;
  /** Parsed `power` reply: batt_mv, usb, solar_chg, ext, charger; null on older firmware. */
  power_info?: Record<string, string> | null;
}

export interface RepeaterRadioSettingsResponse {
  firmware_version: string | null;
  radio: string | null;
  tx_power: string | null;
  airtime_factor: string | null;
  // Configured duty-cycle limit (e.g. "25.0%"), firmware-derived from airtime_factor.
  // Only present on firmware >= 1.15; null on older nodes.
  duty_cycle_limit: string | null;
  repeat_enabled: string | null;
  flood_max: string | null;
}

/** Result of one structured `set` + `get` read-back from the settings editor. */
export interface RepeaterSettingSetResponse {
  setting: string;
  /** Normalized value that was sent. */
  value: string;
  set_reply: string | null;
  readback: string | null;
  status: 'ok' | 'mismatch' | 'rejected' | 'unverified';
  reboot_required: boolean;
}

export interface RepeaterSettingsReadResponse {
  values: Record<string, string | null>;
}

/** Start a LAN discovery scan (Tools > Network scan). */
export interface LanScanRequest {
  targets: string;
  snmp: boolean;
  snmp_port: number;
  /** null means 'public'. Never stored or returned by the server. */
  community: string | null;
  /** Stock MeshCore WiFi companions drop their connected app when this connects. */
  companion: boolean;
  companion_port: number;
  /** GET a DMC observer's web config status (read-only). */
  webconfig: boolean;
  webconfig_port: number;
}

export interface LanScanSnmpResult {
  kind: 'meshcore' | 'other';
  node_name: string | null;
  firmware_version: string | null;
  uptime_secs: number | null;
  sys_name: string | null;
  sys_descr: string | null;
  error: string | null;
}

export interface LanScanCompanionResult {
  /** false = the port was open but did not answer with the companion protocol. */
  found: boolean;
  /** 1 companion, 2 repeater, 3 room server, 4 sensor */
  adv_type: number | null;
  public_key: string | null;
  name: string | null;
  lat: number | null;
  lon: number | null;
  model: string | null;
  firmware_version: string | null;
  build_date: string | null;
  protocol_version: number | null;
  error: string | null;
}

/** A DMC observer's web config status (GET /api/status, no login). */
export interface LanScanWebconfigResult {
  /** First 8 bytes of the public key, 16 hex. */
  node_id: string;
  name: string | null;
  role: 'repeater' | 'room_server';
  /** 2 repeater, 3 room server */
  adv_type: number;
  firmware_version: string | null;
  build_date: string | null;
  board: string | null;
  mode: 'setup' | 'lan';
  needs_setup: boolean;
  uptime_secs: number | null;
}

export interface LanScanContactMatch {
  public_key: string;
  name: string | null;
  type: number | null;
  matched_by: 'public_key' | 'node_id' | 'name';
  snmp_host: string | null;
  snmp_port: number | null;
}

export interface LanScanHost {
  ip: string;
  snmp: LanScanSnmpResult | null;
  companion: LanScanCompanionResult | null;
  webconfig: LanScanWebconfigResult | null;
  contact: LanScanContactMatch | null;
}

export interface LanScanStatus {
  id: string;
  running: boolean;
  cancelled: boolean;
  error: string | null;
  started_at: number;
  finished_at: number | null;
  total: number;
  done: number;
  snmp: boolean;
  snmp_port: number;
  companion: boolean;
  companion_port: number;
  webconfig: boolean;
  webconfig_port: number;
  /** Left out of the companion check: the radio this instance uses. */
  skipped: string[];
  hosts: LanScanHost[];
}

export interface LanScanSuggestions {
  networks: string[];
  own_radio: string[];
}

/** A status report of a LAN observer; null = not in the message. */
export interface LanStatus {
  status: string | null;
  model: string | null;
  firmware_version: string | null;
  client_version: string | null;
  radio: string | null;
  role: string | null;
  repeat: string | null;
  battery_mv: number | null;
  uptime_secs: number | null;
  noise_floor: number | null;
  tx_air_secs: number | null;
  rx_air_secs: number | null;
  packets_sent: number | null;
  packets_received: number | null;
  recv_errors: number | null;
  errors: number | null;
  queue_len: number | null;
  mqtt_slots_up: number | null;
  mqtt_slots_total: number | null;
}

/** The settings a LAN observer reports about itself. */
export interface LanConfig {
  node_name: string | null;
  advert_interval: number | null;
  flood_advert_interval: number | null;
  radio: {
    freq: number | null;
    bw: number | null;
    sf: number | null;
    cr: number | null;
    tx_power: number | null;
  };
  repeat: { disable_fwd: number | null; flood_max: number | null };
  mqtt: {
    status: number | null;
    packets: number | null;
    raw: number | null;
    /** 0 off, 1 on, 2 only its own adverts. */
    tx: number | null;
    rx: number | null;
    status_interval: number | null;
    filter_interval: number | null;
    iata: string | null;
    slot_presets: string[];
    /** Bit mask of packet types per slot, 0xFFFF = all. */
    slot_filters: number[];
  };
}

/** Packets per rule of an observer's packet filter. Null: not reported, which is not 0. */
export type LanFilterTotals = Record<
  | 'hops'
  | 'rate'
  | 'channel'
  | 'hash'
  | 'malformed'
  | 'advert'
  | 'path'
  | 'sender'
  | 'text'
  | 'age'
  | 'snr'
  /** Kept from the sender and text rules by an exception: relayed, not dropped. */
  | 'allow'
  | 'loop'
  | 'whitelist'
  | 'unscoped'
  | 'multipart'
  | 'advert_time'
  | 'flow'
  | 'key'
  | 'sweep'
  | 'dead'
  | 'forged'
  | 'forged_dm'
  | 'air_gate',
  number | null
>;

/** The packet filter of an observer. Null everywhere: the observer did not report it. */
export interface LanFilter {
  enabled: boolean | null;
  /** The counters say what would have been dropped; nothing was. */
  dryrun: boolean | null;
  uptime_secs: number | null;
  boot_id: number | null;
  air_ms: number | null;
  totals: LanFilterTotals;
  /** `dm`: direct messages too, counted in `forged_dm`. Null: firmware without that option. */
  forged: { listed: number | null; run: number | null; dm: boolean | null };
  /** How many rules there are, and fit. `cut`: messages not every pattern could be tried on. */
  rules: {
    senders: number | null;
    senders_max: number | null;
    texts: number | null;
    texts_max: number | null;
    cut: number | null;
  };
  air_gate: {
    enabled: boolean | null;
    /** Percent of an hour. */
    limit: number | null;
    /** True: it said it has no limit. Null: it said nothing about one. */
    no_limit: boolean | null;
    over: number | null;
  };
}

export interface LanSnapshot<Data> extends LanItem {
  received_at: number;
  /** The observer's own time stamp; null when it had no clock. */
  reported_at: number | null;
  data: Data;
}

/** What came from an observer says so, in the API and here. */
export interface LanItem {
  data_source: 'lan_observer';
}

export interface LanObserver extends LanItem {
  public_key: string;
  name: string;
  color: string | null;
  enabled: boolean;
  /** The radio RTFM-EV itself uses: listed, never read. */
  own_radio: boolean;
  created_at: number;
  last_seen: number | null;
  reported_name: string | null;
  status: LanSnapshot<LanStatus> | null;
  config: LanSnapshot<LanConfig> | null;
  filter: LanSnapshot<LanFilter> | null;
  /** Messages since the server started, the refused ones per reason. */
  accepted: number;
  /** The part of `accepted` that were packets. */
  packets: number;
  rejected: Record<string, number>;
}

/** The broker LAN observers are read from. The password is never returned. */
export interface LanObserverSettings {
  enabled: boolean;
  broker_host: string;
  broker_port: number;
  transport: 'tcp' | 'websockets';
  websocket_path: string;
  username: string;
  use_tls: boolean;
  tls_insecure: boolean;
  topic_prefix: string;
  history_days: number;
  /** Off by default: what the packet filter of the observers dropped. */
  read_filter: boolean;
  /** Off by default: the packets the observers hear and send. */
  read_packets: boolean;
  packet_days: number;
  packet_max_rows: number;
  /** Off by default: look through an observer on the pages that can. */
  viewpoints: boolean;
  /** Off by default: offer to make a contact of a node only an observer heard. */
  add_contacts: boolean;
  /** Off by default: offer to answer a message only an observer heard. */
  reply: boolean;
  password_set: boolean;
}

/** `password` left out keeps the stored one, '' removes it. */
export type LanObserverSettingsUpdate = Omit<LanObserverSettings, 'password_set'> & {
  password?: string;
};

export interface LanObserverLink {
  state: 'off' | 'connecting' | 'connected' | 'error';
  error: string | null;
  error_code: string | null;
  since: number | null;
  last_message_at: number | null;
}

export interface LanObserverOverview {
  settings: LanObserverSettings;
  link: LanObserverLink;
  observers: LanObserver[];
  unlisted: (LanItem & { public_key: string; last_seen: number })[];
  /** Of the radio RTFM-EV itself uses, also while it is not connected. */
  own_keys: string[];
  ignored: Record<string, number>;
  refusals: Record<string, number>;
}

export interface LanStatusSample extends LanItem {
  received_at: number;
  battery_mv: number | null;
  noise_floor: number | null;
  tx_air_secs: number | null;
  rx_air_secs: number | null;
}

/** Packets of one kind in one bucket. Not the shape of our own report, on purpose. */
/** Drops per hour in one stretch of time. Null: not reported. */
export interface LanFilterRate extends LanItem {
  /** Start of the bucket; asking `after` this gives it again, with what came since. */
  bucket: number;
  /** Later than the `time` of the one before: something in between did not compare. */
  start: number;
  time: number;
  /** When the counters last started over, up to `time`; null when this answer has none. */
  reset: number | null;
  /** When the dry run last began or ended with drops around it that are in no `dropped`. */
  switched: number | null;
  /** True: this would have been dropped, and nothing was. */
  dry_run: boolean | null;
  dropped: number | null;
  forged: number | null;
  forged_dm: number | null;
  air_gate: number | null;
}

export interface LanTrafficCell extends LanItem {
  bucket: number;
  payload_type: string;
  route_type: string;
  hash_size: number;
  packets: number;
}

/** What observers heard, per kind and time; each packet once. */
export interface LanTraffic extends LanItem {
  start_ts: number;
  end_ts: number;
  bucket_seconds: number;
  bucket_count: number;
  total_packets: number;
  /** Reports per observer; empty in the extra of a merged view. */
  receptions: Record<string, number>;
  /** Packets stored earlier are still being counted. */
  filling: boolean;
  /** The first hour these observers have counts for, also when before the start. */
  counted_from: number | null;
  /**
   * Packets the extra of a merged view leaves out: our own radio may have had them, but
   * its packets of those hours are no longer all stored. None from `known_from` on.
   */
  unknown: number;
  known_from: number | null;
  cells: LanTrafficCell[];
}

/** A node as one observer heard it, from its adverts. Not a `Contact`, on purpose. */
/** A channel message as one observer heard it. */
export interface LanMessageReport extends LanItem {
  observer: string;
  received_at: number;
  hops: number | null;
  snr: number | null;
  rssi: number | null;
}

/** A channel message observers heard. A stranger typed it: plain text only. */
export interface LanMessage extends LanItem {
  hash: string;
  channel_key: string;
  sender: string | null;
  text: string;
  /** By the sender's clock. */
  sent_at: number;
  /** The first report. */
  received_at: number;
  own_radio: boolean;
  reports: LanMessageReport[];
}

export interface LanMessages extends LanItem {
  /** Newest first. */
  messages: LanMessage[];
  more: boolean;
  filling: boolean;
}

export interface LanNode extends LanItem {
  observer: string;
  node_key: string;
  name: string | null;
  role: number;
  lat: number | null;
  lon: number | null;
  /** The node's own clock in its last advert, and how far it was off when it came in. */
  advert_at: number;
  clock_offset: number;
  /** Fewest relays of its last advert; null for the observer itself. */
  hops: number | null;
  snr: number | null;
  rssi: number | null;
  first_seen: number;
  last_seen: number;
  reports: number;
}

export interface LanNodes extends LanItem {
  /** The last heard first; a row per observer. */
  nodes: LanNode[];
  more: boolean;
  /** Packets stored earlier are still being read. */
  filling: boolean;
}

/** One link in what one observer reported, in the direction it was used. */
export interface LanLink extends LanItem {
  observer: string;
  /** Two hops in a path, the last hop to the observer, or its neighbour report. */
  kind: 'path' | 'heard' | 'neighbour';
  /** A whole key, or the first 1 to 3 bytes of one. */
  from_id: string;
  to_id: string;
  snr: number | null;
  rssi: number | null;
  first_seen: number;
  last_seen: number;
  reports: number;
}

export interface LanLinks extends LanItem {
  /** The most reported first. */
  links: LanLink[];
  more: boolean;
  filling: boolean;
}

/** Adverts of one node, each counted once however many reports there are of it. */
export interface LanAdvertCount extends LanItem {
  node_key: string;
  /** All that heard an advert of it, counted here or not. */
  observers: string[];
  adverts: number;
  /** Of those, heard from the node itself. */
  direct: number;
  first_seen: number;
  last_seen: number;
  /** Fewest relays of any. */
  hops: number;
  /** Bytes per hop in the paths; null without one. */
  hash_size: number | null;
}

/** Worked out from the stored packets, which go back less far than the rest. */
export interface LanAdverts extends LanItem {
  /** From here on every stored report is in it. */
  since: number;
  nodes: LanAdvertCount[];
  more: boolean;
  /** Left out of `extra`, because our own radio may have had them. */
  unknown: number;
  /** Who heard the nodes without a count here: our own radio had their adverts too. */
  also_heard: { data_source: 'lan_observer'; node_key: string; observers: string[] }[];
  filling: boolean;
}

/** What one relay delivered to one observer. */
export interface LanRelay extends LanItem {
  observer: string;
  /** First bytes of the relay's key; null when the sender itself was heard. */
  relay_id: string | null;
  receptions: number;
  packets: number;
  first_arrivals: number;
  only_way: number;
  /** Receptions with an SNR: the weight of the average. */
  measured: number;
  best_snr: number | null;
  avg_snr: number | null;
  best_rssi: number | null;
  /** Null when not measured, and for what came from the senders themselves. */
  frequency: LanRelayFrequency | null;
  last_seen: number;
}

/** How far a relay was beside the observer's own frequency, in Hz; sign as in `LanPacket`. */
export interface LanRelayFrequency extends LanItem {
  measured: number;
  median: number;
  low: number;
  high: number;
}

export interface LanRelayCopy extends LanItem {
  observer: string;
  relay_id: string | null;
  snr: number | null;
  rssi: number | null;
  received_at: number;
}

export interface LanRelayPacket extends LanItem {
  hash: string;
  payload_type: string;
  first_seen: number;
  /** All of them; `copies` has the first ones. */
  reports: number;
  copies: LanRelayCopy[];
}

export interface LanRelays extends LanItem {
  since: number;
  relays: LanRelay[];
  /** The newest packets with more than one report. */
  packets: LanRelayPacket[];
}

/** One packet that went over a link, as one observer reported it. */
export interface LanLinkReport extends LanItem {
  observer: string;
  hash: string;
  payload_type: string;
  kind: 'path' | 'heard';
  from_id: string;
  to_id: string;
  snr: number | null;
  rssi: number | null;
  received_at: number;
}

export interface LanLinkHistory extends LanItem {
  since: number;
  links: LanLink[];
  packets: LanLinkReport[];
  filling: boolean;
}

/** WS `lan_observer`: the link changed, or an observer reported. */
export interface LanObserverEventPayload {
  link?: LanObserverLink;
  observer?: LanObserver;
}

/**
 * A packet as one LAN observer reported it. Not a `RawPacket`, on purpose: only the views
 * in `components/lanPackets` take it, so it cannot be exported, shared or looked up.
 */
export interface LanPacket extends LanItem {
  id: number;
  public_key: string;
  /** Hash of the packet's identity, the same as for our own packets. */
  hash: string;
  /** Heard by the observer, or sent by it. */
  direction: 'rx' | 'tx';
  data: string;
  snr: number | null;
  rssi: number | null;
  score: number | null;
  /** Hz, the observer's own frequency minus that of the transmitter; null: not measured. */
  freq_error: number | null;
  /** When the report reached the server. */
  received_at: number;
  /** The observer's clock when it made the report; null when it had none. */
  reported_at: number | null;
}

export interface LanPacketPage {
  packets: LanPacket[];
  next_cursor: number | null;
}

/** WS `lan_packets`: a stored batch, oldest first; `more` were left out. */
export interface LanPacketsEventPayload {
  receptions: LanPacket[];
  more: number;
}

/** Stored SNMP polling settings of a contact. The community is never returned. */
export interface ContactSnmpConfig {
  public_key: string;
  host: string;
  port: number;
  community_is_default: boolean;
  poll_enabled: boolean;
  poll_interval_minutes: number;
  /** SNMP polls count as telemetry; RF telemetry only runs while SNMP fails. */
  use_as_telemetry?: boolean;
  last_ok_at: number | null;
  last_error: string | null;
  last_error_at: number | null;
  /** Newest stored poll's ntp_synced (config endpoint only); null when not served. */
  ntp_synced?: boolean | null;
  /** The node is on the RF clock sync list (config endpoint only). */
  clock_sync_listed?: boolean;
}

export interface ContactSnmpConfigUpdate {
  host: string;
  port: number;
  /** null keeps the stored community ('public' for a new config). */
  community: string | null;
  poll_enabled: boolean;
  poll_interval_minutes: number;
  use_as_telemetry: boolean;
}

export type SnmpValues = Record<string, number | string | null>;

export interface SnmpPollResponse {
  ok: boolean;
  timestamp: number;
  host: string;
  port: number;
  error: string | null;
  values: SnmpValues | null;
}

export interface SnmpHistoryEntry {
  timestamp: number;
  values: SnmpValues;
}

/** One contact with SNMP set up (Tools > SNMP): settings, outcome, newest stored poll. */
export interface SnmpNodeOverview extends ContactSnmpConfig {
  name: string | null;
  type: number | null;
  latest: SnmpHistoryEntry | null;
}

/** Settings of RTFM-EV's own SNMP agent (read-only SNMPv2c, off by default). */
export interface SnmpAgentSettings {
  enabled: boolean;
  port: number;
  community: string;
}

/** Wardrive plugin (MESHCORE_WARDRIVE): owner admin view of a wardrive account. */
export type WardriveVisibility = 'own' | 'groups' | 'all';

export interface WardriveRadio {
  public_key: string;
  name: string | null;
  added_at: number;
}

export interface WardriveUser {
  id: number;
  username: string;
  visibility: WardriveVisibility;
  disabled: boolean;
  created_at: number;
  radios: WardriveRadio[];
  group_ids: number[];
  obs_count: number;
  /** Unix seconds of the last login, null when never (migration _166). */
  last_login_at?: number | null;
}

export interface WardriveAuditEntry {
  id: number;
  at: number;
  actor_kind: 'owner' | 'driver';
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_kind: string | null;
  target_id: string | null;
  detail: Record<string, unknown> | null;
}

export interface WardriveGroup {
  id: number;
  name: string;
  created_at: number;
  member_ids: number[];
}

/** Stored wardrive receptions and tracks (GET /api/wardrive-admin/data). */
export type { WardriveData } from './wardrive/api';

/** A broker the owner adds for the wardrive page (app/wardrive/brokers.py). */
export interface WardriveBrokerIn {
  id: string;
  name: string;
  url: string;
  auth: 'companion' | 'password';
  username?: string;
  password?: string;
  format: 'wardrive' | 'packets';
  label?: string;
  region?: string;
}

/** A broker as served, with its token audience. */
export interface WardriveBroker extends WardriveBrokerIn {
  audience: string;
  builtin: boolean;
}

/** Owner settings for the wardrive page (GET/PUT /api/wardrive-admin/config). */
export interface WardriveAdminConfig {
  /** The owner's list; null when unset (drivers then get the default). */
  hashtag_channels: string[] | null;
  /** The home radio's hashtag channels whose key follows from the name. */
  default_hashtag_channels: string[];
  /** dB the page adds to every RSSI it colours (-30..30). */
  rssi_calibration_db: number;
  /** DutchMeshCore hunter and wardriver, meshcore-analyzer.eu. */
  builtin_brokers: WardriveBroker[];
  /** The owner's own brokers. */
  brokers: WardriveBrokerIn[];
  /** Region code in the meshcore-analyzer.eu topic. */
  analyzer_region: string;
}

export interface WardriveAdminStatus {
  active: boolean;
  /** True when the main Basic login is off: wardrive users could open the main app. */
  unprotected: boolean;
  page_path: string;
}

export interface SnmpAgentState {
  settings: SnmpAgentSettings;
  running: boolean;
  error: string | null;
  requests: number;
  bad_community: number;
}

export interface SnmpDiscoverAddressResponse {
  status: 'ok' | 'no_address' | 'unsupported' | 'no_reply';
  ip: string | null;
  reply: string | null;
}

export type FleetAssetStatus =
  'in_stock' | 'deployed' | 'maintenance' | 'lost' | 'stolen' | 'retired';

/** What the operator fills in for a fleet asset (Tools > Fleet). */
export interface FleetAssetFields {
  /** 64 hex of the node, when it has one yet. */
  public_key: string | null;
  label: string | null;
  /** The organisation's own serial. */
  org_serial: string | null;
  /** The manufacturer's serial. */
  hw_serial: string | null;
  model: string | null;
  role: string | null;
  wifi_mac: string | null;
  ble_mac: string | null;
  assigned_to: string | null;
  site_name: string | null;
  status: FleetAssetStatus;
  /** The firmware version this device is meant to run. */
  target_firmware: string | null;
  notes: string | null;
}

/** What the node last reported, from stored data only. */
export interface FleetAssetHealth {
  battery_volts: number | null;
  temperature: number | null;
  telemetry_at: number | null;
  firmware_version: string | null;
  firmware_at: number | null;
  firmware_source: 'radio' | 'owner_info' | 'snmp' | null;
}

export type FleetEventManualKind =
  'placement' | 'maintenance' | 'failure' | 'custody' | 'firmware' | 'note';
export type FleetEventKind = FleetEventManualKind | 'status' | 'config_applied';

/** One row of an asset's log. `status` rows are written by the app. */
export interface FleetAssetEvent {
  id: number;
  asset_id: number;
  kind: FleetEventKind;
  occurred_at: number;
  summary: string | null;
  detail: string | null;
  /** Free text: who did it. */
  actor: string | null;
  /** Old and new value of a change the app logged (status, holder). */
  from_value: string | null;
  to_value: string | null;
  created_at: number;
}

export interface FleetAssetEventInput {
  kind: FleetEventManualKind;
  occurred_at?: number;
  summary: string;
  detail?: string | null;
  actor?: string | null;
}

/** Thresholds of the "needs attention" filter. */
export interface FleetSettings {
  silent_hours: number;
  low_battery_volts: number;
}

export interface FleetVaultStatus {
  /** The server runs with MESHCORE_FLEET_VAULT_ENABLED. */
  enabled: boolean;
  initialised: boolean;
  unlocked: boolean;
  idle_seconds: number;
}

export interface FleetVaultSession {
  token: string;
  idle_seconds: number;
}

export type FleetSecretKind =
  'private_key' | 'admin_password' | 'guest_password' | 'ro_password' | 'wifi' | 'other';

/** A stored secret without its value. */
export interface FleetSecret {
  id: number;
  asset_id: number;
  kind: FleetSecretKind;
  label: string | null;
  created_at: number;
  updated_at: number;
}

export interface FleetAuditEntry {
  id: number;
  ts: number;
  action: string;
  asset_id: number | null;
  secret_id: number | null;
  detail: string | null;
  remote_addr: string | null;
  auth_user: string | null;
}

export interface FleetGenerateKeyResult {
  asset: FleetAsset;
  attempts: number;
}

/** The contact with the asset's public key, as stored right now. */
export interface FleetAssetContact {
  name: string | null;
  type: number | null;
  last_seen: number | null;
  /** Manual position when set, else the advertised one. */
  lat: number | null;
  lon: number | null;
}

export interface FleetAsset extends FleetAssetFields {
  id: number;
  created_at: number;
  updated_at: number;
  /** Newest maintenance and failure entry of the asset's log. */
  last_maintenance: number | null;
  last_failure: number | null;
  contact: FleetAssetContact | null;
  /** Null for an asset without a public key. */
  health: FleetAssetHealth | null;
}

export type FleetConfigKind = 'snapshot' | 'desired';
export type FleetConfigProfile = 'stock' | 'dmc_repeater' | 'dmc_observer' | 'companion_v1';

/** A stored config of a fleet asset, without its document. */
export interface FleetConfigSummary {
  id: number;
  asset_id: number;
  kind: FleetConfigKind;
  source: 'file' | 'template' | 'usb_browser' | 'usb_server' | 'webconfig' | 'manual';
  profile: FleetConfigProfile;
  role: string | null;
  firmware_version: string | null;
  label: string | null;
  created_at: number;
  /** Secrets of the document that are in the vault. */
  secrets_stored: number;
  /** Secrets of the document with no stored value. */
  secrets_missing: number;
}

export interface FleetConfig extends FleetConfigSummary {
  /** The device's own file; each secret is `{"$secret": vault id or null}`. */
  document: Record<string, unknown>;
}

export interface FleetConfigImportInput {
  document: unknown;
  kind: FleetConfigKind;
  /** Absent: taken from the sections the file has. */
  profile?: FleetConfigProfile;
  role?: string | null;
  firmware_version?: string | null;
  label?: string | null;
}

export interface FleetConfigImportResult {
  config: FleetConfig;
  secrets_stored: number;
  /** Not kept: the vault is off or locked. */
  secrets_left_out: number;
}

/** One setting a stored config holds and its node reported. */
export interface FleetConfigReportedRow {
  /** Where it sits in the config, e.g. `vars/tx`. */
  path: string;
  configured: string;
  /** The stored reply, as text. */
  reported: string;
  /** When that report was stored; a pane read again with the same values keeps it. */
  reported_at: number;
  source: 'node_info' | 'radio_settings' | 'advert_intervals' | 'owner_info' | 'regions' | 'snmp';
  same: boolean;
}

/** A stored config against the newest stored reports of its node. Stored data only. */
export interface FleetConfigReported {
  status: 'ok' | 'no_public_key' | 'not_a_device_file' | 'nothing_stored';
  rows: FleetConfigReportedRow[];
  /** Settings of the config that could be compared but have no stored report. */
  not_reported: string[];
}

// Plan 32 Phase 3: reading and applying a config over a USB cable in the browser.
// The server plans; the browser only sends the commands (utils/serialCli.ts).

/** Command sent -> the device's reply; null when it did not answer. */
export type FleetDeviceReplies = Record<string, string | null>;

export interface FleetDeviceIdentity {
  public_key: string | null;
  role: string | null;
  firmware_version: string | null;
  board: string | null;
  name: string | null;
}

export interface FleetDeviceReadPreview {
  identity: FleetDeviceIdentity;
  profile: FleetConfigProfile;
  /** Each secret is {"$secret": null}: a preview holds no secret value. */
  document: Record<string, unknown>;
  secrets: number;
  /** `region_cut_off`, `hidden:<key>`. */
  warnings: string[];
}

export interface FleetDeviceReadStep {
  done: boolean;
  commands: string[];
  read: FleetDeviceReadPreview | null;
}

export interface FleetDeviceReadStoreResult extends FleetConfigImportResult {
  identity: FleetDeviceIdentity;
  public_key_set: boolean;
  warnings: string[];
}

export type FleetApplyStepCheck = 'value' | 'reply' | 'public_key';

export interface FleetApplyStep {
  index: number;
  section: 'vars' | 'filter' | 'region' | 'hardware' | 'mqtt';
  path: (string | number)[];
  /** What is sent. For a secret setting this holds the secret value. */
  command: string;
  /** What is shown and logged: a secret value is replaced. */
  display: string;
  secret: boolean;
  reboot: boolean;
  readback: string[];
  expect: unknown;
  check: FleetApplyStepCheck;
}

export interface FleetApplyRow {
  path: (string | number)[];
  status: 'change' | 'same' | 'skip';
  configured: string;
  device: string;
  reason: string | null;
}

export interface FleetApplyPlan {
  identity: FleetDeviceIdentity;
  steps: FleetApplyStep[];
  rows: FleetApplyRow[];
  /** A setting only takes effect after a restart of the device. */
  reboot: boolean;
  /** The device takes the asset's identity (prv.key). */
  rekey: boolean;
  vault: 'off' | 'locked' | 'open';
}

export interface FleetApplyCheck {
  ok: boolean;
  reason: string | null;
  /** The reply as it may be shown; empty for a secret. */
  reply: string;
}

export interface FleetApplyLogResult {
  display: string;
  ok: boolean;
  reply: string;
}

export interface FleetApplyLogInput {
  transport: 'usb_browser' | 'webconfig';
  total: number;
  results: FleetApplyLogResult[];
  stopped_reason: string | null;
  reboot_needed: boolean;
}

// Plan 32 Phase 4: an observer's web config over the LAN. The server talks
// to the node; the browser only gives the address and runs the steps in turn.

export interface FleetLanStatus {
  mode: string | null;
  name: string | null;
  /** The first 8 bytes of the node's public key. */
  node_id: string | null;
  fw: string | null;
  role: string | null;
  board: string | null;
}

export interface FleetLanReadResult {
  status: FleetLanStatus;
  /** Each secret is {"$secret": null}: a preview holds no secret value. */
  document: Record<string, unknown>;
  secrets: number;
  /** The import answer when the read was stored. */
  stored: FleetConfigImportResult | null;
}

export interface FleetWebconfigToggleResult {
  reply: string;
  /** The LAN address the node gave when it started. */
  host: string | null;
}

export interface FleetConfigExport {
  document: Record<string, unknown>;
  secrets_included: number;
  /** Their keys are not in the document. */
  secrets_left_out: number;
}

export type FleetConfigVariableType = 'text' | 'number' | 'boolean';

export interface FleetConfigVariable {
  name: string;
  description: string;
  default: string;
  type: FleetConfigVariableType;
}

/** What is edited of a config template. */
export interface FleetConfigTemplateFields {
  name: string;
  description: string | null;
  profile: FleetConfigProfile;
  role: string | null;
  /** A config document with `{{name}}` variables and no secret value. */
  document: Record<string, unknown>;
  variables: FleetConfigVariable[];
}

export interface FleetConfigTemplate extends FleetConfigTemplateFields {
  id: number;
  created_at: number;
  updated_at: number;
}

export interface FleetAssetsFromContactsResponse {
  created: FleetAsset[];
  /** Keys that already had an asset, are no contact, or repeat. */
  skipped: number;
}

export interface RepeaterAdvertIntervalsResponse {
  advert_interval: string | null;
  flood_advert_interval: string | null;
}

export interface RepeaterOwnerInfoResponse {
  owner_info: string | null;
  firmware_version: string | null;
  name: string | null;
  guest_password: string | null;
  stored_owner_info?: string | null;
  owner_info_updated?: boolean;
}

export interface RepeaterRegionEntry {
  name: string;
  depth: number;
  flood_allowed: boolean;
  is_home: boolean;
}

export interface RepeaterRegionsResponse {
  regions: RepeaterRegionEntry[];
  raw: string | null;
  truncated: boolean;
  /** 'cli' = full admin hierarchy; 'anon' = guest flood-allowed names only. */
  source: 'cli' | 'anon' | null;
}

export interface LppSensor {
  channel: number;
  type_name: string;
  value: number | Record<string, number>;
}

export interface RepeaterLppTelemetryResponse {
  sensors: LppSensor[];
}

export interface ContactTelemetryResponse {
  sensors: LppSensor[];
  fetched_at: number;
  telemetry_history: TelemetryHistoryEntry[];
}

/** Compact latest-telemetry snapshot per node for the map overlay. */
export interface LatestTelemetry {
  /** Time of the reading `source` describes (the battery one when there is one). */
  timestamp: number;
  battery_volts?: number | null;
  /** LPP (outside) temperature and when it was read. */
  temperature?: number | null;
  temperature_at?: number | null;
  /** Chip temperature from SNMP; not an outside reading. */
  mcu_temperature?: number | null;
  mcu_temperature_at?: number | null;
  source: 'repeater' | 'contact' | 'snmp';
}

export interface TrackedTelemetryContactsResponse {
  tracked_telemetry_contacts: string[];
  names: Record<string, string>;
  schedule: TelemetrySchedule;
}

export type PaneName =
  | 'status'
  | 'nodeInfo'
  | 'neighbors'
  | 'acl'
  | 'radioSettings'
  | 'advertIntervals'
  | 'ownerInfo'
  | 'lppTelemetry'
  | 'regions'
  | 'mma';

export interface PaneState {
  loading: boolean;
  attempt: number;
  error: string | null;
  fetched_at?: number | null;
}

export interface TelemetryLppSensor {
  channel: number;
  type_name: string;
  value: number;
}

export interface TelemetryHistoryEntry {
  timestamp: number;
  data: Record<string, number> & { lpp_sensors?: TelemetryLppSensor[] };
}

export interface PushSubscriptionInfo {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  created_at: number;
  last_success_at: number | null;
  failure_count: number;
}

export interface TraceResponse {
  remote_snr: number | null;
  local_snr: number | null;
  path_len: number;
}

/** One direct trace in an antenna test. `replied` false = no trace response heard. */
export interface AntennaTestAttempt {
  replied: boolean;
  remote_snr: number | null;
  local_snr: number | null;
}

/** One node's trace attempts, as the browser sends them to be saved. */
export interface AntennaTestNodeResult {
  public_key: string;
  name: string | null;
  distance_km: number | null;
  attempts: AntennaTestAttempt[];
}

export interface AntennaTestRunCreate {
  antenna: string;
  notes: string;
  radio_public_key: string | null;
  radio_name: string | null;
  traces_per_node: number;
  started_at: number;
  finished_at: number;
  results: AntennaTestNodeResult[];
}

export interface AntennaTestSnrStats {
  avg: number | null;
  min: number | null;
  max: number | null;
}

export interface AntennaTestNodeStats {
  public_key: string;
  name: string | null;
  distance_km: number | null;
  attempts: number;
  replies: number;
  reply_rate: number;
  /** How well the node heard us (our transmit side). */
  remote_snr: AntennaTestSnrStats;
  /** How well we heard the node (our receive side). */
  local_snr: AntennaTestSnrStats;
}

export interface AntennaTestSummary {
  nodes: number;
  nodes_replied: number;
  attempts: number;
  replies: number;
  reply_rate: number;
  remote_snr_avg: number | null;
  local_snr_avg: number | null;
}

export interface AntennaTestRunSummary {
  id: number;
  antenna: string;
  notes: string;
  radio_public_key: string | null;
  radio_name: string | null;
  traces_per_node: number;
  started_at: number;
  finished_at: number;
  summary: AntennaTestSummary;
}

export interface AntennaTestRunDetail extends AntennaTestRunSummary {
  nodes: AntennaTestNodeStats[];
}

export interface RadioTraceNode {
  role: 'repeater' | 'custom' | 'local';
  public_key: string | null;
  name: string | null;
  observed_hash: string | null;
  snr: number | null;
}

export type TraceRecordBoard =
  | 'longest_distance'
  | 'farthest_node'
  | 'longest_leg'
  | 'most_hops'
  | 'weakest_link'
  | 'largest_loop';

/** One hop of a stored trace; `snr` is how well it heard the node before it. */
export interface CompletedTraceHop {
  public_key: string | null;
  hash: string | null;
  name: string | null;
  snr: number | null;
  lat: number | null;
  lon: number | null;
}

/** A trace that came home, hops in travel order (out and back). */
export interface CompletedTrace {
  id: number;
  completed_at: number;
  source: 'path' | 'direct';
  radio_public_key: string | null;
  radio_name: string | null;
  radio_lat: number | null;
  radio_lon: number | null;
  hop_hash_bytes: number;
  hops: CompletedTraceHop[];
  home_snr: number | null;
}

export interface TraceRecord {
  board: TraceRecordBoard;
  /** km, km², hops or dB, by board. */
  value: number;
  trace: CompletedTrace;
  /** 0-based leg the record is about: leg N ends at hop N, the last one at the radio. */
  leg: number | null;
  /** 0-based hop the record is about. */
  hop: number | null;
}

export interface TraceRecords {
  trace_count: number;
  unplaced_count: number;
  repeated_link_count: number;
  records: TraceRecord[];
}

export interface RadioTraceHopRequest {
  public_key?: string | null;
  hop_hex?: string | null;
}

export interface RadioTraceResponse {
  path_len: number;
  timeout_seconds: number;
  nodes: RadioTraceNode[];
}

export interface PathDiscoveryRoute {
  path: string;
  path_len: number;
  path_hash_mode: number;
}

export interface PathDiscoveryResponse {
  contact: Contact;
  forward_path: PathDiscoveryRoute;
  return_path: PathDiscoveryRoute;
}

export interface UnreadCounts {
  counts: Record<string, number>;
  mentions: Record<string, boolean>;
  last_message_times: Record<string, number>;
  last_read_ats: Record<string, number | null>;
  /** stateKey -> id of the oldest unread message. Locates the unread divider. */
  first_unread_ids: Record<string, number | null>;
}

/** Newest shown message of one conversation (`GET /read-state/previews`). */
export interface ConversationPreview {
  message_id: number;
  /** Message text as stored, cut to 100 characters (a channel row keeps its "Sender: " prefix). */
  text: string;
  sender_name: string | null;
  outgoing: boolean;
  received_at: number;
}

export interface ConversationPreviews {
  /** stateKey -> newest shown message. Channels without a stored key are left out. */
  previews: Record<string, ConversationPreview>;
}

interface BusyChannel {
  channel_key: string;
  channel_name: string;
  message_count: number;
}

interface ContactActivityCounts {
  last_hour: number;
  last_24_hours: number;
  last_week: number;
}

/** One measured direct link of a node (GET /api/reach/measured-links, app/routers/reach.py). */
export interface ReachMeasuredLink {
  /** The other end: a full key, or a key prefix the server could not resolve. */
  peer: string;
  peer_is_prefix: boolean;
  /** 'edges' (link_edge_events) or 'traffic' (link_signal 0-hop adverts); null: neighbour report only. */
  source: 'edges' | 'traffic' | null;
  rssi_samples: number;
  rssi_mean: number | null;
  snr_samples: number;
  snr_mean: number | null;
  /** SNR from a repeater's neighbour list, either end. */
  neighbour_snr_samples: number;
  neighbour_snr_mean: number | null;
  last_seen: number;
}

export interface ReachMeasuredLinks {
  node: string;
  /** The window: measurements of the last this many days. */
  days: number;
  since: number;
  links: ReachMeasuredLink[];
}

/** What a link of Link walk is known from (app/services/link_walk.py). */
export type LinkEvidenceKind = 'signal' | 'trace' | 'neighbours' | 'relay' | 'route';

export interface LinkWalkNode {
  /** Full key, or only a key prefix when `is_prefix`. */
  pubkey: string;
  is_prefix: boolean;
  name: string | null;
  kind: 'self' | 'contact' | 'external' | 'unknown';
  type: number | null;
  lat: number | null;
  lon: number | null;
}

export interface LinkWalkLink {
  peer: LinkWalkNode;
  snr: number | null;
  distance_km: number | null;
  last_seen: number | null;
  evidence: {
    kind: LinkEvidenceKind;
    count: number;
    snr: number | null;
    last_seen: number | null;
  }[];
}

/** Observed links of one node, strongest first (GET /api/links/{node}). */
export interface LinkWalk {
  node: LinkWalkNode;
  days: number;
  since: number;
  links: LinkWalkLink[];
}

export interface NoiseFloorSample {
  timestamp: number;
  noise_floor_dbm: number;
}

export interface NoiseFloorHistoryStats {
  sample_interval_seconds: number;
  coverage_seconds: number;
  latest_noise_floor_dbm: number | null;
  latest_timestamp: number | null;
  samples: NoiseFloorSample[];
}

export interface BatterySample {
  timestamp: number;
  battery_mv: number;
}

export interface AirtimeSample {
  timestamp: number;
  tx_pct: number;
  rx_pct: number;
  /** Radio RX errors in this bin (delta of the firmware v1.12+ counter); null when unknown. */
  rx_errors?: number | null;
}

export interface RawFeedStatItem {
  label: string;
  count: number;
  share: number;
}

export interface RawFeedHistoricalStats {
  packet_count: number;
  decrypted_count: number;
  undecrypted_count: number;
  decrypt_rate: number;
  path_bearing_count: number;
  path_bearing_rate: number;
  distinct_paths: number;
  average_rssi: number | null;
  best_rssi: number | null;
  payload_breakdown: RawFeedStatItem[];
  route_breakdown: RawFeedStatItem[];
  hop_profile: RawFeedStatItem[];
  hop_byte_width_profile: RawFeedStatItem[];
  rssi_buckets: RawFeedStatItem[];
  median_rssi: number | null;
  /** Ten equal bins over the range, like the live chart. */
  timeline: RawFeedTimelineBin[];
  unique_sources: number;
  strongest_neighbors: RawFeedNeighbor[];
  most_active_neighbors: RawFeedNeighbor[];
  newest_neighbors: RawFeedNeighbor[];
}

export interface RawFeedTimelineBin {
  start_ts: number;
  total: number;
  counts_by_type: Record<string, number>;
}

export interface RawFeedNeighbor {
  key: string;
  label: string;
  count: number;
  best_rssi: number | null;
  last_seen: number;
}

export interface BatteryHistoryStats {
  sample_interval_seconds: number;
  coverage_seconds: number;
  latest_battery_mv: number | null;
  latest_timestamp: number | null;
  samples: BatterySample[];
}

interface PacketsPerHourBucket {
  timestamp: number;
  count: number;
}

/**
 * Regional flood-scope adoption over the last 24h. Two views with different
 * denominators that will not agree - traffic spans all channels including
 * undecryptable ones (so it carries a false-positive floor from corrupt RF
 * captures), while senders requires decryption and is therefore noise-free but
 * limited to channels we hold keys for.
 */
export interface RegionScopeStats {
  total_messages: number;
  scoped_messages: number;
  scoped_pct: number;
  /** Estimated false positives in scoped_messages. At or below this = not adoption. */
  false_positive_floor: number;
  total_senders: number;
  scoped_senders: number;
  scoped_senders_pct: number;
}

export interface MqttBrokerStats {
  config_id: string;
  name: string;
  /** mqtt_private | mqtt_community | mqtt_ha */
  type: string;
  /** connected | disconnected | error */
  status: string;
  last_error: string | null;
  messages_published: number;
  publish_failures: number;
  reconnects: number;
  /** Packets waiting while the broker cannot be reached (community MQTT). */
  queued?: number;
  /** Waiting packets dropped because the queue was full. */
  queue_dropped?: number;
}

export type NewNodesWindow = '24h' | '7d' | '30d' | 'all';

export interface NewNodeBucket {
  start: number;
  end: number;
  count: number;
}

export interface NewNodesResponse {
  window: NewNodesWindow;
  bucket: 'hour' | 'day' | 'week' | 'month';
  timezone: string;
  total: number;
  buckets: NewNodeBucket[];
  peak: { start: number; count: number; names: string[] } | null;
}

export interface NewNode {
  public_key: string;
  name: string | null;
  type: number;
  first_seen: number;
}

export interface StatisticsResponse {
  busiest_channels_24h: BusyChannel[];
  contact_count: number;
  repeater_count: number;
  channel_count: number;
  total_packets: number;
  decrypted_packets: number;
  undecrypted_packets: number;
  total_dms: number;
  total_channel_messages: number;
  total_outgoing: number;
  contacts_heard: ContactActivityCounts;
  repeaters_heard: ContactActivityCounts;
  known_channels_active: ContactActivityCounts;
  path_hash_width_24h: {
    total_packets: number;
    single_byte: number;
    double_byte: number;
    triple_byte: number;
    single_byte_pct: number;
    double_byte_pct: number;
    triple_byte_pct: number;
  };
  region_scope_24h: RegionScopeStats;
  packets_per_hour_72h: PacketsPerHourBucket[];
  noise_floor_24h: NoiseFloorHistoryStats;
  mqtt_brokers: MqttBrokerStats[];
}

// --- OpenHop config pane (Surface B) ---
export interface OpenHopConfigExport {
  success: boolean;
  data?: { meta?: Record<string, unknown>; config?: Record<string, unknown> };
  error?: string;
}
export interface OpenHopValidateResult {
  success: boolean;
  data?: {
    valid: boolean;
    blocked_restart?: boolean;
    errors: { path: string; message: string }[];
    warnings: { path: string; message: string }[];
    summary?: { error_count: number; warning_count: number };
    message?: string;
  };
  error?: string;
}
export interface OpenHopModeResult {
  success: boolean;
  mode?: string;
  persisted?: boolean;
  error?: string;
}
export interface OpenHopRadioResult {
  success: boolean;
  data?: {
    applied?: string[];
    live_update?: boolean;
    restart_required?: boolean;
    message?: string;
  };
  error?: string;
}
export interface OpenHopImportResult {
  success: boolean;
  message?: string;
  sections_updated?: string[];
  saved?: boolean;
  restart_required?: boolean;
  error?: string;
}
export interface OpenHopRestartResult {
  success: boolean;
  message?: string;
  error?: string;
}
export interface OpenHopHardwareOption {
  key: string;
  name: string;
  description?: string;
  config?: Record<string, unknown>;
}
export interface OpenHopRadioPreset {
  title: string;
  description?: string;
  frequency?: string;
  spreading_factor?: string;
  bandwidth?: string;
  coding_rate?: string;
}

// OpenHop OTA update (Surface B). Status is a FLAT envelope (fields at top level).
export interface OpenHopUpdateStatus {
  success: boolean;
  current_version?: string;
  latest_version?: string | null;
  has_update?: boolean;
  channel?: string;
  last_checked?: string | null;
  state?: 'idle' | 'checking' | 'installing' | 'complete' | 'error';
  error?: string | null;
  rate_limit_until?: string | null;
  message?: string;
}
export interface OpenHopUpdateChannels {
  success: boolean;
  channels: string[];
  current_channel: string;
}
export interface OpenHopChangelogCommit {
  sha: string;
  short_sha: string;
  title: string;
  body: string;
  author: string;
  date: string;
  url: string;
}
export interface OpenHopChangelog {
  success: boolean;
  channel: string;
  installed: string;
  latest: string;
  commits: OpenHopChangelogCommit[];
}
/** An event from the OTA install-progress SSE stream. */
export type OpenHopUpdateEvent =
  | { type: 'connected'; message: string }
  | { type: 'line'; line: string }
  | { type: 'status'; state: string }
  | { type: 'done'; state: string; error?: string | null }
  | { type: 'keepalive' };

// OpenHop CAD calibration (Surface B). Meaningful metrics require real RF hardware.
export interface OpenHopCadResult {
  success: boolean;
  data?: {
    det_peak?: number;
    det_min?: number;
    cad_symbol_num?: number;
    cad_timeout_ms?: number;
    apply_live?: boolean;
    samples?: number;
    attempts?: number;
    detections?: number;
    non_detections?: number;
    timeouts?: number;
    errors?: number;
    cad_done_count?: number;
    detection_rate?: number;
    detected?: boolean;
  };
  error?: string;
}
export interface OpenHopCadManualCheckParams {
  samples?: number;
  det_peak?: number;
  det_min?: number;
  cad_symbol_num?: number;
  cad_timeout_ms?: number;
  apply_live?: boolean;
}

// OpenHop system/hardware (Surface B). psutil-nested; every field optional.
export interface OpenHopHardwareData {
  cpu?: {
    usage_percent?: number;
    count?: number;
    frequency?: number;
    load_avg?: { '1min'?: number; '5min'?: number; '15min'?: number };
  };
  memory?: { total?: number; available?: number; used?: number; usage_percent?: number };
  disk?: { total?: number; used?: number; free?: number; usage_percent?: number };
  system?: { uptime?: number; boot_time?: number; os?: string; kernel?: string };
  [k: string]: unknown;
}
export interface OpenHopHardwareStats {
  success: boolean;
  data?: OpenHopHardwareData;
  error?: string;
}
export interface OpenHopAnalyticsResult {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

// OpenHop transport keys + neighbor scopes (Surface B).
export interface OpenHopTransportKey {
  id?: string | number;
  name?: string;
  flood_policy?: string;
  [k: string]: unknown;
}
export interface OpenHopTransportKeys {
  success: boolean;
  data?: OpenHopTransportKey[] | Record<string, OpenHopTransportKey>;
  count?: number;
  error?: string;
}
export interface OpenHopNeighborScopeRecord {
  scopes?: string;
  status?: string;
  queried_at?: number | null;
  responded_at?: number | null;
}
export interface OpenHopNeighborScopes {
  success: boolean;
  count?: number;
  served?: { scopes?: string };
  data?: Record<string, OpenHopNeighborScopeRecord>;
  error?: string;
}

// OpenHop MQTT config (Surface B). update forwards only the fields the user sets.
export interface OpenHopMqttConfigBody {
  iata_code?: string;
  status_interval?: number;
  owner?: string;
  email?: string;
  neighbors?: Record<string, unknown>;
  brokers?: Record<string, unknown>[];
}
export interface OpenHopMqttStatus {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
}

export type BackupFileKind = 'auto' | 'manual' | 'pre-restore' | 'other';

export interface BackupFile {
  name: string;
  size_bytes: number;
  modified_at: number;
  kind: BackupFileKind;
}

export interface BackupFilesResponse {
  enabled: boolean;
  path: string;
  files: BackupFile[];
  error: string | null;
}

export interface PendingRestore {
  source: 'upload' | 'server' | string;
  original_name: string;
  size_bytes: number;
  schema_version: number | null;
  staged_at: number;
}

export interface RestoreResult {
  ok: boolean;
  applied_at: number;
  source: string;
  original_name: string;
  pre_restore_snapshot: string | null;
  schema_version: number | null;
  error: string | null;
}

export interface RestoreStatus {
  pending: PendingRestore | null;
  last_result: RestoreResult | null;
}

/* ── Home Assistant add-on: import from the RemoteTerm add-on ── */

export interface HaInstalledAddon {
  slug: string;
  name: string;
}

export interface HaBackup {
  backup_slug: string;
  backup_name: string;
  created: string;
  addon_slug: string;
  addon_name: string;
  protected: boolean;
}

export interface HaImportStatus {
  installed: HaInstalledAddon[];
  backups: HaBackup[];
  database_empty: boolean;
}
/* ── Host repeater (plan 29): RTFM-EV as the repeater, shadow mode only ── */

export type HostRepeaterLoopDetect = 'off' | 'minimal' | 'moderate' | 'strict';
export type HostRepeaterAclBypass = 'off' | 'contacts' | 'favorites';

export interface HostRepeaterTypeLimits {
  hops_max: number;
  rate_limit: number;
  rate_secs: number;
  soft: number;
}

/** A channel name (matched on its key) or a hash byte; the other one is empty. */
export interface HostRepeaterBlockedChannel {
  hash: string;
  label: string;
  name: string;
  /** Match a name on its hash byte alone, without the key. */
  hash_only: boolean;
}

/** DMC filter sender / text rule: secs 0 = block, else throttle; prob = share decided. */
export interface HostRepeaterFilterRule {
  pattern: string;
  secs: number;
  prob: number;
}

/** DMC filter allow exception; an empty channel means every channel the rules read. */
export interface HostRepeaterFilterAllow {
  pattern: string;
  channel: string;
}

/** One host repeater region map entry (firmware RegionEntry); name without '#'. */
export interface HostRepeaterRegion {
  name: string;
  /** Parent region name; null = child of the wildcard '*'. */
  parent: string | null;
  deny_flood: boolean;
}

export interface HostRepeaterSettings {
  admin_enabled: boolean;
  shadow_enabled: boolean;
  auto_rearm_after_reconnect: boolean;
  tx_delay_factor: number;
  direct_tx_delay_factor: number;
  max_tx_delay_ms: number;
  max_forward_latency_ms: number;
  preamble_symbols: number;
  /** Repeater `rxdelay`: weak floods wait (base ^ (0.85 - score) - 1) x airtime before being judged; 0 = off. */
  rx_delay_base: number;
  /** OpenHop `use_score_for_tx`: strong receptions get a shorter random retransmit delay. */
  use_score_for_tx: boolean;
  duty_cycle_enforced: boolean;
  max_airtime_per_minute_ms: number;
  flood_max: number;
  flood_max_unscoped: number;
  flood_max_advert: number;
  loop_detect: HostRepeaterLoopDetect;
  unscoped_flood_allow: boolean;
  regions: HostRepeaterRegion[];
  home_region: string | null;
  seen_ttl_seconds: number;
  filter_enabled: boolean;
  filter_acl_bypass: HostRepeaterAclBypass;
  filter_min_hash_bytes: number;
  filter_malformed: boolean;
  filter_types: Record<string, HostRepeaterTypeLimits>;
  filter_channels: HostRepeaterBlockedChannel[];
  /** DMC filter dry-run: count drops but still forward. */
  filter_dryrun: boolean;
  /** Per-origin advert window in hours (0 = off). */
  filter_advert_hours: number;
  /** Blocked path prefixes, upper-case hex (1-4 bytes). */
  filter_paths: string[];
  /** Match the path prefixes on the first N hops only (0 = any hop). */
  filter_path_first: number;
  /** Made-up hops: 2- or 3-byte hashes, upper-case hex. */
  filter_forged_hops: string[];
  /** How many hops from the start of the path must all be on that list. */
  filter_forged_run: number;
  /** The same rule for flooded direct messages. */
  filter_forged_dm: boolean;
  /** Stop forwarding channel traffic and adverts from a neighbour over the airtime limit. */
  filter_air_gate: boolean;
  /** Percent of an hour, 0 = the legal limit of the frequency. */
  filter_air_limit: number;
  /** Block (`secs` 0) or slow down nodes by the start of their public key. */
  filter_keys: HostRepeaterKeyRule[];
  /** A packet budget per conversation. */
  filter_flow: boolean;
  /** Direct packets go through the conversation and login checks too. */
  filter_flow_direct: boolean;
  /** How many times the budget a conversation with a contact gets. */
  filter_flow_acl: number;
  filter_flow_classes: Record<HostRepeaterFlowClass, HostRepeaterFlowLimits>;
  /** Nodes one key may log in to per window (0 = off). */
  filter_sweep_targets: number;
  filter_sweep_minutes: number;
  /** Requests without an answer before they wait (0 = off). */
  filter_dead_requests: number;
  filter_dead_minutes: number;
  /** Drop floods with the same 2- or 3-byte repeater hash twice in the path. */
  filter_loop_check: boolean;
  /** Hop limit per packet type for floods without a region; a missing type is off. */
  filter_unscoped_hops: Record<string, number>;
  /** Drop adverts older than the node's last relayed one, or stamped too far ahead. */
  filter_advert_time: boolean;
  filter_advert_skew_minutes: number;
  /** Relay group packets on the listed channels only (no effect while the list is empty). */
  filter_whitelist_enabled: boolean;
  filter_whitelist: HostRepeaterBlockedChannel[];
  /** Group packets a day an unlisted channel may still send (0 = none). */
  filter_whitelist_limit: number;
  /** UTC hour of the daily check of that limit. */
  filter_whitelist_limit_hour: number;
  filter_sender_rules: HostRepeaterFilterRule[];
  filter_text_rules: HostRepeaterFilterRule[];
  /** Senders the sender / text rules let through. */
  filter_allow: HostRepeaterFilterAllow[];
  /** Channels the content rules may read besides Public: #names, or labels with a key. */
  filter_watch: string[];
  /** Key per private watched channel. The server only returns '', "a key is set";
   * sending '' back keeps the stored key. */
  filter_watch_keys: Record<string, string>;
  /** Floods heard below this SNR (dB) are not forwarded (null = off). */
  filter_snr_min: number | null;
  /** Drop group texts older than this many minutes (0 = off). */
  filter_age_minutes: number;
  /** Neighbour poll (transmits): zero-hop discover + region request per neighbour. */
  neighbor_poll_enabled: boolean;
  neighbor_poll_interval_hours: number;
  /** Per-node advert token bucket (OpenHop advert_rate_limit). */
  advert_limiter_enabled: boolean;
  advert_bucket_capacity: number;
  advert_refill_tokens: number;
  advert_refill_interval_seconds: number;
  advert_min_interval_seconds: number;
  dc_gate_enabled: boolean;
  /** Region gate: % of the last 60 s spent transmitting above which regions close. */
  dc_gate_duty_threshold: number;
  dc_gate_duty_hysteresis: number;
  /** Armed mode: refuse to arm below this sub-band duty-cycle limit (%). */
  arm_min_sub_band_percent: number;
  /** Armed mode: forwards held on the host waiting for their delay. */
  max_pending_forwards: number;
  /** Armed mode: forwards handed to the firmware and not yet assumed transmitted. */
  max_in_flight: number;
  policy: OpenHopPolicyEngine;
}

export type HostRepeaterArmBlocker =
  | 'env_switch_off'
  | 'admin_switch_off'
  | 'radio_disconnected'
  | 'identity_unknown'
  | 'raw_send_unsupported'
  | 'firmware_repeat_on'
  | 'openhop'
  | 'frequency_unknown'
  | 'sub_band_below_minimum'
  | 'temp_radio_session';

export type HostRepeaterMode = 'off' | 'shadow' | 'armed';

/** Why the repeater last left armed mode (`disarm_reason`). */
export type HostRepeaterDisarmReason =
  | 'user'
  | 'radio_disconnected'
  | 'firmware_repeat_on'
  | 'identity_changed'
  | 'radio_settings_changed'
  | 'send_errors'
  | 'duty_cycle_exceeded'
  | 'queue_stuck'
  | 'shutdown';

export interface HostRepeaterCapabilities {
  connected: boolean;
  identity_known: boolean;
  firmware_ver_code: number | null;
  raw_send_supported: boolean | null;
  firmware_repeat: boolean | null;
  openhop: boolean;
  freq_mhz: number | null;
  sub_band_limit_percent: number | null;
  arm_blockers: HostRepeaterArmBlocker[];
}

export interface HostRepeaterState {
  version: number;
  settings: HostRepeaterSettings;
  state: HostRepeaterMode;
  env_enabled: boolean;
  /** Unix seconds the repeater was armed; null unless armed. */
  armed_since: number | null;
  disarm_reason: HostRepeaterDisarmReason | string | null;
  /** Disarmed by a radio disconnect and will re-arm on reconnect (opt-in). */
  rearm_pending: boolean;
  capabilities: HostRepeaterCapabilities;
}

/** WS `host_repeater`: settings or state changed in some browser. */
export interface HostRepeaterEventPayload {
  version: number;
  settings: HostRepeaterSettings;
  state: HostRepeaterMode;
  env_enabled: boolean;
  armed_since?: number | null;
  disarm_reason?: string | null;
  rearm_pending?: boolean;
}

/** Armed-mode sender statistics (`stats.tx`). */
export interface HostRepeaterTxStats {
  armed: boolean;
  armed_since: number | null;
  disarm_reason: string | null;
  rearm_pending: boolean;
  queued: number;
  in_flight: number;
  sent: number;
  sent_airtime_ms: number;
  send_errors: number;
  table_full: number;
  dropped_queue_full: number;
  dropped_too_late: number;
  dropped_lock_busy: number;
  dropped_disarmed: number;
  lock_retries: number;
  last_error: string | null;
  last_sent_at: number | null;
}

export interface HostRepeaterValidateResult {
  valid: boolean;
  errors: HostRepeaterValidationIssue[];
}

/** `code` is the error type; the `filter_*` ones are translated with `value`. */
export interface HostRepeaterValidationIssue {
  loc: string;
  msg: string;
  code?: string;
  value?: string | null;
}

export interface HostRepeaterPercentiles {
  count: number;
  p50: number | null;
  p95: number | null;
  p99: number | null;
  max: number | null;
}

export interface HostRepeaterDecision {
  ts: number;
  payload_type: string;
  route_type: number | null;
  hop_count: number | null;
  forward: boolean;
  reason: string;
  rx_len: number;
  forwarded_len: number | null;
  priority: number | null;
  delay_ms: number | null;
  airtime_ms: number | null;
  latency_ms: number;
  /** Score-based receive hold applied before this frame was judged (null = none). */
  rx_delay_ms?: number | null;
  score?: number | null;
  policy_rule_id: string | null;
  policy_action: string | null;
  /** Filter dry-run: the reason this forwarded flood would have been dropped for. */
  filter_dryrun?: string | null;
  packet_hash: string;
}

export interface HostRepeaterFilterRuleStats extends HostRepeaterFilterRule {
  drops: number;
  pass: number;
}

/** DMC filter counters (`stats.filter`), the same shape as the observer `filter` topic. */
/** Requests and answers, direct messages and paths, channel messages, logins. */
export type HostRepeaterFlowClass = 'req' | 'conv' | 'group' | 'anon';

export interface HostRepeaterFlowLimits {
  /** Packets in a row, 0 = no limit. */
  burst: number;
  /** Seconds until an empty budget is full again. */
  secs: number;
}

export interface HostRepeaterKeyRule {
  /** 8 to 16 upper-case hex digits. */
  prefix: string;
  /** 0 = block, else one packet per this many seconds. */
  secs: number;
}

export interface HostRepeaterFilterStats {
  enabled: boolean;
  dryrun: boolean;
  totals: Record<string, number>;
  air_ms: number;
  dryrun_hits: number;
  hops: Record<string, number>;
  rate: Record<string, number>;
  hash: { size: Record<string, number>; top_types: Record<string, number> };
  malformed: Record<string, number>;
  channels: { hash: string; name: string; drops: number }[];
  top_sources: { hash: string; drops: number }[];
  advert: {
    window_h: number;
    cache: number;
    cache_size: number;
  };
  advert_time?: { enabled: boolean; skew_mins: number; replay: number; future: number };
  loop?: { enabled: boolean; types: Record<string, number> };
  /** `later`: floods with a blocked prefix past the first hops, so relayed. */
  path_first?: { hops: number; later: number };
  /** `drops`: channel floods only; the direct messages are in `dm_drops`. */
  forged?: { listed: number; run: number; drops: number; dm: boolean; dm_drops: number };
  /** Airtime received per neighbour in the past hour, busiest first; `limit` in percent of
   * an hour, null when the frequency has none. */
  air?: {
    enabled: boolean;
    limit: number | null;
    over: number;
    drops: number;
    neighbours: { hash: string; used_ms: number; over: boolean }[];
  };
  keys?: (HostRepeaterKeyRule & { drops: number })[];
  flow?: {
    enabled: boolean;
    direct: boolean;
    acl_mult: number;
    classes: Record<HostRepeaterFlowClass, HostRepeaterFlowLimits & { drops: number }>;
    direct_drops: number;
    /** Conversations pushed out of a full table. */
    evicted: number;
    /** `machine`: conversations with packets at an even pace. */
    table: { tracked: number; slots: number; machine: number };
    sweep: { targets: number; mins: number; drops: number; tracked: number };
    /** `revived`: held conversations that got an answer after all. */
    dead: {
      requests: number;
      mins: number;
      drops: number;
      revived: number;
      tracked: number;
      held: number;
    };
  };
  unscoped?: { hops_max: Record<string, number>; drops: Record<string, number> };
  whitelist?: {
    enabled: boolean;
    channels: number;
    limit: {
      per_day: number;
      hour: number;
      passed: number;
      over: number;
      checks: number;
      blocked: number;
      next_check_secs: number | null;
      /** Unlisted channels by hash byte, blocked ones first. */
      unlisted: { hash: string; count: number; state: 'ok' | 'over' | 'held' }[];
    };
  };
  age: { max_mins: number; clock_set: boolean };
  paths: { prefix: string; drops: number }[];
  senders: HostRepeaterFilterRuleStats[];
  texts: HostRepeaterFilterRuleStats[];
  watch: string[];
  /** The watched channels that have a stored key. */
  watch_private: string[];
  /** Per allow exception: messages it kept from the rules (not drops). */
  allow: { pattern: string; channel: string; hash?: string; hits: number }[];
  snr: { min_db: number | null };
}

export type HostRepeaterNeighbourStatus = 'unsent' | 'responded' | 'timeout' | 'send_failed';

/** Directly heard repeaters (`stats.neighbors`), DMC observer neighbours table. */
export interface HostRepeaterNeighbours {
  count: number;
  version: number;
  poll: {
    running: boolean;
    last_started: number | null;
    last_finished: number | null;
    next_due: number | null;
    discovered: number;
    queried: number;
    responded: number;
    last_error: string | null;
  };
  neighbors: {
    pubkey: string;
    snr: number | null;
    heard_secs_ago: number;
    scopes: string;
    status: HostRepeaterNeighbourStatus;
  }[];
}

export interface HostRepeaterStats {
  active: boolean;
  since: number;
  observed: number;
  would_forward: number;
  would_drop: number;
  by_reason: Record<string, number>;
  by_type: Record<string, { forward?: number; drop?: number }>;
  policy_matches: Record<string, number>;
  /** Throttled rules that let a matching packet slip (per rule id). */
  policy_passes?: Record<string, number>;
  /** Estimated airtime of rule / rate-limiter drops, per rule id and per drop reason. */
  saved_airtime_by_rule?: Record<string, number>;
  saved_airtime_by_reason?: Record<string, number>;
  latency_ms: HostRepeaterPercentiles;
  delay_ms: HostRepeaterPercentiles;
  lock_busy: number;
  airtime: {
    would_forward_total_ms: number;
    would_forward_last_minute_ms: number;
    would_forward_last_hour_ms: number;
    would_forward_percent_last_hour: number;
    saved_total_ms?: number;
    budget_per_minute_ms: number;
    /** Airtime counted against the band's hourly budget (null = no known band limit). */
    hour_used_ms?: number;
    hour_budget_ms?: number | null;
    own_tx_last_hour_ms: number;
    sub_band_limit_percent: number | null;
  };
  echo: {
    gap_ms: HostRepeaterPercentiles;
    neighbour_before_our_tx: number;
    neighbour_after_our_tx: number;
    late_fraction: number | null;
  };
  invisible_rx: {
    samples: number;
    radio_recv: number;
    pushes: number;
    estimate: number | null;
  };
  rx_airtime_calibration: { model_ms: number; radio_ms: number; ratio: number | null };
  region_gate?: {
    enabled: boolean;
    level: number;
    max_level: number;
    /** Share of the last 60 s spent transmitting. */
    duty_percent: number;
    threshold: number;
    hysteresis: number;
    wildcard_gated: boolean;
    gated_regions: string[];
  };
  tx?: HostRepeaterTxStats | null;
  rx_delay?: {
    enabled: boolean;
    held: number;
    yielded: number;
    pending: number;
    delay_ms: HostRepeaterPercentiles;
  };
  advert_limiter?: { enabled: boolean; tracked: number; allowed: number; dropped: number };
  filter?: HostRepeaterFilterStats;
  neighbors?: HostRepeaterNeighbours;
  /** Totals that survive restarts (host_repeater_stats row). */
  lifetime?: {
    since: number;
    runs: number;
    persisted: boolean;
    observed: number;
    would_forward: number;
    would_drop: number;
    forward_airtime_total_ms: number;
    saved_airtime_total_ms?: number;
    rx_delayed: number;
    rx_delay_yielded: number;
    by_reason: Record<string, number>;
    by_type: Record<string, { forward?: number; drop?: number }>;
    policy_matches: Record<string, number>;
    policy_passes?: Record<string, number>;
    saved_airtime_by_rule?: Record<string, number>;
    saved_airtime_by_reason?: Record<string, number>;
  };
  recent: HostRepeaterDecision[];
}

// ── RichGuard (channel spam detection) ─────────────────────────────────

export type SpamGuardMode = 'monitor' | 'protect';
export type SpamGuardSensitivity = 'relaxed' | 'balanced' | 'strict';
/** `starts_at` (first hop equals the repeater) only exists on the host repeater. */
export type SpamGuardHopMatch = 'contains_known' | 'exact_paths' | 'contains' | 'starts_at';
export type SpamGuardHoldLinks = 'campaign' | 'always' | 'off';
/** Whose repeats duplicate suppression holds back. */
export type SpamGuardDedupeScope = 'others' | 'same' | 'everyone' | 'except_known';

export interface SpamGuardChannel {
  key: string;
  name: string;
  /**
   * The user agreed that this private channel's key is copied into an OpenHop
   * node's policy file, which OpenHop needs to read sender and text.
   */
  share_key?: boolean;
  /**
   * Bot lists with Block forwards on get a drop rule on this channel. Left out
   * means on, as the server defaults it.
   */
  drop_bots?: boolean;
  /**
   * Spam detection reads this channel. Off makes it a bots-only channel: no
   * automatic blocks and no spam flag, only the bot list rule. Left out means
   * on, as the server defaults it.
   */
  detect?: boolean;
}

/** Every detection tunable; the backend bounds are in `app/spam/settings.py`. */
export interface SpamGuardTunables {
  enable_hop_rules: boolean;
  hop_match_mode: SpamGuardHopMatch;
  mark_hop_catches: boolean;
  hop_random_senders: number;
  hop_new_senders: number;
  hop_campaign_senders: number;
  hop_random_senders_long: number;
  enable_rotation_guard: boolean;
  auto_lockdown: boolean;
  auto_protect: boolean;
  rotate_first_hops: number;
  route_memory_days: number;
  max_paths_per_hop: number;
  max_origins_per_route: number;
  enable_text_rules: boolean;
  text_distinct_senders: number;
  similarity: number;
  min_rule_chars: number;
  dedupe_enabled: boolean;
  dedupe_scope: SpamGuardDedupeScope;
  dedupe_seconds: number;
  dedupe_min_chars: number;
  text_rule_chars: number;
  repeat_guard: boolean;
  repeat_max: number;
  repeat_window_seconds: number;
  repeat_block_seconds: number;
  known_min_msgs: number;
  known_days: number;
  hold_links: SpamGuardHoldLinks;
  name_score_threshold: number;
  random_name_patterns: string[];
  malformed_signal: boolean;
  detect_unreadable: boolean;
  learn_known: boolean;
  window_seconds: number;
  long_window_seconds: number;
  block_ttl_seconds: number;
  hop_block_ttl_seconds: number;
  spam_text_hours: number;
  max_total_rules: number;
  evidence_log: boolean;
  evidence_days: number;
}

/** The stored settings document; `overrides` are the tunables changed from the preset. */
export interface SpamGuardSettings {
  mode: SpamGuardMode;
  paused: boolean;
  sensitivity: SpamGuardSensitivity;
  overrides: Partial<SpamGuardTunables>;
  channels: SpamGuardChannel[];
  allow_hops: string[];
  allow_senders: string[];
  allow_texts: string[];
  /** Names that never count as known or trusted. */
  deny_senders: string[];
  /** Names of favorites, pinned contacts and people with direct messages both ways count as trusted. */
  trust_contacts: boolean;
  /** The names on allow_senders count as trusted. Off keeps the list. */
  trust_allow_senders: boolean;
}

export type SpamBlockKind = 'text' | 'words' | 'pattern' | 'hop' | 'suffix' | 'links' | 'lockdown';

export interface SpamAutoProtectStatus {
  since: number;
  due: number;
  spam: number;
  held: number;
  waiting: 'paused' | 'marked_genuine' | 'held' | null;
}

export interface SpamKnownPerson {
  name: string;
  /** Genuine messages counted towards being known. */
  genuine: number;
  first: number | null;
  last: number | null;
  known: boolean;
  /** Trusted as a contact the user has a relationship with. */
  contact: boolean;
}

export interface SpamKnownList {
  total: number;
  people: SpamKnownPerson[];
}

/** Names trusted as a stored contact, without those on the user's own lists. */
export interface SpamContactList {
  total: number;
  names: string[];
  /** Contacts left out because they are on Trusted names. */
  on_trusted: number;
  /** Contacts left out because they are on Never-trusted names. */
  on_never: number;
}

export interface SpamBlock {
  key: string;
  kind: SpamBlockKind;
  /** text / pattern / hop: string; words / links / suffix: string[]; lockdown: null */
  value: string | string[] | null;
  channel: string | null;
  /** Stable code for why the block exists; its numbers are in `detail`. */
  reason: string;
  source: string;
  created: number;
  expires: number;
  detail: Record<string, unknown>;
  hits: number;
  last_hit: number | null;
  /** Counted but left out of the forwarding rules. */
  observe: boolean;
  match: SpamGuardHopMatch | null;
  /** Duplicate blocks: whose message it was (may re-send it, or is the only one held back). */
  sender: string | null;
  /** True: only `sender` is held back. False: everyone but `sender`. */
  sender_only?: boolean;
  paths: string[];
  ignored_paths: string[];
  user_allowed: string[];
  /** Lets known people through. */
  gated: boolean;
  /** The user chose to keep it until they remove it. */
  kept?: boolean;
  /** Pattern blocks: it lets nobody through, known people and trusted names too. */
  everyone?: boolean;
  /** Lasts at most a week, unless it is kept (spam, not opinions). */
  week_at_most?: boolean;
  /** Hop blocks: the match mode in force. */
  mode: SpamGuardHopMatch | null;
  /** Suffix blocks: first hops let through. */
  allowed_origins?: string[];
}

/** What a text pattern matched in the stored messages of the last days. Nothing is saved. */
export interface SpamPatternResult {
  pattern: string;
  days: number;
  checked: number;
  /** There were more messages than could be checked in time. */
  limited: boolean;
  matched: number;
  /** Matches from names RichGuard knows: let through, unless the block is for everyone. */
  known: number;
  known_people: number;
  /** Set when the pattern cannot be saved because it matches ordinary chat. */
  refusal: 'known_people' | null;
  samples: { ts: number; sender: string; text: string; channel: string; known: boolean }[];
}

export interface SpamHeldMessage {
  ts: number;
  sender: string;
  text: string;
  channel: string;
  path: string[];
  matched: string;
  kind: SpamBlockKind;
  message_id: number | null;
}

export interface SpamGuardMessage {
  ts: number;
  message_id: number | null;
  sender: string;
  text: string;
  channel: string;
  path: string[];
  name_score: number;
  random: boolean;
  disguised: boolean;
  known: boolean;
  exempt: boolean;
  /** Malformed by the chat filter's rule (random characters, or a clock never set). */
  malformed?: boolean;
  /** Caught by duplicate suppression. */
  duplicate?: boolean;
  matched: string | null;
  spam: boolean;
  campaign: number | null;
}

export interface SpamCampaign {
  id: number;
  senders: number;
  messages: number;
  suspect: boolean;
  strong: boolean;
  confirmed: boolean;
  sample: string;
  last: number;
}

export interface SpamActivityEntry {
  ts: number;
  event: string;
  [key: string]: unknown;
}

export interface SpamTotals {
  messages: number;
  stopped: number;
  let_through: number;
  held_genuine: number;
  airtime_ms: number;
  spam: number;
  stop_rate: number | null;
  spam_share: number | null;
}

export interface SpamPoint {
  t: number;
  messages: number;
  stopped: number;
  let_through: number;
}

export interface SpamSource {
  hop: string;
  d7: number;
  d1: number;
  last: number;
  blocked: boolean;
  allowed: boolean;
}

export interface SpamGuardMetrics {
  d1: SpamTotals;
  d7: SpamTotals;
  hourly: SpamPoint[];
  daily: SpamPoint[];
  by_hour: number[];
  sources: SpamSource[];
  since: number | null;
  /** The channel the graphs count (upper case), null for all channels. */
  channel?: string | null;
  /** When counting per channel started; set when `channel` is. */
  channel_since?: number | null;
}

export type SpamGuardSyncState =
  'idle' | 'pending' | 'synced' | 'unconfigured' | 'refused' | 'failed';

export interface SpamGuardHealth {
  state: 'off' | 'ok' | 'warn' | 'bad';
  problems: string[];
  warnings: string[];
  running: boolean;
  backend: 'host' | 'openhop';
  backend_state: string | null;
  rules_expected: number;
  rules_present: number;
  /** OpenHop only: where the rule sync to the node stands. */
  sync_state: SpamGuardSyncState | null;
  /** OpenHop only: how often our rules had to be put back on the node. */
  repairs: number;
  last_sync_at: number | null;
  last_message_at: number | null;
  last_saved_at: number | null;
}

/** The WS `spam_guard` event: a small summary; the page refetches the detail. */
export interface SpamGuardSummary {
  enabled: boolean;
  version: number;
  mode: SpamGuardMode;
  paused: boolean;
  backend: 'host' | 'openhop';
  backend_state: string | null;
  blocks: number;
  lockdown: boolean;
}

export interface SpamGuardState extends SpamGuardSummary {
  settings: SpamGuardSettings;
  tunables: SpamGuardTunables;
  presets: Record<SpamGuardSensitivity, Partial<SpamGuardTunables>>;
  /** Every tunable's built-in default (the value with no preset and no override). */
  defaults: SpamGuardTunables;
  health: SpamGuardHealth;
  metrics: SpamGuardMetrics;
  /** Monitor with auto_protect on: when it switches to Protect, or what it waits for. */
  auto_protect?: SpamAutoProtectStatus | null;
  block_list: SpamBlock[];
  held: SpamHeldMessage[];
  messages: SpamGuardMessage[];
  campaigns: SpamCampaign[];
  activity: SpamActivityEntry[];
  known_names: string[];
  /** How many names are trusted as a stored contact. */
  contact_names: number;
  suppressed: Record<string, number>;
  /** Keys of the protected channels whose key is not public knowledge. */
  private_channels: string[];
  /** What Block forwards on the bot lists is doing. */
  bot_forward: BotForwardStatus;
}

export interface SpamGuardActionResult {
  result: Record<string, unknown>;
  state: SpamGuardState;
}

export interface SpamGuardReplayRequest {
  /** Replay the stored evidence of this many days. */
  days?: number;
  /** An evidence export (JSON Lines) to replay instead of the stored log. */
  evidence?: string;
  /** Settings to try; never stored. */
  settings?: SpamGuardSettings;
}

/** Which library of the filter library a profile belongs to. */
export type FilterProfileKind = 'spam_guard';

/** What a RichGuard profile holds. Channels, keys and exceptions are never part of it. */
export interface SpamGuardProfilePayload {
  mode: SpamGuardMode;
  sensitivity: SpamGuardSensitivity;
  overrides: Partial<SpamGuardTunables>;
}

/** A saved profile. `payload` has the shape of its kind. */
export interface FilterProfile {
  id: number;
  kind: FilterProfileKind;
  name: string;
  description: string;
  source: 'local';
  payload: SpamGuardProfilePayload;
  created_at: number;
  updated_at: number;
}

/** The body of `GET /filter-profiles?kind=` and of every change to a profile. */
export interface FilterProfilesState {
  kind: FilterProfileKind;
  profiles: FilterProfile[];
  /** The profile last applied, and whether the live values have moved away from it. */
  in_use: { profile_id: number; modified: boolean } | null;
  limits: { per_kind: number };
  /** Set by create and import: the id of the new profile. */
  created_id?: number;
}

/** One value that applying a profile would change. `key` is `mode`, `sensitivity` or a tunable. */
export interface FilterProfileChange {
  key: string;
  from: unknown;
  to: unknown;
}

export interface FilterProfileChanges {
  profile_id: number;
  changes: FilterProfileChange[];
}

export interface SpamReplaySample {
  ts: number;
  sender: string;
  text: string;
  matched: string | null;
}

/** What a set of settings would have done to an evidence log. */
export interface SpamGuardReplayResult {
  source: 'stored' | 'upload';
  scrambled: boolean;
  skipped: number;
  messages: number;
  first_ts: number | null;
  last_ts: number | null;
  /** Would not have been forwarded on arrival. */
  stopped: number;
  flagged: number;
  /** What was stopped at the time the log was written. */
  recorded_stopped: number;
  blocks: Record<string, number>;
  duplicate_blocks: number;
  labels: { spam: number; genuine: number };
  caught: number;
  flagged_later: number;
  missed: number;
  passed: number;
  wrongly_held: number;
  missed_samples: SpamReplaySample[];
  wrongly_held_samples: SpamReplaySample[];
}

export interface SpamGuardRules {
  backend: 'host' | 'openhop';
  before: SpamGuardRule[];
  after: SpamGuardRule[];
  known_senders: string[];
  /** Names the bot list rules drop. */
  bot_senders: string[];
  truncated: boolean;
}

export interface SpamGuardRule {
  id: string | number;
  name: string;
  enabled: boolean;
  if: { all: { field: string; op: string; value: unknown }[] };
  then: { action: string };
}

/** The WS `message_spam` event: the flag changed on messages already in chat. */
/** A bookmarked message with its note (GET /api/bookmarks). */
export interface BookmarkEntry {
  message: Message;
  note: string | null;
  /** Unix time the bookmark was made. */
  created_at: number;
  /** Channel or contact name, when known. */
  conversation_name: string | null;
}

/** A machine translation of one message (Translate, through the set model provider). */
export interface MessageTranslation {
  message_id: number;
  /** UI language the text was translated into. */
  target: string;
  /** Model that made it. */
  model: string;
  /** The translation; empty when same_language is true. */
  text: string;
  /** The model found the message already in the target language. */
  same_language: boolean;
  created_at: number;
  /** Served from the server's cache. */
  cached: boolean;
}

/** WS `message_bookmark`: a bookmark was added, changed or removed. */
/** Message kinds a MeshDeck column can hide (the chat's hide filters that fit a column). */
export type MeshDeckHide =
  'spam' | 'duplicates' | 'malformed' | 'name_filtered' | 'bots' | 'unscoped';

export interface MeshDeckFilter {
  /** Show only senders whose name contains this (case-insensitive); empty = everyone. */
  sender: string;
  hide: MeshDeckHide[];
}

/**
 * One MeshDeck column (`GET/PUT /api/meshdeck`). `channel`: `key` is a channel
 * key. `contact`: `key` is a public key (DM or room). `keyword`: `keyword` is
 * followed; `key` narrows it to one channel, null = every conversation.
 */
export interface MeshDeckColumn {
  id: string;
  kind: 'channel' | 'contact' | 'keyword';
  key: string | null;
  keyword: string | null;
  filter: MeshDeckFilter;
  /** Card order; the server fills in 'newest' for a column stored without one. */
  sort: MeshDeckSort;
}

/** MeshDeck card order: by time either way, most heard first, or fewest hops first. */
export type MeshDeckSort = 'newest' | 'oldest' | 'heard' | 'hops';

export interface MeshDeckState {
  columns: MeshDeckColumn[];
}

/** Dashboard-level time range. `start`/`end` (unix seconds) are set for a custom window. */
export interface DashboardTimeRange {
  window: string;
  start: number | null;
  end: number | null;
}

/** One card on a dashboard grid (12 columns). `config` is opaque to the server. */
export interface DashboardCard {
  id: string;
  /** Namespaced card type, e.g. 'core.note'. Unknown types are kept as they are. */
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  config: Record<string, unknown>;
}

/** A dashboard document: what is stored, and (plus a name) the share format. */
export interface DashboardDoc {
  format: 'rtfm-ev-dashboard';
  version: number;
  time_range: DashboardTimeRange;
  cards: DashboardCard[];
}

/** One dashboard in `GET /api/dashboards` (local only). */
/** A desktop buddy made in the character editor: a name and the editor's share code. */
export interface MadeBuddy {
  id: string;
  name: string;
  /** The buddy itself (`ev1.` and base64url); read with `decodeEvCustomBuddy`. */
  code: string;
  /** Unix seconds. */
  updated_at: number;
}

/**
 * A cockpit saved on the server; `cockpit` is read with `checkCockpit`, and is
 * null for a stored one the server could not read.
 */
export interface MadeCockpit {
  id: string;
  cockpit: unknown;
  /** Unix seconds. */
  updated_at: number;
  /** Goes up with every save; a save names the one it changes. */
  revision: number;
}

/**
 * A theme made in the theme editor; `theme` is read with `checkTheme`, and is null
 * when the stored one does not read as a theme.
 */
export interface MadeThemeRow {
  id: string;
  theme: unknown;
  /** Unix seconds. */
  updated_at: number;
  /** Goes up with every save. */
  revision: number;
}

export interface DashboardSummary {
  id: string;
  name: string;
  position: number;
  /** 'my_node' for the built-in My Node dashboard, null for a user dashboard. */
  builtin: 'my_node' | null;
  updated_at: number;
}

/** `GET /api/dashboards/{id}`. `doc` null means "use the default layout" (built-in only). */
export interface Dashboard extends DashboardSummary {
  doc: DashboardDoc | null;
}

export interface MessageBookmarkPayload {
  message_id: number;
  type: string;
  conversation_key: string;
  bookmarked: boolean;
  note: string | null;
}

export interface MessageSpamPayload {
  message_ids: number[];
  spam: boolean;
  /** Present when the duplicate marker changed too ('Not spam' on a caught repeat). */
  duplicate?: boolean;
}

/** Where a bot list comes from: made or imported here, a URL subscription, or shipped with the app. */
export type BotListSource = 'local' | 'url' | 'shipped';

/** What Block forwards is doing; anything but `active` is a reason it waits. */
export type BotForwardState =
  | 'active'
  | 'off'
  | 'monitor'
  | 'paused'
  | 'no_names'
  | 'rules_failed'
  | 'key_not_shared'
  | 'no_channels'
  | 'no_bot_channels'
  | 'not_armed'
  | 'not_synced';

export interface BotForwardStatus {
  state: BotForwardState;
  /** Protected channels a rule covers; 0 unless `active`. */
  channels: number;
  /** Names being kept off the air. */
  names: number;
}

export interface BotList {
  id: number;
  name: string;
  description: string;
  source: BotListSource;
  url: string | null;
  /** While on, the list's senders carry the Bot marker in chat. */
  enabled: boolean;
  /** While on (and the list is enabled), this repeater does not relay its names. */
  block_forward: boolean;
  file_updated: string | null;
  fetched_at: number | null;
  last_error: string | null;
  created_at: number;
  entry_count: number;
  /** Names a refresh added that wait for the user before they are forward-blocked. */
  review_count: number;
}

export interface BotListEntry {
  /** Sender name, matched exactly and case-sensitively. */
  name: string;
  public_key: string | null;
  note: string | null;
  /** False for a name a refresh added and nobody confirmed yet. Read-only. */
  forward_reviewed?: boolean;
}

/** `GET /api/bot-lists` and the `bot_lists` WebSocket event. */
export interface BotListsState {
  lists: BotList[];
  /** Names never treated as a bot, whichever list names them. */
  exceptions: string[];
  /** Entries of all enabled lists minus the exceptions. */
  effective: { names: string[]; keys: string[] };
  limits: { entries_per_list: number; effective: number };
  /** What Block forwards is doing right now (RichGuard decides). */
  forward: BotForwardStatus;
}

/** `POST /api/bot-lists/preview-url`: a fetched list, not stored yet. */
export interface BotListPreview {
  /** The address as it will be stored (no fragment). */
  url: string;
  name: string;
  description: string;
  updated: string | null;
  entries: BotListEntry[];
}

/** Reply of the radio's own command line (companion firmware 1.18+). */
export interface RadioCliResponse {
  command: string;
  reply: string;
}

/** Min/max/average of one sensor channel (SensorMesh REQ_TYPE_GET_AVG_MIN_MAX). */
export interface SensorMmaEntry {
  channel: number;
  type_name: string;
  min: number | number[];
  max: number | number[];
  avg: number | number[];
}

export interface SensorMmaResponse {
  hours: number;
  entries: SensorMmaEntry[];
}

/** One watched channel for MeshCore 1.18 sensor telemetry push. */
export interface SensorPushThreshold {
  channel: number;
  type_name: string;
  min_delta: number;
}

export interface SensorPushState {
  public_key: string;
  enabled: boolean;
  thresholds: SensorPushThreshold[];
  threshold_bytes: number;
  max_threshold_bytes: number;
  /** Movement (type `gps`, min_delta in metres) thresholds: sensors only (firmware 1.19+). */
  movement_supported: boolean;
  /** Type name to bytes one threshold of that type takes on the sensor. */
  supported_types: Record<string, number>;
  granted_until: number | null;
  scope_name: string | null;
  last_push_at: number | null;
  last_error: string | null;
}

/** A received message recognised as a distress call (Distress alerts). */
export interface DistressEvent {
  id: number;
  /** Stored message; null once message retention removed it. */
  message_id: number | null;
  msg_type: 'PRIV' | 'CHAN';
  conversation_key: string;
  conversation_name: string | null;
  sender_key: string | null;
  sender_name: string | null;
  kind: 'mecp' | 'fieldmesh' | 'keyword';
  /** MECP severity: 0 MAYDAY, 1 URGENT, 2 SAFETY, 3 ROUTINE. */
  severity: number | null;
  /** MECP codes as sent (raw, e.g. "M01"). */
  codes: string[];
  drill: boolean;
  /** Raises an alarm: sound, push, banner. */
  alarm: boolean;
  /** Stored without sound or push: too many alerts at once. */
  throttled: boolean;
  lat: number | null;
  lon: number | null;
  battery: number | null;
  /** Message body without the channel "Sender: " prefix. */
  text: string;
  received_at: number;
  acknowledged_at: number | null;
}

/** WS `distress` payload: the stored alert plus whether it should sound now. */
export interface DistressEventPayload extends DistressEvent {
  notify: boolean;
}

/** Which distress detectors run on the server, the keyword and the push switch. */
export interface DistressSettings {
  mecp: boolean;
  fieldmesh: boolean;
  keyword: boolean;
  keyword_text: string;
  push: boolean;
}

/** A condition Node watch raises: not heard, low battery, weaker relay SNR. */
export type NodeWatchKind = 'silent' | 'battery' | 'snr';

/** Per-node Node watch rules. Each rule has its own switch. */
export interface NodeWatchRules {
  silent: boolean;
  /** Hours without hearing the node; null = the type default (24 for repeaters and rooms, 72 else). */
  silent_hours: number | null;
  battery: boolean;
  /** At or under this percent; null = not used. */
  battery_pct: number | null;
  /** At or under this voltage; null = not used. */
  battery_volts: number | null;
  snr: boolean;
  /** Drop of the 24 h median against the 7-day median, in dB. */
  snr_drop_db: number;
  /** Receptions both windows need before the SNR rule judges. */
  snr_min_samples: number;
}

export interface NodeWatchEvent {
  id: number;
  public_key: string;
  name: string | null;
  kind: NodeWatchKind;
  /** silent: hours since heard; battery: volts; snr: drop in dB. */
  value: number | null;
  detail: Record<string, number | null>;
  /** Push and Buddy went out (false: raised again too soon). */
  notified: boolean;
  fired_at: number;
  cleared_at: number | null;
  clear_value: number | null;
}

/** What Node watch measures for a node now (stored data only). */
export interface NodeWatchStatus {
  last_heard: number | null;
  battery_volts: number | null;
  battery_pct: number | null;
  battery_at: number | null;
  snr_recent: number | null;
  snr_baseline: number | null;
  snr_recent_samples: number;
  snr_baseline_samples: number;
  /** The node relays (repeater or room server) with a known prefix. */
  snr_available: boolean;
}

export interface NodeWatch {
  public_key: string;
  name: string | null;
  type: number;
  rules: NodeWatchRules;
  /** Effective silent threshold in hours. */
  silent_hours: number;
  created_at: number;
  status: NodeWatchStatus;
  open_events: NodeWatchEvent[];
}

export interface NodeWatchSettings {
  push: boolean;
}

/** WS `node_watch`: a condition raised or cleared, and whether to tell the user. */
export interface NodeWatchEventPayload {
  phase: 'fired' | 'cleared';
  notify: boolean;
  event: NodeWatchEvent;
}

/** Route watch (plan 46): the judgement of a watched route over its window. */
export type RouteWatchState = 'healthy' | 'unhealthy' | 'no_coverage';
export type RouteWatchQuality = 'clear' | 'marginal' | 'failing' | 'unknown';

/** A route to watch: two or more relays in order, and the knobs. */
export interface RouteWatchInput {
  /** Empty: the server builds it from the node names. */
  name: string;
  /** Full public keys or hex prefixes (whole bytes), in route order. */
  nodes: string[];
  /** Paths with narrower hop hashes (bytes) are ignored. */
  match_width: number;
  window_hours: number;
  /** Packets needed in the window for healthy. */
  threshold: number;
  /** Packets needed for quality clear. */
  clear_threshold: number;
  /** Most hops from the first to the last route node. */
  max_hop_span: number;
  /** Longest path that counts; null = no cap. */
  max_path_length: number | null;
  /** The reverse order counts too. */
  reversible: boolean;
  enabled: boolean;
}

export interface RouteWatchNode {
  hex: string;
  name: string | null;
  /** The one repeater or room server the hex matches, if unique. */
  public_key: string | null;
  candidates: number;
  /** Seen as a hop in the window. */
  heard: boolean;
}

/** One packet (all its copies) that followed the route. */
export interface RouteWatchMatch {
  payload_hash: string;
  first_seen: number;
  last_seen: number;
  copies: number;
  raw_packet_id: number | null;
  payload_type: string | null;
  hops: string[];
  hash_size: number;
  start: number;
  end: number;
  reversed: boolean;
  best_snr: number | null;
}

export interface RouteWatchStatus {
  state: RouteWatchState;
  quality: RouteWatchQuality;
  matched: number;
  receptions_in_window: number;
  /** The radio listened for the whole window (a bad state is only judged then). */
  window_complete: boolean;
  nodes: RouteWatchNode[];
  recent: RouteWatchMatch[];
}

export interface RouteWatchEvent {
  id: number;
  route_id: number;
  name: string | null;
  state: RouteWatchState;
  matched: number | null;
  detail: Record<string, unknown>;
  /** Push and Buddy went out (false: raised again too soon). */
  notified: boolean;
  fired_at: number;
  cleared_at: number | null;
  clear_matched: number | null;
}

export interface RouteWatchDay {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  matched: number;
  state: RouteWatchState | null;
  quality: RouteWatchQuality | null;
}

export interface RouteWatch extends RouteWatchInput {
  id: number;
  created_at: number;
  /** Last judged state (alerts compare against it). */
  judged_state: RouteWatchState | null;
  judged_at: number | null;
  /** null when the route is switched off. */
  status: RouteWatchStatus | null;
  open_event: RouteWatchEvent | null;
  days: RouteWatchDay[];
}

export interface RouteWatchPreview {
  status: RouteWatchStatus;
  days: RouteWatchDay[];
}

export interface RouteWatchSettings {
  push: boolean;
}

/** WS `route_watch`: an alert raised or cleared, and whether to tell the user. */
export interface RouteWatchEventPayload {
  phase: 'fired' | 'cleared';
  notify: boolean;
  event: RouteWatchEvent;
}

/** Counters of the limits on received adverts, since the app started (Mesh Health). */
export interface IngestLimits {
  new_contacts_last_hour: number;
  /** 0 = no limit. */
  new_contacts_per_hour_limit: number;
  new_contacts_skipped: number;
  new_contacts_skipped_last_hour: number;
  older_adverts_ignored: number;
  repeated_adverts_ignored: number;
  /** Stored advert times that were ahead of the server clock and were put right. */
  advert_clocks_corrected?: number;
  route_updates_ignored: number;
  auto_scans_run: number;
  auto_scans_paused: number;
  auto_scan_waiting: number;
  auto_scan_paused_now: boolean;
  counting_since: number;
}
