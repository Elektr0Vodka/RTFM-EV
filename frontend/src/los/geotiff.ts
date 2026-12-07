// A small GeoTIFF reader for the elevation rasters PDOK's AHN WCS returns:
// one band of 32-bit floats in strips, uncompressed or Deflate, with or
// without the floating-point predictor (3), georeferenced by a tie point and
// a pixel scale (no rotation). Anything else is refused with an error, so a
// change on the server shows up as "could not load" instead of wrong heights.
// Written here instead of adding a GeoTIFF library: the format PDOK serves is
// this narrow, and the browser has Deflate built in (DecompressionStream).

export interface Raster {
  width: number;
  height: number;
  /** Row-major, top row first. */
  values: Float32Array;
  /** Model coordinates (here lon/lat) of the raster's top-left corner. */
  originX: number;
  originY: number;
  /** Pixel size in model units (degrees). */
  pixelW: number;
  pixelH: number;
  /** The no-data value (AHN: the largest float32), or null when unset. */
  nodata: number | null;
}

const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planarConfig: 284,
  predictor: 317,
  tileWidth: 322,
  sampleFormat: 339,
  pixelScale: 33550,
  tiePoint: 33922,
  gdalNodata: 42113,
} as const;

// Bytes per value for the TIFF field types this reader needs.
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8 };

type TagValue = number[] | string;

function readTags(view: DataView, le: boolean): Map<number, TagValue> {
  const tags = new Map<number, TagValue>();
  const ifd = view.getUint32(4, le);
  const count = view.getUint16(ifd, le);
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12;
    const tag = view.getUint16(e, le);
    const type = view.getUint16(e + 2, le);
    const n = view.getUint32(e + 4, le);
    const size = TYPE_SIZE[type];
    if (!size) continue;
    const at = size * n <= 4 ? e + 8 : view.getUint32(e + 8, le);
    if (type === 2) {
      let s = '';
      for (let k = 0; k < n; k++) {
        const c = view.getUint8(at + k);
        if (c === 0) break;
        s += String.fromCharCode(c);
      }
      tags.set(tag, s);
      continue;
    }
    const vals: number[] = [];
    for (let k = 0; k < n; k++) {
      const o = at + k * size;
      if (type === 1) vals.push(view.getUint8(o));
      else if (type === 3) vals.push(view.getUint16(o, le));
      else if (type === 4) vals.push(view.getUint32(o, le));
      else if (type === 5) vals.push(view.getUint32(o, le) / view.getUint32(o + 4, le));
      else if (type === 11) vals.push(view.getFloat32(o, le));
      else if (type === 12) vals.push(view.getFloat64(o, le));
      else if (type === 16) vals.push(Number(view.getBigUint64(o, le)));
    }
    tags.set(tag, vals);
  }
  return tags;
}

function num(tags: Map<number, TagValue>, tag: number, fallback?: number): number {
  const v = tags.get(tag);
  if (Array.isArray(v) && v.length > 0) return v[0];
  if (fallback !== undefined) return fallback;
  throw new Error(`GeoTIFF: tag ${tag} missing`);
}

function list(tags: Map<number, TagValue>, tag: number): number[] {
  const v = tags.get(tag);
  if (!Array.isArray(v) || v.length === 0) throw new Error(`GeoTIFF: tag ${tag} missing`);
  return v;
}

