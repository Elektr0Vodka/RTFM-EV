// The map's personal preferences in one browser key: one JSON object, with a
// version, instead of a key per setting in three encodings ('1'/'0', plain
// text and JSON). Used by every map (the Node Map, small maps, Wardrive).
//
// Migration: the first read in a browser without the store builds it from the
// old `remoteterm-map-*` keys, decoded the way each was written, and saves it.
// The old keys are left as they are (an older version of the app still finds
// them); after that only the store is read and written. The map's view from a
// link (mapUrlState) is not a preference and never comes here.
//
// None of these are per radio: they hold how this browser shows the map.

/** The one browser key of the store. */
export const MAP_PREFS_KEY = 'remoteterm-map-prefs';
export const MAP_PREFS_VERSION = 1;
const LEGACY_PREFIX = 'remoteterm-map-';

/** How an old key was written: JSON, '1'/'0', plain text or a number as text. */
type LegacyEncoding = 'json' | 'flag' | 'text' | 'number';

/** Every preference, by name (the old key without `remoteterm-map-`), with the
 *  way its old key was written. A name not listed here cannot be stored. */
const PREFS = {
  // Filters
  since: 'text',
  'since-custom': 'text',
  'since-custom-until': 'text',
  heard: 'text',
  'hidden-roles': 'json',
  'hidden-power': 'json',
  'hide-wrong-location': 'flag',
  'max-hops': 'json',
  discovery: 'json',
  // Packets
  'show-packets': 'json',
  pulses: 'json',
  glow: 'json',
  'packet-buffer': 'json',
  lookback: 'json',
  sound: 'json',
  volume: 'json',
  // View and style
  layer: 'text',
  'label-mode': 'text',
  'steady-labels': 'json',
  'tilt-3d': 'json',
  buildings: 'json',
  'node-scale': 'number',
  'equal-node-sizes': 'json',
  'neon-nodes': 'flag',
  'arc-width': 'number',
  'arc-fade': 'number',
  'link-width': 'number',
  'last-view': 'json',
  // Screensaver
  screensaver: 'json',
  'screensaver-mode': 'json',
  'screensaver-minutes': 'json',
  // Layers
  links: 'json',
  'link-mode': 'json',
  'link-confidence': 'json',
  'link-max-km': 'json',
  'link-age-follow': 'json',
  'link-age-preset': 'json',
  'link-age-from': 'json',
  'link-age-until': 'json',
  telemetry: 'flag',
  'external-nodes': 'json',
  'shared-locations': 'json',
  'shared-locations-all': 'json',
  beacons: 'json',
  'beacons-trails': 'json',
  trackers: 'json',
  'trackers-trails': 'json',
  'guessed-locations': 'json',
  'relay-signal': 'json',
  'antenna-register': 'json',
  'antenna-register-band': 'json',
  'antenna-patterns': 'json',
  'antenna-patterns-zoom': 'json',
  'antenna-patterns-level': 'json',
  // Controls
  'legend-pinned': 'json',
  'collapsed-sections': 'json',
  // Controls of the chip arrangement (map/controls/MapChipControls)
  'chip-folded': 'json',
  'chip-legend': 'json',
  'chip-nodes-hidden': 'json',
  'chip-positions': 'json',
  'node-sheet-open': 'json',
} as const satisfies Record<string, LegacyEncoding>;

export type MapPrefName = keyof typeof PREFS;
export const MAP_PREF_NAMES = Object.keys(PREFS) as MapPrefName[];

/** The old browser key a preference was kept under before the store. */
export function legacyMapKey(name: MapPrefName): string {
  return LEGACY_PREFIX + name;
}

interface StoredPrefs {
  v: number;
  prefs: Partial<Record<MapPrefName, unknown>>;
}

function decodeLegacy(raw: string, enc: LegacyEncoding): unknown {
  switch (enc) {
    case 'flag':
      return raw === '1';
    case 'text':
      return raw;
    case 'number': {
      const n = Number(raw);
      return raw.trim() !== '' && Number.isFinite(n) ? n : undefined;
    }
    case 'json':
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return undefined;
      }
  }
}

/** Build the store from the old keys (each decoded as it was written). */
function migrate(): StoredPrefs {
  const prefs: StoredPrefs['prefs'] = {};
  for (const name of MAP_PREF_NAMES) {
    const raw = localStorage.getItem(legacyMapKey(name));
    if (raw === null) continue;
    let value = decodeLegacy(raw, PREFS[name]);
    // The former CARTO layer had id 'dark'; it became the Esri dark basemap.
    if (name === 'layer' && value === 'dark') value = 'darkgray';
    if (value !== undefined) prefs[name] = value;
  }
  return { v: MAP_PREFS_VERSION, prefs };
}

function isStored(v: unknown): v is StoredPrefs {
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof (v as StoredPrefs).v === 'number' &&
    typeof (v as StoredPrefs).prefs === 'object' &&
    (v as StoredPrefs).prefs !== null
  );
}

/** The store, migrated from the old keys the first time. Never throws:
 *  blocked or broken storage gives an empty store (defaults everywhere). */
function load(): StoredPrefs {
  try {
    const raw = localStorage.getItem(MAP_PREFS_KEY);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (isStored(parsed)) return parsed;
    }
    const migrated = migrate();
    localStorage.setItem(MAP_PREFS_KEY, JSON.stringify(migrated));
    return migrated;
  } catch {
    return { v: MAP_PREFS_VERSION, prefs: {} };
  }
}

/** A preference, or `fallback` (its default) when it is missing or not valid. */
export function getMapPref<T>(name: MapPrefName, fallback: T, isValid: (v: unknown) => v is T): T {
  const value = load().prefs[name];
  return value !== undefined && isValid(value) ? value : fallback;
}

/** Save one preference (best effort: ignored when storage is blocked or full). */
export function setMapPref(name: MapPrefName, value: unknown): void {
  try {
    const stored = load();
    stored.prefs[name] = value;
    localStorage.setItem(MAP_PREFS_KEY, JSON.stringify(stored));
  } catch {
    /* ignore */
  }
}

/** Forget one preference, so its default applies again. */
export function clearMapPref(name: MapPrefName): void {
  try {
    const stored = load();
    delete stored.prefs[name];
    localStorage.setItem(MAP_PREFS_KEY, JSON.stringify(stored));
  } catch {
    /* ignore */
  }
}
