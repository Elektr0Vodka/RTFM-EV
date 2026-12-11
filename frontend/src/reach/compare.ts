// Reach forecast: compare two or three studies. Each kept study holds its own
// path loss grid and the power budget it had when it was added. To combine
// them they are sampled onto one grid covering all of them:
// - best of: per cell the highest margin of any study (a planned second
//   repeater: where at least one of them reaches);
// - difference: where only the second reaches, where only the first does,
//   and where both do.
// Pure.

import { metresPerPixel, worldPixel } from '../los/elevation';
import { bandForMargin } from './linkBudget';
import { gridCorners, pixelToLatLon, type GridPlan } from './terrainGrid';

export const MAX_COMPARE = 3;
/** Largest side of the combined grid, cells. */
export const COMPARE_MAX_SIDE = 2000;

export interface CompareEntry {
  id: string;
  label: string;
  plan: GridPlan;
  pathLoss: Float32Array;
  /** P_tx + gains - losses - sensitivity at the time it was added. */
  budgetDb: number;
  /** 'ahn': buildings and trees, 'tiles': terrain only. */
  sourceKind: 'tiles' | 'ahn';
}

/** Category codes of a combined view (0 = nothing drawn). */
export const CAT_NONE = 0;
export const CAT_GOOD = 1;
export const CAT_FAIR = 2;
export const CAT_WEAK = 3;
export const CAT_BOTH = 4;
export const CAT_ONLY_SECOND = 5;
export const CAT_ONLY_FIRST = 6;

/** One grid covering every entry's disc, at the finest entry's cell size (capped). */
export function comparePlan(entries: CompareEntry[], maxSide: number = COMPARE_MAX_SIDE): GridPlan {
  if (entries.length === 0) throw new Error('nothing to compare');
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const e of entries) {
    const [tl, , br] = gridCorners(e.plan);
    west = Math.min(west, tl[0]);
    north = Math.max(north, tl[1]);
    east = Math.max(east, br[0]);
    south = Math.min(south, br[1]);
  }
  let zoom = Math.max(...entries.map((e) => e.plan.zoom));
  const at = (z: number) => {
    const a = worldPixel({ lat: north, lon: west }, z);
    const b = worldPixel({ lat: south, lon: east }, z);
    return { a, b, side: Math.max(b.x - a.x, b.y - a.y) };
  };
  let box = at(zoom);
  if (box.side > maxSide) {
    zoom -= Math.log2(box.side / maxSide);
    box = at(zoom);
  }
  const x0 = Math.floor(box.a.x);
  const y0 = Math.floor(box.a.y);
  const first = entries[0].plan;
  const k = 2 ** (zoom - first.zoom);
  const centre = pixelToLatLon((box.a.x + box.b.x) / 2, (box.a.y + box.b.y) / 2, zoom);
  return {
    zoom,
    x0,
    y0,
    width: Math.max(1, Math.ceil(box.b.x) - x0),
    height: Math.max(1, Math.ceil(box.b.y) - y0),
    siteX: first.siteX * k,
    siteY: first.siteY * k,
    metresPerPixel: metresPerPixel(centre.lat, zoom),
    radiusPx: first.radiusPx * k,
    tiles: [],
  };
}

/** An entry's margin (budget - path loss) on another grid; NaN outside its disc. */
export function marginOn(plan: GridPlan, e: CompareEntry): Float32Array {
  const out = new Float32Array(plan.width * plan.height).fill(NaN);
  const k = 2 ** (e.plan.zoom - plan.zoom);
  const { x0, y0, width, height } = e.plan;
  for (let r = 0; r < plan.height; r++) {
    const row = Math.floor((plan.y0 + r + 0.5) * k - y0);
    if (row < 0 || row >= height) continue;
    for (let c = 0; c < plan.width; c++) {
      const col = Math.floor((plan.x0 + c + 0.5) * k - x0);
      if (col < 0 || col >= width) continue;
      const loss = e.pathLoss[row * width + col];
      if (!Number.isNaN(loss)) out[r * plan.width + c] = e.budgetDb - loss;
    }
  }
  return out;
}

/** Highest margin per cell (NaN where no study has a value). */
export function bestOf(margins: Float32Array[]): Float32Array {
  const out = new Float32Array(margins[0]?.length ?? 0).fill(NaN);
  for (const m of margins) {
    for (let i = 0; i < out.length; i++) {
      const v = m[i];
      if (!Number.isNaN(v) && !(v <= out[i])) out[i] = v;
    }
  }
  return out;
}

/** Band categories of a margin grid (good, fair, weak; out of reach and no value: none). */
export function bandCategories(margins: Float32Array): Uint8Array {
  const out = new Uint8Array(margins.length);
  for (let i = 0; i < margins.length; i++) {
    const b = bandForMargin(margins[i]);
    out[i] = b === 'good' ? CAT_GOOD : b === 'fair' ? CAT_FAIR : b === 'weak' ? CAT_WEAK : CAT_NONE;
  }
  return out;
}

/** Band categories straight from a path loss grid and a budget. */
export function bandCategoriesFromLoss(pathLoss: Float32Array, budgetDb: number): Uint8Array {
  const m = new Float32Array(pathLoss.length);
  for (let i = 0; i < m.length; i++) m[i] = budgetDb - pathLoss[i];
  return bandCategories(m);
}

/** Where the second reaches and the first does not, the other way round, and both (margin >= 0). */
export function differenceCategories(first: Float32Array, second: Float32Array): Uint8Array {
  const out = new Uint8Array(first.length);
  for (let i = 0; i < first.length; i++) {
    const a = first[i] >= 0;
    const b = second[i] >= 0;
    out[i] = a && b ? CAT_BOTH : b ? CAT_ONLY_SECOND : a ? CAT_ONLY_FIRST : CAT_NONE;
  }
  return out;
}

/** Area per category in km² (cells at the grid's reference cell size). */
export function categoryAreasKm2(plan: GridPlan, cats: Uint8Array): Map<number, number> {
  const cell = (plan.metresPerPixel * plan.metresPerPixel) / 1e6;
  const counts = new Map<number, number>();
  for (let i = 0; i < cats.length; i++) {
    const c = cats[i];
    if (c !== CAT_NONE) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const out = new Map<number, number>();
  counts.forEach((n, c) => out.set(c, n * cell));
  return out;
}

/** RGBA for a category grid: one colour and alpha per category, none transparent. */
export function paintCategories(
  cats: Uint8Array,
  colors: Record<number, [number, number, number, number]>,
  out: Uint8ClampedArray = new Uint8ClampedArray(cats.length * 4)
): Uint8ClampedArray {
  for (let i = 0; i < cats.length; i++) {
    const c = colors[cats[i]];
    const o = i * 4;
    if (cats[i] !== CAT_NONE && c) {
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
