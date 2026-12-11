// Reach forecast: a site under a roof against a site under a tree.
import { createRef } from 'react';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  api: {
    getSettings: vi.fn().mockResolvedValue({}),
    getRadioPresets: vi.fn().mockRejectedValue(new Error('offline')),
  },
}));
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));
vi.mock('../reach/ahnGrid', async (orig) => ({
  ...(await orig<typeof import('../reach/ahnGrid')>()),
  loadAhnGrid: vi.fn(),
}));
// No Web Workers in jsdom: run both passes here.
vi.mock('../reach/runReach', async (orig) => {
  const sweep = await import('../reach/sweep');
  return {
    ...(await orig<typeof import('../reach/runReach')>()),
    computeReach: vi.fn(async (grid, params, opts) => {
      const layout = sweep.sweepLayout(grid, params);
      const pathLoss = new Float32Array(grid.plan.width * grid.plan.height).fill(100);
      for (const mode of ['preview', 'full'] as const)
        opts.onPass({ mode, layout, pathLoss, ms: 1 });
    }),
  };
});

import { footprintDistanceM, parseBuildings, type BuildingSet } from '../los/bag3d';
import { fsplDb } from '../los/geometry';
import { loadAhnGrid, planAhnGrid } from '../reach/ahnGrid';
import { buildingEntryLossDb } from '../reach/buildingEntry';
import { reachStats } from '../reach/paint';
import ReachForecastTool from '../reach/ReachForecastTool';
import { computeReach } from '../reach/runReach';
import {
  clearSiteCoverCache,
  coverFromBuildings,
  LOOKUP_MARGIN_M,
  LOOKUP_TIMEOUT_MS,
  resolveSiteCover,
} from '../reach/siteCover';
import { defaultInputs, type ReachInputs } from '../reach/studies';
import { splatLosses, sweepLayout, sweepRadials, type SweepParams } from '../reach/sweep';
import type { TerrainGrid } from '../reach/terrainGrid';
import { useReachForecast } from '../reach/useReachForecast';
import { vegetationLossDb, vegetationParams } from '../reach/vegetation';

const SITE = { lat: 52.09, lon: 5.12 };
const FREQ = 869.618;
const KY = 111_320;
const KX = KY * Math.cos((SITE.lat * Math.PI) / 180);

/** A box in metres east and north of the site, as a [lon, lat] ring. */
const ring = (e0: number, e1: number, n0: number, n1: number) =>
  [
    [e0, n0],
    [e1, n0],
    [e1, n1],
    [e0, n1],
    [e0, n0],
  ].map(([e, n]) => [SITE.lon + e / KX, SITE.lat + n / KY]);

type Box = [number, number, number, number];
/** A 3D BAG answer: boxes with a roof height (m NAP) and an optional courtyard. */
const wfs = (...items: Array<{ box: Box; hole?: Box; h: number }>) => ({
  numberMatched: items.length,
  features: items.map(({ box, hole, h }) => ({
    geometry: { type: 'Polygon', coordinates: [ring(...box), ...(hole ? [ring(...hole)] : [])] },
    properties: { b3_h_max: h },
  })),
});
const set = (...items: Parameters<typeof wfs>): BuildingSet => parseBuildings(wfs(...items));

/** A flat 1 km AHN-style grid (2 m cells), ground 0; `cover` metres over the square |e|, |n| < half. */
function grid(cover: number, half: number): TerrainGrid {
  const plan = planAhnGrid(SITE, 1000);
  const n = plan.width * plan.height;
  const g = { plan, elev: new Float32Array(n), ground: new Float32Array(n) };
  const m = plan.metresPerPixel;
  for (let r = 0; r < plan.height; r++)
    for (let c = 0; c < plan.width; c++) {
      const north = (plan.siteY - (plan.y0 + r + 0.5)) * m;
      const east = (plan.x0 + c + 0.5 - plan.siteX) * m;
      if (Math.abs(east) < half && Math.abs(north) < half) g.elev[r * plan.width + c] = cover;
    }
  return g;
}

