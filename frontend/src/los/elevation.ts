// Line of sight: ground elevation along a path from the terrarium DEM tiles
// (the same key-free source Wardrive's 3D view uses, map/engine/demTiles.ts).
//
// Zoom and sample count:
// - Tiles are read at z12 (about 38 m per pixel at the equator, about 24 m at
//   52 degrees north). z10, Wardrive's 3D cap, is about 150 m per pixel and
//   smooths away the ridges and dikes that decide a link. A path that would
//   need more than LOS_MAX_TILES tiles at z12 drops one zoom level at a time
//   (to z8 at most), so a long link stays a handful of requests.
// - One sample per DEM pixel along the path (the DEM has no finer detail),
//   at least 128 and at most 1024 samples.
// The pure parts (tile maths, terrarium decoding, bilinear sampling) are
// unit-tested with synthetic tiles; loadDemTile is the only part that touches
// the network and a canvas.

import { DEM_TILE_SIZE, demTileUrl } from '../map/engine/demTiles';
import { greatCircleDistanceM, samplePath, type LatLon } from './geometry';

export const LOS_TILE_ZOOM = 12;
export const LOS_MIN_TILE_ZOOM = 8;
export const LOS_MAX_TILES = 24;
export const LOS_MIN_SAMPLES = 128;
export const LOS_MAX_SAMPLES = 1024;

