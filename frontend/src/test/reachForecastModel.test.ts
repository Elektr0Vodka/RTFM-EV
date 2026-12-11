import { describe, expect, it } from 'vitest';
import { bandForMargin, budgetDb, receivedDbm, sensitivityDbm } from '../reach/linkBudget';
import {
  bullingtonLoss,
  bullingtonTaperDb,
  diffractionV,
  knifeEdgeLossDb,
} from '../reach/diffraction';
import { analyzeProfile, fsplDb, wavelengthM, type LatLon } from '../los/geometry';
import {
  assembleGrid,
  gridCorners,
  pixelToLatLon,
  planGrid,
  sampleGrid,
  type TerrainGrid,
} from '../reach/terrainGrid';
import {
  radialPixels,
  siteGroundM,
  splatLosses,
  sweepLayout,
  sweepRadials,
  type SweepParams,
} from '../reach/sweep';
import { worldPixel } from '../los/elevation';

// Exact knife-edge loss, ITU-R P.526-14 eq. (30), from the Fresnel integrals
// C(v) and S(v) (Simpson's rule): pins the eq. (31) approximation.
function fresnelCS(v: number): { c: number; s: number } {
  const n = 4000;
  const h = v / n;
  let c = 0;
  let s = 0;
  for (let i = 0; i <= n; i++) {
    const t = i * h;
    const w = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    c += w * Math.cos((Math.PI * t * t) / 2);
    s += w * Math.sin((Math.PI * t * t) / 2);
  }
  return { c: (c * h) / 3, s: (s * h) / 3 };
}
function exactJ(v: number): number {
  const { c, s } = fresnelCS(v);
  return -20 * Math.log10(Math.sqrt((1 - c - s) ** 2 + (c - s) ** 2) / 2);
}

describe('link budget', () => {
  it('sensitivity matches the hand-computed table (62.5 / 125 / 250 kHz)', () => {
    expect(sensitivityDbm(7, 62.5)).toBeCloseTo(-127.5, 1);
    expect(sensitivityDbm(8, 62.5)).toBeCloseTo(-130.0, 1);
    expect(sensitivityDbm(12, 62.5)).toBeCloseTo(-140.0, 1);
    expect(sensitivityDbm(9, 125)).toBeCloseTo(-129.5, 1);
    expect(sensitivityDbm(11, 250)).toBeCloseTo(-131.5, 1);
  });

  it('agrees with the SX1261/2 datasheet Table 3-8 within 1 dB (published values)', () => {
    expect(Math.abs(sensitivityDbm(7, 125) - -124)).toBeLessThanOrEqual(1);
    expect(Math.abs(sensitivityDbm(12, 125) - -137)).toBeLessThanOrEqual(1);
    expect(Math.abs(sensitivityDbm(7, 250) - -121)).toBeLessThanOrEqual(1);
    expect(Math.abs(sensitivityDbm(12, 250) - -134)).toBeLessThanOrEqual(1);
  });

  it('is NaN for settings it has no SNR figure for', () => {
    expect(sensitivityDbm(4, 125)).toBeNaN();
    expect(sensitivityDbm(7, 0)).toBeNaN();
  });

  it('adds power, gains and losses', () => {
    const power = {
      txPowerDbm: 22,
      txGainDbi: 3,
      txCableLossDb: 1,
      rxGainDbi: 2,
      rxCableLossDb: 0.5,
    };
    expect(receivedDbm(power, 120)).toBeCloseTo(-94.5, 6);
    expect(budgetDb(power, -130)).toBeCloseTo(155.5, 6);
  });

  it('bands at 10, 5 and 0 dB', () => {
    expect(bandForMargin(10)).toBe('good');
    expect(bandForMargin(9.99)).toBe('fair');
    expect(bandForMargin(5)).toBe('fair');
    expect(bandForMargin(0)).toBe('weak');
    expect(bandForMargin(-0.01)).toBe('out');
    expect(bandForMargin(NaN)).toBe('out');
  });
});

describe('free-space loss', () => {
  it('matches ITU-R P.525 (32.4 + 20 log f + 20 log d): 1 km at 1000 MHz is 92.4 dB', () => {
    expect(fsplDb(1000, 1000)).toBeCloseTo(92.44, 2);
  });
  it('hand-computed: 1 km at 868 MHz is 91.2 dB', () => {
    expect(fsplDb(1000, 868)).toBeCloseTo(91.21, 2);
  });
});