const params = (siteCover?: SweepParams['siteCover'], txHeightM = 5): SweepParams => ({
  site: SITE,
  radiusM: 1000,
  txHeightM,
  rxHeightM: 1.5,
  freqMhz: FREQ,
  siteCover,
});

function radial(g: TerrainGrid, p: SweepParams, mode: 'preview' | 'full' = 'full') {
  const layout = sweepLayout(g, p);
  const r = Math.round(layout.radialCount / 4); // east
  const out = new Float32Array(layout.steps);
  sweepRadials(g, p, layout, mode, r, r + 1, out);
  return out;
}

describe('vegetation loss (ITU-R P.833-10 eq. 1, Table 1)', () => {
  it('gives the table values at its frequencies and clamps outside them', () => {
    expect(vegetationParams(949)).toEqual({ gamma: 0.17, maxDb: 26.5 });
    expect(vegetationParams(466.475).gamma).toBeCloseTo(0.12, 9);
    expect(vegetationParams(50)).toEqual({ gamma: 0.04, maxDb: 9.4 });
    expect(vegetationParams(5000)).toEqual({ gamma: 0.34, maxDb: 34.1 });
  });
  it('hand-computed: 869.618 MHz is 0.163 dB/m and at most 25.3 dB', () => {
    // x = ln(869.618 / 466.475) / ln(949 / 466.475) = 0.8770
    const { gamma, maxDb } = vegetationParams(FREQ);
    expect(gamma).toBeCloseTo(0.12 * (0.17 / 0.12) ** 0.877, 4);
    expect(maxDb).toBeCloseTo(18 * (26.5 / 18) ** 0.877, 2);
    expect(vegetationLossDb(8, FREQ)).toBeCloseTo(1.27, 2); // a single crown
    expect(vegetationLossDb(5000, FREQ)).toBeCloseTo(maxDb, 5); // deep in a forest
    expect(vegetationLossDb(0, FREQ)).toBe(0);
  });
});

describe('sweep: site antenna under trees', () => {
  it('takes the crown away as an obstacle and adds the metres under it, no entry loss', () => {
    const open = radial(grid(0, 0), params());
    for (const mode of ['preview', 'full'] as const) {
      const base = mode === 'full' ? open : radial(grid(0, 0), params(), mode);
      const tree = radial(grid(15, 8), params('trees'), mode);
      // Covered samples at 2, 4, 6 m (8 m blends with the open cell); the
      // surface is still over 2.5 m there, so the cover ends at 9 m at most.
      const extra = tree[300] - base[300];
      expect(extra).toBeGreaterThan(vegetationLossDb(6, FREQ));
      expect(extra).toBeLessThanOrEqual(vegetationLossDb(9, FREQ) + 1e-4);
      for (const j of [100, 400, 490]) expect(tree[j] - base[j]).toBeCloseTo(extra, 3);
    }
  });

  it('in-reach share of a site under a tree, before and after (synthetic, 1 km)', () => {
    const share = (g: TerrainGrid, p: SweepParams) => {
      const layout = sweepLayout(g, p);
      const loss = new Float32Array(layout.radialCount * layout.steps);
      sweepRadials(g, p, layout, 'preview', 0, layout.radialCount, loss);
      const out = splatLosses(g, p, layout, [{ r0: 0, r1: layout.radialCount, loss }]);
      // An 88 dB budget, so that the edge of reach falls inside a 1 km disc.
      return reachStats(g.plan, out, 88).reachable * 100;
    };
    const before = share(grid(15, 8), params('building'));
    const after = share(grid(15, 8), params('trees'));
    const open = share(grid(0, 0), params());
    // 1.8 %, 33.4 % and 47.4 %.
    expect(after).toBeGreaterThan(before + 10);
    expect(after).toBeLessThanOrEqual(open);
  });

  it('a building, or no answer, is as before: entry loss only', () => {
    const open = radial(grid(0, 0), params());
    const bel = buildingEntryLossDb(FREQ);
    for (const cover of ['building', undefined] as const)
      for (const j of [60, 300, 490])
        expect(radial(grid(15, 8), params(cover))[j] - open[j]).toBeCloseTo(bel, 3);
  });

  it('says nothing about a site that is not covered', () => {
    const open = radial(grid(0, 0), params());
    expect(radial(grid(0, 0), params('trees'))).toEqual(open);
    expect(open[40]).toBeCloseTo(fsplDb(82, FREQ), 0);
  });
});

