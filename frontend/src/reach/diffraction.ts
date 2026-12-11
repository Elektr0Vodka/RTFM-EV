// Reach forecast: diffraction loss over terrain. Pure and unit-tested.
//
// Source: Recommendation ITU-R P.526-14 (01/2018) "Propagation by diffraction",
// text extracted from the PDF on 2026-12-11:
// - section 4.1, eq. (26): v = h sqrt((2 / lambda) (1/d1 + 1/d2)), h the height
//   of the obstacle top above the straight line between the ends (negative
//   below it), d1 and d2 its distances from the ends;
// - eq. (31), for v greater than -0.78:
//   J(v) = 6.9 + 20 log10( sqrt((v - 0.1)^2 + 1) + v - 0.1 )  dB, else 0;
// - section 4.5.1 "Bullington model": eqs. (49) to (56). Line of sight path
//   (the steepest slope from the transmitter is below the direct line): the
//   loss is J of the largest v over the profile (eq. 51, 52). Trans-horizon
//   path: one equivalent edge where the steepest lines from both ends meet
//   (eqs. 53 to 56).
// What this module leaves out on purpose: P.526's taper term (eq. 57) and the
// spherical-earth correction of section 4.5.2. They belong to the complete
// method; the forecast uses the equivalent knife edge alone, as designed.
//
// Earth curvature: P.526 raises each profile point by d_i (d - d_i) / (2 k R)
// relative to the chord. The sweep instead lowers each point by d_i^2 / (2 k R)
// as seen from the site; the clearances are identical (the difference is a
// straight line through both antenna tips), so one profile per bearing serves
// every receiver on it.

import { DEFAULT_K_FACTOR, EARTH_RADIUS_M } from '../los/geometry';

/** Below this v, eq. (31) gives no loss. */
export const KNIFE_EDGE_MIN_V = -0.78;

/** ITU-R P.526-14 eq. (31): knife-edge loss in dB. */
export function knifeEdgeLossDb(v: number): number {
  if (!(v > KNIFE_EDGE_MIN_V)) return 0;
  const a = v - 0.1;
  return 6.9 + 20 * Math.log10(Math.sqrt(a * a + 1) + a);
}

/** ITU-R P.526-14 eq. (26), all lengths in metres. */
export function diffractionV(hM: number, d1M: number, d2M: number, lambdaM: number): number {
  if (!(d1M > 0) || !(d2M > 0) || !(lambdaM > 0)) return -Infinity;
  return hM * Math.sqrt((2 / lambdaM) * (1 / d1M + 1 / d2M));
}

export interface BullingtonResult {
  lossDb: number;
  /** v of the point that sets the loss. */
  v: number;
  /** 'los': the direct line clears the terrain (loss only from Fresnel-zone intrusion). */
  kind: 'los' | 'beyond';
}

export interface BullingtonInput {
  /** Distances from the transmitter, metres, increasing; first 0, last the path length. */
  distancesM: ArrayLike<number>;
  /** Ground height at each distance (metres), without earth curvature. */
  groundM: ArrayLike<number>;
  txHeightM: number;
  rxHeightM: number;
  lambdaM: number;
  k?: number;
}

/**
 * Reference implementation of the P.526 section 4.5.1 construction for one
 * path, written as the Recommendation states it (chord frame). The sweep has
 * its own faster loop; the tests check one against the other.
 */
export function bullingtonLoss(input: BullingtonInput): BullingtonResult {
  const { distancesM: dist, groundM: g, txHeightM, rxHeightM, lambdaM } = input;
  const k = input.k ?? DEFAULT_K_FACTOR;
  const n = dist.length;
  const d = dist[n - 1];
  const hts = g[0] + txHeightM;
  const hrs = g[n - 1] + rxHeightM;
  const re = k * EARTH_RADIUS_M;
  const raised = (i: number) => g[i] + (dist[i] * (d - dist[i])) / (2 * re);

  let stim = -Infinity;
  for (let i = 1; i < n - 1; i++) stim = Math.max(stim, (raised(i) - hts) / dist[i]);
  const str = (hrs - hts) / d;

  if (stim < str) {
    let vmax = -Infinity;
    for (let i = 1; i < n - 1; i++) {
      const di = dist[i];
      const line = (hts * (d - di) + hrs * di) / d;
      vmax = Math.max(vmax, diffractionV(raised(i) - line, di, d - di, lambdaM));
    }
    return { lossDb: knifeEdgeLossDb(vmax), v: vmax, kind: 'los' };
  }

  let srim = -Infinity;
  for (let i = 1; i < n - 1; i++) srim = Math.max(srim, (raised(i) - hrs) / (d - dist[i]));
  const db = (hrs - hts + srim * d) / (stim + srim);
  const h = hts + stim * db - (hts * (d - db) + hrs * db) / d;
  const v = diffractionV(h, db, d - db, lambdaM);
  return { lossDb: knifeEdgeLossDb(v), v, kind: 'beyond' };
}
