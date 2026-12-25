import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ATLAS_AREA,
  AtlasCard,
  FLOOR,
  balancedLines,
  fitHeadline,
  isRtl,
  layoutFigures,
  utcTime,
} from '../../share/atlasCard';
import { isAtlasTheme, loadAtlasLook, type AtlasLook } from '../../share/atlasLook';
import { drawCardChrome, type CardFigure, type CardText } from '../../share/cardChrome';
import { prepareMapView, visualArea } from '../../share/cardView';
import { drawLabel } from '../../share/marks';
import { recordingCtx, type RecordingCtx } from './recordingCtx';

const color = (token: string, alpha = 1) => `hsl(${token} / ${alpha})`;
const look: AtlasLook = {
  tone: 'light',
  palette: {
    bg: 'bg',
    panel: 'panel',
    text: 'text',
    muted: 'muted',
    accent: 'accent',
    quoteBar: 'q',
  },
  color,
  sans: 'Sans',
  heading: 'Heading',
  mono: 'Mono',
  headingSpacing: -0.02,
};
const perChar = (s: string) => Array.from(s).length * 10;
const figs = (n: number, value = '12', label = 'nodes'): CardFigure[] =>
  Array.from({ length: n }, () => ({ value, label }));

const root = document.documentElement;
let overlay: RecordingCtx;
beforeEach(() => {
  overlay = recordingCtx();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => overlay) as unknown as HTMLCanvasElement['getContext']
  );
});
afterEach(() => {
  delete root.dataset.theme;
  Reflect.deleteProperty(document, 'fonts');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setFonts(load: (font: string) => Promise<unknown>) {
  Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
}

describe('loadAtlasLook', () => {
  it('is only there under an MCEU theme', async () => {
    for (const theme of ['original', 'light', 'high-contrast', undefined]) {
      if (theme) root.dataset.theme = theme;
      else delete root.dataset.theme;
      expect(isAtlasTheme()).toBe(false);
      expect(await loadAtlasLook()).toBeNull();
    }
    root.dataset.theme = 'mceu-dark';
    expect(isAtlasTheme()).toBe(true);
    expect(await loadAtlasLook()).not.toBeNull();
  });

  it('loads the fonts first, and carries on without one that fails', async () => {
    root.dataset.theme = 'mceu-light';
    const load = vi.fn((font: string) =>
      font.startsWith('700') ? Promise.reject(new Error('blocked')) : Promise.resolve([])
    );
    setFonts(load);
    await expect(loadAtlasLook()).resolves.not.toBeNull();
    expect(load.mock.calls.map(([font]) => font.split(' ')[0])).toEqual([
      '700',
      '400',
      '600',
      '500',
    ]);
  });

  it('does not wait forever for a font', async () => {
    vi.useFakeTimers();
    root.dataset.theme = 'mceu-light';
    setFonts(() => new Promise(() => {}));
    const p = loadAtlasLook();
    await vi.advanceTimersByTimeAsync(4000);
    await expect(p).resolves.not.toBeNull();
  });
});

describe('layoutFigures', () => {
  it('puts up to four in one row, five or six in two rows of three, and drops none', () => {
    const shape = (n: number) => {
      const bar = layoutFigures(recordingCtx(), look, figs(n), FLOOR);
      return bar && [bar.rowHeights.length, bar.cols];
    };
    expect([0, 1, 4, 5, 6].map(shape)).toEqual([null, [1, 1], [1, 4], [2, 3], [2, 3]]);
  });

  it('stays left of the subject and on the floor, however long the text', () => {
    const long = figs(
      6,
      'Donaudampfschifffahrtsgesellschaft',
      'a label that keeps on going and going'
    );
    const bar = layoutFigures(recordingCtx(), look, long, FLOOR)!;
    expect(bar.rect.x + bar.rect.w).toBeLessThanOrEqual(ATLAS_AREA.x);
    expect(bar.rect.y + bar.rect.h).toBe(FLOOR);
    expect(Math.min(...bar.widths)).toBeGreaterThan(40);
  });
});

describe('text', () => {
  it('spreads a title over its lines instead of leaving one word', () => {
    expect(balancedLines(perChar, 'How a message reached me', 220, 3)).toEqual([
      'How a message',
      'reached me',
    ]);
  });

  it('shrinks the title before it breaks a word', () => {
    // The fake context measures 10 px per character at every size, so only the
    // height decides here.
    const box = { w: 200, maxLines: 3, sizes: [56, 44, 32] };
    const text = 'one two three four five six seven eight nine';
    expect(fitHeadline(recordingCtx(), look, text, { ...box, maxH: 300 }).size).toBe(56);
    expect(fitHeadline(recordingCtx(), look, text, { ...box, maxH: 150 }).size).toBe(44);
    const cut = fitHeadline(recordingCtx(), look, `${text} ${text}`, { ...box, maxH: 300 });
    expect(cut.size).toBe(32);
    expect(cut.lines).toHaveLength(3);
    expect(cut.lines[2]).toMatch(/…$/);
  });

  it('knows right-to-left text by its first letter', () => {
    expect(['مرحبا', '👋 שלום', '12 مرحبا'].map(isRtl)).toEqual([true, true, true]);
    expect(['Hello مرحبا', '🛰️ 42', ''].map(isRtl)).toEqual([false, false, false]);
  });

  it('gives the time in UTC', () => {
    const time = utcTime(Date.UTC(2026, 10, 25, 16, 47));
    expect(time).toMatch(/25/);
    expect(time).toMatch(/47/);
    expect(time).toMatch(/ UTC$/);
  });
});

describe('AtlasCard', () => {
  const text: CardText = {
    kicker: '#test, 25 Nov 2026, 17:47',
    label: '#test',
    title: 'Title',
    quote: 'Quoted text',
    figures: figs(6).map((_, i) => ({ value: `v${i}`, label: `l${i}` })),
    credit: '© OpenStreetMap',
    at: Date.UTC(2026, 10, 25, 16, 47),
  };
  const brand = { name: 'Brand', icon: null };

  it('keeps all the content of a card, with the time once', () => {
    drawCardChrome(recordingCtx(), text, brand, 'light', new AtlasCard(look, ATLAS_AREA));
    const drawn = overlay.texts();
    for (const s of [
      '#test',
      'Title',
      'Quoted text',
      'Brand',
      '© OpenStreetMap',
      utcTime(text.at!),
    ])
      expect(drawn).toContain(s);
    for (const f of text.figures) expect(drawn).toEqual(expect.arrayContaining([f.value, f.label]));
    expect(drawn).not.toContain(text.kicker);
  });

  it('falls back to the kicker, and leaves the time out when there is none', () => {
    const bare = { ...text, label: undefined, at: undefined };
    drawCardChrome(recordingCtx(), bare, brand, 'light', new AtlasCard(look, ATLAS_AREA));
    expect(overlay.texts()).toContain(text.kicker);
    expect(overlay.texts().some((s) => s.includes('UTC'))).toBe(false);
  });

  it('draws the chrome once and lays it over every frame', () => {
    const card = new AtlasCard(look, ATLAS_AREA);
    const frame = recordingCtx();
    for (let i = 0; i < 3; i++) card.drawChrome(frame, text, brand);
    expect(frame.calls('drawImage')).toHaveLength(3);
    expect(overlay.texts().filter((s) => s === 'Title')).toHaveLength(1);
  });

  it('labels a marker at the right edge on its left, and none it cannot show', () => {
    const card = new AtlasCard(look, ATLAS_AREA, null, [{ x: 900, y: 400, w: 268, h: 180 }]);
    const ctx = recordingCtx();
    const label = (x: number, y: number) => drawLabel(ctx, { x, y }, 'Station', 'light', [], card);
    label(1150, 300);
    expect(ctx.calls('fillText')[0].args).toEqual(['Station', 1066, 290]);
    label(1230, 300); // outside the picture
    label(300, 300); // behind the text
    label(1000, 60); // behind the time
    label(950, 500); // behind a panel
    expect(ctx.calls('fillText')).toHaveLength(1);
  });
});

describe('prepareMapView with the MCEU look', () => {
  const points = [
    { lat: 59, lon: 14 },
    { lat: 59.4, lon: 15 },
  ];
  const inArea = ({ x, y }: { x: number; y: number }) =>
    x >= ATLAS_AREA.x &&
    x <= ATLAS_AREA.x + ATLAS_AREA.w &&
    y >= ATLAS_AREA.y &&
    y <= ATLAS_AREA.y + ATLAS_AREA.h;

  it('fits the points beside the text when there is no map', async () => {
    const view = await prepareMapView(points, { hidePosition: false, noMap: true }, look);
    expect(view.mapImage).toBeNull();
    expect(view.credit).toBeUndefined();
    expect(visualArea(view)).toEqual(ATLAS_AREA);
    for (const p of points) expect(inArea(view.project!(p))).toBe(true);
  });

  it('centres a framed view on that area', async () => {
    const view = await prepareMapView(
      points,
      { hidePosition: false, noMap: true, view: { center: points[0], zoom: 9 } },
      look
    );
    const at = view.project!(points[0]);
    expect(at.x).toBeCloseTo(ATLAS_AREA.x + ATLAS_AREA.w / 2, 3);
    expect(at.y).toBeCloseTo(ATLAS_AREA.y + ATLAS_AREA.h / 2, 3);
  });

  it('gives no positions away when they are hidden', async () => {
    const view = await prepareMapView(points, { hidePosition: true, noMap: false }, look);
    expect(view).toMatchObject({ project: null, mapImage: null, diagram: true, hideNames: true });
  });
});