describe('roof or tree, from the 3D BAG footprints', () => {
  const at = (s: BuildingSet, tolerance = 2, antenna = 5) =>
    coverFromBuildings(s, SITE, antenna, tolerance);

  it('measures the distance to a footprint, courtyards included', () => {
    const d = (box: Box, hole?: Box) =>
      footprintDistanceM(set({ box, hole, h: 10 }).buildings[0], SITE);
    expect(d([-5, 5, -5, 5])).toBe(0);
    expect(d([3, 10, -5, 5])).toBeCloseTo(3, 3);
    expect(d([3, 10, 4, 10])).toBeCloseTo(5, 3); // the corner
    expect(d([-30, 30, -30, 30], [-10, 10, -10, 10])).toBeCloseTo(10, 3); // in a courtyard
  });
  it('on a footprint edge: a building within one grid cell', () => {
    expect(at(set({ box: [0, 10, -5, 5], h: 9 }))).toBe('building');
    expect(at(set({ box: [1.9, 10, -5, 5], h: 9 }))).toBe('building');
    expect(at(set({ box: [2.1, 10, -5, 5], h: 9 }))).toBe('trees');
    expect(at(set({ box: [2.1, 10, -5, 5], h: 9 }), 5)).toBe('building'); // 5 km radius
    expect(LOOKUP_MARGIN_M).toBeGreaterThanOrEqual(5);
  });
  it('next to a building but not in it, under a tree: trees', () => {
    expect(at(set({ box: [4, 20, -10, 10], h: 9 }))).toBe('trees');
    expect(at(set({ box: [-30, 30, -30, 30], hole: [-10, 10, -10, 10], h: 12 }))).toBe('trees');
    expect(at(set())).toBe('trees');
  });
  it('a tree overhanging a roof: indoors below the roof, under trees above it', () => {
    const house = set({ box: [-5, 5, -5, 5], h: 9 });
    expect(at(house, 2, 5)).toBe('building');
    expect(at(house, 2, 11)).toBe('trees'); // on a 2 m mast on that roof
  });
  it('no answer counts as unchecked', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const down = () => Promise.reject(new Error('3D BAG: HTTP 503'));
    expect(await resolveSiteCover(SITE, 5, 2, down)).toBe('unchecked');
  });
});

