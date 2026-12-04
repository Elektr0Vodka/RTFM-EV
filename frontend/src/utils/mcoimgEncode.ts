/**
 * MCOimg v3 picture encoding for sending (channel datagram or DM `im3:` text).
 *
 * The encoder itself is the vendored upstream MIT codec in `src/vendor/mcoimg/`
 * (HDDen/meshcore-open `docs/mcoimg-js`). It is never bundled: `loadMcoImgV3`
 * fetches it through a dynamic `?url&no-inline` import the first time the picture dialog
 * opens, and runs it in a classic Web Worker so the page stays responsive.
 *
 * The upstream v3 codec takes palette indexes, not RGBA, so the RGBA to palette
 * mapping (`quantize`) is done here with the palettes the backend uses.
 * Budgets mirror `app/services/mcoimg_send.py`; the backend stays the authority.
 */
import { MCO_PALETTE_PROFILES } from './mcoimgPalettes';

/** MeshCore channel-data limit for the whole app payload (MAX_CHANNEL_DATA_BYTES). */
const MAX_CHANNEL_DATA_BYTES = 165;
/** The radio sends at most this many text bytes in a DM (RADIO_MAX_TEXT_BYTES). */
const RADIO_MAX_TEXT_BYTES = 160;
const TEXT_PREFIX = 'im3:';

/** Smallest longest side we try before giving up. */
export const MIN_PICTURE_SIDE = 16;
/** Largest longest side we try: far above what fits in ~160 bytes. */
export const MAX_PICTURE_SIDE = 64;

export type McoCompression = 'normal' | 'high';

/** Upstream MCOImageV3CompressionLevel ids. */
const COMPRESSION_IDS: Record<McoCompression, number> = { high: 0, normal: 1 };

export interface McoEncodeImage {
  width: number;
  height: number;
  paletteProfile: number;
  pixels: number[];
  transparentColor: null;
}

export interface McoImgV3Api {
  /** Encode to the bare v3 body (`packetNonce | image`), without the 0x13 byte. */
  encodeBody(image: McoEncodeImage, compression: McoCompression): Promise<Uint8Array>;
}

/** Something that can hand out its RGBA pixels at a given size. */
export interface PixelSource {
  width: number;
  height: number;
  pixelsAt(width: number, height: number): Uint8ClampedArray;
}

export class PictureTooLargeError extends Error {
  constructor(budget: number) {
    super(`Picture does not fit in ${budget} bytes even at ${MIN_PICTURE_SIDE} px`);
    this.name = 'PictureTooLargeError';
  }
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

function uleb128Length(value: number): number {
  let length = 1;
  while (value >= 0x80) {
    value = Math.floor(value / 128);
    length += 1;
  }
  return length;
}

/** Largest body that fits one channel datagram with this sender name. */
export function channelBodyBudget(senderName: string): number {
  const nameLength = utf8Length(senderName);
  return MAX_CHANNEL_DATA_BYTES - uleb128Length(nameLength) - nameLength - 1;
}

/** Largest body that always fits `im3:` + Base91(0x13 | body) in one DM (Base91 worst case). */
export function dmBodyBudget(): number {
  const room = RADIO_MAX_TEXT_BYTES - TEXT_PREFIX.length;
  let n = 0;
  while (2 * Math.ceil((8 * (n + 2)) / 13) <= room) n += 1;
  return n;
}

function paletteFor(profileId: number): readonly number[] {
  const profile = MCO_PALETTE_PROFILES.find((p) => p.id === profileId);
  if (!profile) throw new Error(`Unsupported palette profile ${profileId}`);
  return profile.colors;
}

/** Map RGBA pixels to the nearest palette colour. Transparent pixels become white. */
export function quantize(rgba: Uint8ClampedArray, profileId: number): number[] {
  const colors = paletteFor(profileId).map((argb) => [
    (argb >>> 16) & 0xff,
    (argb >>> 8) & 0xff,
    argb & 0xff,
  ]);
  const out: number[] = new Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    const alpha = rgba[i * 4 + 3] / 255;
    // Composite over white so a transparent PNG does not turn black.
    const r = rgba[i * 4] * alpha + 255 * (1 - alpha);
    const g = rgba[i * 4 + 1] * alpha + 255 * (1 - alpha);
    const b = rgba[i * 4 + 2] * alpha + 255 * (1 - alpha);
    let best = 0;
    let bestDistance = Infinity;
    for (let c = 0; c < colors.length; c++) {
      const [cr, cg, cb] = colors[c];
      // Weighted RGB distance: closer to perceived difference than plain RGB.
      const distance = 2 * (r - cr) ** 2 + 4 * (g - cg) ** 2 + 3 * (b - cb) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = c;
      }
    }
    out[i] = best;
  }
  return out;
}

