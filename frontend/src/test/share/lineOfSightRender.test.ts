import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CARD_H, CARD_W } from '../../share/cardChrome';
import {
  drawLosCard,
  fitLosChart,
  renderLosCard,
  type LosCardText,
} from '../../share/cards/lineOfSightRender';
import { recordingCtx, type RecordingCtx } from './recordingCtx';

const chart = { width: 600, height: 240, background: 'rgb(20, 20, 20)', tone: 'dark' as const };
const image = { tag: 'chart' } as unknown as CanvasImageSource;
const brand = { name: 'RTFM-EV', icon: null };

const text: LosCardText = {
  kicker: 'Line of sight',
  title: 'From Alpha to Bravo',
  ends: [
    { tag: 'A', text: 'Alpha (52.00000, 5.00000)' },
    { tag: 'B', text: 'Bravo (52.00900, 5.00000)' },
  ],
  verdict: { label: 'Clear', detail: 'Worst point at 500 m from A', color: 'rgb(0, 200, 0)' },
  figures: [
    { value: '1 km', label: 'Distance' },
    { value: '91.2 dB', label: 'Free-space path loss' },
    { value: '2', label: 'Antenna A (m)' },
    { value: '9', label: 'Antenna B (m)' },
    { value: '869.618', label: 'Frequency (MHz)' },
  ],
  legend: [
    { label: 'Ground', color: 'gray', area: true },
    { label: 'Line of sight', color: 'blue' },
    { label: 'First Fresnel zone', color: 'blue', dash: [1, 3] },
  ],
  notes: ['k = 4/3 (standard refraction)', 'Elevation from DEM: Mapzen / AWS Open Data'],
};

let ctx: RecordingCtx;
beforeEach(() => {
  ctx = recordingCtx();
});

describe('drawLosCard', () => {
  it('draws the header, both ends, the verdict, the figures, the legend and the notes', () => {
    drawLosCard(ctx, chart, image, text, brand);
    const texts = ctx.texts();
    for (const s of [
      'Line of sight',
      'From Alpha to Bravo',
      'RTFM-EV',
      'A',
      'B',
      'Alpha (52.00000, 5.00000)',
      'Bravo (52.00900, 5.00000)',
      'Clear',
      'Worst point at 500 m from A',
      '1 km',
      'Distance',
      '91.2 dB',
      '869.618',
      'Frequency (MHz)',
      'Ground',
      'First Fresnel zone',
      'k = 4/3 (standard refraction)',
      'Elevation from DEM: Mapzen / AWS Open Data',
    ]) {
      expect(texts).toContain(s);
    }
  });

  it('draws the chart in its box, inside the card', () => {
    drawLosCard(ctx, chart, image, text, brand);
    const draw = ctx.calls('drawImage').find((c) => c.args[0] === image);
    expect(draw).toBeDefined();
    const [, x, y, w, h] = draw!.args as number[];
    expect(x).toBeGreaterThan(400);
    expect(x + w).toBeLessThanOrEqual(CARD_W);
    expect(y + h).toBeLessThan(CARD_H - 60);
    // Same shape as on screen.
    expect(w / h).toBeCloseTo(600 / 240, 5);
    expect({ x, y, w, h }).toEqual(fitLosChart(chart, 2));
  });

  it('draws dashed legend lines with the chart dash pattern', () => {
    drawLosCard(ctx, chart, image, text, brand);
    const dashes = ctx
      .calls('setLineDash')
      .map((c) => (c.args[0] as number[]).map((d) => Math.round(d * 10) / 10));
    expect(dashes).toContainEqual([1.6, 4.8]);
    expect(dashes).toContainEqual([]);
  });
});

describe('renderLosCard', () => {
  it('makes a PNG and no animation', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ctx as unknown as CanvasRenderingContext2D
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb) {
      cb(new Blob(['png'], { type: 'image/png' }));
    });
    const out = await renderLosCard(chart, image, text, brand);
    expect(out.png.type).toBe('image/png');
    expect(out.gif).toBeUndefined();
    vi.restoreAllMocks();
  });
});
