// Reach forecast, Netherlands only: what covers a site antenna that is below
// the AHN surface at its own point. AHN does not tell a roof from a tree
// crown, so this asks 3D BAG which buildings stand at the site.
//
// Network: one GET to 3D BAG per site position, kept in memory. The rooftop
// pick (rooftop.ts) reads the same answer. Nothing goes over the radio.

import { fetchBuildingsAt, footprintDistanceM, type BuildingSet } from '../los/bag3d';
import type { LatLon } from '../los/geometry';

/**
 * 'building': indoors. 'trees': under something that is not a 3D BAG building
 * (a tree, or a structure 3D BAG does not have). 'unchecked': 3D BAG did not
 * answer, counted as indoors.
 */
export type SiteCover = 'building' | 'trees' | 'unchecked';

/**
 * Half the side of the square asked for, metres: the coarsest AHN cell of the
 * tool (5 m at 5 km), so one answer serves every radius.
 */
export const LOOKUP_MARGIN_M = 5;
/** Give up on 3D BAG after this long and go on without it. A choice for this tool. */
export const LOOKUP_TIMEOUT_MS = 8000;
const MAX_CACHED = 50;

const cache = new Map<string, Promise<BuildingSet>>();

export function clearSiteCoverCache(): void {
  cache.clear();
}

async function fetchWithTimeout(p: LatLon): Promise<BuildingSet> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LOOKUP_TIMEOUT_MS);
  try {
    return await fetchBuildingsAt(p, LOOKUP_MARGIN_M, ctrl.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The 3D BAG buildings within LOOKUP_MARGIN_M of a site. One request per
 * position (six decimals, as the sweep key); a failed one is not kept, so the
 * next run asks again.
 */
export function buildingsNearSite(p: LatLon): Promise<BuildingSet> {
  const key = `${p.lat.toFixed(6)},${p.lon.toFixed(6)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const asked = fetchWithTimeout(p);
  asked.catch(() => {
    if (cache.get(key) === asked) cache.delete(key);
  });
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value!);
  cache.set(key, asked);
  return asked;
}

/**
 * What covers the antenna, from the buildings near it. A building counts when
 * its footprint is within `toleranceM` of the site and its highest roof point
 * is above the antenna (an antenna above the roof but below a tree that
 * overhangs it is not indoors).
 *
 * The tolerance is one grid cell (2 to 5 m): the surface height at the pin is
 * blended from samples up to one cell away (terrainGrid.ts sampleGrid), so a
 * building that close can be what covers the pin in the grid.
 */
export function coverFromBuildings(
  set: BuildingSet,
  site: LatLon,
  antennaNapM: number,
  toleranceM: number
): 'building' | 'trees' {
  return set.buildings.some(
    (b) => b.heightM > antennaNapM && footprintDistanceM(b, site) <= toleranceM
  )
    ? 'building'
    : 'trees';
}

/** Look up what covers the site antenna. Never rejects: no answer is 'unchecked'. */
export async function resolveSiteCover(
  site: LatLon,
  antennaNapM: number,
  toleranceM: number,
  lookup: (p: LatLon) => Promise<BuildingSet> = buildingsNearSite
): Promise<SiteCover> {
  try {
    return coverFromBuildings(await lookup(site), site, antennaNapM, toleranceM);
  } catch (err) {
    console.warn('3D BAG building check failed', err);
    return 'unchecked';
  }
}
