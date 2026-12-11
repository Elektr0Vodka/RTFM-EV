import { MAP_PREFS_KEY, type MapPrefName } from '../map/mapPrefs';

/** A preference as saved in the map's preference store (undefined: not saved). */
export function savedMapPref(name: MapPrefName): unknown {
  const raw = localStorage.getItem(MAP_PREFS_KEY);
  return raw ? (JSON.parse(raw) as { prefs: Record<string, unknown> }).prefs[name] : undefined;
}
