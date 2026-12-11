// Reach forecast: the inputs as a link and as text another RTFM-EV can paste.
//
// Link: one query key, `reach`, beside the Node Map's own keys
// (map/mapUrlState.ts lists it in NODE_MAP_URL_KEYS, so the map drops it from
// the address once it has been read, like `layers`). Its value is the
// numbers in a fixed order, comma separated, after a version tag:
//   reach=1,lat,lon,radiusKm,txHeightM,rxHeightM,freqMhz,bwKhz,sf,cr,
//         txPowerDbm,txGainDbi,txCableLossDb,rxGainDbi,rxCableLossDb,terrain
// terrain: t (terrain tiles) or a (AHN). The site's name is never included;
// its position is (the panel says so before copying).
//
// Parameters: JSON with a type tag and the same fields by name, for pasting
// into the panel of another instance.

import { defaultInputs, parseInputs, type ReachInputs } from './studies';
import type { RadioConfig } from '../types';

export const REACH_URL_KEY = 'reach';
export const REACH_PARAMS_TYPE = 'rtfm-ev-reach-forecast';
const VERSION = 1;

const ORDER = [
  'radiusKm',
  'txHeightM',
  'rxHeightM',
  'freqMhz',
  'bwKhz',
  'sf',
  'cr',
  'txPowerDbm',
  'txGainDbi',
  'txCableLossDb',
  'rxGainDbi',
  'rxCableLossDb',
] as const;

const round = (v: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** The `reach` value for inputs with a site; null without one. */
export function encodeReachParam(inputs: ReachInputs): string | null {
  if (!inputs.site) return null;
  const parts: Array<string | number> = [
    VERSION,
    round(inputs.site.lat, 6),
    round(inputs.site.lon, 6),
    ...ORDER.map((k) => round(inputs[k], 3)),
    inputs.terrain === 'ahn' ? 'a' : 't',
  ];
  return parts.join(',');
}

/** Inputs from a `reach` value, or null when it is not one this version reads. */
export function parseReachParam(raw: string | null | undefined): ReachInputs | null {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts[0] !== String(VERSION) || parts.length !== 3 + ORDER.length + 1) return null;
  const nums = parts.slice(1, 3 + ORDER.length).map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [lat, lon, ...rest] = nums;
  if (Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;
  const terrain = parts[parts.length - 1];
  if (terrain !== 'a' && terrain !== 't') return null;
  const obj: Record<string, unknown> = {
    site: { lat, lon },
    terrain: terrain === 'a' ? 'ahn' : 'tiles',
  };
  ORDER.forEach((k, i) => (obj[k] = rest[i]));
  return parseInputs(obj);
}

/** Read the `reach` key from a query string (default: the address). */
export function reachInputsFromAddress(
  search: string = window.location.search
): ReachInputs | null {
  return parseReachParam(new URLSearchParams(search).get(REACH_URL_KEY));
}

/** A link to this map with the forecast's inputs: the current address plus `reach`. */
export function reachLinkFor(inputs: ReachInputs, loc: Location = window.location): string | null {
  const value = encodeReachParam(inputs);
  if (!value) return null;
  const p = new URLSearchParams(loc.search);
  p.set(REACH_URL_KEY, value);
  // Commas are allowed in a query; unescaped they keep the value readable.
  const q = p.toString().replace(/%2C/gi, ',');
  return `${loc.origin}${loc.pathname}?${q}${loc.hash || '#map'}`;
}

/**
 * A link that opens the Node Map with the Reach forecast on this site and the
 * default inputs (the connected radio's where known). For a place outside the
 * map, such as a contact's info page.
 */
export function reachLinkAtSite(
  site: { lat: number; lon: number },
  config?: RadioConfig | null,
  loc: Pick<Location, 'origin' | 'pathname'> = window.location
): string | null {
  const value = encodeReachParam({ ...defaultInputs(config), site });
  if (!value) return null;
  return `${loc.origin}${loc.pathname}?${REACH_URL_KEY}=${value}#map`;
}

/** The inputs as JSON text, without the site's name. */
export function reachParamsJson(inputs: ReachInputs): string {
  const fields: Record<string, unknown> = {
    site: inputs.site ? { lat: inputs.site.lat, lon: inputs.site.lon } : null,
  };
  for (const k of ORDER) fields[k] = inputs[k];
  fields.terrain = inputs.terrain ?? 'tiles';
  return JSON.stringify({ type: REACH_PARAMS_TYPE, version: VERSION, inputs: fields }, null, 2);
}

/** Inputs from pasted text: the JSON above, or a link or bare `reach` value. */
export function parseReachParamsText(text: string): ReachInputs | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const doc = JSON.parse(trimmed) as Record<string, unknown>;
      if (doc.type !== REACH_PARAMS_TYPE || doc.version !== VERSION) return null;
      const inputs = parseInputs(doc.inputs);
      return inputs?.site ? inputs : null;
    } catch {
      return null;
    }
  }
  const q = trimmed.indexOf('?');
  if (q >= 0) {
    const search = trimmed.slice(q).split('#')[0];
    return reachInputsFromAddress(search);
  }
  return parseReachParam(trimmed.startsWith(`${REACH_URL_KEY}=`) ? trimmed.slice(6) : trimmed);
}
