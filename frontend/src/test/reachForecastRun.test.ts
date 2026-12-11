import { describe, expect, it, vi } from 'vitest';
import type { DemTile } from '../los/elevation';
import type { ReachWorkerReply, ReachWorkerRequest } from '../reach/reach.worker';
import {
  computeReach,
  loadTerrain,
  terrainSourceFor,
  TerrainUnavailableError,
  type ReachPass,
  type WorkerLike,
} from '../reach/runReach';
import { sweepRadials, type SweepParams } from '../reach/sweep';
import type { TerrainGrid } from '../reach/terrainGrid';
import {
  bandColorsFromSignal,
  nodesInReach,
  paintBands,
  pathLossAt,
  reachStats,
} from '../reach/paint';

const SITE = { lat: 52.0, lon: 5.0 };

/** A terrarium tile of one height everywhere. */
function flatTile(height: number): DemTile {
  const data = new Uint8ClampedArray(256 * 256 * 4);
  const m = height + 32768;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(m / 256);
    data[i + 1] = m % 256;
    data[i + 3] = 255;
  }
  return { size: 256, data };
}

/** Runs the real sweep on a timer, like a worker would. */
function fakeWorker(): WorkerLike & { terminated: boolean } {
  let grid: TerrainGrid | null = null;
  const w = {
    terminated: false,
    onmessage: null as WorkerLike['onmessage'],
    onerror: null as WorkerLike['onerror'],
    postMessage(msg: ReachWorkerRequest) {
      if (msg.type === 'grid') {
        grid = { plan: msg.plan, elev: msg.elev };
        return;
      }
      setTimeout(() => {
        if (w.terminated || !grid) return;
        const loss = new Float32Array((msg.r1 - msg.r0) * msg.layout.steps);
        sweepRadials(grid, msg.params, msg.layout, msg.mode, msg.r0, msg.r1, loss);
        const reply: ReachWorkerReply = { type: 'done', id: msg.id, r0: msg.r0, r1: msg.r1, loss };
        w.onmessage?.({ data: reply } as MessageEvent<ReachWorkerReply>);
      }, 0);
    },
    terminate() {
      w.terminated = true;
    },
  };
  return w;
}

const PARAMS: SweepParams = {
  site: SITE,
  radiusM: 1500,
  txHeightM: 10,
  rxHeightM: 1.5,
  freqMhz: 869.618,
};

