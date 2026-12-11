// Reach forecast, Netherlands only: a terrain grid with buildings and trees
// from AHN (PDOK WCS, the same service the Line of sight tool reads). Two
// coverages per run: dsm_05m (surface: ground, buildings, trees) for the
// obstacles and dtm_05m (bare ground) for the receivers and the base of the
// site antenna.
//
// The grid is in Web Mercator pixels like the tile grid (terrainGrid.ts), at
// a fractional zoom chosen so a cell is 2 to 5 m on the ground. PDOK cuts and
// scales each 512 px block in EPSG:3857 to exactly the grid's cells, with
// INTERPOLATION=NEAREST: every cell is a real 0.5 m AHN sample, so rooftops
// keep their height (averaging would flatten them). Checked on 2026-12-11:
// the service offers NEAREST, AVERAGE and BILINEAR, its default output is
// byte-identical to NEAREST, and the returned GeoTIFF's origin and pixel size
// match the requested box.
//
// No data: water has none in either coverage; the bare-ground coverage has
// none under buildings. Water takes the worldwide terrain tiles' height;
// holes under buildings take the mean of the surrounding ground.
//
// Network: GET requests to PDOK (and the terrain tiles for water). Nothing
// goes to the RTFM-EV backend and nothing over the radio.

import { AHN_ATTRIBUTION, AHN_WCS, loadAhnRaster, type AhnCoverage } from '../los/ahn';
import type { Raster } from '../los/geotiff';
import type { LatLon } from '../los/geometry';
import { DEM_TILE_SIZE } from '../map/engine/demTiles';
import { sampleGrid, type GridPlan, type TerrainGrid } from './terrainGrid';

/** Radius choices with buildings: the grid stays at most about 2000 x 2000 cells. */
export const AHN_RADIUS_CHOICES_KM = [1, 2, 5] as const;
export const AHN_MAX_RADIUS_KM = 5;
/** Finest cell; larger radii get coarser cells (radius / 1000), 5 m at 5 km. */
export const AHN_MIN_CELL_M = 2;
/** Side of one GetCoverage block, pixels (the Line of sight tool's cap too). */
export const AHN_BLOCK_PX = 512;
/** Requests in flight at once. */
export const AHN_CONCURRENCY = 6;
/** Below this share of AHN data inside the disc the site is taken as outside the Netherlands. */
export const AHN_MIN_COVERAGE = 0.1;

const MERC_HALF = 20037508.342789244;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 6378137;
const CRS_3857 = 'http://www.opengis.net/def/crs/EPSG/0/3857';

/** A rough box around the Netherlands: the buildings choice is offered inside it only. */
export function inNetherlandsBox(p: LatLon): boolean {
  return p.lat >= 50.7 && p.lat <= 53.7 && p.lon >= 3.2 && p.lon <= 7.3;
}

/** Ground metres per cell for a radius. */
export function ahnCellM(radiusM: number): number {
  return Math.max(AHN_MIN_CELL_M, radiusM / 1000);
}

