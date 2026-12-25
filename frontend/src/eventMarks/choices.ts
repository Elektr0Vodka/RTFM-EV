import { useMemo, useSyncExternalStore } from 'react';

import type { EventCategory, GraphMarksChoice } from '../types';
import { onSharedChange, readSetting, writeSetting } from '../utils/sharedSettings';

// Which graphs draw event marks, and which categories. A shared interface
// setting (utils/sharedSettings): every browser follows it unless it keeps its
// own. Nothing is on until somebody switches it on.

export interface MarksSettings {
  /** The master switch. Off: no marks and no button on any graph. */
  enabled: boolean;
  /** On for every graph without a choice of its own. */
  allGraphs: boolean;
  graphs: Record<string, GraphMarksChoice>;
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const stop = onSharedChange(listener);
  return () => {
    listeners.delete(listener);
    stop();
  };
}

const read = (field: string) => readSetting('event_marks', field);

function parseGraphs(raw: string | null): Record<string, GraphMarksChoice> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, GraphMarksChoice>)
      : {};
  } catch {
    return {};
  }
}

function write(values: Record<string, string | null>): void {
  writeSetting('event_marks', values);
  for (const listener of [...listeners]) listener();
}

export function useMarksSettings(): MarksSettings {
  const enabled = useSyncExternalStore(subscribe, () => read('enabled'));
  const allGraphs = useSyncExternalStore(subscribe, () => read('all_graphs'));
  const graphs = useSyncExternalStore(subscribe, () => read('graphs'));
  return useMemo(
    () => ({
      enabled: enabled !== '0',
      allGraphs: allGraphs === '1',
      graphs: parseGraphs(graphs),
    }),
    [enabled, allGraphs, graphs]
  );
}

export function setMarksEnabled(on: boolean): void {
  write({ enabled: on ? '1' : '0' });
}

export function setMarksOnAllGraphs(on: boolean): void {
  write({ all_graphs: on ? '1' : '0' });
}

export function setGraphChoice(graph: string, patch: GraphMarksChoice): void {
  const graphs = parseGraphs(read('graphs'));
  graphs[graph] = { ...graphs[graph], ...patch };
  write({ graphs: JSON.stringify(graphs) });
}

/**
 * Draw a category on `graph` or not. Only a difference from the category's
 * default is kept, so the other categories and new ones follow theirs.
 */
export function setCategoryOnGraph(graph: string, category: EventCategory, drawn: boolean): void {
  const choice = parseGraphs(read('graphs'))[graph];
  const list = (ids: number[] | null | undefined, include: boolean) => {
    const rest = (ids ?? []).filter((id) => id !== category.id);
    if (include) rest.push(category.id);
    return rest.length > 0 ? rest : null;
  };
  setGraphChoice(graph, {
    show: list(choice?.show, drawn && !category.shown_by_default),
    hide: list(choice?.hide, !drawn && category.shown_by_default),
  });
}

/** Forget the choices of single graphs, so that all follow the general switch. */
export function clearGraphChoices(): void {
  write({ graphs: null });
}

export function marksOnGraph(settings: MarksSettings, graph: string): boolean {
  return settings.enabled && (settings.graphs[graph]?.on ?? settings.allGraphs);
}

/** Ids of the categories drawn on `graph`. A hidden category is drawn nowhere. */
export function categoriesOnGraph(
  settings: MarksSettings,
  graph: string,
  categories: readonly EventCategory[]
): Set<number> {
  const choice = settings.graphs[graph];
  const drawn = (c: EventCategory) =>
    c.shown_by_default ? !choice?.hide?.includes(c.id) : !!choice?.show?.includes(c.id);
  return new Set(categories.filter((c) => !c.hidden && drawn(c)).map((c) => c.id));
}
