import { describe, expect, it } from 'vitest';

import { readGeoTiff, sampleRaster, type Raster } from '../los/geotiff';

// A 6 x 6 px AHN DSM raster exactly as PDOK's WCS returned it (central
// Amsterdam, 4.8840..4.8842 E, 52.3720..52.3722 N): Deflate, floating-point
// predictor, GDAL no-data tag.
const PDOK_DSM_6X6 =
  'SUkqAAgAAAAVAAABAwABAAAABgAAAAEBAwABAAAABgAAAAIBAwABAAAAIAAAAAMBAwABAAAACAAAAAYBAwABAAAAAQAAABEBBAABAAAA0gEAABUBAwABAAAAAQAAABYBAwABAAAABgAAABcBBAABAAAAjwAAABoBBQABAAAACgEAABsBBQABAAAAEgEAABwBAwABAAAAAQAAACgBAwABAAAAAgAAAD0BAwABAAAAAwAAAFMBAwABAAAAAwAAAA6DDAADAAAAMgEAAIKEDAAGAAAASgEAAK+HAwAgAAAAegEAALCHDAACAAAAugEAALGHAgAIAAAAygEAAIGkAgAXAAAAGgEAAAAAAABgAAAAAQAAAGAAAAABAAAAMy40MDI4MjM0NjYzODUyODg2ZSszOAAAmpm9nOx5AT/NzLyc7HkBPwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA8KfGSzeJE0AdyeU/pC9KQAAAAAAAAAAAAQABAAAABwAABAAAAQACAAEEAAABAAEAAAgAAAEA5hABCLGHBwAAAAYIAAABAI4jCQiwhwEAAQALCLCHAQAAAIhtdJYdpHJAAAAAQKZUWEFXR1MgODR8AHicc2Bk+M/IsNnx02JbyUzPr8uOzGqeMPfq7pMOQHEGxk2Kf+db6PPZae/a4hSlFaP+T8mRAQRuMzIwMFpJlqYZO15QiQ8pXxsEFWdgYv5r+7ls3nuZVLPE0ncGXyDitxgYGRjtHAx6T36tjePdEnJwlR0jI9CMDV6RWzQZ6veK/+7z43xb+GpRJQCpojN/';

