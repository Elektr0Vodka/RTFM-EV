import { describe, expect, it } from 'vitest';
import type { Raster } from '../los/geotiff';
import {
  AHN_MAX_RADIUS_KM,
  ahnBlocks,
  ahnBlockUrl,
  AhnUnavailableError,
  ahnCellM,
  copyBlock,
  discCoverage,
  fillHoles,
  inNetherlandsBox,
  loadAhnGrid,
  mergeAhn,
  planAhnGrid,
} from '../reach/ahnGrid';
import {
  bestOf,
  CAT_BOTH,
  CAT_GOOD,
  CAT_NONE,
  CAT_ONLY_FIRST,
  CAT_ONLY_SECOND,
  CAT_WEAK,
  bandCategories,
  categoryAreasKm2,
  comparePlan,
  differenceCategories,
  marginOn,
  type CompareEntry,
} from '../reach/compare';
import {
  bandsGeoJson,
  bandsKml,
  groupRings,
  kmlColor,
  thinCategories,
  traceRings,
} from '../reach/exportBands';
import { pickRooftop, RooftopUnavailableError } from '../reach/rooftop';
import {
  encodeReachParam,
  parseReachParam,
  parseReachParamsText,
  reachLinkFor,
  reachParamsJson,
} from '../reach/shareParams';
import { defaultInputs, parseInputs, type ReachInputs } from '../reach/studies';
import { siteGroundM, sweepLayout, sweepRadials, type SweepParams } from '../reach/sweep';
import { gridCorners, type GridPlan, type TerrainGrid } from '../reach/terrainGrid';
import { sweepInputsValid, sweepKey } from '../reach/useReachForecast';
import { encodeMapUrlState, NODE_MAP_URL_KEYS } from '../map/mapUrlState';
import { metresPerPixel } from '../los/elevation';

const SITE = { lat: 52.09, lon: 5.12 };
const NODATA = 3.4028234663852886e38;

function raster(width: number, height: number, value: (i: number, j: number) => number): Raster {
  const values = new Float32Array(width * height);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) values[j * width + i] = value(i, j);
  return { width, height, values, originX: 0, originY: 0, pixelW: 1, pixelH: 1, nodata: NODATA };
}

function boxOf(url: string) {
  const m =
    /SUBSET=x\(([-\d.]+),([-\d.]+)\)&SUBSET=y\(([-\d.]+),([-\d.]+)\).*SCALESIZE=x\((\d+)\),y\((\d+)\)/.exec(
      url
    )!;
  return {
    west: Number(m[1]),
    east: Number(m[2]),
    south: Number(m[3]),
    north: Number(m[4]),
    w: Number(m[5]),
    h: Number(m[6]),
  };
}

