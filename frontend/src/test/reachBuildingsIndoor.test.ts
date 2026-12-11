import { describe, expect, it } from 'vitest';
import { planAhnGrid } from '../reach/ahnGrid';
import { buildingEntryLossDb } from '../reach/buildingEntry';
import {
  siteIndoors,
  siteSurfaceAboveGroundM,
  sweepLayout,
  sweepRadials,
  type SweepParams,
} from '../reach/sweep';
import type { TerrainGrid } from '../reach/terrainGrid';
import { fsplDb } from '../los/geometry';

const SITE = { lat: 52.09, lon: 5.12 };
const FREQ = 869.618;

/** A flat 1 km AHN-style grid (2 m cells), ground 0 everywhere. */
function flat(): TerrainGrid {
  const plan = planAhnGrid(SITE, 1000);
  const n = plan.width * plan.height;
  return { plan, elev: new Float32Array(n), ground: new Float32Array(n) };
}

/** Raise the surface over a box given in metres east and north of the site. */
function box(
  g: TerrainGrid,
  east0: number,
  east1: number,
  north0: number,
  north1: number,
  h: number
) {
  const { plan } = g;
  const m = plan.metresPerPixel;
  for (let r = 0; r < plan.height; r++) {
    const north = (plan.siteY - (plan.y0 + r + 0.5)) * m;
    if (north < north0 || north >= north1) continue;
    for (let c = 0; c < plan.width; c++) {
      const east = (plan.x0 + c + 0.5 - plan.siteX) * m;
      if (east >= east0 && east < east1) g.elev[r * plan.width + c] = h;
    }
  }
}

/** Street canyons: 20 m blocks of `h` metres with 10 m streets, from 30 m out, all round. */
function canyons(g: TerrainGrid, h: number) {
  for (let e = -1000; e < 1000; e += 30)
    for (let n = -1000; n < 1000; n += 30) {
      if (Math.abs(e + 10) < 40 && Math.abs(n + 10) < 40) continue; // open square round the site
      box(g, e, e + 20, n, n + 20, h);
    }
}

const params = (txHeightM: number): SweepParams => ({
  site: SITE,
  radiusM: 1000,
  txHeightM,
  rxHeightM: 1.5,
  freqMhz: FREQ,
});

/** Loss along one bearing (0 = north, clockwise), sample j at (j + 1) * 2 m. */
function radial(g: TerrainGrid, p: SweepParams, bearingDeg: number): Float32Array {
  const layout = sweepLayout(g, p);
  const r = Math.round((bearingDeg / 360) * layout.radialCount) % layout.radialCount;
  const out = new Float32Array(layout.steps);
  sweepRadials(g, p, layout, 'full', r, r + 1, out);
  return out;
}

const at = (loss: Float32Array, metres: number) => loss[Math.round(metres / 2) - 1];
const excess = (loss: Float32Array, metres: number) => at(loss, metres) - fsplDb(metres, FREQ);

describe('building entry loss (ITU-R P.2109-2, median, traditional, horizontal)', () => {
  it('hand-computed: 1 GHz is 10 log(10^1.264 + 10^0.91 + 10^-0.3) = 14.31 dB', () => {
    expect(buildingEntryLossDb(1000)).toBeCloseTo(14.31, 2);
  });
  it('hand-computed: 869.618 MHz is 14.22 dB (L_h 12.42, mu2 9.28)', () => {
    expect(buildingEntryLossDb(FREQ)).toBeCloseTo(14.22, 2);
  });
});

describe('reach sweep: site antenna inside a building (buildings source)', () => {
  it('knows when the antenna is below the surface at its pin', () => {
    const g = flat();
    box(g, -8, 8, -8, 8, 100); // a 100 m tower, 16 m square, on the pin
    expect(siteSurfaceAboveGroundM(g)).toBeCloseTo(100, 5);
    expect(siteIndoors(g, 10)).toBe(true);
    expect(siteIndoors(g, 30)).toBe(true);
    expect(siteIndoors(g, 110)).toBe(false); // on top of it
    expect(siteIndoors(flat(), 2)).toBe(false); // open ground
    // Terrain tiles: no separate ground, never indoors.
    const tiles: TerrainGrid = { plan: g.plan, elev: g.elev };
    expect(siteIndoors(tiles, 10)).toBe(false);
  });

  it('inside a tower among street canyons: the tower is no obstacle, the entry loss is added', () => {
    const inTower = flat();
    canyons(inTower, 15);
    box(inTower, -8, 8, -8, 8, 100);
    const outside = flat();
    canyons(outside, 15);
    const bel = buildingEntryLossDb(FREQ);
    for (const bearing of [0, 37, 90, 200, 300]) {
      const a = radial(inTower, params(10), bearing);
      const b = radial(outside, params(10), bearing);
      for (const m of [60, 150, 400, 800, 990]) expect(at(a, m) - at(b, m)).toBeCloseTo(bel, 3);
    }
  });

  it('the tower still shadows when the antenna stands outside it', () => {
    const g = flat();
    box(g, 40, 56, -8, 8, 100); // the tower 40 m east of an outdoor site
    expect(siteIndoors(g, 10)).toBe(false);
    const east = radial(g, params(10), 90);
    const west = radial(g, params(10), 270);
    expect(excess(east, 600)).toBeGreaterThan(25);
    expect(excess(west, 600)).toBeLessThan(1);
  });
});

describe('reach sweep sanity cases (buildings source)', () => {
  it('open flat field: free space, apart from the ground in the Fresnel zone, as without buildings', () => {
    const g = flat();
    const tiles: TerrainGrid = { plan: g.plan, elev: g.ground! };
    for (const bearing of [0, 123, 250]) {
      const withGround = radial(g, params(10), bearing);
      const terrainOnly = radial(tiles, params(10), bearing);
      expect(Math.abs(excess(withGround, 100))).toBeLessThan(0.5);
      // At 990 m the flat ground reaches into the first Fresnel zone of a
      // 10 m to 1.5 m path: a few dB, the same as the terrain-only model.
      expect(excess(withGround, 990)).toBeLessThan(4);
      for (const m of [100, 500, 990]) expect(at(withGround, m)).toBeCloseTo(at(terrainOnly, m), 4);
    }
  });

  it('behind one isolated tall building: still shadowed', () => {
    const g = flat();
    box(g, 300, 320, -10, 10, 40);
    const loss = radial(g, params(10), 90);
    expect(excess(loss, 250)).toBeLessThan(0.5); // in front of it
    expect(excess(loss, 500)).toBeGreaterThan(20); // behind it
    expect(excess(loss, 900)).toBeGreaterThan(15);
  });

  it('a receiver deep in a closed courtyard is shadowed by the block round it', () => {
    const g = flat();
    // A 60 m square block, 15 m high, with a 20 m courtyard, 400 to 460 m east.
    box(g, 400, 460, -30, 30, 15);
    box(g, 420, 440, -10, 10, 0);
    const loss = radial(g, params(10), 90);
    expect(excess(loss, 380)).toBeLessThan(1);
    expect(excess(loss, 430)).toBeGreaterThan(15);
  });
});
