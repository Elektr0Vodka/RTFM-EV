// Reach forecast: the panel's inputs and the named studies kept in this
// browser (localStorage). A study holds the inputs only, never the raster:
// computing again takes seconds.

import { FALLBACK_FREQ_MHZ } from '../los/geometry';
import type { RadioConfig } from '../types';

export interface ReachSite {
  lat: number;
  lon: number;
  /** Node name when picked from a node. */
  label?: string;
}

export interface ReachInputs {
  site: ReachSite | null;
  txHeightM: number;
  rxHeightM: number;
  freqMhz: number;
  bwKhz: number;
  sf: number;
  cr: number;
  txPowerDbm: number;
  txGainDbi: number;
  txCableLossDb: number;
  rxGainDbi: number;
  rxCableLossDb: number;
  radiusKm: number;
}

export const RADIUS_CHOICES_KM = [5, 10, 25, 50] as const;
export const DEFAULT_RADIUS_KM = 10;
export const MAX_RADIUS_KM = 50;

/** Defaults: the connected radio where known, else the EU/UK (Narrow) preset and 22 dBm. */
export function defaultInputs(config?: RadioConfig | null): ReachInputs {
  const radio = config?.radio;
  return {
    site: null,
    txHeightM: 2,
    rxHeightM: 1.5,
    freqMhz: radio?.freq ?? FALLBACK_FREQ_MHZ,
    bwKhz: radio?.bw ?? 62.5,
    sf: radio?.sf ?? 8,
    cr: radio?.cr ?? 8,
    txPowerDbm: config?.tx_power ?? 22,
    txGainDbi: 0,
    txCableLossDb: 0,
    rxGainDbi: 0,
    rxCableLossDb: 0,
    radiusKm: DEFAULT_RADIUS_KM,
  };
}

export interface ReachStudy {
  id: string;
  name: string;
  savedAt: number;
  inputs: ReachInputs;
}

export const STUDIES_KEY = 'rtfm-reach-forecast-studies';
const MAX_STUDIES = 50;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): Store | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

const NUMBER_FIELDS: Array<Exclude<keyof ReachInputs, 'site'>> = [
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
  'radiusKm',
];

/** A stored study as typed data, or null when it does not have the right shape. */
function parseStudy(raw: unknown): ReachStudy | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  const inp = s.inputs as Record<string, unknown> | undefined;
  if (typeof s.id !== 'string' || typeof s.name !== 'string' || !inp) return null;
  for (const k of NUMBER_FIELDS)
    if (typeof inp[k] !== 'number' || !Number.isFinite(inp[k])) return null;
  const site = inp.site as Record<string, unknown> | null;
  const okSite =
    site === null ||
    (typeof site === 'object' && typeof site.lat === 'number' && typeof site.lon === 'number');
  if (!okSite) return null;
  return {
    id: s.id,
    name: s.name,
    savedAt: typeof s.savedAt === 'number' ? s.savedAt : 0,
    inputs: {
      ...(inp as unknown as ReachInputs),
      radiusKm: Math.min(MAX_RADIUS_KM, Math.max(1, inp.radiusKm as number)),
    },
  };
}

export function loadStudies(store: Store | null = storage()): ReachStudy[] {
  try {
    const raw = JSON.parse(store?.getItem(STUDIES_KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.map(parseStudy).filter((s): s is ReachStudy => s !== null);
  } catch {
    return [];
  }
}

function write(list: ReachStudy[], store: Store | null): boolean {
  try {
    store?.setItem(STUDIES_KEY, JSON.stringify(list));
    return store !== null;
  } catch {
    return false;
  }
}

/** Save under a name; a study with the same name is replaced. Returns the new list, or null when storage failed. */
export function saveStudy(
  name: string,
  inputs: ReachInputs,
  store: Store | null = storage(),
  now: number = Date.now()
): ReachStudy[] | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const list = loadStudies(store).filter((s) => s.name !== trimmed);
  const study: ReachStudy = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: trimmed,
    savedAt: now,
    inputs,
  };
  const next = [study, ...list].slice(0, MAX_STUDIES);
  return write(next, store) ? next : null;
}

export function deleteStudy(id: string, store: Store | null = storage()): ReachStudy[] {
  const next = loadStudies(store).filter((s) => s.id !== id);
  write(next, store);
  return next;
}