describe('knife-edge loss (ITU-R P.526 eq. 31)', () => {
  it('hand-computed points', () => {
    expect(knifeEdgeLossDb(-0.78)).toBe(0);
    expect(knifeEdgeLossDb(-0.7799)).toBeLessThan(0.01);
    expect(knifeEdgeLossDb(0)).toBeCloseTo(6.03, 2);
    expect(knifeEdgeLossDb(1)).toBeCloseTo(13.93, 2);
    expect(knifeEdgeLossDb(-2)).toBe(0);
  });

  it('is the 6 dB of a grazing edge in the exact eq. (30)', () => {
    expect(exactJ(0)).toBeCloseTo(6.02, 2);
  });

  it('stays within 0.6 dB of the exact eq. (30) from v = -0.7 to 5', () => {
    let worst = 0;
    for (let v = -0.7; v <= 5; v += 0.1) {
      worst = Math.max(worst, Math.abs(knifeEdgeLossDb(v) - exactJ(v)));
    }
    expect(worst).toBeLessThan(0.6);
  });

  it('eq. (57) taper, hand-computed: Luc + [1 - exp(-Luc/6)](10 + 0.02 d_km)', () => {
    expect(bullingtonTaperDb(0, 10_000)).toBe(0);
    expect(bullingtonTaperDb(6, 10_000)).toBeCloseTo(6 + (1 - Math.exp(-1)) * 10.2, 9);
    expect(bullingtonTaperDb(6, 10_000)).toBeCloseTo(12.448, 3);
    expect(bullingtonTaperDb(60, 0)).toBeCloseTo(70.0, 3);
    expect(bullingtonTaperDb(1, 50_000)).toBeCloseTo(1 + (1 - Math.exp(-1 / 6)) * 11, 9);
  });

  it('v from eq. (26)', () => {
    const lambda = wavelengthM(869.618);
    const v = diffractionV(10, 1000, 1000, lambda);
    expect(v).toBeCloseTo(10 * Math.sqrt((2 / lambda) * (2 / 1000)), 9);
    expect(diffractionV(5, 0, 1000, lambda)).toBe(-Infinity);
  });
});

/** Profile helper: n + 1 evenly spaced points over d metres. */
function profile(d: number, n: number, ground: (x: number) => number) {
  const distancesM: number[] = [];
  const groundM: number[] = [];
  for (let i = 0; i <= n; i++) {
    distancesM.push((d * i) / n);
    groundM.push(ground((d * i) / n));
  }
  return { distancesM, groundM };
}

const FLAT_K = 1e9; // effectively no earth curvature
const LAMBDA = wavelengthM(869.618);

describe('Bullington equivalent edge (P.526 section 4.5.1)', () => {
  it('one wall on flat ground gives exactly the single knife-edge loss, tapered by eq. (57)', () => {
    const d = 10_000;
    const wallH = 40;
    const p = profile(d, 100, (x) => (Math.abs(x - 5000) < 1 ? wallH : 0));
    const res = bullingtonLoss({ ...p, txHeightM: 10, rxHeightM: 2, lambdaM: LAMBDA, k: FLAT_K });
    const line = (10 + 2) / 2;
    const single = knifeEdgeLossDb(diffractionV(wallH - line, 5000, 5000, LAMBDA));
    expect(res.kind).toBe('beyond');
    expect(res.knifeEdgeDb).toBeCloseTo(single, 6);
    expect(res.lossDb).toBeCloseTo(bullingtonTaperDb(single, d), 6);
  });

  it('a clear profile gives no loss', () => {
    const p = profile(5000, 50, (x) => (x === 0 || x === 5000 ? 0 : -100));
    const res = bullingtonLoss({ ...p, txHeightM: 10, rxHeightM: 2, lambdaM: LAMBDA, k: FLAT_K });
    expect(res.kind).toBe('los');
    expect(res.lossDb).toBe(0);
  });

  it('two equal ridges lose at least as much as one', () => {
    const d = 10_000;
    const one = profile(d, 200, (x) => (Math.abs(x - 5000) < 1 ? 30 : 0));
    const two = profile(d, 200, (x) => (Math.abs(x - 3000) < 1 || Math.abs(x - 7000) < 1 ? 30 : 0));
    const a = bullingtonLoss({ ...one, txHeightM: 5, rxHeightM: 2, lambdaM: LAMBDA, k: FLAT_K });
    const b = bullingtonLoss({ ...two, txHeightM: 5, rxHeightM: 2, lambdaM: LAMBDA, k: FLAT_K });
    expect(b.lossDb).toBeGreaterThanOrEqual(a.lossDb);
  });

  it('smooth earth: the horizon for 10 m and 1.5 m is at 18.1 km (4.12 (sqrt h1 + sqrt h2))', () => {
    const horizonKm = 4.12 * (Math.sqrt(10) + Math.sqrt(1.5));
    expect(horizonKm).toBeCloseTo(18.07, 1);
    const at = (dKm: number) =>
      bullingtonLoss({
        ...profile(dKm * 1000, 400, () => 0),
        txHeightM: 10,
        rxHeightM: 1.5,
        lambdaM: LAMBDA,
      });
    expect(at(17.6).kind).toBe('los');
    expect(at(18.6).kind).toBe('beyond');
  });
});

