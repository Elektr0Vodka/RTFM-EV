// Line of sight: the radio-path maths, pure and unit-tested.
//
// Standard formulas, written fresh for RTFM-EV:
// - first Fresnel zone radius at a point: r = sqrt(lambda * d1 * d2 / (d1 + d2)),
//   lambda = c / f;
// - earth bulge at a point: h = d1 * d2 / (2 * k * R), R = 6371 km, k = 4/3
//   (standard atmospheric refraction);
// - free-space path loss: FSPL(dB) = 20 log10(d_km) + 20 log10(f_MHz) + 32.44.
//
// The profile is drawn in a "flat earth" frame: the straight line runs between
// the two antenna tips and the earth bulge is added to the terrain under it.
// That is the usual way to read a path profile and gives the same clearance as
// working on a curved earth, to the accuracy that matters here.

export const EARTH_RADIUS_M = 6_371_000;
export const SPEED_OF_LIGHT_M_S = 299_792_458;
/** Standard refraction (4/3 earth). */
export const DEFAULT_K_FACTOR = 4 / 3;
/** The usual rule: 60 % of the first Fresnel zone free of obstacles is "clear". */
export const FRESNEL_CLEAR_FRACTION = 0.6;
export const DEFAULT_ANTENNA_HEIGHT_M = 2;
/** Used only when no radio config is known: the EU/UK (Narrow) preset in utils/radioPresets.ts. */
export const FALLBACK_FREQ_MHZ = 869.618;