describe('one 3D BAG request per site', () => {
  const answer = (json: unknown) => ({ ok: true, json: async () => json }) as Response;
  const fetchMock = vi.fn<typeof fetch>();
  const bagCalls = () =>
    fetchMock.mock.calls.filter(([u]) => String(u).startsWith('https://data.3dbag.nl/')).length;
  const inputs = (over: Partial<ReachInputs> = {}): ReachInputs => ({
    ...defaultInputs(null),
    site: SITE,
    terrain: 'ahn',
    radiusKm: 1,
    txHeightM: 5,
    freqMhz: FREQ,
    ...over,
  });
  const useGrid = (g: TerrainGrid) =>
    vi.mocked(loadAhnGrid).mockResolvedValue({ grid: g, requests: 1, coverage: 1 } as never);
  const lastCover = () => vi.mocked(computeReach).mock.lastCall![1].siteCover;

  beforeEach(() => {
    clearSiteCoverCache();
    fetchMock.mockReset();
    vi.mocked(computeReach).mockClear();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const start = async (initial: ReachInputs) => {
    const hook = renderHook((p: ReachInputs) => useReachForecast(p), { initialProps: initial });
    await waitFor(() => expect(hook.result.current.run.phase).toBe('done'), { timeout: 3000 });
    return hook;
  };

  it('asks once for a covered site; power and heights do not ask again', async () => {
    useGrid(grid(15, 8));
    fetchMock.mockResolvedValue(answer(wfs({ box: [-5, 5, -5, 5], h: 12 })));
    const hook = await start(inputs());
    expect(hook.result.current.result!.siteCover).toBe('building');
    expect(hook.result.current.result!.source.credit).toContain('3DBAG');
    expect(lastCover()).toBe('building');
    expect(bagCalls()).toBe(1);
    hook.rerender(inputs({ txPowerDbm: 14 }));
    expect(computeReach).toHaveBeenCalledTimes(1);
    hook.rerender(inputs({ txPowerDbm: 14, txHeightM: 6 }));
    await waitFor(() => expect(computeReach).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(bagCalls()).toBe(1);
  });

  it('a covered site without a building there is under trees', async () => {
    useGrid(grid(15, 8));
    fetchMock.mockResolvedValue(answer(wfs()));
    const hook = await start(inputs());
    expect(hook.result.current.result!.siteCover).toBe('trees');
    expect(lastCover()).toBe('trees');
    expect(bagCalls()).toBe(1);
  });

  it('does not ask in the open, also where 3D BAG has a building AHN shows as flat', async () => {
    useGrid(grid(0, 0));
    fetchMock.mockResolvedValue(answer(wfs({ box: [-5, 5, -5, 5], h: 12 })));
    const hook = await start(inputs());
    expect(hook.result.current.result!.siteCover).toBeNull();
    expect(bagCalls()).toBe(0);
  });

  it('finishes as indoors when 3D BAG fails, and asks again next time', async () => {
    useGrid(grid(15, 8));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const hook = await start(inputs());
    expect(hook.result.current.result!.siteCover).toBe('unchecked');
    expect(hook.result.current.result!.source.credit).not.toContain('3DBAG');
    expect(lastCover()).toBe('building');
    fetchMock.mockResolvedValue(answer(wfs()));
    act(() => hook.result.current.retry());
    await waitFor(() => expect(hook.result.current.result!.siteCover).toBe('trees'), {
      timeout: 3000,
    });
    expect(bagCalls()).toBe(2);
  });

  it('gives up after the time limit', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_u, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))
        )
    );
    const cover = resolveSiteCover(SITE, 5, 2);
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 1);
    expect(await cover).toBe('unchecked');
  });

  it('shares the answer with the rooftop pick', async () => {
    fetchMock.mockResolvedValue(
      answer(wfs({ box: [-5, 5, -5, 5], h: 12 }, { box: [5, 15, -5, 5], h: 30 }))
    );
    // The default lookup, with the AHN read replaced.
    vi.resetModules();
    const ahn = await import('../los/ahn');
    vi.spyOn(ahn, 'fetchAhnGroundAt').mockImplementation(async () => [1]);
    const { pickRooftop } = await import('../reach/rooftop');
    const cover = await import('../reach/siteCover');
    const roof = await pickRooftop(SITE);
    // The neighbour within the margin is not this site's roof.
    expect(roof).toMatchObject({ topM: 12, roofM: 11, source: 'bag3d' });
    expect(await cover.resolveSiteCover(SITE, 5, 2)).toBe('building');
    expect(bagCalls()).toBe(1);
  });

  it.each([
    ['building', wfs({ box: [-5, 5, -5, 5], h: 12 }), 'counts as indoors (building)'],
    ['trees', wfs(), 'under trees (no 3D BAG building reaches above it here): no building loss'],
    ['unchecked', null, 'building check (3D BAG) was not available'],
  ])('the panel says which case applied: %s', async (_name, json, text) => {
    useGrid(grid(15, 8));
    if (json) fetchMock.mockResolvedValue(answer(json));
    else fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(
      <ReachForecastTool
        mapRef={createRef()}
        config={null}
        nodes={[]}
        signalColors={{ bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' }}
        pickRef={createRef()}
        onClose={vi.fn()}
        initialInputs={inputs()}
      />
    );
    expect(await screen.findByTestId('reach-site-cover', {}, { timeout: 3000 })).toHaveTextContent(
      text
    );
  });
});
