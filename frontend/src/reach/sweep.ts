// Reach forecast: the radial sweep. Pure, runs in the workers and in tests.
//
// From the site, bearings fan out so that neighbouring bearings are at most
// one grid pixel apart at the edge of the disc. Along each bearing the ground
// is read once per pixel. Every sample on the bearing is a receiver: its path
// loss is free-space loss plus the knife-edge loss of the P.526 Bullington
// construction over the profile between it and the site (diffraction.ts).
//
// Two passes:
// - 'preview': only the dominant edge seen from the site (the point with the
//   steepest elevation angle so far), O(1) per receiver. Fills the map fast.
// - 'full': P.526 section 4.5.1 per receiver, O(n) per receiver.
// Ground is lowered by d^2 / (2 k R) as seen from the site (see
// diffraction.ts for why that equals P.526's chord frame).
//
// Site antenna covered (only with a separate bare ground, the AHN buildings
// source): when the surface at the pin is COVERED_MIN_M or more above the bare
// ground and higher than the antenna, the antenna is inside that building or
// under that tree; `params.siteCover` says which (siteCover.ts asks 3D BAG).
// Its own cover is then no obstacle: along each bearing the covered samples
// next to the site (surface COVERED_MIN_M or more above the ground) take the
// ground height. Instead every receiver gets
// - 'building' (also when not given): the ITU-R P.2109 median building entry
//   loss (buildingEntry.ts), 14.2 dB at 869 MHz;
// - 'trees': the ITU-R P.833 loss for the metres of cover on that bearing
//   (vegetation.ts), 1.3 dB for 8 m. The surface model does not say where the
//   trees end and a house touching them begins: that house counts as trees.
// Without this an antenna at 10 m inside the 100 m Dom tower in Utrecht saw
// the tower's own walls, 2 to 10 m away, as knife edges of 60 to 70 dB in
// every direction. Receivers are left as they were: a receiver under a roof
// is still taken as standing on the bare ground there.

import { buildingEntryLossDb, COVERED_MIN_M } from './buildingEntry';
import { bullingtonTaperDb, knifeEdgeLossDb, KNIFE_EDGE_MIN_V } from './diffraction';
import { sampleGrid, type TerrainGrid } from './terrainGrid';
import { vegetationLossDb } from './vegetation';
import { worldPixel } from '../los/elevation';
import {
  DEFAULT_K_FACTOR,
  EARTH_RADIUS_M,
  fsplDb,
  minCheckDistanceM,
  wavelengthM,
  type LatLon,
} from '../los/geometry';

export type SweepMode = 'preview' | 'full';

/** What changes the path loss: a new value of any of these needs a new sweep. */
export interface SweepParams {
  site: LatLon;
  radiusM: number;
  /** Antenna heights above the ground, metres. */
  txHeightM: number;
  rxHeightM: number;
  freqMhz: number;
  k?: number;
  /** What covers a site antenna below the surface; absent counts as 'building'. */
  siteCover?: 'building' | 'trees';
}

export interface SweepLayout {
  radialCount: number;
  steps: number;
  stepM: number;
  /** Receivers closer than this are left out (see los/geometry minCheckDistanceM). */
  minDistM: number;
}

export function sweepLayout(grid: TerrainGrid, params: SweepParams): SweepLayout {
  const { radiusPx, metresPerPixel } = grid.plan;
  return {
    radialCount: Math.max(8, Math.ceil(2 * Math.PI * radiusPx)),
    steps: Math.max(1, Math.floor(radiusPx)),
    stepM: metresPerPixel,
    minDistM: minCheckDistanceM(metresPerPixel, params.freqMhz),
  };
}

/** Exact positions every KNOT_EVERY steps, straight lines in pixel space between. */
const KNOT_EVERY = 32;

function destination(site: LatLon, bearingRad: number, distM: number): LatLon {
  const d = distM / EARTH_RADIUS_M;
  const lat1 = (site.lat * Math.PI) / 180;
  const lon1 = (site.lon * Math.PI) / 180;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearingRad)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return { lat: (lat2 * 180) / Math.PI, lon: (lon2 * 180) / Math.PI };
}

/**
 * Global pixel positions of samples 1..steps on radial r, as [u0, v0, u1, v1, ...].
 * The same function places samples in the worker and when the result is drawn.
 */
export function radialPixels(
  grid: TerrainGrid,
  params: SweepParams,
  layout: SweepLayout,
  r: number,
  out: Float64Array = new Float64Array(layout.steps * 2)
): Float64Array {
  const bearing = (2 * Math.PI * r) / layout.radialCount;
  const z = grid.plan.zoom;
  let prevK = 0;
  let pu = grid.plan.siteX;
  let pv = grid.plan.siteY;
  for (let k = Math.min(KNOT_EVERY, layout.steps); ;) {
    const p = worldPixel(destination(params.site, bearing, k * layout.stepM), z);
    const span = k - prevK;
    for (let s = prevK + 1; s <= k; s++) {
      const f = (s - prevK) / span;
      out[(s - 1) * 2] = pu + (p.x - pu) * f;
      out[(s - 1) * 2 + 1] = pv + (p.y - pv) * f;
    }
    if (k === layout.steps) break;
    prevK = k;
    pu = p.x;
    pv = p.y;
    k = Math.min(k + KNOT_EVERY, layout.steps);
  }
  return out;
}