describe('AHN grid', () => {
  it('uses 2 m cells up to 2 km and 5 m at 5 km, at the site latitude', () => {
    expect(ahnCellM(1000)).toBe(2);
    expect(ahnCellM(2000)).toBe(2);
    expect(ahnCellM(5000)).toBe(5);
    const plan = planAhnGrid(SITE, 5000);
    expect(plan.metresPerPixel).toBe(5);
    // The fractional zoom gives exactly that cell size.
    expect(metresPerPixel(SITE.lat, plan.zoom)).toBeCloseTo(5, 9);
    expect(plan.radiusPx).toBe(1000);
    expect(plan.width).toBeGreaterThanOrEqual(2000);
    expect(plan.width).toBeLessThanOrEqual(2006);
    expect(plan.tiles).toEqual([]);
  });

  it('asks PDOK for exactly the grid cells, in EPSG:3857, nearest-sample', () => {
    const plan = planAhnGrid(SITE, 1000);
    const blocks = ahnBlocks(plan);
    expect(blocks.length).toBe(Math.ceil(plan.width / 512) * Math.ceil(plan.height / 512));
    const covered = blocks.reduce((s, b) => s + b.width * b.height, 0);
    expect(covered).toBe(plan.width * plan.height);
    const url = ahnBlockUrl('dsm_05m', plan, blocks[0]);
    expect(url).toContain('COVERAGEID=dsm_05m');
    expect(url).toContain('INTERPOLATION=NEAREST');
    expect(url).toContain('OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/3857');
    const box = boxOf(url);
    expect(box.w).toBe(blocks[0].width);
    // Cell size in mercator metres = ground metres / cos(lat).
    const mercCell = 2 / Math.cos((SITE.lat * Math.PI) / 180);
    expect((box.east - box.west) / box.w).toBeCloseTo(mercCell, 3);
    expect((box.north - box.south) / box.h).toBeCloseTo(mercCell, 3);
  });

  it('copies a block into place and refuses a raster of the wrong size', () => {
    const plan = { ...planAhnGrid(SITE, 1000) };
    const out = new Float32Array(plan.width * plan.height).fill(NaN);
    const b = { col: 3, row: 2, width: 4, height: 3 };
    copyBlock(
      plan,
      out,
      b,
      raster(4, 3, (i, j) => (i === 0 && j === 0 ? NODATA : 10 + i + j))
    );
    expect(Number.isNaN(out[2 * plan.width + 3])).toBe(true);
    expect(out[2 * plan.width + 4]).toBe(11);
    expect(out[4 * plan.width + 6]).toBe(15);
    expect(() =>
      copyBlock(
        plan,
        out,
        b,
        raster(5, 3, () => 1)
      )
    ).toThrow(/asked 4x3/);
  });

  it('fills holes from the surrounding values', () => {
    const w = 5;
    const a = new Float32Array(25).fill(4);
    for (const i of [6, 7, 8, 11, 12, 13, 16, 17, 18]) a[i] = NaN;
    fillHoles(a, w);
    expect([...a].every((v) => Math.abs(v - 4) < 1e-6)).toBe(true);
    const empty = new Float32Array(4).fill(NaN);
    fillHoles(empty, 2);
    expect(Number.isNaN(empty[0])).toBe(true);
  });

  it('merges: water from the fallback, ground under buildings from around, surface never below ground', () => {
    const plan: GridPlan = { ...planAhnGrid(SITE, 1000), width: 3, height: 1, x0: 0, y0: 0 };
    // Cell 0: building (surface, no ground); 1: water (neither); 2: plain ground.
    const dsm = new Float32Array([12, NaN, 1]);
    const dtm = new Float32Array([NaN, NaN, 1]);
    mergeAhn(plan, dsm, dtm, () => -0.5);
    expect([...dsm]).toEqual([12, -0.5, 1]);
    expect(dtm[1]).toBe(-0.5);
    expect(dtm[0]).toBe(-0.5); // its only known neighbour is the water cell
    const dsm2 = new Float32Array([NaN, 3]);
    const dtm2 = new Float32Array([2, 3]);
    mergeAhn({ ...plan, width: 2 }, dsm2, dtm2, null);
    expect(dsm2[0]).toBe(2);
  });

  it('loads both coverages, reports the share with data and refuses outside AHN', async () => {
    const urls: string[] = [];
    const ok = await loadAhnGrid(SITE, 1000, {
      load: async (url) => {
        urls.push(url);
        const { w, h } = boxOf(url);
        return raster(w, h, () => (url.includes('dsm_05m') ? 9 : 1));
      },
    });
    expect(urls.filter((u) => u.includes('dsm_05m')).length).toBe(urls.length / 2);
    expect(ok.requests).toBe(urls.length);
    expect(ok.coverage).toBe(1);
    expect(ok.grid.elev[0]).toBe(9);
    expect(ok.grid.ground![0]).toBe(1);
    await expect(
      loadAhnGrid(SITE, 1000, {
        load: async (url) => {
          const { w, h } = boxOf(url);
          return raster(w, h, () => NODATA);
        },
      })
    ).rejects.toMatchObject({ reason: 'coverage' });
    await expect(
      loadAhnGrid(SITE, 1000, {
        load: async () => {
          throw new Error('HTTP 503');
        },
      })
    ).rejects.toBeInstanceOf(AhnUnavailableError);
  });

  it('counts coverage inside the disc only', () => {
    const plan = planAhnGrid(SITE, 1000);
    const a = new Float32Array(plan.width * plan.height).fill(1);
    expect(discCoverage(plan, a)).toBe(1);
  });

  it('knows roughly where the Netherlands is', () => {
    expect(inNetherlandsBox({ lat: 52.37, lon: 4.9 })).toBe(true);
    expect(inNetherlandsBox({ lat: 50.85, lon: 4.35 })).toBe(true); // Brussels: in the box, AHN refuses later
    expect(inNetherlandsBox({ lat: 48.85, lon: 2.35 })).toBe(false);
  });
});