/** RGBA pixels of one DEM tile (row-major, 4 bytes per pixel). */
export interface DemTile {
  size: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** Terrarium encoding: metres = (R * 256 + G + B / 256) - 32768. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

const MAX_MERCATOR_LAT = 85.0511287798;

/** Global pixel position (Web Mercator, tile size 256) of a point at zoom z. */
export function worldPixel(p: LatLon, z: number, tileSize: number = DEM_TILE_SIZE) {
  const scale = tileSize * 2 ** z;
  const lat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, p.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  const x = ((p.lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Ground metres per DEM pixel at a latitude and zoom. */
export function metresPerPixel(lat: number, z: number, tileSize: number = DEM_TILE_SIZE): number {
  return (Math.cos((lat * Math.PI) / 180) * 2 * Math.PI * 6378137) / (tileSize * 2 ** z);
}

export const tileKey = (z: number, x: number, y: number) => `${z}/${x}/${y}`;

/** The four pixels (global coordinates) a bilinear read at (x, y) uses. */
function bilinearCorners(px: { x: number; y: number }) {
  // Pixel i covers [i, i + 1); its value sits at the centre i + 0.5.
  const u = px.x - 0.5;
  const v = px.y - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  return { x0, y0, fx: u - x0, fy: v - y0 };
}

function wrapX(gx: number, z: number, tileSize: number) {
  const world = tileSize * 2 ** z;
  return ((gx % world) + world) % world;
}

function clampY(gy: number, z: number, tileSize: number) {
  return Math.max(0, Math.min(tileSize * 2 ** z - 1, gy));
}

/** Every tile a bilinear read of these points needs, as [x, y] at zoom z. */
export function tilesForPoints(
  points: LatLon[],
  z: number,
  tileSize: number = DEM_TILE_SIZE
): Array<[number, number]> {
  const seen = new Map<string, [number, number]>();
  for (const p of points) {
    const { x0, y0 } = bilinearCorners(worldPixel(p, z, tileSize));
    for (const gx of [x0, x0 + 1]) {
      for (const gy of [y0, y0 + 1]) {
        const tx = Math.floor(wrapX(gx, z, tileSize) / tileSize);
        const ty = Math.floor(clampY(gy, z, tileSize) / tileSize);
        const key = `${tx}/${ty}`;
        if (!seen.has(key)) seen.set(key, [tx, ty]);
      }
    }
  }
  return [...seen.values()];
}

/** Sample count: one per DEM pixel along the path, clamped. */
export function sampleCountFor(distanceM: number, metresPerSample: number): number {
  if (!(distanceM > 0) || !(metresPerSample > 0)) return LOS_MIN_SAMPLES;
  const n = Math.ceil(distanceM / metresPerSample) + 1;
  return Math.max(LOS_MIN_SAMPLES, Math.min(LOS_MAX_SAMPLES, n));
}

export interface ProfilePlan {
  zoom: number;
  points: LatLon[];
  tiles: Array<[number, number]>;
  distanceM: number;
}

/** Pick the zoom and sample points for a path (see the header for the rules). */
export function planProfile(a: LatLon, b: LatLon): ProfilePlan {
  const distanceM = greatCircleDistanceM(a, b);
  const midLat = (a.lat + b.lat) / 2;
  let plan: ProfilePlan | null = null;
  for (let z = LOS_TILE_ZOOM; z >= LOS_MIN_TILE_ZOOM; z--) {
    const points = samplePath(a, b, sampleCountFor(distanceM, metresPerPixel(midLat, z)));
    const tiles = tilesForPoints(points, z);
    plan = { zoom: z, points, tiles, distanceM };
    if (tiles.length <= LOS_MAX_TILES) break;
  }
  return plan!;
}

/**
 * Bilinear elevation at each point, from tiles at zoom z. `getTile` returns
 * null for a tile that is not available; the result is then null too.
 */
export function sampleElevations(
  points: LatLon[],
  z: number,
  getTile: (x: number, y: number) => DemTile | null
): number[] | null {
  const out: number[] = [];
  for (const p of points) {
    const size = DEM_TILE_SIZE;
    const { x0, y0, fx, fy } = bilinearCorners(worldPixel(p, z, size));
    const at = (gx: number, gy: number): number | null => {
      const wx = wrapX(gx, z, size);
      const wy = clampY(gy, z, size);
      const tile = getTile(Math.floor(wx / size), Math.floor(wy / size));
      if (!tile) return null;
      const lx = Math.floor(wx) % size;
      const ly = Math.floor(wy) % size;
      const i = (ly * tile.size + lx) * 4;
      return decodeTerrarium(tile.data[i], tile.data[i + 1], tile.data[i + 2]);
    };
    const v00 = at(x0, y0);
    const v10 = at(x0 + 1, y0);
    const v01 = at(x0, y0 + 1);
    const v11 = at(x0 + 1, y0 + 1);
    if (v00 === null || v10 === null || v01 === null || v11 === null) return null;
    const top = v00 + (v10 - v00) * fx;
    const bottom = v01 + (v11 - v01) * fx;
    out.push(top + (bottom - top) * fy);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Network: fetch and decode tiles (browser only).

const TILE_CACHE_LIMIT = 96;
const tileCache = new Map<string, Promise<DemTile>>();

async function fetchAndDecode(z: number, x: number, y: number): Promise<DemTile> {
  const res = await fetch(demTileUrl(z, x, y), { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`DEM tile ${tileKey(z, x, y)}: HTTP ${res.status}`);
  const blob = await res.blob();
  // No colour management or premultiplying: the RGB values are data, not colour.
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  // Read the size before close(): a closed ImageBitmap reports 0 x 0.
  const size = bitmap.width;
  if (size !== DEM_TILE_SIZE || bitmap.height !== DEM_TILE_SIZE) {
    bitmap.close?.();
    throw new Error(`DEM tile ${tileKey(z, x, y)}: unexpected size`);
  }
  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(size, size)
      : Object.assign(document.createElement('canvas'), { width: size, height: size });
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as
    OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error('No 2D canvas to decode a DEM tile');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return { size, data: ctx.getImageData(0, 0, size, size).data };
}

/** One DEM tile, cached for the page's lifetime (a failed tile is retried next time). */
export function loadDemTile(z: number, x: number, y: number): Promise<DemTile> {
  const key = tileKey(z, x, y);
  const hit = tileCache.get(key);
  if (hit) {
    // Refresh its place in the (insertion-ordered) cache.
    tileCache.delete(key);
    tileCache.set(key, hit);
    return hit;
  }
  const p = fetchAndDecode(z, x, y);
  tileCache.set(key, p);
  p.catch(() => tileCache.delete(key));
  while (tileCache.size > TILE_CACHE_LIMIT) {
    const oldest = tileCache.keys().next().value;
    if (oldest === undefined) break;
    tileCache.delete(oldest);
  }
  return p;
}

export interface ElevationProfile {
  points: LatLon[];
  elevationsM: number[];
  distanceM: number;
  zoom: number;
  metresPerPixel: number;
}

/** Fetch the tiles a path needs and read the ground elevation along it. */
export async function fetchElevationProfile(
  a: LatLon,
  b: LatLon,
  loadTile: (z: number, x: number, y: number) => Promise<DemTile> = loadDemTile
): Promise<ElevationProfile> {
  const plan = planProfile(a, b);
  const loaded = new Map<string, DemTile>();
  await Promise.all(
    plan.tiles.map(async ([x, y]) => {
      loaded.set(`${x}/${y}`, await loadTile(plan.zoom, x, y));
    })
  );
  const elevationsM = sampleElevations(
    plan.points,
    plan.zoom,
    (x, y) => loaded.get(`${x}/${y}`) ?? null
  );
  if (!elevationsM) throw new Error('DEM tile missing');
  return {
    points: plan.points,
    elevationsM,
    distanceM: plan.distanceM,
    zoom: plan.zoom,
    metresPerPixel: metresPerPixel((a.lat + b.lat) / 2, plan.zoom),
  };
}
