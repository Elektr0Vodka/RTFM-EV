// Reach forecast: run the sweep when the inputs that shape the path loss
// change (site, heights, frequency, radius), debounced, and keep the latest
// pass. Power, gains, losses, SF and bandwidth are not in the key: the panel
// repaints from the stored path loss (paint.ts).

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadElevationSourceConfig } from '../los/useElevationProfile';
import {
  computeReach,
  loadTerrain,
  terrainSourceFor,
  TerrainUnavailableError,
  type TerrainSource,
} from './runReach';
import {
  siteGroundM,
  siteCovered,
  type SweepLayout,
  type SweepMode,
  type SweepParams,
} from './sweep';
import { BAG3D_CREDIT } from './rooftop';
import { resolveSiteCover, type SiteCover } from './siteCover';
import type { GridPlan } from './terrainGrid';
import type { ReachInputs } from './studies';
import {
  AHN_MAX_RADIUS_KM,
  AHN_SOURCE_CREDIT,
  AhnUnavailableError,
  inNetherlandsBox,
  loadAhnGrid,
} from './ahnGrid';
import type { TerrainGrid } from './terrainGrid';

export const RECOMPUTE_DEBOUNCE_MS = 500;
/** Fewer tiles on a narrow screen (a phone): 25 km then reads z11. */
const PHONE_MAX_TILES = 49;

export interface ReachResult {
  key: string;
  params: SweepParams;
  plan: GridPlan;
  layout: SweepLayout;
  pathLoss: Float32Array;
  mode: SweepMode;
  siteGroundM: number;
  /** What covers the site antenna when it is below the surface at its pin (buildings source). */
  siteCover: SiteCover | null;
  source: TerrainSource;
}

export interface ReachTimings {
  /** Terrain tiles, or AHN requests for the buildings source. */
  tiles: number;
  zoom: number;
  /** The AHN source: share of the disc with AHN data, 0..1. */
  ahnCoverage?: number;
  terrainMs: number;
  previewMs?: number;
  fullMs?: number;
  totalMs?: number;
}

export type ReachRunState =
  | { phase: 'idle' }
  | { phase: 'terrain'; done: number; total: number }
  | { phase: 'preview' | 'full'; fraction: number }
  | { phase: 'done' }
  | { phase: 'canceled' }
  | { phase: 'error'; kind: 'terrain' | 'ahn_load' | 'ahn_coverage' | 'other'; message: string };

export function sweepKey(inputs: ReachInputs): string {
  const s = inputs.site;
  if (!s) return '';
  return [
    s.lat.toFixed(6),
    s.lon.toFixed(6),
    inputs.radiusKm,
    inputs.txHeightM,
    inputs.rxHeightM,
    inputs.freqMhz,
    inputs.terrain ?? 'tiles',
  ].join('|');
}

/** Inputs a sweep can run with (finite, in range). */
export function sweepInputsValid(inputs: ReachInputs): boolean {
  return (
    !!inputs.site &&
    Number.isFinite(inputs.site.lat) &&
    Math.abs(inputs.site.lat) <= 85 &&
    Number.isFinite(inputs.site.lon) &&
    Math.abs(inputs.site.lon) <= 180 &&
    inputs.radiusKm >= 1 &&
    inputs.radiusKm <= 50 &&
    inputs.txHeightM >= 0 &&
    inputs.txHeightM <= 1000 &&
    inputs.rxHeightM >= 0 &&
    inputs.rxHeightM <= 1000 &&
    inputs.freqMhz >= 100 &&
    inputs.freqMhz <= 6000 &&
    (inputs.terrain !== 'ahn' ||
      (inputs.radiusKm <= AHN_MAX_RADIUS_KM && inNetherlandsBox(inputs.site)))
  );
}

function maxTilesForScreen(): number | undefined {
  try {
    return window.matchMedia?.('(max-width: 640px)').matches ? PHONE_MAX_TILES : undefined;
  } catch {
    return undefined;
  }
}