describe('sweep with a separate ground', () => {
  function grid(withBuilding: boolean): TerrainGrid {
    const plan = planAhnGrid(SITE, 1000);
    const n = plan.width * plan.height;
    const ground = new Float32Array(n).fill(0);
    const elev = new Float32Array(n).fill(0);
    if (withBuilding) {
      // A 30 m wall across the east side, 200 m from the site.
      const col = Math.round(plan.siteX - plan.x0 + 100);
      for (let r = 0; r < plan.height; r++)
        for (let c = col; c < col + 5; c++) elev[r * plan.width + c] = 30;
    }
    return { plan, elev, ground };
  }
  const params: SweepParams = {
    site: SITE,
    radiusM: 1000,
    txHeightM: 10,
    rxHeightM: 1.5,
    freqMhz: 869.618,
  };

  it('counts antenna and receivers from the ground, obstacles from the surface', () => {
    const g = grid(true);
    expect(siteGroundM(g)).toBe(0);
    const layout = sweepLayout(g, params);
    const lossBuilding = new Float32Array(layout.steps);
    // Radial index 0 is due north; east is a quarter of the way round.
    const r = Math.round(layout.radialCount / 4);
    sweepRadials(g, params, layout, 'full', r, r + 1, lossBuilding);
    const open = grid(false);
    const lossOpen = new Float32Array(layout.steps);
    sweepRadials(open, params, layout, 'full', r, r + 1, lossOpen);
    // Sample j + 1 lies (j + 1) * 2 m out; the wall is 200 to 210 m out.
    expect(lossBuilding[400] - lossOpen[400]).toBeGreaterThan(10); // 802 m, behind it
    expect(lossBuilding[20] - lossOpen[20]).toBeCloseTo(0, 5); // 42 m, in front of it
    // On the wall itself the receiver stands on the ground (behind the wall's
    // front), not on top of it.
    expect(lossBuilding[101] - lossOpen[101]).toBeGreaterThan(3);
  });
});

describe('rooftop pick', () => {
  const building = (h: number) => ({ buildings: [{ rings: [], heightM: h }], capped: false });
  it('takes the 3D BAG roof over the AHN ground', async () => {
    const r = await pickRooftop(SITE, {
      groundAt: async () => 1.2,
      buildingsAt: async () => building(25.2),
      surfaceAt: async () => 99,
    });
    expect(r).toEqual({ roofM: 24, groundM: 1.2, topM: 25.2, source: 'bag3d' });
  });
  it('falls back to the AHN surface, then to nothing', async () => {
    const dsm = await pickRooftop(SITE, {
      groundAt: async () => 0,
      buildingsAt: async () => ({ buildings: [], capped: false }),
      surfaceAt: async () => 14,
    });
    expect(dsm).toMatchObject({ roofM: 14, source: 'ahn_dsm' });
    const none = await pickRooftop(SITE, {
      groundAt: async () => 3,
      buildingsAt: async () => ({ buildings: [], capped: false }),
      surfaceAt: async () => 3.2,
    });
    expect(none).toMatchObject({ roofM: 0, source: null });
  });
  it('refuses without AHN ground', async () => {
    await expect(
      pickRooftop(SITE, {
        groundAt: async () => null,
        buildingsAt: async () => building(10),
        surfaceAt: async () => 10,
      })
    ).rejects.toBeInstanceOf(RooftopUnavailableError);
  });
});

function entry(
  id: string,
  site: { lat: number; lon: number },
  loss: number,
  budget = 0
): CompareEntry {
  const plan = planAhnGrid(site, 1000);
  const pathLoss = new Float32Array(plan.width * plan.height).fill(NaN);
  for (let r = 0; r < plan.height; r++) {
    for (let c = 0; c < plan.width; c++) {
      const dx = plan.x0 + c + 0.5 - plan.siteX;
      const dy = plan.y0 + r + 0.5 - plan.siteY;
      if (dx * dx + dy * dy <= plan.radiusPx * plan.radiusPx) pathLoss[r * plan.width + c] = loss;
    }
  }
  return { id, label: id, plan, pathLoss, budgetDb: budget, sourceKind: 'ahn' };
}

