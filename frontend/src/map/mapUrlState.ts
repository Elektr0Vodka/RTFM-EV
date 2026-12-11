// The Node Map's view in the address, so a map can be linked and survives a
// reload. The app routes by the hash (#map, #map/focus/<key>), so these keys
// sit in the query string beside it, as the Wardrive coverage map does, with
// names that never clash with Wardrive's. Written with replaceState (no
// history entries); a value read from the address wins over the stored one for
// that load only and is not saved as a preference.
//
// What goes in (map controls audit, decision D8): centre, zoom, bearing,
// pitch, base map, time window and hidden roles, kept current while the map is
// open. Which layers are on goes in only through Tools > Copy map link, and is
// dropped from the address after it has been read. The Reach forecast's share
// link (`reach`, reach/shareParams.ts) is listed here for the same reason: the
// tool reads it when the map opens and the next write drops it.
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../types';
import { MAP_SINCE_PRESETS, type MapSinceId } from './mapViewSettings';

/** Query keys owned by the Node Map. */
export const NODE_MAP_URL_KEYS = [
  'at',
  'base',
  'since',
  'sfrom',
  'sto',
  'hide',
  'layers',
  'reach',
] as const;

/** Layer ids (as in LAYER_ORDER) and their short codes in `layers=`. */
export const LAYER_CODES = {
  packets: 'pk',
  links: 'ln',
  telemetry: 'tm',
  'shared-locations': 'sl',
  beacons: 'bc',
  trackers: 'tr',
  'relay-signal': 'rs',
  'guessed-locations': 'gl',
  external: 'ex',
  'antenna-register': 'an',
} as const;
export type MapUrlLayer = keyof typeof LAYER_CODES;

const ROLE_NAMES: Record<string, number> = {
  client: CONTACT_TYPE_CLIENT,
  repeater: CONTACT_TYPE_REPEATER,
  room: CONTACT_TYPE_ROOM,
  sensor: CONTACT_TYPE_SENSOR,
};

export interface MapUrlView {
  /** [lng, lat] */
  center: [number, number];
  zoom: number;
  bearing: number;
  pitch: number;
}

export interface MapUrlState {
  view?: MapUrlView;
  /** Base map choice ('auto' or a basemap id); checked by the caller. */
  base?: string;
  since?: MapSinceId;
  /** Custom window bounds (datetime-local text) when since is 'custom'. */
  customFrom?: string;
  customUntil?: string;
  hiddenRoles?: Set<number>;
  /** Layers that are on; every other layer is off. */
  layers?: Set<MapUrlLayer>;
}

const LOCAL_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function parseView(raw: string | null): MapUrlView | undefined {
  if (!raw) return undefined;
  const parts = raw.split(',').map((p) => Number(p));
  if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [lat, lon, zoom, bearing = 0, pitch = 0] = parts;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return undefined;
  if (zoom < 0 || zoom > 22 || pitch < 0 || pitch > 85) return undefined;
  return { center: [lon, lat], zoom, bearing: ((bearing % 360) + 360) % 360, pitch };
}

/** Read the Node Map's keys from a query string (default: the address). */
export function parseMapUrlState(search: string = window.location.search): MapUrlState {
  const p = new URLSearchParams(search);
  const out: MapUrlState = {};
  const view = parseView(p.get('at'));
  if (view) out.view = view;
  const base = p.get('base');
  if (base) out.base = base;
  const since = p.get('since');
  if (since === 'custom') {
    const from = p.get('sfrom') ?? '';
    const until = p.get('sto') ?? '';
    if (LOCAL_DATETIME.test(from) && (until === '' || LOCAL_DATETIME.test(until))) {
      out.since = 'custom';
      out.customFrom = from;
      out.customUntil = until;
    }
  } else if (since && MAP_SINCE_PRESETS.some((s) => s.id === since)) {
    out.since = since;
  }
  const hide = p.get('hide');
  if (hide !== null) {
    out.hiddenRoles = new Set(
      hide
        .split(',')
        .map((name) => ROLE_NAMES[name])
        .filter((v): v is number => v !== undefined)
    );
  }
  const layers = p.get('layers');
  if (layers !== null) {
    const byCode = new Map<string, MapUrlLayer>(
      Object.entries(LAYER_CODES).map(([id, code]) => [code, id as MapUrlLayer])
    );
    out.layers = new Set(
      layers
        .split(',')
        .map((code) => byCode.get(code))
        .filter((v): v is MapUrlLayer => v !== undefined)
    );
  }
  return out;
}

/** The query keys for a state (only the parts it has). */
export function encodeMapUrlState(s: MapUrlState): URLSearchParams {
  const p = new URLSearchParams();
  if (s.view) {
    const { center, zoom, bearing, pitch } = s.view;
    const parts = [round(center[1], 5), round(center[0], 5), round(zoom, 2)];
    const b = round(bearing, 1);
    const pt = round(pitch, 0);
    if (b !== 0 || pt !== 0) parts.push(b, pt);
    p.set('at', parts.join(','));
  }
  if (s.base) p.set('base', s.base);
  if (s.since) {
    p.set('since', s.since);
    if (s.since === 'custom') {
      p.set('sfrom', s.customFrom ?? '');
      if (s.customUntil) p.set('sto', s.customUntil);
    }
  }
  // Written even when empty, so a link shows every role whatever the
  // recipient hid before.
  if (s.hiddenRoles) {
    const names = Object.entries(ROLE_NAMES)
      .filter(([, type]) => s.hiddenRoles!.has(type))
      .map(([name]) => name);
    p.set('hide', names.join(','));
  }
  if (s.layers) {
    const codes = (Object.keys(LAYER_CODES) as MapUrlLayer[])
      .filter((id) => s.layers!.has(id))
      .map((id) => LAYER_CODES[id]);
    p.set('layers', codes.join(','));
  }
  return p;
}

function addressWith(p: URLSearchParams): string {
  const rest = new URLSearchParams(window.location.search);
  for (const k of NODE_MAP_URL_KEYS) rest.delete(k);
  for (const [k, v] of p) rest.set(k, v);
  // Commas are allowed in a query; unescaped they keep `at=` readable.
  const q = rest.toString().replace(/%2C/gi, ',');
  return `${window.location.pathname}${q ? `?${q}` : ''}${window.location.hash}`;
}

/** Put the state in the address without a history entry (replaces all of the
 *  Node Map's keys; other query keys stay). */
export function writeMapUrlState(s: MapUrlState): void {
  const next = addressWith(encodeMapUrlState(s));
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next !== current) window.history.replaceState(window.history.state, '', next);
}

/** Remove the Node Map's keys from the address (the map closed). */
export function clearMapUrlState(): void {
  writeMapUrlState({});
}

/** A full link to this map with this state, for Copy map link. */
export function mapLinkFor(s: MapUrlState): string {
  return `${window.location.origin}${addressWith(encodeMapUrlState(s))}`;
}
