import { describe, expect, it, vi } from 'vitest';

import { AHN_CHUNK_POINTS, ahnCoverageUrl, fetchAhnHeights, planAhnRequests } from '../los/ahn';
import { applyBuildings, bag3dUrl, parseBuildings, type Building } from '../los/bag3d';
import {
  decodeMapbox,
  fetchAhnProfile,
  fetchElevationProfile,
  type AhnDeps,
  type DemTile,
} from '../los/elevation';
import type { Raster } from '../los/geotiff';
import { samplePath, type LatLon } from '../los/geometry';

/** A tile whose every pixel encodes `rgb`. */
function flatTile(rgb: [number, number, number]): DemTile {
  const data = new Uint8ClampedArray(256 * 256 * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
  }
  return { size: 256, data };
}
// Terrarium 5 m: 5 + 32768 = 32773 = 128 * 256 + 5.
const TERRARIUM_5M: [number, number, number] = [128, 5, 0];

describe('AHN requests', () => {
  it('builds a WGS84 GetCoverage URL with the scaled size', () => {
    const url = ahnCoverageUrl(
      'dsm_05m',
      { west: 4.88, south: 52.37, east: 4.89, north: 52.375 },
      32,
      16
    );
    expect(url).toContain('service.pdok.nl/rws/ahn/wcs/v1_0?SERVICE=WCS');
    expect(url).toContain('COVERAGEID=dsm_05m');
    expect(url).toContain('SUBSET=x(4.8800000,4.8900000)&SUBSET=y(52.3700000,52.3750000)');
    expect(url).toContain('SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326');
    expect(url).toContain('SCALESIZE=x(32),y(16)');
  });

  it('cuts a path into chunks of consecutive points, about one pixel per sample', () => {
    const points = samplePath({ lat: 52.3, lon: 4.8 }, { lat: 52.31, lon: 4.8 }, 200);
    const reqs = planAhnRequests(points, 5.6);
    expect(reqs).toHaveLength(Math.ceil(200 / AHN_CHUNK_POINTS));
    expect(reqs.flatMap((r) => r.indexes)).toEqual(points.map((_, i) => i));
    // A north-south chunk of 64 points 5.6 m apart: about 64 pixels tall, a few wide.
    expect(reqs[0].heightPx).toBeGreaterThan(60);
    expect(reqs[0].heightPx).toBeLessThan(70);
    expect(reqs[0].widthPx).toBeLessThanOrEqual(5);
  });

  it('reads each point from its raster and keeps null where there is none', async () => {
    const points = [
      { lat: 52.0, lon: 5.0 },
      { lat: 52.001, lon: 5.001 },
    ];
    const raster: Raster = {
      width: 1,
      height: 1,
      values: Float32Array.from([3.5]),
      originX: 4,
      originY: 53,
      pixelW: 2,
      pixelH: 2,
      nodata: null,
    };
    const load = vi.fn().mockResolvedValueOnce(raster).mockResolvedValueOnce(null);
    const out = await fetchAhnHeights(points, 'dtm_05m', { pixelM: 1, chunk: 1 }, load);
    expect(out).toEqual([3.5, null]);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('3D BAG', () => {
  it('asks the WFS for the buildings the A-B line crosses', () => {
    const url = new URL(bag3dUrl({ lat: 52.37, lon: 4.88 }, { lat: 52.375, lon: 4.9 }));
    expect(url.origin + url.pathname).toBe('https://data.3dbag.nl/api/BAG3D/wfs');
    expect(url.searchParams.get('typeNames')).toBe('BAG3D:lod12');
    expect(url.searchParams.get('CQL_FILTER')).toBe(
      'INTERSECTS(geom, SRID=4326;LINESTRING(4.88 52.37, 4.9 52.375))'
    );
    expect(url.searchParams.get('propertyName')).toBe('geom,b3_h_max');
  });

  it('parses polygons and multipolygons, skipping features without height', () => {
    const set = parseBuildings({
      numberMatched: 3,
      features: [
        {
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 0],
              ],
            ],
          },
          properties: { b3_h_max: 12.5 },
        },
        {
          geometry: {
            type: 'MultiPolygon',
            coordinates: [
              [
                [
                  [2, 2],
                  [3, 2],
                  [3, 3],
                  [2, 2],
                ],
              ],
            ],
          },
          properties: { b3_h_max: '7' },
        },
        { geometry: { type: 'Polygon', coordinates: [] }, properties: {} },
      ],
    });
    expect(set.buildings.map((b) => b.heightM)).toEqual([12.5, 7]);
    expect(set.capped).toBe(true);
  });

  it('raises the points inside a footprint, and a narrow one at its nearest point', () => {
    const points = samplePath({ lat: 52, lon: 5 }, { lat: 52, lon: 5.01 }, 11);
    const elev = points.map(() => 1);
    const square = (lon0: number, lon1: number, h: number): Building => ({
      rings: [
        [
          [lon0, 51.9999],
          [lon1, 51.9999],
          [lon1, 52.0001],
          [lon0, 52.0001],
          [lon0, 51.9999],
        ],
      ],
      heightM: h,
    });
    const used = applyBuildings(points, elev, [
      square(5.0029, 5.0051, 20), // points 3, 4, 5
      square(5.00695, 5.00705, 9), // between samples: nearest is point 7
      square(4.99, 5.0001, 30), // over end A: the end stays the ground
    ]);
    expect(used).toBe(3);
    expect(elev.map((e) => Math.round(e))).toEqual([1, 30, 1, 20, 20, 20, 1, 9, 1, 1, 1]);
  });
});

