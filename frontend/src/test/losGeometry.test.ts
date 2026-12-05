import { describe, expect, it } from 'vitest';
import {
  analyzeProfile,
  earthBulgeM,
  fresnelRadiusM,
  fsplDb,
  greatCircleDistanceM,
  interpolateGreatCircle,
  samplePath,
  verdictForRatio,
  wavelengthM,
} from '../los/geometry';

describe('line of sight geometry', () => {
  it('measures great-circle distance', () => {
    // One degree of latitude on a 6371 km sphere.
    expect(greatCircleDistanceM({ lat: 52, lon: 5 }, { lat: 53, lon: 5 })).toBeCloseTo(
      111_194.9,
      0
    );
    expect(greatCircleDistanceM({ lat: 52, lon: 5 }, { lat: 52, lon: 5 })).toBe(0);
  });

  it('interpolates along the great circle', () => {
    const a = { lat: 0, lon: 0 };
    const b = { lat: 0, lon: 10 };
    const mid = interpolateGreatCircle(a, b, 0.5);
    expect(mid.lat).toBeCloseTo(0, 9);
    expect(mid.lon).toBeCloseTo(5, 9);
    expect(interpolateGreatCircle(a, b, 0)).toEqual({ lat: 0, lon: 0 });
    const end = interpolateGreatCircle(a, b, 1);
    expect(end.lon).toBeCloseTo(10, 9);
  });

  it('samples a path with both ends included', () => {
    const pts = samplePath({ lat: 52, lon: 4 }, { lat: 52.5, lon: 5 }, 5);
    expect(pts).toHaveLength(5);
    expect(pts[0].lat).toBeCloseTo(52, 9);
    expect(pts[4].lon).toBeCloseTo(5, 9);
    expect(samplePath({ lat: 1, lon: 1 }, { lat: 2, lon: 2 }, 1)).toHaveLength(2);
  });

  it('computes wavelength and the first Fresnel radius', () => {
    expect(wavelengthM(869.618)).toBeCloseTo(0.34474, 4);
    // Mid-path of a 10 km link at 868 MHz: sqrt(lambda * 5000 * 5000 / 10000).
    const lambda = 299_792_458 / 868e6;
    expect(fresnelRadiusM(5000, 5000, 868)).toBeCloseTo(Math.sqrt(lambda * 2500), 6);
    expect(fresnelRadiusM(5000, 5000, 868)).toBeCloseTo(29.38, 1);
    expect(fresnelRadiusM(0, 10000, 868)).toBe(0);
  });

  it('computes the earth bulge for k = 4/3', () => {
    // Mid-path of a 20 km link: 10000 * 10000 / (2 * 4/3 * 6371000) = 5.886 m.
    expect(earthBulgeM(10_000, 10_000)).toBeCloseTo(5.886, 3);
    // k = 1 (no refraction) bulges more.
    expect(earthBulgeM(10_000, 10_000, 1)).toBeCloseTo(7.848, 3);
    expect(earthBulgeM(0, 10_000)).toBe(0);
  });

  it('computes free-space path loss', () => {
    // 10 km at 868 MHz: 20 + 58.770 + 32.44.
    expect(fsplDb(10_000, 868)).toBeCloseTo(111.21, 2);
    expect(fsplDb(1000, 1000)).toBeCloseTo(92.44, 2);
  });

  it('maps a clearance ratio to a verdict', () => {
    expect(verdictForRatio(-0.01)).toBe('blocked');
    expect(verdictForRatio(0)).toBe('fresnel');
    expect(verdictForRatio(0.59)).toBe('fresnel');
    expect(verdictForRatio(0.6)).toBe('clear');
    expect(verdictForRatio(0.5, 0.4)).toBe('clear');
  });
});

