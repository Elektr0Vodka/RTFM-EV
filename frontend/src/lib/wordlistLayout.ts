// Channel Finder list order and the on/off switches for the two cached sources
// (remote sync URLs and "Sync from channels"). The finder's dictionary pass
// tries words in list order and stops at the first match, so the order decides
// which lists are tried first. A browser preference beside lib/wordlistSelection.ts.

import type { WordlistSelection } from './wordlistSelection';

export type BaseSourceKey = 'english' | 'dutch' | 'known' | 'mentioned' | 'synced' | 'registry';
/** A base source, or ``custom:<id>`` for an uploaded or learned list. */
export type SourceKey = BaseSourceKey | `custom:${number}`;

export interface WordlistLayout {
  /** Source keys in the order they are tried; sources missing here follow in the default order. */
  order: SourceKey[];
  synced: boolean;
  registry: boolean;
}

const STORAGE_KEY = 'meshcore-wordlist-layout';

/** The order before lists could be reordered; ``custom`` stands for every custom list. */
const DEFAULT_ORDER: (BaseSourceKey | 'custom')[] = [
  'english',
  'dutch',
  'known',
  'custom',
  'mentioned',
  'synced',
  'registry',
];

export const DEFAULT_LAYOUT: WordlistLayout = { order: [], synced: true, registry: true };

export function customKey(id: number): SourceKey {
  return `custom:${id}`;
}

export function customIdOf(key: SourceKey): number | null {
  return key.startsWith('custom:') ? Number(key.slice('custom:'.length)) : null;
}

function isSourceKey(value: unknown): value is SourceKey {
  if (typeof value !== 'string') return false;
  if (/^custom:\d+$/.test(value)) return true;
  return ['english', 'dutch', 'known', 'mentioned', 'synced', 'registry'].includes(value);
}

/**
 * Every available source in try order: the saved order first (keys that no
 * longer exist dropped), then the rest in the default order.
 */
export function orderSources(order: SourceKey[], customIds: number[]): SourceKey[] {
  const available: SourceKey[] = [];
  for (const key of DEFAULT_ORDER) {
    if (key === 'custom') available.push(...customIds.map(customKey));
    else available.push(key);
  }
  const availableSet = new Set(available);
  const out: SourceKey[] = [];
  const seen = new Set<SourceKey>();
  for (const key of order) {
    if (availableSet.has(key) && !seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  for (const key of available) {
    if (!seen.has(key)) {
      seen.add(key);
      out.push(key);
    }
  }
  return out;
}

/** Move a source one place up (-1) or down (+1) in the full order. */
export function moveSource(
  order: SourceKey[],
  customIds: number[],
  key: SourceKey,
  direction: -1 | 1
): SourceKey[] {
  const full = orderSources(order, customIds);
  const index = full.indexOf(key);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= full.length) return full;
  const next = [...full];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function isSourceOn(
  key: SourceKey,
  selection: WordlistSelection,
  layout: WordlistLayout
): boolean {
  switch (key) {
    case 'english':
      return selection.english;
    case 'dutch':
      return selection.dutch;
    case 'known':
      return selection.knownChannels;
    case 'mentioned':
      return selection.mentionedChannels;
    case 'synced':
      return layout.synced;
    case 'registry':
      return layout.registry;
    default: {
      const id = customIdOf(key);
      return id !== null && selection.customIds.includes(id);
    }
  }
}

export function loadLayout(): WordlistLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LAYOUT, order: [] };
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_LAYOUT, order: [] };
    return {
      order: Array.isArray(parsed.order) ? parsed.order.filter(isSourceKey) : [],
      synced: typeof parsed.synced === 'boolean' ? parsed.synced : DEFAULT_LAYOUT.synced,
      registry: typeof parsed.registry === 'boolean' ? parsed.registry : DEFAULT_LAYOUT.registry,
    };
  } catch {
    return { ...DEFAULT_LAYOUT, order: [] };
  }
}

export function saveLayout(layout: WordlistLayout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage unavailable: the order just does not persist.
  }
}

/** Save words as a .txt file, one per line. */
export function downloadWordlist(fileName: string, words: string[]): void {
  const blob = new Blob([words.join('\n') + (words.length ? '\n' : '')], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
