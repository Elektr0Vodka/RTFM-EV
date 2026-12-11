import { BASE_TIME_RANGES } from '../utils/timeRanges';
import { ARC_FADE_PRESETS_MS, DEFAULT_ARC_FADE_MS } from './packets/packetAnimMath';
import { type HeardFilterMode } from './heardFilter';
import { parseHiddenRoles } from './roleFilter';
import { parseHiddenPowerSources, type PowerSource } from '../utils/powerSource';
import { getMapPref, type MapPrefName } from './mapPrefs';

const isText = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
const isList = (v: unknown): v is unknown[] => Array.isArray(v);

// --- "Heard since" filter ---
// Map adopts the shared base ranges (single source of truth) and keeps its own
// "All" extra. Custom stays a single "heard since <datetime>" input, which fits
// the map better than a From/To range.
export type SincePreset = { id: string; labelKey: string; seconds: number | null };
export const MAP_SINCE_PRESETS: SincePreset[] = [
  ...BASE_TIME_RANGES.map((r) => ({ id: r.id, labelKey: r.labelKey, seconds: r.seconds })),
  { id: 'all', labelKey: 'time_range_all', seconds: null },
];

export type MapSinceId = string;
export const DEFAULT_MAP_SINCE_ID: MapSinceId = '7d';
export const MAP_SINCE_STORAGE_KEY: MapPrefName = 'since';
export const MAP_SINCE_CUSTOM_KEY: MapPrefName = 'since-custom';
// Optional upper bound for the custom range ("To"); empty = up to now.
export const MAP_SINCE_CUSTOM_UNTIL_KEY: MapPrefName = 'since-custom-until';

// --- "Heard by server" filter (contacts layer only) ---
export const HEARD_FILTER_MODES = [
  'all',
  'hide',
  'only',
] as const satisfies readonly HeardFilterMode[];
export const DEFAULT_HEARD_MODE: HeardFilterMode = 'all';
export const MAP_HEARD_STORAGE_KEY: MapPrefName = 'heard';

// --- Node role filter (repeater / room / companion / sensor toggles) ---
export const MAP_HIDDEN_ROLES_STORAGE_KEY: MapPrefName = 'hidden-roles';

// --- Power source filter (contact override, else DTIS prefix or power icon in the name) ---
export const MAP_HIDDEN_POWER_STORAGE_KEY: MapPrefName = 'hidden-power';

export const MAP_NODE_SCALE_STORAGE_KEY: MapPrefName = 'node-scale';

// --- Line / arc thickness (multipliers, 0.5-4x) ---
export const MAP_ARC_WIDTH_STORAGE_KEY: MapPrefName = 'arc-width';
export const MAP_ARC_FADE_STORAGE_KEY: MapPrefName = 'arc-fade';
export const MAP_LINK_WIDTH_STORAGE_KEY: MapPrefName = 'link-width';

// --- Neon node rendering (deck.gl halo+core nodes vs the flat GL circles) ---
export const MAP_NEON_NODES_STORAGE_KEY: MapPrefName = 'neon-nodes';
// Roof-height lookups run at most this often (map moves, tile loads, data).
export const HEIGHT_REFRESH_MS = 300;

// --- Node labels (off / advert name / observed-width ID tag) ---
export const MAP_LABEL_MODE_STORAGE_KEY: MapPrefName = 'label-mode';
export const NODE_LABEL_MODES = ['off', 'name', 'tag'] as const;
export type NodeLabelMode = (typeof NODE_LABEL_MODES)[number];

// --- Telemetry overlay (opt-in, off by default) ---
export const MAP_TELEMETRY_STORAGE_KEY: MapPrefName = 'telemetry';
export const TELEMETRY_REFRESH_MS = 60_000;

// --- Hide nodes reporting wrong location (opt-in, off by default) ---
export const MAP_HIDE_WRONG_LOCATION_STORAGE_KEY: MapPrefName = 'hide-wrong-location';

export function getSavedHideWrongLocation(): boolean {
  return getMapPref(MAP_HIDE_WRONG_LOCATION_STORAGE_KEY, false, isFlag);
}

export const MAP_SINCE_TICK_MS = 60_000;

export const THREE_DAYS_SEC = 3 * 24 * 60 * 60;
export const DEFAULT_LOOKBACK_MS = 60 * 60 * 1000; // 1h replay look-back

export function getSavedSinceId(): MapSinceId {
  const stored = getMapPref(MAP_SINCE_STORAGE_KEY, '', isText);
  if (stored === 'custom') return 'custom';
  if (MAP_SINCE_PRESETS.some((p) => p.id === stored)) return stored;
  return DEFAULT_MAP_SINCE_ID;
}

export function getSavedHeardMode(): HeardFilterMode {
  const stored = getMapPref(MAP_HEARD_STORAGE_KEY, '', isText);
  return (HEARD_FILTER_MODES as readonly string[]).includes(stored)
    ? (stored as HeardFilterMode)
    : DEFAULT_HEARD_MODE;
}

export function getSavedHiddenRoles(): Set<number> {
  return parseHiddenRoles(JSON.stringify(getMapPref(MAP_HIDDEN_ROLES_STORAGE_KEY, [], isList)));
}

export function getSavedHiddenPower(): Set<PowerSource> {
  return parseHiddenPowerSources(
    JSON.stringify(getMapPref(MAP_HIDDEN_POWER_STORAGE_KEY, [], isList))
  );
}

export function getSavedNodeScale(): number {
  const v = getMapPref(MAP_NODE_SCALE_STORAGE_KEY, 1, isNum);
  return v >= 0.5 && v <= 2.5 ? v : 1;
}

/** Width multiplier (arcs / links), clamped to the slider's 0.5-4x range. */
export function getSavedWidthScale(name: MapPrefName): number {
  const v = getMapPref(name, 1, isNum);
  return v >= 0.5 && v <= 4 ? v : 1;
}

/** Packet-arc lifetime, restricted to the offered presets. */
export function getSavedArcFadeMs(): number {
  const v = getMapPref(MAP_ARC_FADE_STORAGE_KEY, DEFAULT_ARC_FADE_MS, isNum);
  return (ARC_FADE_PRESETS_MS as readonly number[]).includes(v) ? v : DEFAULT_ARC_FADE_MS;
}

export function getSavedNeonOn(): boolean {
  return getMapPref(MAP_NEON_NODES_STORAGE_KEY, false, isFlag);
}

export function getSavedLabelMode(): NodeLabelMode {
  const stored = getMapPref(MAP_LABEL_MODE_STORAGE_KEY, 'off', isText);
  return (NODE_LABEL_MODES as readonly string[]).includes(stored)
    ? (stored as NodeLabelMode)
    : 'off';
}

export function getSavedTelemetryOn(): boolean {
  return getMapPref(MAP_TELEMETRY_STORAGE_KEY, false, isFlag);
}

// --- Keys no longer read -------------------------------------------------------
/** Browser keys the map stopped reading; removed once when the map opens.
 *  `remoteterm-map-legend-pos`: the legend was draggable until the docked
 *  legend (map controls phase 2). */
export const RETIRED_MAP_KEYS = ['remoteterm-map-legend-pos'] as const;

export function dropRetiredMapKeys(): void {
  try {
    for (const key of RETIRED_MAP_KEYS) localStorage.removeItem(key);
  } catch {
    /* ignore (blocked storage) */
  }
}
