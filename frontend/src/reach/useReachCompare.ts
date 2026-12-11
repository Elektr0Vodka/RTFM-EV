// Reach forecast: the studies kept for comparison and what the map shows.
// "Current" is the forecast being edited (painted by the panel as before);
// the other views come from here as a category grid, which the map paints
// and the GeoJSON / KML export traces.

import { useCallback, useMemo, useState } from 'react';
import {
  bandCategories,
  bandCategoriesFromLoss,
  bestOf,
  CAT_BOTH,
  CAT_FAIR,
  CAT_GOOD,
  CAT_ONLY_FIRST,
  CAT_ONLY_SECOND,
  CAT_WEAK,
  categoryAreasKm2,
  comparePlan,
  differenceCategories,
  marginOn,
  MAX_COMPARE,
  paintCategories,
  type CompareEntry,
} from './compare';
import type { TFn } from '../i18n';
import type { ExportLayer } from './exportBands';
import { BAND_ALPHA, type BandColors } from './paint';
import type { GridPlan } from './terrainGrid';

/** 'current', 'best', 'difference', or the id of one kept study. */
export type CompareView = string;

export interface ShownView {
  plan: GridPlan;
  cats: Uint8Array;
  rgba: Uint8ClampedArray;
  layers: ExportLayer[];
  /** km² per category. */
  areas: Map<number, number>;
}

export const COMPARE_LETTERS = ['A', 'B', 'C'];
/** "Both reach" stays faint so the gained and lost parts stand out. */
export const BOTH_ALPHA = 0.2;

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x808080;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The three bands as export / paint layers, named "Good (10 dB and up)" and so on. */
export function bandLayers(colors: BandColors, t: TFn): ExportLayer[] {
  const name = (band: string, range: string) => `${band} (${range})`;
  return [
    {
      cat: CAT_GOOD,
      name: name(t('reach_band_good'), t('reach_range_from', { db: 10 })),
      color: colors.good,
      alpha: BAND_ALPHA.good,
    },
    {
      cat: CAT_FAIR,
      name: name(t('reach_band_fair'), t('reach_range_between', { from: 5, to: 10 })),
      color: colors.fair,
      alpha: BAND_ALPHA.fair,
    },
    {
      cat: CAT_WEAK,
      name: name(t('reach_band_weak'), t('reach_range_between', { from: 0, to: 5 })),
      color: colors.weak,
      alpha: BAND_ALPHA.weak,
    },
  ];
}

export function paintLayers(cats: Uint8Array, layers: ExportLayer[]): Uint8ClampedArray {
  const colors: Record<number, [number, number, number, number]> = {};
  for (const l of layers) colors[l.cat] = [...rgb(l.color), Math.round(l.alpha * 255)];
  return paintCategories(cats, colors);
}

export function useReachCompare(colors: BandColors, t: TFn) {
  const [entries, setEntries] = useState<CompareEntry[]>([]);
  const [view, setView] = useState<CompareView>('current');
  const [pair, setPair] = useState<[number, number]>([0, 1]);

  const add = useCallback((entry: CompareEntry) => {
    setEntries((cur) => (cur.length >= MAX_COMPARE ? cur : [...cur, entry]));
  }, []);
  const remove = useCallback((id: string) => {
    setEntries((cur) => cur.filter((e) => e.id !== id));
    setView((v) => (v === id ? 'current' : v));
    setPair([0, 1]);
  }, []);

  // A view that no longer has what it needs falls back to the current forecast.
  const effectiveView =
    (view === 'difference' && entries.length < 2) ||
    (view === 'best' && entries.length < 2) ||
    (view !== 'current' &&
      view !== 'best' &&
      view !== 'difference' &&
      !entries.some((e) => e.id === view))
      ? 'current'
      : view;
  const [first, second] =
    pair[0] < entries.length && pair[1] < entries.length && pair[0] !== pair[1] ? pair : [0, 1];

  const shown: ShownView | null = useMemo(() => {
    if (effectiveView === 'current') return null;
    const bands = bandLayers(colors, t);
    if (effectiveView === 'best') {
      const plan = comparePlan(entries);
      const cats = bandCategories(bestOf(entries.map((e) => marginOn(plan, e))));
      return {
        plan,
        cats,
        rgba: paintLayers(cats, bands),
        layers: bands,
        areas: categoryAreasKm2(plan, cats),
      };
    }
    if (effectiveView === 'difference') {
      const a = entries[first];
      const b = entries[second];
      const plan = comparePlan([a, b]);
      const cats = differenceCategories(marginOn(plan, a), marginOn(plan, b));
      const la = COMPARE_LETTERS[first];
      const lb = COMPARE_LETTERS[second];
      const layers: ExportLayer[] = [
        {
          cat: CAT_ONLY_SECOND,
          name: t('reach_diff_only', { letter: lb }),
          color: colors.good,
          alpha: 0.55,
        },
        {
          cat: CAT_ONLY_FIRST,
          name: t('reach_diff_only', { letter: la }),
          color: colors.weak,
          alpha: 0.55,
        },
        { cat: CAT_BOTH, name: t('reach_diff_both'), color: colors.fair, alpha: BOTH_ALPHA },
      ];
      return {
        plan,
        cats,
        rgba: paintLayers(cats, layers),
        layers,
        areas: categoryAreasKm2(plan, cats),
      };
    }
    const e = entries.find((x) => x.id === effectiveView)!;
    const cats = bandCategoriesFromLoss(e.pathLoss, e.budgetDb);
    return {
      plan: e.plan,
      cats,
      rgba: paintLayers(cats, bands),
      layers: bands,
      areas: categoryAreasKm2(e.plan, cats),
    };
  }, [effectiveView, entries, first, second, colors, t]);

  return {
    entries,
    view: effectiveView,
    setView,
    pair: [first, second] as [number, number],
    setPair,
    add,
    remove,
    shown,
    full: entries.length >= MAX_COMPARE,
  };
}
