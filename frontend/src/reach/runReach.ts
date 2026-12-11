// Reach forecast: one run. Loads the terrain tiles (at most TILE_CONCURRENCY
// at a time, through the Line of sight tile loader and its cache), then runs
// the preview pass and the full pass in a small pool of Web Workers. Cancel
// with the AbortSignal: tile loading stops starting new requests and the
// workers are terminated, so no partial pass is ever handed back.
//
// Network: only GET requests for DEM tiles to the configured tile host.
// Nothing is sent to the RTFM-EV backend and nothing goes over the radio.

import {
  GLOBAL_TILE_SOURCE,
  loadDemTile,
  type DemTile,
  type ElevationSourceConfig,
  type TileEncoding,
  type TileLoader,
} from '../los/elevation';
import type { LatLon } from '../los/geometry';
import { DEM_ATTRIBUTION } from '../map/engine/demTiles';
import type { ReachWorkerReply, ReachWorkerRequest } from './reach.worker';
import {
  splatLosses,
  sweepLayout,
  type SweepLayout,
  type SweepMode,
  type SweepParams,
} from './sweep';
import { assembleGrid, planGrid, REACH_MAX_TILES, type TerrainGrid } from './terrainGrid';

export const TILE_CONCURRENCY = 6;
export const MAX_WORKERS = 4;

