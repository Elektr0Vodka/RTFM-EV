// Reach forecast: one elevation grid around the site, assembled from the same
// XYZ DEM tiles the Line of sight tool reads (los/elevation.ts). The grid is
// in Web Mercator pixels at one zoom, so the result raster drawn from it lines
// up with the map as a plain image between its four corners. Pure; the tile
// loading lives in runReach.ts.

import {
  decodeTerrarium,
  metresPerPixel,
  worldPixel,
  type DemTile,
  type TileEncoding,
  decodeMapbox,
} from '../los/elevation';
import type { LatLon } from '../los/geometry';
import { DEM_TILE_SIZE } from '../map/engine/demTiles';

export const REACH_MAX_ZOOM = 12;
export const REACH_MIN_ZOOM = 8;
/** At most this many tiles per run (about 8 MB of download at z12). */
export const REACH_MAX_TILES = 100;
/** Pixels of margin around the disc, so bilinear reads at the edge have neighbours. */
const EDGE_PAD_PX = 2;

export interface GridPlan {
  zoom: number;
  /** Global pixel of the grid's top-left cell. */
  x0: number;
  y0: number;
  width: number;
  height: number;
  /** The site in global pixels (continuous; a pixel's value sits at its centre i + 0.5). */
  siteX: number;
  siteY: number;
  /** Ground metres per pixel at the site's latitude. */
  metresPerPixel: number;
  radiusPx: number;
  tiles: Array<[number, number]>;
}

function planAt(site: LatLon, radiusM: number, z: number): GridPlan {
  const { x, y } = worldPixel(site, z);
  const mpp = metresPerPixel(site.lat, z);
  const radiusPx = radiusM / mpp;
  const x0 = Math.floor(x - radiusPx - EDGE_PAD_PX);
  const y0 = Math.floor(y - radiusPx - EDGE_PAD_PX);
  const x1 = Math.ceil(x + radiusPx + EDGE_PAD_PX);
  const y1 = Math.ceil(y + radiusPx + EDGE_PAD_PX);
  const tiles: Array<[number, number]> = [];
  const ty0 = Math.max(0, Math.floor(y0 / DEM_TILE_SIZE));
  const ty1 = Math.min(2 ** z - 1, Math.floor((y1 - 1) / DEM_TILE_SIZE));
  const seen = new Set<string>();
  for (let ty = ty0; ty <= ty1; ty++) {
    for (
      let gx = Math.floor(x0 / DEM_TILE_SIZE);
      gx <= Math.floor((x1 - 1) / DEM_TILE_SIZE);
      gx++
    ) {
      const tx = ((gx % 2 ** z) + 2 ** z) % 2 ** z;
      const key = `${tx}/${ty}`;
      if (seen.has(key)) continue;
      seen.add(key);
      tiles.push([tx, ty]);
    }
  }
  return {
    zoom: z,
    x0,
    y0,
    width: x1 - x0,
    height: y1 - y0,
    siteX: x,
    siteY: y,
    metresPerPixel: mpp,
    radiusPx,
    tiles,
  };
}

/** The highest zoom (up to the source's own) whose grid needs at most `maxTiles` tiles. */
export function planGrid(
  site: LatLon,
  radiusM: number,
  maxZoom: number = REACH_MAX_ZOOM,
  maxTiles: number = REACH_MAX_TILES
): GridPlan {
  const top = Math.max(REACH_MIN_ZOOM, Math.min(REACH_MAX_ZOOM, Math.floor(maxZoom)));
  let plan = planAt(site, radiusM, top);
  for (let z = top - 1; z >= REACH_MIN_ZOOM && plan.tiles.length > maxTiles; z--) {
    plan = planAt(site, radiusM, z);
  }
  return plan;
}

export interface TerrainGrid {
  plan: GridPlan;
  /** Elevation in metres per cell, row-major, width x height. */
  elev: Float32Array;
  /**
   * Bare ground per cell, when `elev` is a surface model (AHN DSM: buildings
   * and trees). Receivers and the site's antenna height count from this;
   * `elev` is then only the obstacles. Absent: `elev` is the ground.
   */
  ground?: Float32Array;
}

const DECODE: Record<TileEncoding, (r: number, g: number, b: number) => number> = {
  terrarium: decodeTerrarium,
  mapbox: decodeMapbox,
};

/** Copy the tiles' pixels into one grid. Returns null when a tile is missing. */
export function assembleGrid(
  plan: GridPlan,
  getTile: (x: number, y: number) => DemTile | null,
  encoding: TileEncoding = 'terrarium'
): TerrainGrid | null {
  const decode = DECODE[encoding];
  const { x0, y0, width, height, zoom } = plan;
  const n = 2 ** zoom;
  const worldPx = DEM_TILE_SIZE * n;
  const elev = new Float32Array(width * height);
  for (let r = 0; r < height; r++) {
    const gy = Math.max(0, Math.min(worldPx - 1, y0 + r));
    const ty = Math.floor(gy / DEM_TILE_SIZE);
    const ly = gy - ty * DEM_TILE_SIZE;
    let lastTx = -1;
    let tile: DemTile | null = null;
    for (let c = 0; c < width; c++) {
      const gx = (((x0 + c) % worldPx) + worldPx) % worldPx;
      const tx = Math.floor(gx / DEM_TILE_SIZE);
      if (tx !== lastTx) {
        tile = getTile(tx, ty);
        lastTx = tx;
        if (!tile) return null;
      }
      const i = (ly * tile!.size + (gx - tx * DEM_TILE_SIZE)) * 4;
      const d = tile!.data;
      elev[r * width + c] = decode(d[i], d[i + 1], d[i + 2]);
    }
  }
  return { plan, elev };
}

/** Bilinear elevation at a global pixel position (u, v); clamps at the grid edge. */
export function sampleGrid(grid: TerrainGrid, u: number, v: number): number {
  const { x0, y0, width, height } = grid.plan;
  const fx = u - x0 - 0.5;
  const fy = v - y0 - 0.5;
  let c = Math.floor(fx);
  let r = Math.floor(fy);
  let tx = fx - c;
  let ty = fy - r;
  if (c < 0) {
    c = 0;
    tx = 0;
  } else if (c >= width - 1) {
    c = width - 2;
    tx = 1;
  }
  if (r < 0) {
    r = 0;
    ty = 0;
  } else if (r >= height - 1) {
    r = height - 2;
    ty = 1;
  }
  const e = grid.elev;
  const i = r * width + c;
  const top = e[i] + (e[i + 1] - e[i]) * tx;
  const bottom = e[i + width] + (e[i + width + 1] - e[i + width]) * tx;
  return top + (bottom - top) * ty;
}

/** Global pixel to latitude and longitude at zoom z. */
export function pixelToLatLon(x: number, y: number, z: number): LatLon {
  const scale = DEM_TILE_SIZE * 2 ** z;
  const lon = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { lat, lon };
}

/** Corners of the grid as [lon, lat], in the order MapLibre's image source wants (TL, TR, BR, BL). */
export function gridCorners(
  plan: GridPlan
): [[number, number], [number, number], [number, number], [number, number]] {
  const { x0, y0, width, height, zoom } = plan;
  const tl = pixelToLatLon(x0, y0, zoom);
  const br = pixelToLatLon(x0 + width, y0 + height, zoom);
  return [
    [tl.lon, tl.lat],
    [br.lon, tl.lat],
    [br.lon, br.lat],
    [tl.lon, br.lat],
  ];
}
