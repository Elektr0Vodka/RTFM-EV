// The theme in the editor. One per window, outside React: the list that opens it
// (Settings, the theme dialog) and the panel that edits it are different parts of
// the page, and it stays open while the user walks through the app.
//
// The draft is painted over the chosen theme on this page only (`previewTheme`).
// It is kept in this browser until it is saved or thrown away.

import { useSyncExternalStore } from 'react';

import { previewTheme } from '../../utils/theme';
import { isMadeThemeId } from './madeThemes';
import { checkTheme, THEME_SCHEMA, type MadeTheme, type ThemeTone } from './parseTheme';

export const DRAFT_KEY = 'rtfm-theme-draft';
const STEPS_MAX = 200;
/** Changes of one value within this time are one step back (dragging a colour). */
const ONE_STEP_MS = 1000;

export interface ThemeDraft {
  /** `made:<id>` of the theme it changes; none for a new one. */
  id?: string;
  theme: MadeTheme;
  /** The version being edited, which is the one on the page. */
  tone: ThemeTone;
  /** Which save of it this is; the server refuses to go over a newer one. */
  revision?: number;
  /** The theme as it was stored; none for a new one. */
  saved?: MadeTheme;
  /** From a file: what this version of the app does not know and left out. */
  leftOut?: string[];
}

interface State {
  open: boolean;
  draft: ThemeDraft | null;
  past: MadeTheme[];
  future: MadeTheme[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function readKept(): ThemeDraft | null {
  try {
    const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') as ThemeDraft | null;
    const theme = checkTheme(kept?.theme);
    if (!kept || !theme.ok) return null;
    const saved = checkTheme(kept.saved);
    const tone = theme.theme.variants[kept.tone] ? kept.tone : firstTone(theme.theme);
    return {
      id: typeof kept.id === 'string' && isMadeThemeId(kept.id) ? kept.id : undefined,
      revision: Number.isSafeInteger(kept.revision) ? kept.revision : undefined,
      theme: theme.theme,
      tone,
      saved: saved.ok ? saved.theme : undefined,
      leftOut: Array.isArray(kept.leftOut)
        ? kept.leftOut.filter((name) => typeof name === 'string')
        : undefined,
    };
  } catch {
    return null;
  }
}

function keep(draft: ThemeDraft | null): void {
  try {
    if (draft && isChanged(draft)) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // localStorage may be unavailable: the draft lives as long as this page
  }
}

let state: State | null = null;
const listeners = new Set<() => void>();
let frame = 0;
let lastStep = { key: '', at: 0 };

const current = (): State => (state ??= { open: false, draft: readKept(), past: [], future: [] });

/** Paint and keep the draft: once per frame, however fast a colour is dragged. */
function show(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    paintThemeDraft();
  });
}

export function paintThemeDraft(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  const { open, draft } = current();
  const version = open && draft?.theme.variants[draft.tone];
  previewTheme(version ? { theme: draft.theme, version } : null);
  keep(draft);
}

function set(next: Partial<State>): void {
  state = { ...current(), ...next };
  listeners.forEach((listener) => listener());
}

export const firstTone = (theme: MadeTheme): ThemeTone => (theme.variants.dark ? 'dark' : 'light');

/** `name` cut off where a theme name has to end. */
export const shortName = (name: string): string =>
  [...name].slice(0, THEME_SCHEMA.limits.name).join('').trim();

/** Whether the draft holds something that is not stored. */
export const isChanged = (draft: ThemeDraft): boolean => !same(draft.theme, draft.saved);

/** Open the editor on a theme, or on the kept draft without an argument. */
export function openThemeEditor(draft?: ThemeDraft): void {
  if (draft) set({ draft, past: [], future: [] });
  if (!current().draft) return;
  lastStep = { key: '', at: 0 };
  set({ open: true });
  paintThemeDraft();
}

/** Close the panel and show the chosen theme again. Changes stay in the draft. */
export function closeThemeEditor(): void {
  const { draft } = current();
  set({ open: false, draft: draft && isChanged(draft) ? draft : null });
  paintThemeDraft();
}

/** Forget the draft: thrown away, or stored. */
export function dropThemeDraft(): void {
  set({ open: false, draft: null, past: [], future: [] });
  paintThemeDraft();
}

/** Change the draft. `key` names the value, so that dragging it is one step back. */
export function changeTheme(change: (theme: MadeTheme) => MadeTheme, key: string): void {
  const { draft, past } = current();
  if (!draft) return;
  // The copy drops what a change set to undefined.
  const changed = JSON.parse(JSON.stringify(change(draft.theme))) as MadeTheme;
  // In the order of the format and without empty parts, so that a change taken
  // back is no change. The name as typed: a space at its end may get a word.
  const checked = checkTheme(changed);
  const theme = checked.ok ? { ...checked.theme, name: changed.name } : changed;
  if (same(theme, draft.theme)) return;
  const at = Date.now();
  const goesOn = key === lastStep.key && at - lastStep.at < ONE_STEP_MS;
  lastStep = { key, at };
  set({
    draft: { ...draft, theme, tone: theme.variants[draft.tone] ? draft.tone : firstTone(theme) },
    past: goesOn ? past : [...past, draft.theme].slice(-STEPS_MAX),
    future: [],
  });
  show();
}

function step(from: 'past' | 'future', to: 'past' | 'future'): void {
  const { draft, ...stacks } = current();
  const theme = stacks[from][stacks[from].length - 1];
  if (!draft || !theme) return;
  lastStep = { key: '', at: 0 };
  set({
    draft: { ...draft, theme, tone: theme.variants[draft.tone] ? draft.tone : firstTone(theme) },
    [from]: stacks[from].slice(0, -1),
    [to]: [...stacks[to], draft.theme],
  });
  show();
}

export const undoTheme = (): void => step('past', 'future');
export const redoTheme = (): void => step('future', 'past');

/** Edit (and look at) the light or the dark version. */
export function setDraftTone(tone: ThemeTone): void {
  const { draft } = current();
  if (!draft?.theme.variants[tone]) return;
  set({ draft: { ...draft, tone } });
  show();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getThemeDraft = (): State => current();
export const useThemeDraft = (): State => useSyncExternalStore(subscribe, current);

/** For tests: as on a fresh page load. */
export function resetThemeDraftForTests(): void {
  cancelAnimationFrame(frame);
  frame = 0;
  state = null;
  listeners.clear();
}
