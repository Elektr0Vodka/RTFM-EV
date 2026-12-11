// Reach forecast: building entry loss, for a site antenna indoors.
// Pure and unit-tested.
//
// Source: Recommendation ITU-R P.2109-2 (08/2023) "Prediction of building
// entry loss", Annex 1, section 3, read from the PDF on 2026-12-11:
//   L_BEL(P) = 10 log(10^(0.1 A(P)) + 10^(0.1 B(P)) + 10^(0.1 C))  dB   (1)
//   A(P) = F^-1(P) sigma1 + mu1   (2)     B(P) = F^-1(P) sigma2 + mu2   (3)
//   C = -3.0                      (4)     mu1 = L_h + L_e               (5)
//   mu2 = w + x log(f)            (6)     sigma1 = u + v log(f)         (7)
//   sigma2 = y + z log(f)         (8)
//   L_h = r + s log(f) + t (log(f))^2   (9)     L_e = 0.212 |theta|    (10)
// f in GHz, theta the elevation angle of the path at the facade in degrees.
// Table 1, "Traditional": r 12.64, s 3.72, t 0.96, u 9.6, v 2.0, w 9.1,
// x -3.0, y 4.5, z -2.0. The model covers about 80 MHz to 100 GHz.
//
// What this module uses: the median (P = 0.5, so F^-1(P) = 0 and the sigmas
// drop out), a horizontal path (theta = 0: a ground-level link, the facade
// elevation angle is a fraction of a degree), and the traditional building
// class (P.2109 section 2.1: the thermally-efficient class, metallised glass
// and foil-backed panels, is much higher; AHN cannot tell them apart). At
// 869 MHz the median is 14.2 dB. P.2109 defines the loss against the field
// just outside the building, without surrounding clutter; the sweep adds it
// to the loss of the path with the site's own building taken away.

const TRADITIONAL = { r: 12.64, s: 3.72, t: 0.96, w: 9.1, x: -3.0 } as const;

/** ITU-R P.2109-2 median building entry loss, traditional building, horizontal path. */
export function buildingEntryLossDb(freqMhz: number): number {
  if (!(freqMhz > 0)) return 0;
  const lf = Math.log10(freqMhz / 1000);
  const { r, s, t, w, x } = TRADITIONAL;
  const mu1 = r + s * lf + t * lf * lf; // eq. (9), (5) with L_e = 0
  const mu2 = w + x * lf; // eq. (6)
  const c = -3.0; // eq. (4)
  return 10 * Math.log10(10 ** (0.1 * mu1) + 10 ** (0.1 * mu2) + 10 ** (0.1 * c)); // eq. (1)
}

/**
 * Surface this many metres above the bare ground counts as a roof (or a tree
 * crown) over the site: higher than a car or a hedge, lower than a one-storey
 * roof. A choice for this tool, not from a Recommendation.
 */
export const COVERED_MIN_M = 2.5;