export function useReachForecast(inputs: ReachInputs) {
  const [result, setResult] = useState<ReachResult | null>(null);
  const [run, setRun] = useState<ReachRunState>({ phase: 'idle' });
  const [timings, setTimings] = useState<ReachTimings | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ctrlRef = useRef<AbortController | null>(null);
  const key = sweepInputsValid(inputs) ? sweepKey(inputs) : '';
  const inputsRef = useRef(inputs);
  inputsRef.current = inputs;

  useEffect(() => {
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    if (!key) {
      setRun({ phase: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    const timer = setTimeout(async () => {
      const inp = inputsRef.current;
      const site = inp.site!;
      const params: SweepParams = {
        site: { lat: site.lat, lon: site.lon },
        radiusM: inp.radiusKm * 1000,
        txHeightM: inp.txHeightM,
        rxHeightM: inp.rxHeightM,
        freqMhz: inp.freqMhz,
      };
      const started = performance.now();
      try {
        const tileSource = terrainSourceFor(await loadElevationSourceConfig());
        if (ctrl.signal.aborted) return;
        setRun({ phase: 'terrain', done: 0, total: 0 });
        const onProgress = (done: number, total: number) => {
          if (!ctrl.signal.aborted) setRun({ phase: 'terrain', done, total });
        };
        let grid: TerrainGrid;
        let source: TerrainSource;
        let requests: number;
        let ahnCoverage: number | undefined;
        if (inp.terrain === 'ahn') {
          const ahn = await loadAhnGrid(site, params.radiusM, {
            signal: ctrl.signal,
            onProgress,
            // Water has no AHN data: the terrain tiles fill it.
            loadFallback: () =>
              loadTerrain(site, params.radiusM, tileSource, { signal: ctrl.signal, maxTiles: 16 }),
          });
          grid = ahn.grid;
          requests = ahn.requests;
          ahnCoverage = ahn.coverage;
          source = {
            ...tileSource,
            kind: 'ahn',
            credit: `${AHN_SOURCE_CREDIT} · ${tileSource.credit}`,
            ahnSkipped: false,
          };
        } else {
          grid = await loadTerrain(site, params.radiusM, tileSource, {
            signal: ctrl.signal,
            maxTiles: maxTilesForScreen(),
            onProgress,
          });
          requests = grid.plan.tiles.length;
          source = tileSource;
        }
        const terrainMs = performance.now() - started;
        const ground = siteGroundM(grid);
        const siteCover = siteCovered(grid, params.txHeightM)
          ? await resolveSiteCover(params.site, ground + params.txHeightM, grid.plan.metresPerPixel)
          : null;
        if (ctrl.signal.aborted) return;
        params.siteCover = siteCover === 'trees' ? 'trees' : 'building';
        // 3D BAG is CC BY: credit it where its answer shaped the forecast.
        if (siteCover === 'building' || siteCover === 'trees')
          source = { ...source, credit: `${source.credit} · ${BAG3D_CREDIT}` };
        const t: ReachTimings = { tiles: requests, zoom: grid.plan.zoom, terrainMs, ahnCoverage };
        setTimings(t);
        setRun({ phase: 'preview', fraction: 0 });
        await computeReach(grid, params, {
          signal: ctrl.signal,
          onProgress: (mode, fraction) => {
            if (!ctrl.signal.aborted) setRun({ phase: mode, fraction });
          },
          onPass: (pass) => {
            if (ctrl.signal.aborted) return;
            if (pass.mode === 'preview') {
              t.previewMs = pass.ms;
              setRun({ phase: 'full', fraction: 0 });
            } else {
              t.fullMs = pass.ms;
              t.totalMs = performance.now() - started;
            }
            setTimings({ ...t });
            setResult({
              key,
              params,
              plan: grid.plan,
              layout: pass.layout,
              pathLoss: pass.pathLoss,
              mode: pass.mode,
              siteGroundM: ground,
              siteCover,
              source,
            });
          },
        });
        if (!ctrl.signal.aborted) setRun({ phase: 'done' });
      } catch (err) {
        if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError'))
          return;
        console.warn('Reach forecast failed', err);
        setResult(null);
        setRun({
          phase: 'error',
          kind:
            err instanceof TerrainUnavailableError
              ? 'terrain'
              : err instanceof AhnUnavailableError
                ? (`ahn_${err.reason}` as const)
                : 'other',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }, RECOMPUTE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key, attempt]);

  const cancel = useCallback(() => {
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    setRun({ phase: 'canceled' });
  }, []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  // A result for other inputs is not shown (the site or heights moved).
  const current = result && result.key === key ? result : null;
  return { result: current, run, timings, cancel, retry };
}