export interface LatLon {
  lat: number;
  lon: number;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance in metres (haversine). */
export function greatCircleDistanceM(a: LatLon, b: LatLon): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** The point a fraction `f` (0..1) of the way along the great circle from a to b. */
export function interpolateGreatCircle(a: LatLon, b: LatLon, f: number): LatLon {
  const lat1 = toRad(a.lat);
  const lon1 = toRad(a.lon);
  const lat2 = toRad(b.lat);
  const lon2 = toRad(b.lon);
  const delta = greatCircleDistanceM(a, b) / EARTH_RADIUS_M;
  if (delta < 1e-12) return { lat: a.lat, lon: a.lon };
  const s = Math.sin(delta);
  const wa = Math.sin((1 - f) * delta) / s;
  const wb = Math.sin(f * delta) / s;
  const x = wa * Math.cos(lat1) * Math.cos(lon1) + wb * Math.cos(lat2) * Math.cos(lon2);
  const y = wa * Math.cos(lat1) * Math.sin(lon1) + wb * Math.cos(lat2) * Math.sin(lon2);
  const z = wa * Math.sin(lat1) + wb * Math.sin(lat2);
  return { lat: toDeg(Math.atan2(z, Math.hypot(x, y))), lon: toDeg(Math.atan2(y, x)) };
}

/** `count` points along the great circle, both ends included (count >= 2). */
export function samplePath(a: LatLon, b: LatLon, count: number): LatLon[] {
  const n = Math.max(2, Math.floor(count));
  const out: LatLon[] = [];
  out.push({ lat: a.lat, lon: a.lon });
  for (let i = 1; i < n - 1; i++) out.push(interpolateGreatCircle(a, b, i / (n - 1)));
  out.push({ lat: b.lat, lon: b.lon });
  return out;
}

export function wavelengthM(freqMhz: number): number {
  return SPEED_OF_LIGHT_M_S / (freqMhz * 1e6);
}

/**
 * Shortest path the check means anything for. Two limits, the larger wins:
 * - MIN_PIXELS_ALONG_PATH elevation pixels of the source in use: each end is
 *   read by interpolating the pixels around it, so a path shorter than this
 *   has no ground of its own between the ends (worldwide terrain about 24 m a
 *   pixel in the Netherlands, so about 96 m; AHN 0.5 m, so 2 m).
 * - MIN_WAVELENGTHS wavelengths: the Fresnel zone and free-space path loss
 *   formulas assume the far field, many wavelengths away (about 3.4 m at
 *   869 MHz).
 */
export const MIN_PIXELS_ALONG_PATH = 4;
export const MIN_WAVELENGTHS = 10;

export function minCheckDistanceM(metresPerPixel: number, freqMhz: number): number {
  const pixels = metresPerPixel > 0 ? MIN_PIXELS_ALONG_PATH * metresPerPixel : 0;
  const waves = freqMhz > 0 ? MIN_WAVELENGTHS * wavelengthM(freqMhz) : 0;
  return Math.max(pixels, waves);
}

/** Radius of the first Fresnel zone, in metres, at d1 from one end and d2 from the other. */
export function fresnelRadiusM(d1M: number, d2M: number, freqMhz: number): number {
  const d = d1M + d2M;
  if (d <= 0 || d1M <= 0 || d2M <= 0) return 0;
  return Math.sqrt((wavelengthM(freqMhz) * d1M * d2M) / d);
}

/** How far the earth rises above the chord between the ends, in metres. */
export function earthBulgeM(d1M: number, d2M: number, k: number = DEFAULT_K_FACTOR): number {
  if (d1M <= 0 || d2M <= 0) return 0;
  return (d1M * d2M) / (2 * k * EARTH_RADIUS_M);
}

/** Free-space path loss in dB. */
export function fsplDb(distanceM: number, freqMhz: number): number {
  return 20 * Math.log10(distanceM / 1000) + 20 * Math.log10(freqMhz) + 32.44;
}

export type LosVerdict = 'clear' | 'fresnel' | 'blocked';

export interface ProfileInput {
  /** Great-circle distance between the ends, metres. */
  distanceM: number;
  /** Ground elevation at evenly spaced points from a to b, ends included. */
  elevationsM: number[];
  /** Antenna height above ground at a and at b. */
  heightAM: number;
  heightBM: number;
  freqMhz: number;
  k?: number;
  clearFraction?: number;
}

export interface ProfilePoint {
  /** Distance from a, metres. */
  d: number;
  /** Ground elevation (DEM). */
  terrain: number;
  /** Earth bulge at this point. */
  bulge: number;
  /** Ground plus bulge: what the straight line has to clear. */
  ground: number;
  /** Height of the straight line between the antenna tips. */
  los: number;
  /** First Fresnel zone radius. */
  fresnel: number;
  /** Line minus ground: negative means the ground is above the line. */
  clearance: number;
}

export interface WorstPoint {
  index: number;
  d: number;
  /** Line minus ground, metres (negative: the ground is that far above the line). */
  clearanceM: number;
  /** Clearance as a fraction of the first Fresnel zone radius. */
  ratio: number;
}

export interface ProfileAnalysis {
  points: ProfilePoint[];
  verdict: LosVerdict;
  /** The point with the least Fresnel clearance; null when there is no point between the ends. */
  worst: WorstPoint | null;
  fsplDb: number;
  /** Heights of the antenna tips (ground + antenna). */
  startM: number;
  endM: number;
}

/** Verdict for a clearance ratio (clearance / first Fresnel radius). */
export function verdictForRatio(
  ratio: number,
  clearFraction: number = FRESNEL_CLEAR_FRACTION
): LosVerdict {
  if (ratio < 0) return 'blocked';
  if (ratio < clearFraction) return 'fresnel';
  return 'clear';
}

/**
 * Build the profile and the verdict. Returns null when there is nothing to
 * analyse (fewer than two elevations, ends on top of each other, bad numbers).
 */
export function analyzeProfile(input: ProfileInput): ProfileAnalysis | null {
  const { distanceM, elevationsM, heightAM, heightBM, freqMhz } = input;
  const k = input.k ?? DEFAULT_K_FACTOR;
  const clearFraction = input.clearFraction ?? FRESNEL_CLEAR_FRACTION;
  const n = elevationsM.length;
  if (
    n < 2 ||
    !(distanceM >= 1) ||
    !(freqMhz > 0) ||
    !Number.isFinite(heightAM) ||
    !Number.isFinite(heightBM) ||
    !(k > 0) ||
    elevationsM.some((e) => !Number.isFinite(e))
  ) {
    return null;
  }
  const startM = elevationsM[0] + heightAM;
  const endM = elevationsM[n - 1] + heightBM;
  const points: ProfilePoint[] = [];
  let worst: WorstPoint | null = null;
  for (let i = 0; i < n; i++) {
    const d = (distanceM * i) / (n - 1);
    const d2 = distanceM - d;
    const terrain = elevationsM[i];
    const bulge = earthBulgeM(d, d2, k);
    const ground = terrain + bulge;
    const los = startM + ((endM - startM) * d) / distanceM;
    const fresnel = fresnelRadiusM(d, d2, freqMhz);
    const clearance = los - ground;
    points.push({ d, terrain, bulge, ground, los, fresnel, clearance });
    // The ends sit on the antennas themselves; only the points between count.
    if (i > 0 && i < n - 1 && fresnel > 0) {
      const ratio = clearance / fresnel;
      if (worst === null || ratio < worst.ratio) {
        worst = { index: i, d, clearanceM: clearance, ratio };
      }
    }
  }
  return {
    points,
    verdict: worst ? verdictForRatio(worst.ratio, clearFraction) : 'clear',
    worst,
    fsplDb: fsplDb(distanceM, freqMhz),
    startM,
    endM,
  };
}