describe('compare', () => {
  const a = entry('a', SITE, -12); // margin 12: good everywhere in its disc
  const b = entry('b', { lat: SITE.lat, lon: SITE.lon + 0.02 }, -3); // ~1.4 km east, margin 3

  it('covers every disc on one grid', () => {
    const plan = comparePlan([a, b]);
    const [tl, , br] = gridCorners(plan);
    for (const e of [a, b]) {
      const [etl, , ebr] = gridCorners(e.plan);
      expect(tl[0]).toBeLessThanOrEqual(etl[0] + 1e-9);
      expect(br[0]).toBeGreaterThanOrEqual(ebr[0] - 1e-6);
    }
    expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(2001);
  });

  it('best of takes the higher margin; difference splits gained, lost and both', () => {
    const plan = comparePlan([a, b]);
    const ma = marginOn(plan, a);
    const mb = marginOn(plan, b);
    const best = bestOf([ma, mb]);
    const cats = bandCategories(best);
    const diff = differenceCategories(ma, mb);
    const area = categoryAreasKm2(plan, diff);
    const disc = Math.PI; // 1 km radius
    // Two discs 1.37 km apart overlap in about 0.6 km².
    expect(area.get(CAT_BOTH)!).toBeGreaterThan(0.4);
    expect(area.get(CAT_BOTH)!).toBeLessThan(0.9);
    expect(area.get(CAT_ONLY_SECOND)!).toBeCloseTo(area.get(CAT_ONLY_FIRST)!, 1);
    expect(area.get(CAT_ONLY_SECOND)! + area.get(CAT_BOTH)!).toBeCloseTo(disc, 1);
    // Where both reach, the best is A's 12 dB: good; where only B does, weak.
    let sawGood = false;
    let sawWeak = false;
    for (let i = 0; i < diff.length; i++) {
      if (diff[i] === CAT_BOTH) {
        expect(cats[i]).toBe(CAT_GOOD);
        sawGood = true;
      }
      if (diff[i] === CAT_ONLY_SECOND) {
        expect(cats[i]).toBe(CAT_WEAK);
        sawWeak = true;
      }
      if (diff[i] === CAT_NONE) expect(cats[i]).toBe(CAT_NONE);
    }
    expect(sawGood && sawWeak).toBe(true);
  });
});

describe('export', () => {
  it('traces a square, a hole and two diagonal cells as separate rings', () => {
    // 4x4 ring of cells around a hole, plus nothing else.
    const w = 4;
    const ring = new Uint8Array(16).fill(1);
    ring[5] = ring[6] = ring[9] = ring[10] = 0;
    const polys = groupRings(traceRings(ring, w, 4));
    expect(polys.length).toBe(1);
    expect(polys[0].length).toBe(2); // outer + hole
    const diag = new Uint8Array([1, 0, 0, 1]);
    const rings = traceRings(diag, 2, 2);
    expect(rings.length).toBe(2);
    expect(rings.every((r) => r.length === 5)).toBe(true);
  });

  it('writes GeoJSON with counter-clockwise outer rings in the plan corners, and KML', () => {
    const plan = planAhnGrid(SITE, 1000);
    const cats = new Uint8Array(plan.width * plan.height);
    // A block of good cells with a weak hole.
    for (let r = 100; r < 300; r++)
      for (let c = 100; c < 300; c++) cats[r * plan.width + c] = CAT_GOOD;
    for (let r = 150; r < 200; r++)
      for (let c = 150; c < 200; c++) cats[r * plan.width + c] = CAT_WEAK;
    const layers = [
      { cat: CAT_GOOD, name: 'Good', color: '#22c55e', alpha: 0.55 },
      { cat: CAT_WEAK, name: 'Weak <x>', color: '#f59e0b', alpha: 0.35 },
    ];
    const meta = {
      title: 'Reach forecast',
      note: 'Theoretical',
      credit: 'AHN',
      settings: { sf: 8 },
    };
    const doc = JSON.parse(bandsGeoJson(plan, cats, layers, meta));
    expect(doc.type).toBe('FeatureCollection');
    expect(doc.features.map((f: { properties: { name: string } }) => f.properties.name)).toEqual([
      'Good',
      'Weak <x>',
    ]);
    const good = doc.features[0].geometry;
    expect(good.type).toBe('MultiPolygon');
    expect(good.coordinates.length).toBe(1);
    expect(good.coordinates[0].length).toBe(2);
    const area = (ring: number[][]) =>
      ring.slice(0, -1).reduce((s, p, i) => s + p[0] * ring[i + 1][1] - ring[i + 1][0] * p[1], 0);
    expect(area(good.coordinates[0][0])).toBeGreaterThan(0); // outer: counter-clockwise
    expect(area(good.coordinates[0][1])).toBeLessThan(0); // hole: clockwise
    const [tl, , br] = gridCorners(plan);
    for (const [lon, lat] of good.coordinates[0][0]) {
      expect(lon).toBeGreaterThanOrEqual(tl[0]);
      expect(lon).toBeLessThanOrEqual(br[0]);
      expect(lat).toBeLessThanOrEqual(tl[1]);
      expect(lat).toBeGreaterThanOrEqual(br[1]);
    }
    const kml = bandsKml(plan, cats, layers, meta);
    expect(kml).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
    expect(kml).toContain('<innerBoundaryIs>');
    expect(kml).toContain('Weak &lt;x&gt;');
    expect(kml).toContain(`<color>${kmlColor('#22c55e', 0.55)}</color>`);
    expect(
      new DOMParser().parseFromString(kml, 'application/xml').querySelector('parsererror')
    ).toBeNull();
  });

  it('thins large grids and converts colours to aabbggrr', () => {
    const plan = { ...planAhnGrid(SITE, 5000) };
    const t = thinCategories(plan, new Uint8Array(plan.width * plan.height), 500);
    expect(t.factor).toBe(Math.ceil(Math.max(plan.width, plan.height) / 500));
    expect(t.width).toBeLessThanOrEqual(500);
    expect(kmlColor('#112233', 1)).toBe('ff332211');
  });
});