describe('analyzeProfile', () => {
  const flat = (n: number, h = 0) => Array.from({ length: n }, () => h);

  it('rejects inputs it cannot analyse', () => {
    expect(
      analyzeProfile({
        distanceM: 1000,
        elevationsM: [0],
        heightAM: 2,
        heightBM: 2,
        freqMhz: 868,
      })
    ).toBeNull();
    expect(
      analyzeProfile({
        distanceM: 0,
        elevationsM: [0, 0],
        heightAM: 2,
        heightBM: 2,
        freqMhz: 868,
      })
    ).toBeNull();
    expect(
      analyzeProfile({
        distanceM: 1000,
        elevationsM: [0, NaN, 0],
        heightAM: 2,
        heightBM: 2,
        freqMhz: 868,
      })
    ).toBeNull();
    expect(
      analyzeProfile({
        distanceM: 1000,
        elevationsM: [0, 0, 0],
        heightAM: 2,
        heightBM: 2,
        freqMhz: 0,
      })
    ).toBeNull();
  });

  it('calls a short link over flat ground with tall masts clear', () => {
    const r = analyzeProfile({
      distanceM: 2000,
      elevationsM: flat(101),
      heightAM: 30,
      heightBM: 30,
      freqMhz: 868,
    })!;
    expect(r.verdict).toBe('clear');
    expect(r.startM).toBe(30);
    expect(r.endM).toBe(30);
    expect(r.points).toHaveLength(101);
    expect(r.points[0].d).toBe(0);
    expect(r.points[100].d).toBe(2000);
    // Worst point is mid-path, where bulge is largest and the line is level.
    expect(r.worst!.d).toBeCloseTo(1000, 6);
    expect(r.fsplDb).toBeCloseTo(fsplDb(2000, 868), 9);
  });

  it('flags a Fresnel obstruction when the zone is only partly clear', () => {
    // 10 km, 868 MHz: mid-path F1 = 29.38 m, bulge = 1.47 m.
    // Line at 20 m above flat ground: clearance 18.53 m = 0.63 F1 (clear).
    const clear = analyzeProfile({
      distanceM: 10_000,
      elevationsM: flat(201),
      heightAM: 20,
      heightBM: 20,
      freqMhz: 868,
    })!;
    expect(clear.verdict).toBe('clear');
    expect(clear.worst!.ratio).toBeCloseTo((20 - earthBulgeM(5000, 5000)) / 29.38, 2);
    // Masts at 10 m: clearance 8.53 m = 0.29 F1.
    const partial = analyzeProfile({
      distanceM: 10_000,
      elevationsM: flat(201),
      heightAM: 10,
      heightBM: 10,
      freqMhz: 868,
    })!;
    expect(partial.verdict).toBe('fresnel');
    expect(partial.worst!.clearanceM).toBeCloseTo(10 - earthBulgeM(5000, 5000), 6);
  });

  it('calls a link blocked when the ground rises above the line, and finds the worst point', () => {
    const elev = flat(11);
    elev[3] = 50; // a hill at 30 % of the way
    const r = analyzeProfile({
      distanceM: 10_000,
      elevationsM: elev,
      heightAM: 10,
      heightBM: 10,
      freqMhz: 868,
    })!;
    expect(r.verdict).toBe('blocked');
    expect(r.worst!.index).toBe(3);
    expect(r.worst!.d).toBe(3000);
    // Line at 10 m, ground 50 m + bulge(3000, 7000).
    expect(r.worst!.clearanceM).toBeCloseTo(10 - 50 - earthBulgeM(3000, 7000), 6);
    expect(r.worst!.ratio).toBeLessThan(0);
  });

  it('follows a sloping line between different antenna tips', () => {
    const r = analyzeProfile({
      distanceM: 1000,
      elevationsM: [100, 0, 0, 0, 0],
      heightAM: 5,
      heightBM: 5,
      freqMhz: 868,
    })!;
    expect(r.startM).toBe(105);
    expect(r.endM).toBe(5);
    expect(r.points[2].los).toBeCloseTo(55, 9);
    // The ends never count towards the verdict.
    expect(r.worst!.index).toBeGreaterThan(0);
    expect(r.worst!.index).toBeLessThan(4);
  });

  it('uses the earth bulge: a long low link over flat ground is blocked', () => {
    // 40 km over sea level with 2 m antennas: the bulge (23.5 m mid-path) hides the far end.
    const r = analyzeProfile({
      distanceM: 40_000,
      elevationsM: flat(401),
      heightAM: 2,
      heightBM: 2,
      freqMhz: 868,
    })!;
    expect(r.verdict).toBe('blocked');
    expect(r.points[200].bulge).toBeCloseTo(earthBulgeM(20_000, 20_000), 6);
    expect(r.points[200].ground).toBeCloseTo(r.points[200].bulge, 9);
  });

  it('two points only: no point between the ends, verdict clear, no worst point', () => {
    const r = analyzeProfile({
      distanceM: 500,
      elevationsM: [0, 0],
      heightAM: 2,
      heightBM: 2,
      freqMhz: 868,
    })!;
    expect(r.worst).toBeNull();
    expect(r.verdict).toBe('clear');
  });
});