function worldPx(p: LatLon, z: number) {
  const scale = DEM_TILE_SIZE * 2 ** z;
  const sin = Math.sin((p.lat * Math.PI) / 180);
  return {
    x: ((p.lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/** The grid for a disc: same shape as a tile plan, no tiles, a fractional zoom. */
export function planAhnGrid(site: LatLon, radiusM: number): GridPlan {
  const cellM = ahnCellM(radiusM);
  const cos = Math.cos((site.lat * Math.PI) / 180);
  const zoom = Math.log2((cos * EARTH_CIRCUMFERENCE_M) / (DEM_TILE_SIZE * cellM));
  const { x, y } = worldPx(site, zoom);
  const radiusPx = radiusM / cellM;
  const pad = 2;
  const x0 = Math.floor(x - radiusPx - pad);
  const y0 = Math.floor(y - radiusPx - pad);
  return {
    zoom,
    x0,
    y0,
    width: Math.ceil(x + radiusPx + pad) - x0,
    height: Math.ceil(y + radiusPx + pad) - y0,
    siteX: x,
    siteY: y,
    metresPerPixel: cellM,
    radiusPx,
    tiles: [],
  };
}

export interface AhnBlock {
  /** First column and row in the grid, and size in cells. */
  col: number;
  row: number;
  width: number;
  height: number;
}

/** The grid cut into blocks of at most AHN_BLOCK_PX a side. */
export function ahnBlocks(plan: GridPlan, blockPx: number = AHN_BLOCK_PX): AhnBlock[] {
  const out: AhnBlock[] = [];
  for (let row = 0; row < plan.height; row += blockPx) {
    for (let col = 0; col < plan.width; col += blockPx) {
      out.push({
        col,
        row,
        width: Math.min(blockPx, plan.width - col),
        height: Math.min(blockPx, plan.height - row),
      });
    }
  }
  return out;
}

/** Global pixel at the plan's zoom to EPSG:3857 metres. */
function mercX(plan: GridPlan, px: number): number {
  return (px / (DEM_TILE_SIZE * 2 ** plan.zoom)) * 2 * MERC_HALF - MERC_HALF;
}
function mercY(plan: GridPlan, py: number): number {
  return MERC_HALF - (py / (DEM_TILE_SIZE * 2 ** plan.zoom)) * 2 * MERC_HALF;
}

/** GetCoverage for one block: cut in EPSG:3857 to the block's cells, nearest-sample scaling. */
export function ahnBlockUrl(coverage: AhnCoverage, plan: GridPlan, b: AhnBlock): string {
  const f = (v: number) => v.toFixed(4);
  const west = mercX(plan, plan.x0 + b.col);
  const east = mercX(plan, plan.x0 + b.col + b.width);
  const north = mercY(plan, plan.y0 + b.row);
  const south = mercY(plan, plan.y0 + b.row + b.height);
  return (
    `${AHN_WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${coverage}` +
    `&FORMAT=image/tiff&SUBSET=x(${f(west)},${f(east)})&SUBSET=y(${f(south)},${f(north)})` +
    `&SUBSETTINGCRS=${CRS_3857}&OUTPUTCRS=${CRS_3857}` +
    `&SCALESIZE=x(${b.width}),y(${b.height})&INTERPOLATION=NEAREST`
  );
}

function isNodata(r: Raster, v: number): boolean {
  if (!Number.isFinite(v)) return true;
  if (r.nodata === null) return false;
  return Math.abs(v - r.nodata) <= Math.abs(r.nodata) * 1e-6;
}

/** Copy one block's raster into the grid (NaN where AHN has no data). */
export function copyBlock(plan: GridPlan, out: Float32Array, b: AhnBlock, r: Raster): void {
  if (r.width !== b.width || r.height !== b.height) {
    throw new Error(`AHN: got ${r.width}x${r.height}, asked ${b.width}x${b.height}`);
  }
  for (let j = 0; j < b.height; j++) {
    const at = (b.row + j) * plan.width + b.col;
    for (let i = 0; i < b.width; i++) {
      const v = r.values[j * r.width + i];
      out[at + i] = isNodata(r, v) ? NaN : v;
    }
  }
}

/**
 * Fill NaN cells from their neighbours, outward from the data: each round
 * gives the cells next to known ones the mean of their known 4-neighbours.
 * Linear in the number of cells. A grid without any value stays NaN.
 */
export function fillHoles(a: Float32Array, width: number): void {
  const queued = new Uint8Array(a.length);
  let frontier: number[] = [];
  const neighbours = (i: number, visit: (k: number) => void) => {
    const c = i % width;
    if (c > 0) visit(i - 1);
    if (c < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i < a.length - width) visit(i + width);
  };
  for (let i = 0; i < a.length; i++) {
    if (!Number.isNaN(a[i])) continue;
    let known = false;
    neighbours(i, (k) => {
      if (!Number.isNaN(a[k])) known = true;
    });
    if (known) {
      queued[i] = 1;
      frontier.push(i);
    }
  }
  const values: number[] = [];
  while (frontier.length > 0) {
    values.length = 0;
    for (const i of frontier) {
      let sum = 0;
      let n = 0;
      neighbours(i, (k) => {
        if (!Number.isNaN(a[k])) {
          sum += a[k];
          n++;
        }
      });
      values.push(n > 0 ? sum / n : NaN);
    }
    const next: number[] = [];
    frontier.forEach((i, f) => {
      a[i] = values[f];
    });
    for (const i of frontier) {
      neighbours(i, (k) => {
        if (!queued[k] && Number.isNaN(a[k])) {
          queued[k] = 1;
          next.push(k);
        }
      });
    }
    frontier = next;
  }
}

/** Share of the cells inside the disc that have a value. */
export function discCoverage(plan: GridPlan, a: Float32Array): number {
  let inside = 0;
  let known = 0;
  for (let r = 0; r < plan.height; r++) {
    const dy = plan.y0 + r + 0.5 - plan.siteY;
    for (let c = 0; c < plan.width; c++) {
      const dx = plan.x0 + c + 0.5 - plan.siteX;
      if (dx * dx + dy * dy > plan.radiusPx * plan.radiusPx) continue;
      inside++;
      if (!Number.isNaN(a[r * plan.width + c])) known++;
    }
  }
  return inside > 0 ? known / inside : 0;
}

export class AhnUnavailableError extends Error {
  /** 'load': a request failed; 'coverage': AHN has (almost) no data around the site. */
  readonly reason: 'load' | 'coverage';
  constructor(reason: 'load' | 'coverage', message: string) {
    super(message);
    this.reason = reason;
    this.name = 'AhnUnavailableError';
  }
}

/**
 * Fill the no-data cells of the two coverages:
 * - no surface and no ground (water, or outside AHN): both from `fallback`
 *   (the terrain tiles), or from the neighbours when there is no fallback;
 * - ground missing under a surface (a building): the surrounding ground;
 * - surface missing over ground: the ground.
 * Afterwards the surface is never below the ground.
 */
export function mergeAhn(
  plan: GridPlan,
  dsm: Float32Array,
  dtm: Float32Array,
  fallback: ((u: number, v: number) => number) | null
): void {
  const n = plan.width * plan.height;
  for (let i = 0; i < n; i++) {
    const s = dsm[i];
    const g = dtm[i];
    if (Number.isNaN(s) && Number.isNaN(g)) {
      if (fallback) {
        const v = fallback(
          plan.x0 + (i % plan.width) + 0.5,
          plan.y0 + Math.floor(i / plan.width) + 0.5
        );
        if (Number.isFinite(v)) {
          dsm[i] = v;
          dtm[i] = v;
        }
      }
    } else if (Number.isNaN(s)) {
      dsm[i] = g;
    }
  }
  fillHoles(dtm, plan.width);
  fillHoles(dsm, plan.width);
  for (let i = 0; i < n; i++) if (dsm[i] < dtm[i]) dsm[i] = dtm[i];
}

export interface AhnLoadOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  load?: (url: string) => Promise<Raster | null>;
  /** Terrain tiles for water: a grid at its own zoom, read by global pixel. */
  loadFallback?: () => Promise<TerrainGrid | null>;
  concurrency?: number;
}

export interface AhnGridResult {
  grid: TerrainGrid;
  requests: number;
  /** Share of the disc with AHN surface data, 0..1. */
  coverage: number;
}

export const AHN_SOURCE_CREDIT = `${AHN_ATTRIBUTION}, CC0`;

/** Load both coverages for the disc and merge them into one grid with a separate ground. */
export async function loadAhnGrid(
  site: LatLon,
  radiusM: number,
  opts: AhnLoadOptions = {}
): Promise<AhnGridResult> {
  const plan = planAhnGrid(site, radiusM);
  const blocks = ahnBlocks(plan);
  const size = plan.width * plan.height;
  const dsm = new Float32Array(size).fill(NaN);
  const dtm = new Float32Array(size).fill(NaN);
  const jobs: Array<{ cov: AhnCoverage; block: AhnBlock; out: Float32Array }> = [];
  for (const block of blocks) {
    jobs.push({ cov: 'dsm_05m', block, out: dsm });
    jobs.push({ cov: 'dtm_05m', block, out: dtm });
  }
  const load = opts.load ?? loadAhnRaster;
  const total = jobs.length;
  let done = 0;
  let failure: unknown = null;
  opts.onProgress?.(0, total);
  const lane = async () => {
    while (jobs.length > 0 && failure === null) {
      if (opts.signal?.aborted) return;
      const job = jobs.shift()!;
      try {
        const raster = await load(ahnBlockUrl(job.cov, plan, job.block));
        if (raster) copyBlock(plan, job.out, job.block, raster);
      } catch (err) {
        failure ??= err;
        return;
      }
      done++;
      opts.onProgress?.(done, total);
    }
  };
  const lanes = Math.max(1, Math.min(opts.concurrency ?? AHN_CONCURRENCY, total));
  await Promise.all(Array.from({ length: lanes }, lane));
  if (opts.signal?.aborted) throw new DOMException('Reach forecast canceled', 'AbortError');
  if (failure !== null) {
    throw new AhnUnavailableError(
      'load',
      `AHN could not be loaded: ${failure instanceof Error ? failure.message : String(failure)}`
    );
  }
  const coverage = discCoverage(plan, dsm);
  if (coverage < AHN_MIN_COVERAGE)
    throw new AhnUnavailableError('coverage', 'no AHN data at this site');

  let fallback: ((u: number, v: number) => number) | null = null;
  try {
    const g = (await opts.loadFallback?.()) ?? null;
    if (g) {
      const k = 2 ** (g.plan.zoom - plan.zoom);
      fallback = (u, v) => sampleGrid(g, u * k, v * k);
    }
  } catch {
    // No terrain tiles: water is filled from the neighbouring AHN cells instead.
  }
  if (opts.signal?.aborted) throw new DOMException('Reach forecast canceled', 'AbortError');
  mergeAhn(plan, dsm, dtm, fallback);
  return { grid: { plan, elev: dsm, ground: dtm }, requests: total, coverage };
}
