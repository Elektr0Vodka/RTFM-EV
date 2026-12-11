// Channel Finder performance settings: whether the GPU is used, how hard it is
// pushed, and how many CPU workers search when it is not. A browser preference,
// like the scan methods (lib/finderMethods.ts).
//
// The defaults reproduce the finder as it was before these settings existed:
// GPU when WebGPU is present, the library's own dispatch target (no
// `gpuDispatchMs` option), and no CPU workers. See finderPerformance.test.ts.

/** auto: the GPU when WebGPU is present, else CPU workers. off: always CPU workers. */
export type FinderGpuUse = 'auto' | 'off';

/** Target time per GPU dispatch: light = shorter, turbo = 10 s (the old Turbo mode). */
export type FinderIntensity = 'light' | 'normal' | 'turbo';

export interface FinderPerformance {
  gpu: FinderGpuUse;
  intensity: FinderIntensity;
  /** CPU workers for the worker path; 'auto' = one fewer than the logical cores. */
  workers: 'auto' | number;
}

export type FinderEngineKind = 'gpu' | 'workers';

export const DEFAULT_PERFORMANCE: FinderPerformance = {
  gpu: 'auto',
  intensity: 'normal',
  workers: 'auto',
};

/** Upper bound for the worker count, whatever the browser reports. */
export const MAX_WORKERS = 32;

/**
 * `gpuDispatchMs` per intensity. Normal is undefined: the option stays out of
 * the crack options and the library uses its own 1000 ms
 * (meshcore-hashtag-cracker dist/cracker.js:529).
 */
const DISPATCH_MS: Record<FinderIntensity, number | undefined> = {
  light: 250,
  normal: undefined,
  turbo: 10000,
};

export const STORAGE_KEY = 'meshcore-finder-performance';

export function gpuDispatchMsFor(intensity: FinderIntensity): number | undefined {
  return DISPATCH_MS[intensity];
}

/** Logical cores the browser reports, at least 1. */
export function logicalCores(): number {
  const n = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
  return typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

/** Highest worker count offered: the logical cores, at most MAX_WORKERS. */
export function maxWorkers(cores: number = logicalCores()): number {
  return Math.max(1, Math.min(MAX_WORKERS, Math.floor(cores)));
}

/** Clamp a worker count to 1..maxWorkers(cores). */
export function clampWorkers(value: number, cores: number = logicalCores()): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(maxWorkers(cores), Math.max(1, Math.round(value)));
}

/** Workers that will run: Auto leaves one core for the page. */
export function resolveWorkers(
  workers: FinderPerformance['workers'],
  cores: number = logicalCores()
): number {
  if (workers === 'auto') return clampWorkers(cores - 1, cores);
  return clampWorkers(workers, cores);
}

/**
 * Which engine searches: the library on the GPU (as before) or the CPU worker
 * pool. `workersSupported` false (no Web Workers) leaves only the GPU.
 */
export function finderEngine(
  settings: FinderPerformance,
  gpuAvailable: boolean,
  workersSupported: boolean = typeof Worker !== 'undefined'
): FinderEngineKind | null {
  if (settings.gpu === 'auto' && gpuAvailable) return 'gpu';
  return workersSupported ? 'workers' : null;
}

export function normalizePerformance(raw: unknown): FinderPerformance {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_PERFORMANCE };
  const r = raw as Record<string, unknown>;
  const gpu: FinderGpuUse = r.gpu === 'off' ? 'off' : 'auto';
  const intensity: FinderIntensity =
    r.intensity === 'light' || r.intensity === 'turbo' ? r.intensity : 'normal';
  const workers =
    typeof r.workers === 'number' && Number.isFinite(r.workers) ? clampWorkers(r.workers) : 'auto';
  return { gpu, intensity, workers };
}

export function loadPerformance(): FinderPerformance {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizePerformance(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_PERFORMANCE };
  }
}

export function savePerformance(settings: FinderPerformance): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the choice just does not persist.
  }
}

export function isDefaultPerformance(settings: FinderPerformance): boolean {
  return (
    settings.gpu === DEFAULT_PERFORMANCE.gpu &&
    settings.intensity === DEFAULT_PERFORMANCE.intensity &&
    settings.workers === DEFAULT_PERFORMANCE.workers
  );
}
