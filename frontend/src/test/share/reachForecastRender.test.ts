import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const loadAtlasLook = vi.fn();
vi.mock('../../share/atlasLook', () => ({ loadAtlasLook: () => loadAtlasLook() }));
vi.mock('../../share/renderCard', () => ({
  renderCard: async (draw: (ctx: CanvasRenderingContext2D, p: number) => void) => {
    draw(card, 1);
    return { png: new Blob() };
  },
}));

import type { ReachCardInput } from '../../share/cards/reachForecast';
import { atlasLegendRect, renderReachForecastCard } from '../../share/cards/reachForecastRender';
import { recordingCtx, type RecordingCtx } from './recordingCtx';

let card: RecordingCtx;
const look = {
  tone: 'light',
  palette: { bg: 'b', panel: 'p', text: 't', muted: 'm', accent: 'a', quoteBar: 'q' },
  color: (token: string) => token,
  sans: 'Sans',
  heading: 'Heading',
  mono: 'Mono',
  headingSpacing: 0,
};
const input: ReachCardInput = {
  rgba: new Uint8ClampedArray(4 * 4 * 4),
  width: 4,
  height: 4,
  corners: [
    [14.75, 59.43],
    [15.49, 59.43],
    [15.49, 59.05],
    [14.75, 59.05],
  ],
  siteFrac: { x: 0.5, y: 0.5 },
  site: { lat: 59.24, lon: 15.12 },
  siteLabel: 'Hilltop',
  siteCoords: '59.2400, 15.1200',
  bands: ['Good', 'Fair', 'Weak'].map((label) => ({ label, color: '#0f0', alpha: 0.6 })),
  settingsLine: 'SF8',
  figures: [],
  note: 'Forecast only',
  terrainCredit: 'Terrain',
};

beforeEach(() => {
  card = recordingCtx();
  vi.stubGlobal('ImageData', class {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() =>
    recordingCtx()) as unknown as HTMLCanvasElement['getContext']);
  loadAtlasLook.mockResolvedValue(look);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('reach forecast card in the MCEU look', () => {
  it.each([
    ['at its place', false],
    ['with the position hidden', true],
  ])('leaves the whole forecast clear of the legend, %s', async (_, hidePosition) => {
    await renderReachForecastCard(
      input,
      { kicker: 'Reach forecast', hiddenTitle: 'One site' },
      { name: '', icon: null },
      { hidePosition, noMap: true, flags: {} }
    );
    const raster = card.calls('drawImage').find((c) => c.args.length === 5 && c.args[3] !== 1200);
    const [, x, y, w, h] = raster!.args as [unknown, number, number, number, number];
    const legend = atlasLegendRect(input.bands.length);
    expect(Math.min(w, h)).toBeGreaterThan(300);
    expect(y + h).toBeLessThan(legend.y);
    expect(x).toBeGreaterThanOrEqual(legend.x);
    expect(x + w).toBeLessThanOrEqual(legend.x + legend.w);
    expect(card.texts()).toEqual(expect.arrayContaining(['Good', 'Fair', 'Weak', 'Forecast only']));
  });
});