describe('fetchAhnProfile', () => {
  const a = { lat: 52.0, lon: 5.0 };
  const b = { lat: 52.0, lon: 5.003 };

  function deps(over: Partial<AhnDeps> = {}): AhnDeps {
    return {
      heights: vi.fn(async (points: LatLon[]) => points.map((_, i) => (i === 5 ? null : 2))),
      groundAt: vi.fn(async () => [-1, -2]),
      buildings: vi.fn(async () => ({ buildings: [], capped: false })),
      ...over,
    };
  }

  it('takes the ends from the bare ground and fills AHN gaps from the global tiles', async () => {
    const d = deps();
    const loadTile = vi.fn(async () => flatTile(TERRARIUM_5M));
    const prof = await fetchAhnProfile(a, b, 'ahn_dsm', loadTile, d);
    expect(d.heights).toHaveBeenCalledWith(prof.points, 'dsm_05m', expect.any(Object));
    expect(prof.points.length).toBeGreaterThanOrEqual(128);
    expect(prof.elevationsM[0]).toBe(-1);
    expect(prof.elevationsM[prof.points.length - 1]).toBe(-2);
    expect(prof.elevationsM[5]).toBeCloseTo(5, 5);
    expect(prof.elevationsM[6]).toBe(2);
    expect(prof.source).toMatchObject({
      kind: 'ahn_dsm',
      surface: 'surface',
      name: 'AHN (PDOK)',
      fallbackPoints: 1,
    });
    expect(d.buildings).not.toHaveBeenCalled();
  });

  it('adds 3D BAG buildings on the bare ground', async () => {
    const mid = { lat: 52.0, lon: 5.0015 };
    const d = deps({
      heights: vi.fn(async (points) => points.map(() => 2)),
      buildings: vi.fn(async () => ({
        buildings: [
          {
            rings: [
              [
                [mid.lon - 0.0001, mid.lat - 0.0001],
                [mid.lon + 0.0001, mid.lat - 0.0001],
                [mid.lon + 0.0001, mid.lat + 0.0001],
                [mid.lon - 0.0001, mid.lat + 0.0001],
              ] as Array<[number, number]>,
            ],
            heightM: 25,
          },
        ],
        capped: true,
      })),
    });
    const prof = await fetchAhnProfile(a, b, 'ahn_dtm_3dbag', vi.fn(), d);
    expect(d.heights).toHaveBeenCalledWith(prof.points, 'dtm_05m', expect.any(Object));
    expect(Math.max(...prof.elevationsM)).toBe(25);
    expect(prof.source).toMatchObject({
      kind: 'ahn_dtm_3dbag',
      surface: 'buildings',
      name: 'AHN (PDOK), 3D BAG',
      buildings: 1,
      buildingsCapped: true,
      fallbackPoints: 0,
    });
  });
});

describe('fetchElevationProfile with a configured source', () => {
  const a = { lat: 52.0, lon: 5.0 };
  const b = { lat: 52.02, lon: 5.03 };

  it('reads custom Mapbox Terrain-RGB tiles up to their highest zoom', async () => {
    // Mapbox 12.3 m: (12.3 + 10000) / 0.1 = 100123 = 1 * 65536 + 135 * 256 + 27.
    expect(decodeMapbox(1, 135, 27)).toBeCloseTo(12.3, 5);
    const zooms = new Set<number>();
    const prof = await fetchElevationProfile(
      a,
      b,
      async (z) => {
        zooms.add(z);
        return flatTile([1, 135, 27]);
      },
      {
        source: 'custom',
        customUrl: 'https://tiles.example.org/{z}/{x}/{y}.png',
        customEncoding: 'mapbox',
        customMaxZoom: 10,
      }
    );
    expect([...zooms]).toEqual([10]);
    expect(prof.elevationsM.every((e) => Math.abs(e - 12.3) < 1e-6)).toBe(true);
    expect(prof.source).toMatchObject({
      kind: 'custom',
      name: 'tiles.example.org',
      surface: 'unknown',
    });
  });

  it('uses the global tiles for a custom source without a URL', async () => {
    const prof = await fetchElevationProfile(a, b, async () => flatTile(TERRARIUM_5M), {
      source: 'custom',
      customUrl: '',
    });
    expect(prof.zoom).toBe(12);
    expect(prof.source.kind).toBe('global');
    expect(prof.source.surface).toBe('bare');
  });
});
