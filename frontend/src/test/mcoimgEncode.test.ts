import { describe, expect, it, vi } from 'vitest';

import {
  channelBodyBudget,
  dmBodyBudget,
  fitToBudget,
  PictureTooLargeError,
  quantize,
  type McoImgV3Api,
  type PixelSource,
} from '../utils/mcoimgEncode';

/** A source whose pixels are all one colour; the size is all that matters here. */
function source(width: number, height: number): PixelSource {
  return {
    width,
    height,
    pixelsAt: (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(255),
  };
}

/** Stub encoder: body size grows with the pixel count (1 byte per 4 pixels + 4). */
function stubEncoder(): McoImgV3Api & { calls: Array<{ w: number; h: number; level: string }> } {
  const calls: Array<{ w: number; h: number; level: string }> = [];
  return {
    calls,
    encodeBody: vi.fn(async (image, level) => {
      calls.push({ w: image.width, h: image.height, level });
      return new Uint8Array(Math.ceil((image.width * image.height) / 4) + 4);
    }),
  };
}

describe('picture budgets', () => {
  it('mirror the backend formulas', () => {
    expect(channelBodyBudget('')).toBe(163);
    expect(channelBodyBudget('Mike')).toBe(159);
    expect(channelBodyBudget('é'.repeat(3))).toBe(157);
    expect(channelBodyBudget('y'.repeat(130))).toBe(32);
    expect(dmBodyBudget()).toBe(125);
  });
});

describe('quantize', () => {
  it('maps each pixel to the nearest palette colour', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 250, 30, 10, 255]);
    // master8: 0 white, 2 black, 3 red
    expect(quantize(rgba, 2)).toEqual([0, 2, 3]);
  });

  it('treats transparent pixels as white', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 0]);
    expect(quantize(rgba, 2)).toEqual([0]);
  });
});

describe('fitToBudget', () => {
  it('lands under the budget and reports the size it used', async () => {
    const encoder = stubEncoder();
    const result = await fitToBudget(source(400, 200), 100, {
      compressionLevel: 'normal',
      paletteProfile: 2,
      encoder,
    });
    expect(result.body.length).toBeLessThanOrEqual(100);
    expect(result.width).toBeGreaterThanOrEqual(16);
    expect(result.width / result.height).toBeCloseTo(2, 0);
    // The next size up would not have fit.
    expect(
      Math.ceil(((result.width + 1) * Math.round((result.width + 1) / 2)) / 4) + 4
    ).toBeGreaterThan(100);
    expect(result.pixels).toHaveLength(result.width * result.height);
  });

  it('never upscales a small source', async () => {
    const encoder = stubEncoder();
    const result = await fitToBudget(source(10, 10), 1000, {
      compressionLevel: 'normal',
      paletteProfile: 2,
      encoder,
    });
    expect([result.width, result.height]).toEqual([10, 10]);
  });

  it('runs High only once, at the size Normal found', async () => {
    const encoder = stubEncoder();
    await fitToBudget(source(300, 300), 100, {
      compressionLevel: 'high',
      paletteProfile: 2,
      encoder,
    });
    expect(encoder.calls.filter((c) => c.level === 'high')).toHaveLength(1);
  });

  it('throws when even the smallest size is over budget', async () => {
    const encoder = stubEncoder();
    await expect(
      fitToBudget(source(300, 300), 20, { compressionLevel: 'normal', paletteProfile: 2, encoder })
    ).rejects.toBeInstanceOf(PictureTooLargeError);
  });
});