describe('share link and parameters', () => {
  const inputs: ReachInputs = {
    ...defaultInputs(null),
    site: { lat: 52.0907, lon: 5.1214, label: 'Secret name' },
    txHeightM: 26.5,
    terrain: 'ahn',
    radiusKm: 2,
  };

  it('round-trips through the reach key, without the site name', () => {
    const value = encodeReachParam(inputs)!;
    expect(value.startsWith('1,52.0907,5.1214,2,26.5,')).toBe(true);
    expect(value.endsWith(',a')).toBe(true);
    const back = parseReachParam(value)!;
    expect(back.site).toEqual({ lat: 52.0907, lon: 5.1214 });
    expect({ ...back, site: null }).toEqual({ ...inputs, site: null });
    expect(parseReachParam('2,1,2')).toBeNull();
    expect(parseReachParam(value.replace(',a', ',x'))).toBeNull();
    expect(encodeReachParam({ ...inputs, site: null })).toBeNull();
  });

  it('builds a link beside the map keys and reads it back from pasted text', () => {
    const loc = {
      origin: 'http://pi.local:8000',
      pathname: '/',
      search: '?at=52,5,10',
      hash: '#map',
    } as Location;
    const link = reachLinkFor(inputs, loc)!;
    expect(link.startsWith('http://pi.local:8000/?at=52,5,10&reach=1,52.0907,')).toBe(true);
    expect(link.endsWith('#map')).toBe(true);
    expect(link).not.toContain('Secret');
    expect(parseReachParamsText(link)?.txHeightM).toBe(26.5);
    expect(parseReachParamsText(`reach=${encodeReachParam(inputs)}`)?.terrain).toBe('ahn');
  });

  it('copies and pastes the parameters as JSON', () => {
    const text = reachParamsJson(inputs);
    expect(text).not.toContain('Secret');
    const back = parseReachParamsText(text)!;
    expect(back.site).toEqual({ lat: 52.0907, lon: 5.1214 });
    expect(back.radiusKm).toBe(2);
    expect(parseReachParamsText('{"type":"other","version":1}')).toBeNull();
    expect(parseReachParamsText('{nope')).toBeNull();
    expect(parseReachParamsText('')).toBeNull();
  });

  it('the map drops the key from the address once read; no other owner uses it', () => {
    expect(NODE_MAP_URL_KEYS).toContain('reach');
    expect(encodeMapUrlState({}).has('reach')).toBe(false);
  });
});

describe('inputs with a terrain source', () => {
  it('clamps the radius for AHN and defaults old studies to terrain tiles', () => {
    const base = { ...defaultInputs(null), site: SITE };
    expect(parseInputs({ ...base, terrain: 'ahn', radiusKm: 25 })?.radiusKm).toBe(
      AHN_MAX_RADIUS_KM
    );
    const old = { ...base } as Partial<ReachInputs>;
    delete old.terrain;
    expect(parseInputs(old)?.terrain).toBe('tiles');
    expect(parseInputs({ ...base, sf: 'x' })).toBeNull();
  });

  it('a terrain change needs a new sweep; AHN only in the Netherlands and up to 5 km', () => {
    const a = { ...defaultInputs(null), site: SITE, radiusKm: 5 };
    expect(sweepKey({ ...a, terrain: 'ahn' })).not.toBe(sweepKey(a));
    expect(sweepInputsValid({ ...a, terrain: 'ahn' })).toBe(true);
    expect(sweepInputsValid({ ...a, terrain: 'ahn', radiusKm: 10 })).toBe(false);
    expect(sweepInputsValid({ ...a, terrain: 'ahn', site: { lat: 48.85, lon: 2.35 } })).toBe(false);
  });
});