/** The bare-ground grid: `ground` when the grid carries one, else the grid itself. */
function groundGrid(grid: TerrainGrid): TerrainGrid {
  return grid.ground ? { plan: grid.plan, elev: grid.ground } : grid;
}

/** Ground at the site (metres): the base of the site antenna, shown in the panel. */
export function siteGroundM(grid: TerrainGrid): number {
  return sampleGrid(groundGrid(grid), grid.plan.siteX, grid.plan.siteY);
}

/**
 * Height of the surface above the bare ground at the site, metres (0 when the
 * grid has no separate ground: terrain tiles).
 */
export function siteSurfaceAboveGroundM(grid: TerrainGrid): number {
  if (!grid.ground) return 0;
  return Math.max(0, sampleGrid(grid, grid.plan.siteX, grid.plan.siteY) - siteGroundM(grid));
}

/** The site antenna is below the surface at its pin: under a roof or a tree crown. */
export function siteCovered(grid: TerrainGrid, txHeightM: number): boolean {
  const above = siteSurfaceAboveGroundM(grid);
  return above >= COVERED_MIN_M && above > txHeightM;
}

/**
 * Path loss in dB for every sample of radials [r0, r1), written to `out` as
 * (r - r0) * steps + (j - 1). NaN for samples closer than minDistM.
 */
export function sweepRadials(
  grid: TerrainGrid,
  params: SweepParams,
  layout: SweepLayout,
  mode: SweepMode,
  r0: number,
  r1: number,
  out: Float32Array,
  onRadial?: (done: number) => void
): void {
  const { steps, stepM, minDistM } = layout;
  const k = params.k ?? DEFAULT_K_FACTOR;
  const twoRe = 2 * k * EARTH_RADIUS_M;
  const lambda = wavelengthM(params.freqMhz);
  const ht = siteGroundM(grid) + params.txHeightM;
  const pos = new Float64Array(steps * 2);
  const hull = new Int32Array(steps + 1);
  // Index 0 is the site; 1..steps the samples.
  const dist = new Float64Array(steps + 1);
  const g = new Float64Array(steps + 1);
  // Receiver ground: the same as g unless the grid has a separate bare ground.
  const bare = grid.ground ? groundGrid(grid) : null;
  const gr = bare ? new Float64Array(steps + 1) : g;
  const fspl = new Float64Array(steps + 1);
  // Site antenna covered (see the top of this file): AHN buildings source only.
  const covered = bare !== null && siteCovered(grid, params.txHeightM);
  const underTrees = covered && params.siteCover === 'trees';
  const siteEntryDb = covered && !underTrees ? buildingEntryLossDb(params.freqMhz) : 0;
  for (let j = 1; j <= steps; j++) {
    dist[j] = j * stepM;
    fspl[j] = fsplDb(dist[j], params.freqMhz);
  }
  const twoOverLambda = 2 / lambda;

  for (let r = r0; r < r1; r++) {
    radialPixels(grid, params, layout, r, pos);
    for (let j = 1; j <= steps; j++) {
      const d = dist[j];
      const drop = (d * d) / twoRe;
      g[j] = sampleGrid(grid, pos[(j - 1) * 2], pos[(j - 1) * 2 + 1]) - drop;
      if (bare) gr[j] = sampleGrid(bare, pos[(j - 1) * 2], pos[(j - 1) * 2 + 1]) - drop;
    }
    // The site's own building or trees: the covered samples next to the site.
    let run = 0;
    if (covered)
      while (run < steps && g[run + 1] - gr[run + 1] >= COVERED_MIN_M) {
        run++;
        g[run] = gr[run];
      }
    const base = (r - r0) * steps;
    // Steepest slope from the site over points 1..j-1, and where it is.
    let stim = -Infinity;
    let it = 0;
    let hullLen = 0;
    for (let j = 1; j <= steps; j++) {
      const d = dist[j];
      const hr = gr[j] + params.rxHeightM;
      let loss: number;
      if (d < minDistM) {
        loss = NaN;
      } else {
        const str = (hr - ht) / d;
        let v = -Infinity;
        if (it > 0 && mode === 'preview') {
          const di = dist[it];
          const h = g[it] - (ht + str * di);
          v = h * Math.sqrt(twoOverLambda * (1 / di + 1 / (d - di)));
        } else if (it > 0 && stim < str) {
          // Line of sight: the largest v over the profile (P.526 eq. 51).
          // q = sign(h) h^2 d / (d1 d2) rises with v (v^2 = q 2 / lambda), so the
          // loop compares q and takes one square root at the end.
          let qmax = -Infinity;
          for (let i = 1; i < j; i++) {
            const di = dist[i];
            const h = g[i] - ht - str * di;
            const q = (h * (h < 0 ? -h : h) * d) / (di * (d - di));
            if (q > qmax) qmax = q;
          }
          v = qmax < 0 ? -Math.sqrt(-qmax * twoOverLambda) : Math.sqrt(qmax * twoOverLambda);
        } else if (it > 0) {
          // Beyond the horizon: one edge where both steepest lines meet (eqs. 53 to 55).
          // The steepest line from the receiver touches the upper convex hull of
          // the profile, where the slope is unimodal: binary search.
          let lo = 0;
          let hi = hullLen - 1;
          while (lo < hi) {
            const m = (lo + hi) >> 1;
            const a = hull[m];
            const b = hull[m + 1];
            if ((g[a] - hr) / (d - dist[a]) < (g[b] - hr) / (d - dist[b])) lo = m + 1;
            else hi = m;
          }
          const srim = (g[hull[lo]] - hr) / (d - dist[hull[lo]]);
          const db = (hr - ht + srim * d) / (stim + srim);
          const h = ht + stim * db - (ht + str * db);
          v = db > 0 && db < d ? h * Math.sqrt(twoOverLambda * (1 / db + 1 / (d - db))) : -Infinity;
        }
        loss = fspl[j] + (v > KNIFE_EDGE_MIN_V ? bullingtonTaperDb(knifeEdgeLossDb(v), d) : 0);
      }
      loss += siteEntryDb;
      // The cover ends halfway between its last sample and the next one.
      if (underTrees) loss += vegetationLossDb(Math.min(j, run + 0.5) * stepM, params.freqMhz);
      out[base + j - 1] = loss;
      const s = (g[j] - ht) / d;
      if (s > stim) {
        stim = s;
        it = j;
      }
      // Add point j to the upper hull of points 1..j.
      while (hullLen >= 2) {
        const a = hull[hullLen - 2];
        const b = hull[hullLen - 1];
        const cross = (dist[b] - dist[a]) * (g[j] - g[a]) - (g[b] - g[a]) * (dist[j] - dist[a]);
        if (cross >= 0) hullLen--;
        else break;
      }
      hull[hullLen++] = j;
    }
    onRadial?.(r - r0 + 1);
  }
}

