import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_METHODS, crackOptionsFor } from '../lib/finderMethods';
import {
  DEFAULT_PERFORMANCE,
  MAX_WORKERS,
  STORAGE_KEY,
  clampWorkers,
  finderEngine,
  gpuDispatchMsFor,
  isDefaultPerformance,
  loadPerformance,
  maxWorkers,
  normalizePerformance,
  resolveWorkers,
  savePerformance,
} from '../lib/finderPerformance';

afterEach(() => localStorage.clear());

describe('finderPerformance defaults', () => {
  it('defaults to GPU auto, normal intensity and auto workers', () => {
    expect(DEFAULT_PERFORMANCE).toEqual({ gpu: 'auto', intensity: 'normal', workers: 'auto' });
    expect(loadPerformance()).toEqual(DEFAULT_PERFORMANCE);
    expect(isDefaultPerformance(loadPerformance())).toBe(true);
  });

  it('keeps the old code path: GPU when WebGPU is there, options unchanged', () => {
    expect(finderEngine(DEFAULT_PERFORMANCE, true, true)).toBe('gpu');
    const NOW = 1_000_000_000_000;
    const before = crackOptionsFor(DEFAULT_METHODS.live, NOW / 1000 - 60, 30, { nowMs: NOW });
    const now = crackOptionsFor(DEFAULT_METHODS.live, NOW / 1000 - 60, 30, {
      nowMs: NOW,
      gpuDispatchMs: gpuDispatchMsFor(DEFAULT_PERFORMANCE.intensity),
    });
    expect(now).toEqual(before);
    expect(now).not.toHaveProperty('gpuDispatchMs');
    expect(now).not.toHaveProperty('forceCpu');
  });

  it('maps intensities to the dispatch target; Turbo is the old Turbo mode', () => {
    expect(gpuDispatchMsFor('light')).toBe(250);
    expect(gpuDispatchMsFor('normal')).toBeUndefined();
    expect(gpuDispatchMsFor('turbo')).toBe(10000);
  });
});

describe('finderPerformance engine choice', () => {
  it('falls back to workers without WebGPU and when the GPU is off', () => {
    expect(finderEngine(DEFAULT_PERFORMANCE, false, true)).toBe('workers');
    expect(finderEngine({ ...DEFAULT_PERFORMANCE, gpu: 'off' }, true, true)).toBe('workers');
  });

  it('has nothing to run without WebGPU and without Web Workers', () => {
    expect(finderEngine(DEFAULT_PERFORMANCE, false, false)).toBeNull();
    expect(finderEngine(DEFAULT_PERFORMANCE, true, false)).toBe('gpu');
  });
});

describe('finderPerformance worker count', () => {
  it('clamps to 1 .. the logical cores, at most MAX_WORKERS', () => {
    expect(clampWorkers(0, 8)).toBe(1);
    expect(clampWorkers(-3, 8)).toBe(1);
    expect(clampWorkers(5.6, 8)).toBe(6);
    expect(clampWorkers(99, 8)).toBe(8);
    expect(clampWorkers(Number.NaN, 8)).toBe(1);
    expect(maxWorkers(128)).toBe(MAX_WORKERS);
    expect(maxWorkers(0)).toBe(1);
  });

  it('auto leaves one core for the page, but uses at least one worker', () => {
    expect(resolveWorkers('auto', 16)).toBe(15);
    expect(resolveWorkers('auto', 2)).toBe(1);
    expect(resolveWorkers('auto', 1)).toBe(1);
    expect(resolveWorkers('auto', 64)).toBe(MAX_WORKERS);
    expect(resolveWorkers(4, 2)).toBe(2);
  });
});

describe('finderPerformance storage', () => {
  it('saves and loads under its key', () => {
    savePerformance({ gpu: 'off', intensity: 'turbo', workers: 3 });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      gpu: 'off',
      intensity: 'turbo',
      workers: 3,
    });
    expect(loadPerformance()).toEqual({ gpu: 'off', intensity: 'turbo', workers: 3 });
  });

  it('repairs bad stored values', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(loadPerformance()).toEqual(DEFAULT_PERFORMANCE);
    expect(normalizePerformance({ gpu: 'maybe', intensity: 'max', workers: 'many' })).toEqual(
      DEFAULT_PERFORMANCE
    );
    expect(normalizePerformance({ workers: 0 }).workers).toBe(1);
    expect(normalizePerformance(null)).toEqual(DEFAULT_PERFORMANCE);
  });
});
