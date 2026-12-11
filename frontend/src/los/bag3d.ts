// Building heights from 3D BAG (3dbag.nl) for the Line of sight profile:
// every building whose footprint the path crosses, from the 3D BAG WFS
// (CORS-open, key-free), with its highest roof point (b3_h_max, metres above
// NAP, the same datum as AHN). The server does the crossing test
// (INTERSECTS with the A-B line); this module puts each building's height on
// the sample points inside its footprint.

import type { LatLon } from './geometry';

export const BAG3D_WFS = 'https://data.3dbag.nl/api/BAG3D/wfs';
export const BAG3D_ATTRIBUTION = '3D BAG';
/** Most buildings one profile asks for. */
export const BAG3D_MAX_FEATURES = 5000;

export interface Building {
  /** Outer rings of the footprint, [lon, lat] pairs. */
  rings: Array<Array<[number, number]>>;
  /** Highest roof point, metres above NAP. */
  heightM: number;
}

export interface BuildingSet {
  buildings: Building[];
  /** True when the path crosses more buildings than were loaded. */
  capped: boolean;
}

export function bag3dUrl(a: LatLon, b: LatLon): string {
  const line = `SRID=4326;LINESTRING(${a.lon} ${a.lat}, ${b.lon} ${b.lat})`;
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'BAG3D:lod12',
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    propertyName: 'geom,b3_h_max',
    count: String(BAG3D_MAX_FEATURES),
    CQL_FILTER: `INTERSECTS(geom, ${line})`,
  });
  return `${BAG3D_WFS}?${params.toString()}`;
}

interface Feature {
  geometry?: { type?: string; coordinates?: unknown };
  properties?: { b3_h_max?: unknown };
}

/** The buildings in a WFS GeoJSON answer; features without height or footprint are skipped. */
export function parseBuildings(json: unknown): BuildingSet {
  const doc = json as { features?: Feature[]; numberMatched?: unknown };
  const buildings: Building[] = [];
  for (const f of doc.features ?? []) {
    const h = Number(f.properties?.b3_h_max);
    if (!Number.isFinite(h)) continue;
    const type = f.geometry?.type;
    const coords = f.geometry?.coordinates as unknown;
    let polygons: unknown[] = [];
    if (type === 'Polygon') polygons = [coords];
    else if (type === 'MultiPolygon' && Array.isArray(coords)) polygons = coords;
    const rings: Array<Array<[number, number]>> = [];
    for (const poly of polygons) {
      const outer = Array.isArray(poly) ? poly[0] : null;
      if (!Array.isArray(outer)) continue;
      const ring = outer
        .filter((c): c is [number, number] => Array.isArray(c) && c.length >= 2)
        .map((c) => [Number(c[0]), Number(c[1])] as [number, number]);
      if (ring.length >= 3) rings.push(ring);
    }
    if (rings.length > 0) buildings.push({ rings, heightM: h });
  }
  const matched = Number(doc.numberMatched);
  const capped =
    (Number.isFinite(matched) && matched > buildings.length) ||
    (doc.features?.length ?? 0) >= BAG3D_MAX_FEATURES;
  return { buildings, capped };
}

export async function fetchBuildingsAlong(a: LatLon, b: LatLon): Promise<BuildingSet> {
  const res = await fetch(bag3dUrl(a, b), { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`3D BAG: HTTP ${res.status}`);
  return parseBuildings(await res.json());
}

/** The buildings whose footprint contains a point (Reach forecast's rooftop pick). */
export function bag3dPointUrl(p: LatLon): string {
  const params = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    typeNames: 'BAG3D:lod12',
    outputFormat: 'application/json',
    srsName: 'EPSG:4326',
    propertyName: 'geom,b3_h_max',
    count: '10',
    CQL_FILTER: `INTERSECTS(geom, SRID=4326;POINT(${p.lon} ${p.lat}))`,
  });
  return `${BAG3D_WFS}?${params.toString()}`;
}

export async function fetchBuildingsAt(p: LatLon): Promise<BuildingSet> {
  const res = await fetch(bag3dPointUrl(p), { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`3D BAG: HTTP ${res.status}`);
  return parseBuildings(await res.json());
}

function inRing(ring: Array<[number, number]>, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Raise the profile to each building's roof where the path runs through it.
 * Only the points between the ends change (the ends are the antennas' ground).
 * A building narrower than the sample spacing that no point falls in still
 * counts: its height goes on the point nearest its centre.
 * Returns how many buildings changed the profile.
 */
export function applyBuildings(
  points: LatLon[],
  elevationsM: number[],
  buildings: Building[]
): number {
  const last = points.length - 1;
  let used = 0;
  for (const bld of buildings) {
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    let cx = 0;
    let cy = 0;
    let n = 0;
    for (const ring of bld.rings) {
      for (const [x, y] of ring) {
        west = Math.min(west, x);
        east = Math.max(east, x);
        south = Math.min(south, y);
        north = Math.max(north, y);
        cx += x;
        cy += y;
        n++;
      }
    }
    let hit = false;
    for (let i = 1; i < last; i++) {
      const p = points[i];
      if (p.lon < west || p.lon > east || p.lat < south || p.lat > north) continue;
      if (bld.rings.some((r) => inRing(r, p.lon, p.lat))) {
        elevationsM[i] = Math.max(elevationsM[i], bld.heightM);
        hit = true;
      }
    }
    if (!hit && n > 0 && last >= 2) {
      cx /= n;
      cy /= n;
      let best = 1;
      let bestD = Infinity;
      for (let i = 1; i < last; i++) {
        const d = (points[i].lon - cx) ** 2 + (points[i].lat - cy) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      elevationsM[best] = Math.max(elevationsM[best], bld.heightM);
      hit = true;
    }
    if (hit) used++;
  }
  return used;
}
