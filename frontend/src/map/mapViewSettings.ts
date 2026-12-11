import { BASE_TIME_RANGES } from '../utils/timeRanges';
import { ARC_FADE_PRESETS_MS, DEFAULT_ARC_FADE_MS } from './packets/packetAnimMath';
import { type HeardFilterMode } from './heardFilter';
import { parseHiddenRoles } from './roleFilter';
import { parseHiddenPowerSources, type PowerSource } from '../utils/powerSource';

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
export const MAP_SINCE_STORAGE_KEY = 'remoteterm-map-since';
export const MAP_SINCE_CUSTOM_KEY = 'remoteterm-map-since-custom';
// Optional upper bound for the custom range ("To"); empty = up to now.
export const MAP_SINCE_CUSTOM_UNTIL_KEY = 'remoteterm-map-since-custom-until';

// --- "Heard by server" filter (contacts layer only) ---
export const HEARD_FILTER_MODES = [
  'all',
  'hide',
  'only',
] as const satisfies readonly HeardFilterMode[];
export const DEFAULT_HEARD_MODE: HeardFilterMode = 'all';
export const MAP_HEARD_STORAGE_KEY = 'remoteterm-map-heard';

// --- Node role filter (repeater / room / companion / sensor toggles) ---
export const MAP_HIDDEN_ROLES_STORAGE_KEY = 'remoteterm-map-hidden-roles';

// --- Power source filter (contact override, else DTIS prefix or power icon in the name) ---
export const MAP_HIDDEN_POWER_STORAGE_KEY = 'remoteterm-map-hidden-power';

export const MAP_NODE_SCALE_STORAGE_KEY = 'remoteterm-map-node-scale';

// --- Line / arc thickness (multipliers, 0.5-4x) ---
export const MAP_ARC_WIDTH_STORAGE_KEY = 'remoteterm-map-arc-width';
export const MAP_ARC_FADE_STORAGE_KEY = 'remoteterm-map-arc-fade';
export const MAP_LINK_WIDTH_STORAGE_KEY = 'remoteterm-map-link-width';

// --- Neon node rendering (deck.gl halo+core nodes vs the flat GL circles) ---
export const MAP_NEON_NODES_STORAGE_KEY = 'remoteterm-map-neon-nodes';
// Roof-height lookups run at most this often (map moves, tile loads, data).
export const HEIGHT_REFRESH_MS = 300;

// --- Node labels (off / advert name / observed-width ID tag) ---
export const MAP_LABEL_MODE_STORAGE_KEY = 'remoteterm-map-label-mode';
export const NODE_LABEL_MODES = ['off', 'name', 'tag'] as const;
export type NodeLabelMode = (typeof NODE_LABEL_MODES)[number];

// --- Telemetry overlay (opt-in, off by default) ---
export const MAP_TELEMETRY_STORAGE_KEY = 'remoteterm-map-telemetry';
export const TELEMETRY_REFRESH_MS = 60_000;

// --- Hide nodes reporting wrong location (opt-in, off by default) ---
export const MAP_HIDE_WRONG_LOCATION_STORAGE_KEY = 'remoteterm-map-hide-wrong-location';

export function getSavedHideWrongLocation(): boolean {
  try {
    return localStorage.getItem(MAP_HIDE_WRONG_LOCATION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const MAP_SINCE_TICK_MS = 60_000;

export const THREE_DAYS_SEC = 3 * 24 * 60 * 60;
export const DEFAULT_LOOKBACK_MS = 60 * 60 * 1000; // 1h replay look-back

export function getSavedSinceId(): MapSinceId {
  try {
    const stored = localStorage.getItem(MAP_SINCE_STORAGE_KEY);
    if (stored === 'custom') return 'custom';
    if (stored && MAP_SINCE_PRESETS.some((p) => p.id === stored)) return stored as MapSinceId;
  } catch {
    /* ignore */
  }
  return DEFAULT_MAP_SINCE_ID;
}

export function getSavedHeardMode(): HeardFilterMode {
  try {
    const stored = localStorage.getItem(MAP_HEARD_STORAGE_KEY);
    if (stored && (HEARD_FILTER_MODES as readonly string[]).includes(stored)) {
      return stored as HeardFilterMode;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_HEARD_MODE;
}

export function getSavedHiddenRoles(): Set<number> {
  try {
    return parseHiddenRoles(localStorage.getItem(MAP_HIDDEN_ROLES_STORAGE_KEY));
  } catch {
    return new Set();
  }
}

export function getSavedHiddenPower(): Set<PowerSource> {
  try {
    return parseHiddenPowerSources(localStorage.getItem(MAP_HIDDEN_POWER_STORAGE_KEY));
  } catch {
    return new Set();
  }
}

export function getSavedNodeScale(): number {
  try {
    const v = Number(localStorage.getItem(MAP_NODE_SCALE_STORAGE_KEY));
    if (Number.isFinite(v) && v >= 0.5 && v <= 2.5) return v;
  } catch {
    /* ignore */
  }
  return 1;
}

/** Width multiplier (arcs / links), clamped to the slider's 0.5-4x range. */
export function getSavedWidthScale(key: string): number {
  try {
    const v = Number(localStorage.getItem(key));
    if (Number.isFinite(v) && v >= 0.5 && v <= 4) return v;
  } catch {
    /* ignore */
  }
  return 1;
}

/** Packet-arc lifetime, restricted to the offered presets. */
export function getSavedArcFadeMs(): number {
  try {
    const v = Number(localStorage.getItem(MAP_ARC_FADE_STORAGE_KEY));
    if ((ARC_FADE_PRESETS_MS as readonly number[]).includes(v)) return v;
  } catch {
    /* ignore */
  }
  return DEFAULT_ARC_FADE_MS;
}

export function getSavedNeonOn(): boolean {
  try {
    return localStorage.getItem(MAP_NEON_NODES_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function getSavedLabelMode(): NodeLabelMode {
  try {
    const stored = localStorage.getItem(MAP_LABEL_MODE_STORAGE_KEY);
    if (stored && (NODE_LABEL_MODES as readonly string[]).includes(stored)) {
      return stored as NodeLabelMode;
    }
  } catch {
    /* ignore */
  }
  return 'off';
}

export function getSavedTelemetryOn(): boolean {
  try {
    return localStorage.getItem(MAP_TELEMETRY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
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
