import { describe, expect, it } from 'vitest';
import {
  LOS_MAX_SAMPLES,
  LOS_MAX_TILES,
  LOS_MIN_SAMPLES,
  LOS_TILE_ZOOM,
  decodeTerrarium,
  fetchElevationProfile,
  metresPerPixel,
  planProfile,
  sampleCountFor,
  sampleElevations,
  tilesForPoints,
  worldPixel,
  type DemTile,
} from '../los/elevation';
import { demTileUrl } from '../map/engine/demTiles';

/** Encode metres as terrarium RGB (inverse of decodeTerrarium). */
function encode(m: number): [number, number, number] {
  const v = m + 32768;
  const r = Math.floor(v / 256);
  const g = Math.floor(v - r * 256);
  const b = Math.round((v - r * 256 - g) * 256);
  return [r, g, b];
}

/** A synthetic 256 px tile whose elevation is f(global pixel x, y). */
function synthTile(tx: number, ty: number, f: (gx: number, gy: number) => number): DemTile {
  const size = 256;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b] = encode(f(tx * size + x, ty * size + y));
      const i = (y * size + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { size, data };
}

describe('terrarium decoding', () => {
  it('decodes metres from RGB', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(128, 100, 128)).toBe(100.5);
    expect(decodeTerrarium(127, 246, 0)).toBe(-10);
    for (const m of [-12.25, 0, 3.5, 321.75, 8848]) {
      expect(decodeTerrarium(...encode(m))).toBeCloseTo(m, 6);
    }
  });
});

describe('tile maths', () => {
  it('projects to Web Mercator pixels', () => {
    expect(worldPixel({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
    const p = worldPixel({ lat: 0, lon: 180 }, 1);
    expect(p.x).toBeCloseTo(512, 9);
  });

  it('gives metres per pixel', () => {
    expect(metresPerPixel(0, 12)).toBeCloseTo(38.22, 2);
    expect(metresPerPixel(52, 12)).toBeCloseTo(23.53, 2);
  });

  it('lists the tiles a read needs, including the neighbour for bilinear reads', () => {
    // A point at the very corner of four z1 tiles needs all four.
    expect(tilesForPoints([{ lat: 0, lon: 0 }], 1)).toHaveLength(4);
    // A point in the middle of a tile needs just that tile.
    const mid = tilesForPoints([{ lat: 40, lon: -100 }], 2);
    expect(mid).toHaveLength(1);
  });

  it('clamps the sample count', () => {
    expect(sampleCountFor(10, 24)).toBe(LOS_MIN_SAMPLES);
    expect(sampleCountFor(10_000, 24)).toBe(418);
    expect(sampleCountFor(500_000, 24)).toBe(LOS_MAX_SAMPLES);
    expect(sampleCountFor(0, 24)).toBe(LOS_MIN_SAMPLES);
  });

  it('plans z12 for a short link and drops zoom for a long one', () => {
    const short = planProfile({ lat: 52.0, lon: 5.0 }, { lat: 52.1, lon: 5.1 });
    expect(short.zoom).toBe(LOS_TILE_ZOOM);
    expect(short.tiles.length).toBeLessThanOrEqual(LOS_MAX_TILES);
    expect(short.points[0]).toEqual({ lat: 52, lon: 5 });
    const long = planProfile({ lat: 50.0, lon: 3.0 }, { lat: 53.0, lon: 7.0 });
    expect(long.zoom).toBeLessThan(LOS_TILE_ZOOM);
    expect(long.tiles.length).toBeLessThanOrEqual(LOS_MAX_TILES);
    expect(long.points.length).toBeLessThanOrEqual(LOS_MAX_SAMPLES);
  });
});

describe('sampleElevations', () => {
  it('reads a constant tile exactly', () => {
    const z = 12;
    const p = { lat: 52.05, lon: 5.05 };
    const tiles = tilesForPoints([p], z);
    const byKey = new Map(tiles.map(([x, y]) => [`${x}/${y}`, synthTile(x, y, () => 42.5)]));
    const out = sampleElevations([p], z, (x, y) => byKey.get(`${x}/${y}`) ?? null);
    expect(out).toEqual([42.5]);
  });

  it('interpolates bilinearly across a tile edge', () => {
    // Elevation = global pixel x (a ramp), so a bilinear read returns x - 0.5.
    const z = 3;
    const ramp = (gx: number) => gx;
    const p = { lat: 10, lon: 0 }; // lon 0 sits on the edge between tile x 3 and 4 at z3
    const px = worldPixel(p, z);
    const tiles = tilesForPoints([p], z);
    expect(new Set(tiles.map(([x]) => x))).toEqual(new Set([3, 4]));
    const byKey = new Map(tiles.map(([x, y]) => [`${x}/${y}`, synthTile(x, y, ramp)]));
    const out = sampleElevations([p], z, (x, y) => byKey.get(`${x}/${y}`) ?? null)!;
    expect(out[0]).toBeCloseTo(px.x - 0.5, 6);
  });

  it('returns null when a tile is missing', () => {
    expect(sampleElevations([{ lat: 52, lon: 5 }], 12, () => null)).toBeNull();
  });
});

describe('fetchElevationProfile', () => {
  it('loads each needed tile once and returns one elevation per point', async () => {
    const calls: string[] = [];
    const prof = await fetchElevationProfile(
      { lat: 52.0, lon: 5.0 },
      { lat: 52.05, lon: 5.08 },
      async (z, x, y) => {
        calls.push(`${z}/${x}/${y}`);
        return synthTile(x, y, () => 7);
      }
    );
    expect(prof.zoom).toBe(12);
    expect(new Set(calls).size).toBe(calls.length);
    expect(prof.elevationsM).toHaveLength(prof.points.length);
    expect(prof.elevationsM.every((e) => e === 7)).toBe(true);
    expect(prof.distanceM).toBeGreaterThan(7000);
  });

  it('rejects when a tile fails to load', async () => {
    await expect(
      fetchElevationProfile({ lat: 52, lon: 5 }, { lat: 52.01, lon: 5.01 }, async () => {
        throw new Error('offline');
      })
    ).rejects.toThrow('offline');
  });

  it('builds the terrarium tile URL', () => {
    expect(demTileUrl(12, 2104, 1350)).toBe(
      'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/2104/1350.png'
    );
  });
});
