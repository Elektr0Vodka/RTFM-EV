// Reach forecast: data loading for the opt-in site harness
// (reachSiteHarness.test.ts). Downloads once into REACH_HARNESS_DIR, then reads
// from there. Test-only; nothing here ships.

import fs from 'fs';
import path from 'path';
import { loadAhnGrid } from '../../reach/ahnGrid';
import {
  assembleGrid,
  planGrid,
  REACH_MAX_TILES,
  sampleGrid,
  type TerrainGrid,
} from '../../reach/terrainGrid';
import { budgetDb, sensitivityDbm } from '../../reach/linkBudget';
import { bag3dPointUrl, parseBuildings, type BuildingSet } from '../../los/bag3d';
import { LOOKUP_MARGIN_M } from '../../reach/siteCover';
import { readGeoTiff, inflateZlib, type Raster } from '../../los/geotiff';
import { DEM_TILES } from '../../map/engine/demTiles';
import type { DemTile } from '../../los/elevation';

export const DIR = process.env.REACH_HARNESS_DIR ?? '';
export const LABEL = process.env.REACH_HARNESS_LABEL ?? 'run';

export interface HarnessSite {
  name: string;
  site: { lat: number; lon: number };
}

export const HARNESS_SITES: HarnessSite[] = [
  // The phase 2 report's "beside the Dom tower" point, Utrecht. The AHN
  // surface there is the tower itself (101.5 m), so an antenna below that
  // stands inside the tower.
  { name: 'utrecht-dom', site: { lat: 52.0907, lon: 5.1214 } },
  // 16 m east of it, on open paving at the foot of the tower (surface = ground).
  { name: 'utrecht-dom-foot', site: { lat: 52.0907, lon: 5.121634 } },
  // A street in the Utrecht centre, 300 m north-west of the tower (surface = ground).
  { name: 'utrecht-centre-street', site: { lat: 52.09245, lon: 5.118622 } },
  // A low-rise residential street in Houten (picked for this harness).
  { name: 'houten', site: { lat: 52.0287, lon: 5.1668 } },
  // Under a tree in the Wilhelminapark, Utrecht: surface 19 m above the ground,
  // no 3D BAG building within 5 m.
  { name: 'utrecht-park-tree', site: { lat: 52.086, lon: 5.1403 } },
];

export const RADIUS_M = 2000;
export const FREQ_MHZ = 869.618;
const POWER = { txPowerDbm: 22, txGainDbi: 0, txCableLossDb: 0, rxGainDbi: 0, rxCableLossDb: 0 };
export const BUDGET = budgetDb(POWER, sensitivityDbm(8, 62.5));

function cached(file: string): Uint8Array | null {
  const p = path.join(DIR, file);
  return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
}

/** Minimal PNG reader for 8-bit RGB / RGBA terrain tiles (no interlace). */
async function decodePng(bytes: Uint8Array): Promise<DemTile> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Uint8Array[] = [];
  while (at < bytes.length) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + len);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const colourType = data[9];
      if (data[8] !== 8 || data[12] !== 0) throw new Error('unsupported PNG');
      channels = colourType === 6 ? 4 : colourType === 2 ? 3 : 0;
      if (!channels) throw new Error(`unsupported PNG colour type ${colourType}`);
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    at += 12 + len;
  }
  const joined = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of idat) {
    joined.set(c, o);
    o += c.length;
  }
  const raw = await inflateZlib(joined);
  const stride = width * channels;
  const pix = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pix[y * stride + x - channels] : 0;
      const b = y > 0 ? pix[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pix[(y - 1) * stride + x - channels] : 0;
      let v = src[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pix[y * stride + x] = v & 255;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = pix[i * channels];
    data[i * 4 + 1] = pix[i * channels + 1];
    data[i * 4 + 2] = pix[i * channels + 2];
    data[i * 4 + 3] = 255;
  }
  return { size: width, data };
}

export async function tilesGrid(s: HarnessSite): Promise<TerrainGrid> {
  const plan = planGrid(s.site, RADIUS_M, 12, REACH_MAX_TILES);
  const tiles = new Map<string, DemTile>();
  for (const [x, y] of plan.tiles) {
    const file = `tile-${plan.zoom}-${x}-${y}.png`;
    let bytes = cached(file);
    if (!bytes) {
      const url = DEM_TILES.replace('{z}', String(plan.zoom))
        .replace('{x}', String(x))
        .replace('{y}', String(y));
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      bytes = new Uint8Array(await res.arrayBuffer());
      fs.writeFileSync(path.join(DIR, file), bytes);
    }
    tiles.set(`${x}/${y}`, await decodePng(bytes));
  }
  const grid = assembleGrid(plan, (x, y) => tiles.get(`${x}/${y}`) ?? null, 'terrarium');
  if (!grid) throw new Error('tile missing');
  return grid;
}

export async function ahnGrid(s: HarnessSite): Promise<TerrainGrid> {
  let n = 0;
  const load = async (url: string): Promise<Raster | null> => {
    // Requests come in a fixed order per site, so a counter names them.
    const file = `ahn-${s.name}-${RADIUS_M}-${n++}.tif`;
    const hit = cached(file);
    if (hit) return readGeoTiff(hit.buffer as ArrayBuffer);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`AHN HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    fs.writeFileSync(path.join(DIR, file), bytes);
    return readGeoTiff(bytes.buffer as ArrayBuffer);
  };
  const { grid } = await loadAhnGrid(s.site, RADIUS_M, {
    load,
    concurrency: 1,
    loadFallback: () => tilesGrid(s),
  });
  return grid;
}

/** The forecast's 3D BAG lookup for a site, kept on disk like the rest. */
export async function siteBuildings(s: HarnessSite): Promise<BuildingSet> {
  const file = `bag3d-${s.name}.json`;
  let bytes = cached(file);
  if (!bytes) {
    const res = await fetch(bag3dPointUrl(s.site, LOOKUP_MARGIN_M));
    if (!res.ok) throw new Error(`3D BAG HTTP ${res.status}`);
    bytes = new Uint8Array(await res.arrayBuffer());
    fs.writeFileSync(path.join(DIR, file), bytes);
  }
  return parseBuildings(JSON.parse(new TextDecoder().decode(bytes)));
}

/** Roof above the bare ground at the site: the highest surface cell within 3 m, as the DSM rooftop pick would see it. */
export function rooftopM(grid: TerrainGrid): number {
  const g = grid.ground ? { plan: grid.plan, elev: grid.ground } : grid;
  const r = Math.max(1, Math.round(3 / grid.plan.metresPerPixel));
  let top = -Infinity;
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++)
      top = Math.max(top, sampleGrid(grid, grid.plan.siteX + dx, grid.plan.siteY + dy));
  return Math.max(2, top - sampleGrid(g, grid.plan.siteX, grid.plan.siteY));
}