describe('terrain loading', () => {
  it('loads every tile with at most the given concurrency', async () => {
    let active = 0;
    let peak = 0;
    const loadTile = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return flatTile(7);
    });
    const grid = await loadTerrain(SITE, 25_000, terrainSourceFor({}), {
      loadTile,
      concurrency: 3,
    });
    expect(loadTile).toHaveBeenCalledTimes(grid.plan.tiles.length);
    expect(peak).toBeLessThanOrEqual(3);
    expect(grid.elev[0]).toBe(7);
  });

  it('refuses with TerrainUnavailableError when a tile cannot be loaded', async () => {
    const loadTile = vi.fn(async () => {
      throw new Error('offline');
    });
    await expect(
      loadTerrain(SITE, 5000, terrainSourceFor({}), { loadTile })
    ).rejects.toBeInstanceOf(TerrainUnavailableError);
  });

  it('stops on abort', async () => {
    const ctrl = new AbortController();
    const loadTile = vi.fn(async () => {
      ctrl.abort();
      return flatTile(0);
    });
    await expect(
      loadTerrain(SITE, 25_000, terrainSourceFor({}), {
        loadTile,
        signal: ctrl.signal,
        concurrency: 1,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(loadTile).toHaveBeenCalledTimes(1);
  });

  it('uses the custom tiles and skips AHN with a note', () => {
    const custom = terrainSourceFor({
      source: 'custom',
      customUrl: 'https://tiles.example/{z}/{x}/{y}.png',
      customMaxZoom: 11,
    });
    expect(custom.credit).toBe('tiles.example');
    expect(custom.maxZoom).toBe(11);
    expect(terrainSourceFor({ source: 'ahn_dsm' }).ahnSkipped).toBe(true);
    expect(terrainSourceFor({}).ahnSkipped).toBe(false);
  });
});

async function flatGrid(): Promise<TerrainGrid> {
  return loadTerrain(SITE, PARAMS.radiusM, terrainSourceFor({}), {
    loadTile: async () => flatTile(3),
  });
}

describe('compute', () => {
  it('hands back the preview, then the full pass, and stops its workers', async () => {
    const grid = await flatGrid();
    const workers: Array<ReturnType<typeof fakeWorker>> = [];
    const passes: ReachPass[] = [];
    const progress = vi.fn();
    await computeReach(grid, PARAMS, {
      workerCount: 2,
      createWorker: () => {
        const w = fakeWorker();
        workers.push(w);
        return w;
      },
      onPass: (p) => passes.push(p),
      onProgress: progress,
    });
    expect(passes.map((p) => p.mode)).toEqual(['preview', 'full']);
    expect(passes[1].pathLoss.length).toBe(grid.plan.width * grid.plan.height);
    expect(workers).toHaveLength(2);
    expect(workers.every((w) => w.terminated)).toBe(true);
    expect(progress).toHaveBeenLastCalledWith('full', 1);
  });

  it('the result equals a single-threaded sweep', async () => {
    const grid = await flatGrid();
    const one: ReachPass[] = [];
    const three: ReachPass[] = [];
    await computeReach(grid, PARAMS, {
      workerCount: 1,
      createWorker: fakeWorker,
      onPass: (p) => one.push(p),
      modes: ['full'],
    });
    await computeReach(grid, PARAMS, {
      workerCount: 3,
      createWorker: fakeWorker,
      onPass: (p) => three.push(p),
      modes: ['full'],
    });
    expect(Array.from(three[0].pathLoss)).toEqual(Array.from(one[0].pathLoss));
  });

  it('a canceled run hands back no pass', async () => {
    const grid = await flatGrid();
    const ctrl = new AbortController();
    const onPass = vi.fn();
    const workers: Array<ReturnType<typeof fakeWorker>> = [];
    const run = computeReach(grid, PARAMS, {
      signal: ctrl.signal,
      workerCount: 2,
      createWorker: () => {
        const w = fakeWorker();
        workers.push(w);
        return w;
      },
      onPass,
    });
    ctrl.abort();
    await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    expect(onPass).not.toHaveBeenCalled();
    expect(workers.every((w) => w.terminated)).toBe(true);
  });
});

describe('painting', () => {
  it('repainting with a new budget equals computing again (recolour = recompute)', async () => {
    const grid = await flatGrid();
    const passes: ReachPass[] = [];
    await computeReach(grid, PARAMS, {
      workerCount: 1,
      createWorker: fakeWorker,
      onPass: (p) => passes.push(p),
      modes: ['full'],
    });
    const colors = bandColorsFromSignal({ bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' });
    const loss = passes[0].pathLoss;
    // Path loss does not depend on power: two budgets over the same loss.
    const weakBudget = paintBands(loss, 95, colors);
    const strongBudget = paintBands(loss, 160, colors);
    const statsWeak = reachStats(grid.plan, loss, 95);
    const statsStrong = reachStats(grid.plan, loss, 160);
    expect(statsStrong.reachable).toBeGreaterThan(statsWeak.reachable);
    expect(statsStrong.reachable).toBeCloseTo(1, 6);
    let opaqueWeak = 0;
    let opaqueStrong = 0;
    for (let i = 3; i < weakBudget.length; i += 4) {
      if (weakBudget[i] > 0) opaqueWeak++;
      if (strongBudget[i] > 0) opaqueStrong++;
    }
    expect(opaqueStrong).toBeGreaterThan(opaqueWeak);
    expect(statsStrong.farthestM).toBeGreaterThan(PARAMS.radiusM - 2 * grid.plan.metresPerPixel);
  });

  it('colours each band and leaves out-of-reach transparent', () => {
    const colors = { good: '#00ff00', fair: '#0000ff', weak: '#ff0000' };
    const px = paintBands(new Float32Array([100, 113, 118, 125, NaN]), 120, colors);
    expect(Array.from(px.slice(0, 3))).toEqual([0, 255, 0]);
    expect(Array.from(px.slice(4, 7))).toEqual([0, 0, 255]);
    expect(Array.from(px.slice(8, 11))).toEqual([255, 0, 0]);
    expect(px[15]).toBe(0);
    expect(px[19]).toBe(0);
    expect(px[3]).toBeGreaterThan(px[7]);
    expect(px[7]).toBeGreaterThan(px[11]);
  });

  it('lists known nodes inside the disc by margin', async () => {
    const grid = await flatGrid();
    const passes: ReachPass[] = [];
    await computeReach(grid, PARAMS, {
      workerCount: 1,
      createWorker: fakeWorker,
      onPass: (p) => passes.push(p),
      modes: ['full'],
    });
    const loss = passes[0].pathLoss;
    const near = { id: 'a', name: 'Near', lat: 52.005, lon: 5.0 };
    const far = { id: 'b', name: 'Far', lat: 52.012, lon: 5.0 };
    const outside = { id: 'c', name: 'Outside', lat: 52.1, lon: 5.0 };
    const list = nodesInReach(grid.plan, loss, 130, SITE, PARAMS.radiusM, [far, outside, near]);
    expect(list.map((n) => n.id)).toEqual(['a', 'b']);
    expect(list[0].marginDb).toBeGreaterThan(list[1].marginDb);
    expect(pathLossAt(grid.plan, loss, outside)).toBeNaN();
  });
});