// A synthetic terrain grid around a site, built through the real planner.
function syntheticGrid(
  site: LatLon,
  radiusM: number,
  elevation: (dxM: number, dyM: number) => number
): TerrainGrid {
  const plan = planGrid(site, radiusM, 12, 10_000);
  const elev = new Float32Array(plan.width * plan.height);
  for (let r = 0; r < plan.height; r++) {
    for (let c = 0; c < plan.width; c++) {
      const dx = (plan.x0 + c + 0.5 - plan.siteX) * plan.metresPerPixel;
      const dy = (plan.y0 + r + 0.5 - plan.siteY) * plan.metresPerPixel;
      elev[r * plan.width + c] = elevation(dx, dy);
    }
  }
  return { plan, elev };
}

const SITE: LatLon = { lat: 52.0, lon: 5.0 };

describe('terrain grid', () => {
  it('picks the highest zoom within the tile cap', () => {
    expect(planGrid(SITE, 5000).zoom).toBe(12);
    expect(planGrid(SITE, 50_000).zoom).toBeLessThan(12);
    expect(planGrid(SITE, 50_000).tiles.length).toBeLessThanOrEqual(100);
    expect(planGrid(SITE, 10_000, 10).zoom).toBe(10);
  });

  it('assembles tiles and reads them back bilinearly', () => {
    const plan = planGrid(SITE, 2000);
    // Each tile pixel encodes its own global x in metres (terrarium).
    const grid = assembleGrid(plan, (tx) => {
      const data = new Uint8ClampedArray(256 * 256 * 4);
      for (let y = 0; y < 256; y++) {
        for (let x = 0; x < 256; x++) {
          const m = ((tx * 256 + x) % 1000) + 32768;
          const i = (y * 256 + x) * 4;
          data[i] = Math.floor(m / 256);
          data[i + 1] = m % 256;
          data[i + 2] = 0;
        }
      }
      return { size: 256, data };
    });
    expect(grid).not.toBeNull();
    const gx = plan.x0 + 10;
    expect(sampleGrid(grid!, gx + 0.5, plan.y0 + 10.5)).toBeCloseTo(gx % 1000, 6);
    expect(assembleGrid(plan, () => null)).toBeNull();
  });

  it('corners round-trip through the pixel maths', () => {
    const plan = planGrid(SITE, 5000);
    const [tl, , br] = gridCorners(plan);
    const p = worldPixel({ lat: tl[1], lon: tl[0] }, plan.zoom);
    expect(p.x).toBeCloseTo(plan.x0, 6);
    expect(p.y).toBeCloseTo(plan.y0, 6);
    const q = pixelToLatLon(plan.x0 + plan.width, plan.y0 + plan.height, plan.zoom);
    expect(q.lat).toBeCloseTo(br[1], 9);
  });
});

/** The profile the sweep sees on radial r, as plain arrays for the reference. */
function radialProfile(grid: TerrainGrid, params: SweepParams, r: number, j: number) {
  const layout = sweepLayout(grid, params);
  const pos = radialPixels(grid, params, layout, r);
  const distancesM = [0];
  const groundM = [siteGroundM(grid)];
  for (let s = 1; s <= j; s++) {
    distancesM.push(s * layout.stepM);
    groundM.push(sampleGrid(grid, pos[(s - 1) * 2], pos[(s - 1) * 2 + 1]));
  }
  return { distancesM, groundM, layout, pos };
}