/** The tiles a run reads and the credit shown for them. */
export interface TerrainSource {
  /** 'tiles': XYZ elevation tiles (terrain only). 'ahn': AHN surface and ground (reach/ahnGrid.ts). */
  kind: 'tiles' | 'ahn';
  template: string;
  encoding: TileEncoding;
  maxZoom: number;
  credit: string;
  /** The Line of sight setting asks for AHN, which this tool does not read yet (global tiles used). */
  ahnSkipped: boolean;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

/** The source for a run, from the Line of sight elevation setting. */
export function terrainSourceFor(config: ElevationSourceConfig): TerrainSource {
  if (config.source === 'custom' && config.customUrl) {
    return {
      kind: 'tiles',
      template: config.customUrl,
      encoding: config.customEncoding ?? 'terrarium',
      maxZoom: config.customMaxZoom ?? GLOBAL_TILE_SOURCE.maxZoom,
      credit: hostOf(config.customUrl),
      ahnSkipped: false,
    };
  }
  return {
    kind: 'tiles',
    template: GLOBAL_TILE_SOURCE.template,
    encoding: GLOBAL_TILE_SOURCE.encoding,
    maxZoom: GLOBAL_TILE_SOURCE.maxZoom,
    credit: DEM_ATTRIBUTION,
    ahnSkipped:
      config.source === 'ahn_dtm' ||
      config.source === 'ahn_dsm' ||
      config.source === 'ahn_dtm_3dbag',
  };
}

export class TerrainUnavailableError extends Error {
  constructor(cause: unknown) {
    super(
      `terrain tiles could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`
    );
    this.name = 'TerrainUnavailableError';
  }
}

function abortError(): DOMException {
  return new DOMException('Reach forecast canceled', 'AbortError');
}

export interface LoadTerrainOptions {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  loadTile?: TileLoader;
  maxTiles?: number;
  concurrency?: number;
}

/** Load and assemble the terrain grid for a disc around the site. */
export async function loadTerrain(
  site: LatLon,
  radiusM: number,
  source: TerrainSource,
  opts: LoadTerrainOptions = {}
): Promise<TerrainGrid> {
  const plan = planGrid(site, radiusM, source.maxZoom, opts.maxTiles ?? REACH_MAX_TILES);
  const load: TileLoader = opts.loadTile ?? ((z, x, y) => loadDemTile(z, x, y, source.template));
  const tiles = new Map<string, DemTile>();
  const queue = [...plan.tiles];
  let done = 0;
  let failure: unknown = null;
  opts.onProgress?.(0, plan.tiles.length);
  const worker = async () => {
    while (queue.length > 0 && failure === null) {
      if (opts.signal?.aborted) return;
      const [x, y] = queue.shift()!;
      try {
        tiles.set(`${x}/${y}`, await load(plan.zoom, x, y));
      } catch (err) {
        failure ??= err;
        return;
      }
      done++;
      opts.onProgress?.(done, plan.tiles.length);
    }
  };
  const lanes = Math.max(1, Math.min(opts.concurrency ?? TILE_CONCURRENCY, plan.tiles.length));
  await Promise.all(Array.from({ length: lanes }, worker));
  if (opts.signal?.aborted) throw abortError();
  if (failure !== null) throw new TerrainUnavailableError(failure);
  const grid = assembleGrid(plan, (x, y) => tiles.get(`${x}/${y}`) ?? null, source.encoding);
  if (!grid) throw new TerrainUnavailableError('tile missing');
  return grid;
}

/** The parts of a Worker the run uses (tests pass a fake). */
export interface WorkerLike {
  postMessage(msg: ReachWorkerRequest, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<ReachWorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

export function createReachWorker(): WorkerLike {
  return new Worker(new URL('./reach.worker.ts', import.meta.url), {
    type: 'module',
  }) as unknown as WorkerLike;
}

export function defaultWorkerCount(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(MAX_WORKERS, cores - 1));
}

export interface ReachPass {
  mode: SweepMode;
  layout: SweepLayout;
  /** Path loss in dB per grid cell (NaN: no value). */
  pathLoss: Float32Array;
  ms: number;
}

export interface ComputeOptions {
  signal?: AbortSignal;
  /** Fraction 0..1 of the current pass. */
  onProgress?: (mode: SweepMode, fraction: number) => void;
  onPass: (pass: ReachPass) => void;
  workerCount?: number;
  createWorker?: () => WorkerLike;
  modes?: SweepMode[];
}

/** Run the passes over a terrain grid. Resolves when the last pass is in. */
export async function computeReach(
  grid: TerrainGrid,
  params: SweepParams,
  opts: ComputeOptions
): Promise<void> {
  const layout = sweepLayout(grid, params);
  const count = Math.max(1, opts.workerCount ?? defaultWorkerCount());
  const make = opts.createWorker ?? createReachWorker;
  const workers: WorkerLike[] = [];
  const stop = () => workers.forEach((w) => w.terminate());
  if (opts.signal?.aborted) throw abortError();
  try {
    for (let i = 0; i < count; i++) {
      const w = make();
      // Each worker gets its own copy of the grid, moved rather than copied again.
      const elev = grid.elev.slice();
      const ground = grid.ground?.slice();
      w.postMessage(
        { type: 'grid', plan: grid.plan, elev, ground },
        ground ? [elev.buffer, ground.buffer] : [elev.buffer]
      );
      workers.push(w);
    }
    let nextId = 1;
    for (const mode of opts.modes ?? (['preview', 'full'] as SweepMode[])) {
      const started = performance.now();
      const chunks = await runPass(workers, params, layout, mode, () => nextId++, opts);
      const pathLoss = splatLosses(grid, params, layout, chunks);
      if (opts.signal?.aborted) throw abortError();
      opts.onPass({ mode, layout, pathLoss, ms: performance.now() - started });
    }
  } finally {
    stop();
  }
}

function runPass(
  workers: WorkerLike[],
  params: SweepParams,
  layout: SweepLayout,
  mode: SweepMode,
  newId: () => number,
  opts: ComputeOptions
): Promise<Array<{ r0: number; r1: number; loss: Float32Array }>> {
  return new Promise((resolve, reject) => {
    const n = layout.radialCount;
    // More chunks than workers, so a fast worker takes more of them.
    const chunkSize = Math.max(1, Math.ceil(n / (workers.length * 6)));
    const pending: Array<[number, number]> = [];
    for (let r = 0; r < n; r += chunkSize) pending.push([r, Math.min(n, r + chunkSize)]);
    const results: Array<{ r0: number; r1: number; loss: Float32Array }> = [];
    const inFlight = new Map<number, { r0: number; r1: number; done: number }>();
    let finished = 0;
    let settled = false;
    const report = () => {
      let done = finished;
      inFlight.forEach((c) => (done += c.done));
      opts.onProgress?.(mode, done / n);
    };
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      opts.signal?.removeEventListener('abort', onAbort);
      reject(err);
    };
    const onAbort = () => fail(abortError());
    opts.signal?.addEventListener('abort', onAbort);
    const feed = (w: WorkerLike) => {
      const next = pending.shift();
      if (!next) return;
      const id = newId();
      inFlight.set(id, { r0: next[0], r1: next[1], done: 0 });
      w.postMessage({ type: 'run', id, params, layout, mode, r0: next[0], r1: next[1] });
    };
    for (const w of workers) {
      w.onerror = (e) => fail(new Error(e.message || 'reach worker failed'));
      w.onmessage = (event) => {
        if (settled) return;
        const msg = event.data;
        const job = inFlight.get(msg.id);
        if (!job) return;
        if (msg.type === 'progress') {
          job.done = msg.done;
          report();
        } else if (msg.type === 'error') {
          fail(new Error(msg.message));
        } else {
          inFlight.delete(msg.id);
          finished += msg.r1 - msg.r0;
          results.push({ r0: msg.r0, r1: msg.r1, loss: msg.loss });
          report();
          if (pending.length > 0) feed(w);
          else if (inFlight.size === 0) {
            settled = true;
            opts.signal?.removeEventListener('abort', onAbort);
            resolve(results);
          }
        }
      };
      feed(w);
    }
  });
}
