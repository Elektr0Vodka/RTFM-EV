// AHN (Actueel Hoogtebestand Nederland) heights from PDOK's WCS, for the
// Line of sight profile. Coverages: dtm_05m (bare ground) and dsm_05m
// (surface: ground with buildings and trees), both 0.5 m, Netherlands only,
// heights in metres above NAP. The service is CORS-open and key-free.
//
// The path's sample points are fetched in chunks of consecutive points: one
// GetCoverage per chunk, cut out in WGS84 (the server reprojects) and scaled
// so a pixel is about one sample apart. A long diagonal path is so a few
// dozen small rasters instead of one huge one.
// Outside the Netherlands and on most water AHN has no data: those points
// come back null and the caller fills them from the global DEM.

import type { LatLon } from './geometry';
import { readGeoTiff, sampleRaster, type Raster } from './geotiff';

export type AhnCoverage = 'dtm_05m' | 'dsm_05m';

export const AHN_WCS = 'https://service.pdok.nl/rws/ahn/wcs/v1_0';
export const AHN_PIXEL_M = 0.5;
export const AHN_ATTRIBUTION = 'AHN (PDOK)';
const CRS_4326 = 'http://www.opengis.net/def/crs/EPSG/0/4326';

/** Points per GetCoverage request. */
export const AHN_CHUNK_POINTS = 64;
/** Largest raster side asked for, in pixels. */
const MAX_SIDE_PX = 512;
/** Requests in flight at once. */
const MAX_PARALLEL = 6;

export interface GeoBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

const M_PER_DEG_LAT = 111_320;
const mPerDegLon = (lat: number) => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

export function ahnCoverageUrl(
  coverage: AhnCoverage,
  box: GeoBox,
  widthPx: number,
  heightPx: number
): string {
  const f = (v: number) => v.toFixed(7);
  return (
    `${AHN_WCS}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${coverage}` +
    `&FORMAT=image/tiff&SUBSET=x(${f(box.west)},${f(box.east)})` +
    `&SUBSET=y(${f(box.south)},${f(box.north)})` +
    `&SUBSETTINGCRS=${CRS_4326}&OUTPUTCRS=${CRS_4326}` +
    `&SCALESIZE=x(${widthPx}),y(${heightPx})`
  );
}

export interface AhnRequest {
  /** Indexes into the points this request covers. */
  indexes: number[];
  box: GeoBox;
  widthPx: number;
  heightPx: number;
}

/**
 * Split `points` into requests of consecutive points, each a box around them
 * (padded by `padM`) at about `pixelM` per pixel.
 */
export function planAhnRequests(
  points: LatLon[],
  pixelM: number,
  chunk = AHN_CHUNK_POINTS,
  padM = 2 * pixelM
): AhnRequest[] {
  const out: AhnRequest[] = [];
  for (let start = 0; start < points.length; start += chunk) {
    const indexes: number[] = [];
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (let i = start; i < Math.min(points.length, start + chunk); i++) {
      indexes.push(i);
      const p = points[i];
      west = Math.min(west, p.lon);
      east = Math.max(east, p.lon);
      south = Math.min(south, p.lat);
      north = Math.max(north, p.lat);
    }
    const midLat = (south + north) / 2;
    const padLat = padM / M_PER_DEG_LAT;
    const padLon = padM / mPerDegLon(midLat);
    const box = {
      west: west - padLon,
      east: east + padLon,
      south: south - padLat,
      north: north + padLat,
    };
    const side = (deg: number, mPerDeg: number) =>
      Math.max(2, Math.min(MAX_SIDE_PX, Math.ceil((deg * mPerDeg) / pixelM)));
    out.push({
      indexes,
      box,
      widthPx: side(box.east - box.west, mPerDegLon(midLat)),
      heightPx: side(box.north - box.south, M_PER_DEG_LAT),
    });
  }
  return out;
}

/** Fetch one raster; null when there is none for that box. */
export type AhnRasterLoader = (url: string) => Promise<Raster | null>;

/**
 * Outside the Netherlands PDOK still answers with a raster, all no-data. An
 * error status or an XML exception report is a real failure: it is thrown,
 * so a broken request never passes as "no data here".
 */
export async function loadAhnRaster(url: string): Promise<Raster | null> {
  const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`AHN: HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('tiff')) throw new Error(`AHN: unexpected ${type || 'response'}`);
  return readGeoTiff(await res.arrayBuffer());
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(run));
  }
}

/**
 * Height at each point from one AHN coverage; null where AHN has no data
 * within `searchRadiusPx` pixels of the point.
 */
export async function fetchAhnHeights(
  points: LatLon[],
  coverage: AhnCoverage,
  opts: { pixelM: number; padM?: number; searchRadiusPx?: number; chunk?: number },
  load: AhnRasterLoader = loadAhnRaster
): Promise<(number | null)[]> {
  const out: (number | null)[] = points.map(() => null);
  const requests = planAhnRequests(points, opts.pixelM, opts.chunk, opts.padM);
  await inBatches(requests, MAX_PARALLEL, async (req) => {
    const raster = await load(ahnCoverageUrl(coverage, req.box, req.widthPx, req.heightPx));
    if (!raster) return;
    for (const i of req.indexes) {
      out[i] = sampleRaster(raster, points[i].lon, points[i].lat, opts.searchRadiusPx ?? 2);
    }
  });
  return out;
}

/**
 * Bare-ground height at a node, one request per point. A node often stands
 * on a building, where the bare-ground model has no data: the nearest ground
 * within about 40 m is taken instead.
 */
export async function fetchAhnGroundAt(
  points: LatLon[],
  load: AhnRasterLoader = loadAhnRaster
): Promise<(number | null)[]> {
  const out: (number | null)[] = [];
  for (const p of points) {
    const [h] = await fetchAhnHeights(
      [p],
      'dtm_05m',
      { pixelM: 1, padM: 40, searchRadiusPx: 40, chunk: 1 },
      load
    );
    out.push(h);
  }
  return out;
}