/** zlib (Deflate) decompression with the browser's own DecompressionStream. */
export async function inflateZlib(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  // Not awaited: the reader below drains the stream while it is written.
  void writer.write(data as Uint8Array<ArrayBuffer>);
  void writer.close();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const reader = ds.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * Undo the floating-point predictor (TIFF technical note 3) on one row in
 * place-free fashion: byte differences are summed along the row, then the
 * row's bytes are stored as planes, most significant byte first.
 */
export function decodeFloatPredictorRow(
  row: Uint8Array,
  width: number,
  out: Float32Array,
  outAt: number
) {
  const bytes = row.slice(0, width * 4);
  for (let i = 1; i < bytes.length; i++) bytes[i] = (bytes[i] + bytes[i - 1]) & 0xff;
  const four = new DataView(new ArrayBuffer(4));
  for (let x = 0; x < width; x++) {
    four.setUint8(0, bytes[x]);
    four.setUint8(1, bytes[width + x]);
    four.setUint8(2, bytes[2 * width + x]);
    four.setUint8(3, bytes[3 * width + x]);
    out[outAt + x] = four.getFloat32(0, false);
  }
}

export async function readGeoTiff(
  buffer: ArrayBuffer,
  inflate: (data: Uint8Array) => Promise<Uint8Array> = inflateZlib
): Promise<Raster> {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8) throw new Error('GeoTIFF: too short');
  const order = view.getUint16(0, false);
  const le = order === 0x4949;
  if (!le && order !== 0x4d4d) throw new Error('GeoTIFF: not a TIFF');
  if (view.getUint16(2, le) !== 42) throw new Error('GeoTIFF: BigTIFF or not a TIFF');
  const tags = readTags(view, le);

  const width = num(tags, TAG.width);
  const height = num(tags, TAG.height);
  if (tags.has(TAG.tileWidth)) throw new Error('GeoTIFF: tiled layout not supported');
  if (num(tags, TAG.samplesPerPixel, 1) !== 1) throw new Error('GeoTIFF: more than one band');
  if (num(tags, TAG.bitsPerSample) !== 32 || num(tags, TAG.sampleFormat, 1) !== 3) {
    throw new Error('GeoTIFF: not 32-bit float');
  }
  if (num(tags, TAG.planarConfig, 1) !== 1) throw new Error('GeoTIFF: planar layout not supported');
  const compression = num(tags, TAG.compression, 1);
  if (compression !== 1 && compression !== 8 && compression !== 32946) {
    throw new Error(`GeoTIFF: compression ${compression} not supported`);
  }
  const predictor = num(tags, TAG.predictor, 1);
  if (predictor !== 1 && predictor !== 3) {
    throw new Error(`GeoTIFF: predictor ${predictor} not supported`);
  }
  const rowsPerStrip = Math.min(num(tags, TAG.rowsPerStrip, height), height);
  const offsets = list(tags, TAG.stripOffsets);
  const counts = list(tags, TAG.stripByteCounts);

  const values = new Float32Array(width * height);
  const rowBytes = width * 4;
  for (let s = 0; s < offsets.length; s++) {
    const firstRow = s * rowsPerStrip;
    if (firstRow >= height) break;
    const raw = new Uint8Array(buffer, offsets[s], counts[s]);
    const data = compression === 1 ? raw : await inflate(raw);
    const rows = Math.min(rowsPerStrip, height - firstRow);
    if (data.length < rows * rowBytes) throw new Error('GeoTIFF: strip too short');
    for (let r = 0; r < rows; r++) {
      const row = data.subarray(r * rowBytes, (r + 1) * rowBytes);
      const at = (firstRow + r) * width;
      if (predictor === 3) {
        decodeFloatPredictorRow(row, width, values, at);
      } else {
        const dv = new DataView(row.buffer, row.byteOffset, row.byteLength);
        for (let x = 0; x < width; x++) values[at + x] = dv.getFloat32(x * 4, le);
      }
    }
  }

  const scale = list(tags, TAG.pixelScale);
  const tie = list(tags, TAG.tiePoint);
  const nodataTag = tags.get(TAG.gdalNodata);
  const nodata = typeof nodataTag === 'string' && nodataTag.trim() ? Number(nodataTag) : null;
  return {
    width,
    height,
    values,
    // The tie point maps raster (i, j) to model (x, y).
    originX: tie[3] - tie[0] * scale[0],
    originY: tie[4] + tie[1] * scale[1],
    pixelW: scale[0],
    pixelH: scale[1],
    nodata: nodata !== null && Number.isFinite(nodata) ? nodata : null,
  };
}

function isNodata(r: Raster, v: number): boolean {
  if (!Number.isFinite(v)) return true;
  if (r.nodata === null) return false;
  // AHN's no-data is the largest float32; compare with a relative margin.
  return Math.abs(v - r.nodata) <= Math.abs(r.nodata) * 1e-6;
}

/**
 * Height at (x, y): bilinear over the valid pixels around it; when all four
 * are no-data, the nearest valid pixel within `searchRadius` pixels; null when
 * there is none or the point lies outside the raster.
 */
export function sampleRaster(r: Raster, x: number, y: number, searchRadius = 2): number | null {
  const fx = (x - r.originX) / r.pixelW - 0.5;
  const fy = (r.originY - y) / r.pixelH - 0.5;
  if (fx < -0.5 || fy < -0.5 || fx > r.width - 0.5 || fy > r.height - 0.5) return null;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  let sum = 0;
  let weight = 0;
  for (const [dx, dy, w] of [
    [0, 0, (1 - tx) * (1 - ty)],
    [1, 0, tx * (1 - ty)],
    [0, 1, (1 - tx) * ty],
    [1, 1, tx * ty],
  ] as const) {
    const cx = Math.min(r.width - 1, Math.max(0, x0 + dx));
    const cy = Math.min(r.height - 1, Math.max(0, y0 + dy));
    const v = r.values[cy * r.width + cx];
    if (w > 0 && !isNodata(r, v)) {
      sum += v * w;
      weight += w;
    }
  }
  if (weight > 0) return sum / weight;

  const cx0 = Math.round(fx);
  const cy0 = Math.round(fy);
  let best: number | null = null;
  let bestD = Infinity;
  for (let dy = -searchRadius; dy <= searchRadius; dy++) {
    for (let dx = -searchRadius; dx <= searchRadius; dx++) {
      const cx = cx0 + dx;
      const cy = cy0 + dy;
      if (cx < 0 || cy < 0 || cx >= r.width || cy >= r.height) continue;
      const v = r.values[cy * r.width + cx];
      const d = dx * dx + dy * dy;
      if (d < bestD && !isNodata(r, v)) {
        best = v;
        bestD = d;
      }
    }
  }
  return best;
}
