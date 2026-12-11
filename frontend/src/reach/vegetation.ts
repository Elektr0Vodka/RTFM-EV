// Reach forecast: vegetation loss, for a site antenna under trees.
// Pure and unit-tested.
//
// Source: Recommendation ITU-R P.833-10 (09/2021) "Attenuation in
// vegetation", Annex 1, section 2.1 "Terrestrial path with one terminal in
// woodland", read from the PDF on 2026-12-11:
//   A_ev = A_m [1 - exp(-d gamma / A_m)]  dB   (1)
// d is the length of path within the woodland (m), gamma the specific
// attenuation for very short paths (dB/m), A_m the maximum attenuation. The
// Recommendation defines A_ev as excess to all other mechanisms, diffraction
// included, so the sweep adds it to the path loss. Table 1 (measured in mixed
// forest near St. Petersburg, mean tree height 16 m) gives gamma and A_m at
// five frequencies.
//
// What is a choice of this tool, not in the Recommendation:
// - Between the table's frequencies both values are interpolated on
//   logarithmic axes (0.163 dB/m and 25.3 dB at 869.618 MHz); outside them the
//   nearest column is used.
// - Equation (1) is written for woodland. It is also used for a single tree
//   over the site; there the path is short and it comes down to d gamma, the
//   form of section 3.1, eq. (7), for a single tree (1.3 dB for 8 m).
// The Recommendation calls its values only typical: species, density, leaves
// and wind change them.

/** P.833-10 Table 1: [MHz, gamma dB/m, A_m dB]. */
const TABLE_1 = [
  [105.9, 0.04, 9.4],
  [466.475, 0.12, 18.0],
  [949.0, 0.17, 26.5],
  [1852.2, 0.3, 29.0],
  [2117.5, 0.34, 34.1],
] as const;

/** Specific attenuation (dB/m) and maximum attenuation (dB) at a frequency. */
export function vegetationParams(freqMhz: number): { gamma: number; maxDb: number } {
  const last = TABLE_1[TABLE_1.length - 1];
  if (freqMhz >= last[0]) return { gamma: last[1], maxDb: last[2] };
  let i = TABLE_1.length - 2;
  while (i > 0 && TABLE_1[i][0] > freqMhz) i--;
  const [f0, g0, a0] = TABLE_1[i];
  const [f1, g1, a1] = TABLE_1[i + 1];
  if (!(freqMhz > f0)) return { gamma: g0, maxDb: a0 };
  const x = Math.log(freqMhz / f0) / Math.log(f1 / f0);
  return { gamma: g0 * (g1 / g0) ** x, maxDb: a0 * (a1 / a0) ** x };
}

/** ITU-R P.833-10 eq. (1): loss in dB over `metres` of vegetation, one terminal in it. */
export function vegetationLossDb(metres: number, freqMhz: number): number {
  if (!(metres > 0)) return 0;
  const { gamma, maxDb } = vegetationParams(freqMhz);
  return maxDb * (1 - Math.exp((-metres * gamma) / maxDb));
}