/**
 * Draw the per-sample losses into a grid of the terrain grid's size (row-major,
 * NaN = no value). Later radials overwrite earlier ones in a shared cell; the
 * values differ by a fraction of a pixel's worth of path. Cells inside the
 * disc that no sample hit take the mean of their hit neighbours.
 */
export function splatLosses(
  grid: TerrainGrid,
  params: SweepParams,
  layout: SweepLayout,
  chunks: Array<{ r0: number; r1: number; loss: Float32Array }>,
  out: Float32Array = new Float32Array(grid.plan.width * grid.plan.height)
): Float32Array {
  const { x0, y0, width, height, siteX, siteY, radiusPx } = grid.plan;
  out.fill(NaN);
  const pos = new Float64Array(layout.steps * 2);
  for (const { r0, r1, loss } of chunks) {
    for (let r = r0; r < r1; r++) {
      radialPixels(grid, params, layout, r, pos);
      const base = (r - r0) * layout.steps;
      for (let j = 0; j < layout.steps; j++) {
        const value = loss[base + j];
        if (Number.isNaN(value)) continue;
        const c = Math.floor(pos[j * 2] - x0);
        const row = Math.floor(pos[j * 2 + 1] - y0);
        if (c < 0 || row < 0 || c >= width || row >= height) continue;
        out[row * width + c] = value;
      }
    }
  }
  const minPx = layout.minDistM / grid.plan.metresPerPixel;
  for (let pass = 0; pass < 2; pass++) {
    const fill: number[] = [];
    for (let row = 1; row < height - 1; row++) {
      for (let c = 1; c < width - 1; c++) {
        const i = row * width + c;
        if (!Number.isNaN(out[i])) continue;
        const dx = x0 + c + 0.5 - siteX;
        const dy = y0 + row + 0.5 - siteY;
        const rr = Math.hypot(dx, dy);
        if (rr > radiusPx || rr < minPx) continue;
        let sum = 0;
        let n = 0;
        for (const k of [i - 1, i + 1, i - width, i + width]) {
          if (!Number.isNaN(out[k])) {
            sum += out[k];
            n++;
          }
        }
        if (n > 0) fill.push(i, sum / n);
      }
    }
    for (let f = 0; f < fill.length; f += 2) out[fill[f]] = fill[f + 1];
    if (fill.length === 0) break;
  }
  return out;
}
