// Reach forecast calibration: compare the forecast with what the app has
// measured, read-only. Pure and unit-tested.
//
// Both comparisons read the forecast's own path loss grid, so they judge
// exactly the map that is drawn:
// - direct links of the site's node (measured RSSI from /api/reach/measured-links)
//   against the received level the forecast gives at the other end's position;
// - Wardrive receptions heard straight from the site's node, per forecast
//   cell, against the forecast level in that cell.
// Error = forecast - measured, in dB: a positive mean says the forecast is too
// optimistic here. Path loss is the same in both directions, so a link the
// site's node heard counts as well as one heard from it; both use the TX
// power, gains and losses typed in the panel. The result is shown, never
// applied to the forecast.

import { greatCircleDistanceM, type LatLon } from '../../los/geometry';
import { worldPixel } from '../../los/elevation';
import {
  DEMOD_SNR_DB,
  RECEIVER_NOISE_FIGURE_DB,
  THERMAL_NOISE_DBM_PER_HZ,
  receivedDbm,
  type PowerParams,
} from '../linkBudget';
import type { GridPlan } from '../terrainGrid';
import type { ReachMeasuredLink } from '../../types';

/** Fewer links or places than this: the panel says the sample is too small to judge. */
export const MIN_CALIBRATION_SAMPLES = 5;
/** A node counts as the site when it is this close to it (a node pick puts the site on it). */
export const SITE_MATCH_M = 5;
/** Wardrive fixes less precise than this are left out (metres). */
export const MAX_WARDRIVE_ACCURACY_M = 100;

/** The thermal noise floor of the receiver in dBm: -174 + 10 log10(BW) + NF. */
export function thermalFloorDbm(bwKhz: number): number {
  if (!(bwKhz > 0)) return NaN;
  return THERMAL_NOISE_DBM_PER_HZ + 10 * Math.log10(bwKhz * 1000) + RECEIVER_NOISE_FIGURE_DB;
}

/**
 * Sensitivity with an optional measured noise floor: the floor is the higher of
 * the thermal floor and the measured one, plus the demodulator SNR for the SF.
 * Without a measured floor this equals linkBudget.sensitivityDbm.
 */
export function sensitivityWithFloor(
  sf: number,
  bwKhz: number,
  measuredFloorDbm: number | null
): { sensitivityDbm: number; measuredApplied: boolean } {
  const snr = DEMOD_SNR_DB[Math.round(sf)];
  const thermal = thermalFloorDbm(bwKhz);
  if (snr === undefined || !Number.isFinite(thermal))
    return { sensitivityDbm: NaN, measuredApplied: false };
  const applied =
    measuredFloorDbm !== null && Number.isFinite(measuredFloorDbm) && measuredFloorDbm > thermal;
  return { sensitivityDbm: (applied ? measuredFloorDbm : thermal) + snr, measuredApplied: applied };
}