/** Palette colours as RGBA bytes, for drawing a preview of quantized pixels. */
export function pixelsToRgba(pixels: number[], profileId: number): Uint8ClampedArray<ArrayBuffer> {
  const colors = paletteFor(profileId);
  const out = new Uint8ClampedArray(new ArrayBuffer(pixels.length * 4));
  pixels.forEach((index, i) => {
    const argb = colors[index] ?? 0xffffffff;
    out[i * 4] = (argb >>> 16) & 0xff;
    out[i * 4 + 1] = (argb >>> 8) & 0xff;
    out[i * 4 + 2] = argb & 0xff;
    out[i * 4 + 3] = 255;
  });
  return out;
}

export interface FitOptions {
  compressionLevel: McoCompression;
  paletteProfile: number;
  encoder: McoImgV3Api;
}

export interface FittedPicture {
  body: Uint8Array;
  width: number;
  height: number;
  pixels: number[];
}

function sizeForLongSide(source: PixelSource, longSide: number): [number, number] {
  const scale = longSide / Math.max(source.width, source.height);
  return [
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  ];
}

/**
 * Encode the largest version of the picture that fits `budgetBytes`.
 *
 * Binary search over the longest side with Normal compression (fast: well under
 * a second per try at these sizes). High is much slower (tens of seconds per
 * encode), so with High the found size is encoded once more with High and the
 * smaller of the two results is kept.
 */
export async function fitToBudget(
  source: PixelSource,
  budgetBytes: number,
  { compressionLevel, paletteProfile, encoder }: FitOptions
): Promise<FittedPicture> {
  const encodeAt = async (longSide: number, compression: McoCompression) => {
    const [width, height] = sizeForLongSide(source, longSide);
    const pixels = quantize(source.pixelsAt(width, height), paletteProfile);
    const body = await encoder.encodeBody(
      { width, height, paletteProfile, pixels, transparentColor: null },
      compression
    );
    return { body, width, height, pixels };
  };

  const maxSide = Math.min(MAX_PICTURE_SIDE, Math.max(source.width, source.height));
  const minSide = Math.min(MIN_PICTURE_SIDE, maxSide);
  let best: FittedPicture | null = null;
  let low = minSide;
  let high = maxSide;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const attempt = await encodeAt(mid, 'normal');
    if (attempt.body.length <= budgetBytes) {
      best = attempt;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (!best) throw new PictureTooLargeError(budgetBytes);

  if (compressionLevel === 'high') {
    const longSide = Math.max(best.width, best.height);
    const highAttempt = await encodeAt(longSide, 'high');
    if (highAttempt.body.length <= best.body.length) best = highAttempt;
  }
  return best;
}

let loaded: Promise<McoImgV3Api> | null = null;

/** Load the vendored encoder (once) and return an API backed by one Web Worker. */
export function loadMcoImgV3(): Promise<McoImgV3Api> {
  if (!loaded) {
    loaded = (async () => {
      const [codecModule, workerModule] = await Promise.all([
        import('../vendor/mcoimg/mcoimg-v3-codec.global.js?url&no-inline'),
        import('../vendor/mcoimg/mcoimg-v3-worker.global.js?url&no-inline'),
      ]);
      const codecScriptUrl = new URL(codecModule.default, window.location.href).href;
      const worker = new Worker(workerModule.default);
      let nextJobId = 1;
      const pending = new Map<
        number,
        { resolve: (body: Uint8Array) => void; reject: (error: Error) => void }
      >();
      worker.onmessage = (event: MessageEvent) => {
        const data = event.data as {
          type: string;
          ok: boolean;
          jobId: number;
          message?: string;
          encoded?: { body: Uint8Array };
        };
        const job = pending.get(data.jobId);
        if (!job) return;
        if (data.type === 'complete' && data.ok && data.encoded) {
          pending.delete(data.jobId);
          job.resolve(new Uint8Array(data.encoded.body));
        } else if (data.type === 'error') {
          pending.delete(data.jobId);
          job.reject(new Error(data.message ?? 'MCOimg encoder failed'));
        }
      };
      worker.onerror = (event) => {
        const error = new Error(event.message || 'MCOimg encoder worker failed');
        for (const job of pending.values()) job.reject(error);
        pending.clear();
      };
      const api: McoImgV3Api = {
        encodeBody(image: McoEncodeImage, compression: McoCompression) {
          const jobId = nextJobId++;
          return new Promise<Uint8Array>((resolve, reject) => {
            pending.set(jobId, { resolve, reject });
            worker.postMessage({
              command: 'encode',
              jobId,
              codecScriptUrl,
              image,
              options: { compressionLevel: COMPRESSION_IDS[compression] },
            });
          });
        },
      };
      return api;
    })().catch((error) => {
      loaded = null;
      throw error;
    });
  }
  return loaded;
}

/** Read an image file into a source that can be redrawn at any size. */
export async function imageFileToSource(file: Blob): Promise<PixelSource> {
  const bitmap = await createImageBitmap(file);
  return {
    width: bitmap.width,
    height: bitmap.height,
    pixelsAt(width, height) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas 2D is unavailable');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);
      return context.getImageData(0, 0, width, height).data;
    },
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}