describe('radial sweep', () => {
  const ridge = (dx: number, dy: number) => {
    // A ridge 3 km east of the site, 60 m high, plus gentle slope.
    const bump = 60 * Math.exp(-(((dx - 3000) / 300) ** 2));
    return 5 + bump + dy * 0.002;
  };
  const params: SweepParams = {
    site: SITE,
    radiusM: 6000,
    txHeightM: 8,
    rxHeightM: 1.5,
    freqMhz: 869.618,
  };

  it('the full pass equals the P.526 reference per receiver', () => {
    const grid = syntheticGrid(SITE, params.radiusM, ridge);
    const layout = sweepLayout(grid, params);
    for (const r of [0, Math.round(layout.radialCount / 4), Math.round(layout.radialCount / 3)]) {
      const out = new Float32Array(layout.steps);
      sweepRadials(grid, params, layout, 'full', r, r + 1, out);
      for (const j of [20, 100, 160, layout.steps]) {
        const p = radialProfile(grid, params, r, j);
        const ref = bullingtonLoss({
          distancesM: p.distancesM,
          groundM: p.groundM,
          txHeightM: params.txHeightM,
          rxHeightM: params.rxHeightM,
          lambdaM: LAMBDA,
        });
        const d = j * layout.stepM;
        expect(out[j - 1]).toBeCloseTo(fsplDb(d, params.freqMhz) + ref.lossDb, 3);
      }
    }
  });

  it('agrees with the Line of sight verdict for the same two points', () => {
    // Tolerance: the bands of the verdict. clear (60 % Fresnel zone free) means
    // v <= -0.85 and so 0 dB here; blocked (ground above the line) means a
    // knife-edge loss of at least J(0) = 6.03 dB, so at least that after the
    // eq. (57) taper; fresnel lies between (below the taper of 6.05 dB).
    const seen = new Set<string>();
    const tall = { ...params, txHeightM: 40, rxHeightM: 10 };
    for (const height of [0, 15, 25, 35, 60]) {
      const grid = syntheticGrid(SITE, tall.radiusM, (dx, dy) => {
        const bump = height * Math.exp(-(((dx - 3000) / 300) ** 2));
        return 5 + bump + dy * 0.002;
      });
      const layout = sweepLayout(grid, tall);
      const r = Math.round(layout.radialCount / 4); // due east, across the ridge
      const out = new Float32Array(layout.steps);
      sweepRadials(grid, tall, layout, 'full', r, r + 1, out);
      for (const j of [150, 200, layout.steps]) {
        const p = radialProfile(grid, tall, r, j);
        const d = j * layout.stepM;
        const los = analyzeProfile({
          distanceM: d,
          elevationsM: p.groundM,
          heightAM: tall.txHeightM,
          heightBM: tall.rxHeightM,
          freqMhz: tall.freqMhz,
        })!;
        const diffraction = out[j - 1] - fsplDb(d, tall.freqMhz);
        seen.add(los.verdict);
        if (los.verdict === 'clear') expect(diffraction).toBeLessThan(0.01);
        if (los.verdict === 'blocked') expect(diffraction).toBeGreaterThan(6.0);
        if (los.verdict === 'fresnel') {
          expect(diffraction).toBeGreaterThanOrEqual(0);
          expect(diffraction).toBeLessThan(bullingtonTaperDb(6.05, d));
        }
      }
    }
    expect([...seen].sort()).toEqual(['blocked', 'clear', 'fresnel']);
  });

  it('the preview pass matches the full pass for a single dominant edge', () => {
    const grid = syntheticGrid(SITE, params.radiusM, ridge);
    const layout = sweepLayout(grid, params);
    const r = Math.round(layout.radialCount / 4);
    const full = new Float32Array(layout.steps);
    const preview = new Float32Array(layout.steps);
    sweepRadials(grid, params, layout, 'full', r, r + 1, full);
    sweepRadials(grid, params, layout, 'preview', r, r + 1, preview);
    // Well past the ridge both see the same edge: within 1.5 dB.
    for (const j of [200, layout.steps])
      expect(Math.abs(full[j - 1] - preview[j - 1])).toBeLessThan(1.5);
  });

  it('symmetric terrain gives a symmetric result', () => {
    const grid = syntheticGrid(
      SITE,
      params.radiusM,
      (dx, dy) => 20 * Math.cos(Math.hypot(dx, dy) / 400)
    );
    const layout = sweepLayout(grid, params);
    const n = layout.radialCount;
    const out = new Float32Array(layout.steps * n);
    sweepRadials(grid, params, layout, 'full', 0, n, out);
    for (const [a, b] of [
      [0, Math.round(n / 2)],
      [Math.round(n / 8), Math.round((5 * n) / 8)],
    ]) {
      for (const j of [50, 150, layout.steps - 1]) {
        expect(Math.abs(out[a * layout.steps + j] - out[b * layout.steps + j])).toBeLessThan(1);
      }
    }
  });

  it('leaves out receivers closer than the minimum distance and fills the disc', () => {
    const grid = syntheticGrid(SITE, 2000, () => 0);
    const p: SweepParams = { ...params, radiusM: 2000 };
    const layout = sweepLayout(grid, p);
    const loss = new Float32Array(layout.steps * layout.radialCount);
    sweepRadials(grid, p, layout, 'preview', 0, layout.radialCount, loss);
    expect(loss[0]).toBeNaN();
    const raster = splatLosses(grid, p, layout, [{ r0: 0, r1: layout.radialCount, loss }]);
    const { width, height, x0, y0, siteX, siteY, radiusPx } = grid.plan;
    let holes = 0;
    let inside = 0;
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const rr = Math.hypot(x0 + c + 0.5 - siteX, y0 + r + 0.5 - siteY);
        if (rr < radiusPx - 1.5 && rr > layout.minDistM / grid.plan.metresPerPixel + 1.5) {
          inside++;
          if (Number.isNaN(raster[r * width + c])) holes++;
        }
        if (rr > radiusPx + 1.5) expect(raster[r * width + c]).toBeNaN();
      }
    }
    expect(inside).toBeGreaterThan(1000);
    expect(holes).toBe(0);
  });
});