function bytes(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** An uncompressed little-endian float32 GeoTIFF, one strip. */
function makeTiff(
  width: number,
  height: number,
  values: number[],
  origin: [number, number],
  pixel: [number, number],
  nodata?: string
): ArrayBuffer {
  const entries: Array<[number, number, number, number[] | string]> = [
    [256, 3, 1, [width]],
    [257, 3, 1, [height]],
    [258, 3, 1, [32]],
    [259, 3, 1, [1]],
    [273, 4, 1, [0]], // patched below
    [277, 3, 1, [1]],
    [278, 3, 1, [height]],
    [279, 4, 1, [width * height * 4]],
    [339, 3, 1, [3]],
    [33550, 12, 3, [pixel[0], pixel[1], 0]],
    [33922, 12, 6, [0, 0, 0, origin[0], origin[1], 0]],
  ];
  if (nodata !== undefined) entries.push([42113, 2, nodata.length + 1, nodata]);
  const ifdSize = 2 + entries.length * 12 + 4;
  let extra = 8 + ifdSize;
  const extras: Array<{ at: number; write: (v: DataView, at: number) => void }> = [];
  const buf = new ArrayBuffer(8 + ifdSize + 512 + values.length * 4);
  const v = new DataView(buf);
  v.setUint16(0, 0x4949, false);
  v.setUint16(2, 42, true);
  v.setUint32(4, 8, true);
  v.setUint16(8, entries.length, true);
  entries.forEach(([tag, type, count, val], i) => {
    const e = 10 + i * 12;
    v.setUint16(e, tag, true);
    v.setUint16(e + 2, type, true);
    v.setUint32(e + 4, count, true);
    if (type === 12) {
      v.setUint32(e + 8, extra, true);
      const at = extra;
      extras.push({
        at,
        write: (dv, a) => (val as number[]).forEach((n, k) => dv.setFloat64(a + k * 8, n, true)),
      });
      extra += count * 8;
    } else if (type === 2) {
      v.setUint32(e + 8, extra, true);
      const at = extra;
      extras.push({
        at,
        write: (dv, a) =>
          [...(val as string)].forEach((c, k) => dv.setUint8(a + k, c.charCodeAt(0))),
      });
      extra += count + 1;
    } else if (type === 3) {
      v.setUint16(e + 8, (val as number[])[0], true);
    } else {
      v.setUint32(e + 8, (val as number[])[0], true);
    }
  });
  for (const x of extras) x.write(v, x.at);
  const dataAt = extra;
  const stripEntry = entries.findIndex(([tag]) => tag === 273);
  v.setUint32(10 + stripEntry * 12 + 8, dataAt, true);
  values.forEach((n, k) => v.setFloat32(dataAt + k * 4, n, true));
  return buf.slice(0, dataAt + values.length * 4);
}

describe('readGeoTiff', () => {
  it('decodes a real PDOK AHN raster (Deflate + floating-point predictor)', async () => {
    const r = await readGeoTiff(bytes(PDOK_DSM_6X6));
    expect(r.width).toBe(6);
    expect(r.height).toBe(6);
    expect(r.originX).toBeCloseTo(4.884, 9);
    expect(r.originY).toBeCloseTo(52.3722, 9);
    expect(r.pixelW).toBeCloseTo(0.0002 / 6, 9);
    expect(r.nodata).toBeCloseTo(3.4028234663852886e38, -30);
    const row0 = Array.from(r.values.slice(0, 6)).map((x) => Math.round(x * 1000) / 1000);
    expect(row0).toEqual([7.642, 11.364, 10.486, 6.326, 8.449, 10.05]);
    const row5 = Array.from(r.values.slice(30, 36)).map((x) => Math.round(x * 1000) / 1000);
    expect(row5).toEqual([0.473, 0.733, 4.649, 12.547, 15.081, 15.1]);
  });

  it('reads an uncompressed raster and its georeference', async () => {
    const r = await readGeoTiff(makeTiff(2, 2, [1, 2, 3, 4], [5, 52], [0.1, 0.1], '-9999'));
    expect(Array.from(r.values)).toEqual([1, 2, 3, 4]);
    expect(r.nodata).toBe(-9999);
    expect(r.originX).toBe(5);
    expect(r.originY).toBe(52);
  });

  it('refuses what it cannot read', async () => {
    await expect(readGeoTiff(new TextEncoder().encode('<xml/>').buffer)).rejects.toThrow(/GeoTIFF/);
  });
});

describe('sampleRaster', () => {
  const ND = 3.4028234663852886e38;
  // 3 x 3, pixel 1 x 1, top-left corner at (0, 3).
  const raster = (values: number[]): Raster => ({
    width: 3,
    height: 3,
    values: Float32Array.from(values),
    originX: 0,
    originY: 3,
    pixelW: 1,
    pixelH: 1,
    nodata: ND,
  });

  it('reads the pixel at its centre and interpolates between centres', () => {
    const r = raster([0, 10, 20, 0, 10, 20, 0, 10, 20]);
    expect(sampleRaster(r, 1.5, 1.5)).toBeCloseTo(10, 5);
    expect(sampleRaster(r, 1.0, 1.5)).toBeCloseTo(5, 5);
  });

  it('leaves no-data pixels out of the interpolation', () => {
    const r = raster([ND, 10, 20, ND, 10, 20, 0, 10, 20]);
    expect(sampleRaster(r, 1.0, 2.0)).toBeCloseTo(10, 5);
  });

  it('takes the nearest valid pixel within the radius when all four are no-data', () => {
    const r = raster([ND, ND, 7, ND, ND, ND, ND, ND, ND]);
    expect(sampleRaster(r, 0.5, 2.5, 2)).toBe(7);
    expect(sampleRaster(r, 0.5, 2.5, 1)).toBeNull();
  });

  it('is null outside the raster', () => {
    expect(sampleRaster(raster([1, 1, 1, 1, 1, 1, 1, 1, 1]), 10, 10)).toBeNull();
  });
});