/** Median of the samples (dBm), or null without any. */
export function medianDbm(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/** Grid cell index of a position, or -1 outside the grid. */
export function cellIndexAt(plan: GridPlan, p: LatLon): number {
  const px = worldPixel(p, plan.zoom);
  const c = Math.floor(px.x - plan.x0);
  const r = Math.floor(px.y - plan.y0);
  if (c < 0 || r < 0 || c >= plan.width || r >= plan.height) return -1;
  return r * plan.width + c;
}

export interface KnownPosition {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

/** The node standing on the site: the nearest one within SITE_MATCH_M, else null. */
export function siteNode(site: LatLon | null, candidates: KnownPosition[]): KnownPosition | null {
  if (!site) return null;
  let best: KnownPosition | null = null;
  let bestM = SITE_MATCH_M;
  for (const c of candidates) {
    const d = greatCircleDistanceM(site, c);
    if (d <= bestM) {
      best = c;
      bestM = d;
    }
  }
  return best;
}

/**
 * Measured links by the other end's key. A link named by a key prefix (a
 * repeater's neighbour report the server could not resolve) is used only when
 * exactly one known id starts with it.
 */
export function measuredByNode(
  links: ReachMeasuredLink[],
  ids: Iterable<string>
): Map<string, ReachMeasuredLink> {
  const out = new Map<string, ReachMeasuredLink>();
  const all = [...ids].map((id) => id.toLowerCase());
  for (const link of links) {
    let id: string | null = link.peer.toLowerCase();
    if (link.peer_is_prefix) {
      const hits = all.filter((k) => k.startsWith(id!));
      id = hits.length === 1 ? hits[0] : null;
    }
    if (id && !out.has(id)) out.set(id, link);
  }
  return out;
}

export interface CalibrationSample {
  /** A node id (links) or a grid cell index (Wardrive). */
  key: string;
  measuredDbm: number;
  forecastDbm: number;
  /** Forecast margin over the sensitivity in dB. */
  marginDb: number;
  /** Packets or receptions behind the measured mean. */
  packets: number;
}

export interface CalibrationSummary {
  /** Links or places compared. */
  count: number;
  packets: number;
  /** Mean of forecast - measured, dB (NaN without samples). */
  meanErrorDb: number;
  /** Sample standard deviation of the error, dB (NaN below two samples). */
  spreadDb: number;
  /** Really heard, but the forecast margin is below 0 dB. */
  outOfReach: number;
  /** At least MIN_CALIBRATION_SAMPLES. */
  enough: boolean;
}

export function summarize(samples: CalibrationSample[]): CalibrationSummary {
  const n = samples.length;
  let sum = 0;
  let packets = 0;
  let outOfReach = 0;
  for (const s of samples) {
    sum += s.forecastDbm - s.measuredDbm;
    packets += s.packets;
    if (s.marginDb < 0) outOfReach++;
  }
  const mean = n > 0 ? sum / n : NaN;
  let sq = 0;
  for (const s of samples) sq += (s.forecastDbm - s.measuredDbm - mean) ** 2;
  return {
    count: n,
    packets,
    meanErrorDb: mean,
    spreadDb: n > 1 ? Math.sqrt(sq / (n - 1)) : NaN,
    outOfReach,
    enough: n >= MIN_CALIBRATION_SAMPLES,
  };
}

export interface ForecastGrid {
  plan: GridPlan;
  pathLoss: Float32Array;
  site: LatLon;
  radiusM: number;
}

function forecastAt(
  grid: ForecastGrid,
  power: PowerParams,
  sensitivityDbm: number,
  p: LatLon
): { forecastDbm: number; marginDb: number } | null {
  if (greatCircleDistanceM(grid.site, p) > grid.radiusM) return null;
  const i = cellIndexAt(grid.plan, p);
  if (i < 0) return null;
  const loss = grid.pathLoss[i];
  if (!Number.isFinite(loss)) return null;
  const forecastDbm = receivedDbm(power, loss);
  return { forecastDbm, marginDb: forecastDbm - sensitivityDbm };
}

/** Measured direct links of the site's node with a located other end inside the disc. */
export function compareLinks(
  grid: ForecastGrid,
  power: PowerParams,
  sensitivityDbm: number,
  byNode: Map<string, ReachMeasuredLink>,
  positions: KnownPosition[]
): CalibrationSample[] {
  const out: CalibrationSample[] = [];
  for (const p of positions) {
    const link = byNode.get(p.id.toLowerCase());
    if (!link || link.rssi_samples <= 0 || link.rssi_mean === null) continue;
    const f = forecastAt(grid, power, sensitivityDbm, p);
    if (!f) continue;
    out.push({ key: p.id, measuredDbm: link.rssi_mean, packets: link.rssi_samples, ...f });
  }
  return out;
}

/** The parts of a Wardrive reception the comparison reads. */
export interface WardriveReception {
  lat: number;
  lon: number;
  rssi: number | null;
  accuracy: number | null;
  hops: number;
  sender: { kind: string | null; id: string | null };
}

const SENDER_KINDS = new Set(['relay', 'advert_pubkey', 'discover_pubkey']);

/**
 * Heard straight from the node with this key: the last relay of a flood
 * packet, or the node's own advert or discovery answer with no hops. Ids
 * shorter than two bytes are too ambiguous and are left out.
 */
export function heardDirectlyFrom(r: WardriveReception, key: string): boolean {
  const id = r.sender.id?.toLowerCase();
  if (!id || id.length < 4 || !r.sender.kind || !SENDER_KINDS.has(r.sender.kind)) return false;
  if (r.sender.kind !== 'relay' && r.hops !== 0) return false;
  return key.toLowerCase().startsWith(id);
}

/** The sender ids the server filter is asked for: 2- and 3-byte relays, 8-byte and full keys. */
export function senderIdsFor(key: string): string[] {
  const k = key.toLowerCase();
  return [k.slice(0, 4), k.slice(0, 6), k.slice(0, 16), k];
}

/** Wardrive receptions from the site's node, averaged per forecast cell. */
export function compareWardrive(
  grid: ForecastGrid,
  power: PowerParams,
  sensitivityDbm: number,
  receptions: WardriveReception[],
  key: string
): CalibrationSample[] {
  const cells = new Map<number, { sum: number; n: number; lat: number; lon: number }>();
  for (const r of receptions) {
    if (r.rssi === null || !Number.isFinite(r.rssi)) continue;
    if (r.accuracy !== null && r.accuracy > MAX_WARDRIVE_ACCURACY_M) continue;
    if (!heardDirectlyFrom(r, key)) continue;
    const i = cellIndexAt(grid.plan, r);
    if (i < 0) continue;
    const c = cells.get(i);
    if (c) {
      c.sum += r.rssi;
      c.n++;
    } else cells.set(i, { sum: r.rssi, n: 1, lat: r.lat, lon: r.lon });
  }
  const out: CalibrationSample[] = [];
  for (const [i, c] of cells) {
    const f = forecastAt(grid, power, sensitivityDbm, c);
    if (!f) continue;
    out.push({ key: String(i), measuredDbm: c.sum / c.n, packets: c.n, ...f });
  }
  return out;
}
