// Reach forecast: turn the stored path loss into bands, pixels and figures.
// Pure. Changing power, gains, cable losses, SF or bandwidth only changes the
// budget number here, so the map repaints without a new sweep.

import { greatCircleDistanceM, type LatLon } from '../los/geometry';
import { worldPixel } from '../los/elevation';
import { bandForMargin, REACH_BANDS, type ReachBand } from './linkBudget';
import type { GridPlan } from './terrainGrid';

export type DrawnBand = Exclude<ReachBand, 'out'>;
export type BandColors = Record<DrawnBand, string>;

/** From the app's signal ramp (utils/cvd/palettes.ts): checked per colourblind mode and tone. */
export function bandColorsFromSignal(signal: {
  bad: string;
  mid: string;
  good: string;
}): BandColors {
  return { good: signal.good, fair: signal.mid, weak: signal.bad };
}

/** Bands also differ in opacity, so they stay apart in greyscale. */
export const BAND_ALPHA: Record<DrawnBand, number> = { good: 0.55, fair: 0.45, weak: 0.35 };

function hexToRgb(color: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(color.trim());
  if (!m) return [128, 128, 128];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * RGBA pixels for the grid: margin = budget - path loss, coloured by band,
 * transparent where out of reach or without a value.
 */
export function paintBands(
  pathLoss: Float32Array,
  budgetDb: number,
  colors: BandColors,
  out: Uint8ClampedArray = new Uint8ClampedArray(pathLoss.length * 4)
): Uint8ClampedArray {
  const [g, f, w] = REACH_BANDS.map((b) => b.minDb);
  const rgba = (band: DrawnBand): [number, number, number, number] => [
    ...hexToRgb(colors[band]),
    Math.round(BAND_ALPHA[band] * 255),
  ];
  const good = rgba('good');
  const fair = rgba('fair');
  const weak = rgba('weak');
  for (let i = 0; i < pathLoss.length; i++) {
    const m = budgetDb - pathLoss[i];
    const c = m >= g ? good : m >= f ? fair : m >= w ? weak : null; // NaN: null
    const o = i * 4;
    if (c) {
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = c[3];
    } else {
      out[o + 3] = 0;
    }
  }
  return out;
}

export interface ReachStats {
  /** Share of the cells with a value, per band, 0..1. */
  share: Record<ReachBand, number>;
  /** Share of the disc with a margin of 0 dB or more. */
  reachable: number;
  /** Distance of the farthest cell with a margin of 0 dB or more, metres (0: none). */
  farthestM: number;
}

export function reachStats(plan: GridPlan, pathLoss: Float32Array, budgetDb: number): ReachStats {
  const counts: Record<ReachBand, number> = { good: 0, fair: 0, weak: 0, out: 0 };
  let total = 0;
  let farthestPx2 = 0;
  const { width, x0, y0, siteX, siteY } = plan;
  for (let i = 0; i < pathLoss.length; i++) {
    const loss = pathLoss[i];
    if (Number.isNaN(loss)) continue;
    total++;
    const band = bandForMargin(budgetDb - loss);
    counts[band]++;
    if (band !== 'out') {
      const dx = x0 + (i % width) + 0.5 - siteX;
      const dy = y0 + Math.floor(i / width) + 0.5 - siteY;
      const d2 = dx * dx + dy * dy;
      if (d2 > farthestPx2) farthestPx2 = d2;
    }
  }
  const share = (n: number) => (total > 0 ? n / total : 0);
  return {
    share: {
      good: share(counts.good),
      fair: share(counts.fair),
      weak: share(counts.weak),
      out: share(counts.out),
    },
    reachable: share(counts.good + counts.fair + counts.weak),
    farthestM: Math.sqrt(farthestPx2) * plan.metresPerPixel,
  };
}

/** Path loss at a position, or NaN outside the computed disc. */
export function pathLossAt(plan: GridPlan, pathLoss: Float32Array, p: LatLon): number {
  const px = worldPixel(p, plan.zoom);
  const c = Math.floor(px.x - plan.x0);
  const r = Math.floor(px.y - plan.y0);
  if (c < 0 || r < 0 || c >= plan.width || r >= plan.height) return NaN;
  return pathLoss[r * plan.width + c];
}

export interface NodeInReach {
  id: string;
  name: string;
  distanceM: number;
  marginDb: number;
  band: ReachBand;
}

/** Known nodes inside the disc with their forecast margin, best first. */
export function nodesInReach(
  plan: GridPlan,
  pathLoss: Float32Array,
  budgetDb: number,
  site: LatLon,
  radiusM: number,
  nodes: Array<{ id: string; name: string; lat: number; lon: number }>
): NodeInReach[] {
  const out: NodeInReach[] = [];
  for (const n of nodes) {
    const distanceM = greatCircleDistanceM(site, n);
    if (distanceM > radiusM) continue;
    const loss = pathLossAt(plan, pathLoss, n);
    if (Number.isNaN(loss)) continue;
    const marginDb = budgetDb - loss;
    out.push({ id: n.id, name: n.name, distanceM, marginDb, band: bandForMargin(marginDb) });
  }
  return out.sort((a, b) => b.marginDb - a.marginDb);
}
