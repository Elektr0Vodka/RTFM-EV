// Reach forecast, Netherlands only: how high the roof under the site is, so
// the antenna height above ground can be "roof plus mast". The roof is the
// highest roof point of the 3D BAG building whose footprint holds the site
// (b3_h_max, metres above NAP); without a building there, the AHN surface
// height at the site (trees, other structures). Ground is the AHN bare ground
// near the site (the nearest within about 40 m, as Line of sight does).
//
// Network: GET requests to 3D BAG and PDOK only, on the user's click.

import { fetchAhnGroundAt, fetchAhnHeights } from '../los/ahn';
import { footprintDistanceM, type BuildingSet } from '../los/bag3d';
import type { LatLon } from '../los/geometry';
import { buildingsNearSite } from './siteCover';

/** 3D BAG's licence (CC BY 4.0) asks for this credit (docs.3dbag.nl/en/copyright). */
export const BAG3D_CREDIT = '© 3DBAG by tudelft3d and 3DGI';
/** Less than this above the ground is not a roof. */
export const MIN_ROOF_M = 0.5;

export type RooftopSource = 'bag3d' | 'ahn_dsm';

export interface RooftopPick {
  /** Roof (or surface) above the ground, metres; 0 when there is nothing above ground. */
  roofM: number;
  /** Bare ground, metres above NAP (AHN). */
  groundM: number;
  /** Roof or surface, metres above NAP. */
  topM: number;
  /** Where the top came from; null when nothing above ground was found. */
  source: RooftopSource | null;
}

export interface RooftopDeps {
  buildingsAt: (p: LatLon) => Promise<BuildingSet>;
  groundAt: (p: LatLon) => Promise<number | null>;
  surfaceAt: (p: LatLon) => Promise<number | null>;
}

const defaultDeps: RooftopDeps = {
  // The same lookup (and cache) the forecast uses, so one request serves both.
  buildingsAt: async (p) => {
    const set = await buildingsNearSite(p);
    return { ...set, buildings: set.buildings.filter((b) => footprintDistanceM(b, p) === 0) };
  },
  groundAt: async (p) => (await fetchAhnGroundAt([p]))[0],
  surfaceAt: async (p) =>
    (
      await fetchAhnHeights([p], 'dsm_05m', {
        pixelM: 0.5,
        padM: 2,
        searchRadiusPx: 2,
        chunk: 1,
      })
    )[0],
};

export class RooftopUnavailableError extends Error {
  constructor() {
    super('no AHN ground at this point');
    this.name = 'RooftopUnavailableError';
  }
}

/** Roof height above the ground at a point. Throws RooftopUnavailableError outside AHN. */
export async function pickRooftop(
  p: LatLon,
  deps: RooftopDeps = defaultDeps
): Promise<RooftopPick> {
  const [ground, buildings] = await Promise.all([deps.groundAt(p), deps.buildingsAt(p)]);
  if (ground === null || !Number.isFinite(ground)) throw new RooftopUnavailableError();
  let top = -Infinity;
  for (const b of buildings.buildings) top = Math.max(top, b.heightM);
  let source: RooftopSource | null = null;
  if (Number.isFinite(top) && top - ground >= MIN_ROOF_M) {
    source = 'bag3d';
  } else {
    const surface = await deps.surfaceAt(p);
    if (surface !== null && Number.isFinite(surface) && surface - ground >= MIN_ROOF_M) {
      top = surface;
      source = 'ahn_dsm';
    }
  }
  if (source === null) return { roofM: 0, groundM: ground, topM: ground, source: null };
  return { roofM: top - ground, groundM: ground, topM: top, source };
}
