// The theme in the editor. One per window, outside React: the list that opens it
// (Settings, the theme dialog) and the panel that edits it are different parts of
// the page, and it stays open while the user walks through the app.
//
// The draft is painted over the chosen theme on this page only (`previewTheme`).
// It is kept in this browser until it is saved or thrown away, for every tab its
// own; a new tab goes on with the last one.

import { useSyncExternalStore } from 'react';

import { previewTheme } from '../../utils/theme';
import { isMadeThemeId } from './madeThemes';
import { checkTheme, THEME_SCHEMA, type MadeTheme, type ThemeTone } from './parseTheme';

/** `[{tab, draft}]`, the last one first. */
export const DRAFT_KEY = 'rtfm-theme-draft';
/** In sessionStorage: which of them is of this tab, also after a reload. */
const TAB_KEY = 'rtfm-theme-draft-tab';
const DRAFTS_MAX = 5;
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
  /** A new theme as it was before the first change. */
  start?: MadeTheme;
  /** From a file: what this version of the app does not know and left out. */
  leftOut?: string[];
}

interface State {
  open: boolean;
  draft: ThemeDraft | null;
  past: MadeTheme[];
  future: MadeTheme[];
  /** Another number for every theme that is put in the editor. */
  session: number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const { limits } = THEME_SCHEMA;
/** At most `max` characters of a text; an emoji counts as one. */
const cut = (text: unknown, max: number): string =>
  typeof text === 'string' ? [...text].slice(0, max).join('') : '';

/**
 * The theme in the order of the format and without empty parts, so that a change
 * taken back is no change. The texts stay as typed: a name may be empty for a
 * while, and a space at the end may get a word. Null when it is not a theme.
 */
function tidy(value: unknown): MadeTheme | null {
  const { name, author, description, ...others } = (value ?? {}) as Partial<MadeTheme>;
  const checked = checkTheme({ ...others, name: 'x' });
  if (!checked.ok) return null;
  const { format, version, name: _name, ...parts } = checked.theme;
  return {
    format,
    version,
    name: cut(name, limits.name),
    ...(author && { author: cut(author, limits.author) }),
    ...(description && { description: cut(description, limits.description) }),
    ...parts,
  };
}

interface Kept {
  tab: string;
  draft: ThemeDraft;
}

function readKept(): Kept[] {
  try {
    const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) || '[]') as Kept[];
    return kept.filter((one) => typeof one?.tab === 'string' && one.draft);
  } catch {
    return [];
  }
}

let ownTab = '';
function thisTab(): string {
  if (ownTab) return ownTab;
  ownTab = Math.random().toString(36).slice(2);
  try {
    ownTab = sessionStorage.getItem(TAB_KEY) || ownTab;
    sessionStorage.setItem(TAB_KEY, ownTab);
  } catch {
    // sessionStorage may be unavailable: another tab after a reload, then
  }
  return ownTab;
}

/** The tab that the draft in here comes from, until this one keeps it itself. */
let takenFrom: string | null = null;

/** The kept draft of this tab, else the last one of any. */
function takeKept(): ThemeDraft | null {
  const kept = readKept();
  const own = kept.filter(({ tab }) => tab === thisTab());
  for (const { tab, draft } of [...own, ...kept]) {
    const theme = tidy(draft.theme);
    if (!theme) continue;
    takenFrom = tab;
    const { id, revision, leftOut } = draft;
    return {
      id: typeof id === 'string' && isMadeThemeId(id) ? id : undefined,
      revision: Number.isSafeInteger(revision) ? revision : undefined,
      theme,
      tone: theme.variants[draft.tone] ? draft.tone : firstTone(theme),
      saved: tidy(draft.saved) ?? undefined,
      start: tidy(draft.start) ?? undefined,
      leftOut: Array.isArray(leftOut)
        ? leftOut.filter((name) => typeof name === 'string')
        : undefined,
    };
  }
  return null;
}

function keep(draft: ThemeDraft | null): void {
  try {
    const tab = thisTab();
    const kept = readKept().filter((one) => one.tab !== tab && one.tab !== takenFrom);
    takenFrom = null;
    if (draft && isChanged(draft)) kept.unshift({ tab, draft });
    if (kept.length === 0) localStorage.removeItem(DRAFT_KEY);
    else localStorage.setItem(DRAFT_KEY, JSON.stringify(kept.slice(0, DRAFTS_MAX)));
  } catch {
    // localStorage may be unavailable: the draft lives as long as this page
  }
}

let state: State | null = null;
const listeners = new Set<() => void>();
let frame = 0;
let lastStep = { key: '', at: 0 };

const current = (): State =>
  (state ??= { open: false, draft: takeKept(), past: [], future: [], session: 0 });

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

/** The name of a copy: `named('Night')` is "Night (copy)". A long name gives way. */
export function copyName(name: string, named: (name: string) => string): string {
  const room = limits.name - [...named('')].length;
  return named(cut(name, room).trim());
}

/** Whether the draft holds work that is not stored; a new theme only has some once changed. */
export const isChanged = ({ theme, saved, start }: ThemeDraft): boolean =>
  !same(theme, saved ?? start);

/** Open the editor on a theme, or on the kept draft without an argument. */
export function openThemeEditor(draft?: ThemeDraft): void {
  if (draft) set({ draft, past: [], future: [], session: current().session + 1 });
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

/**
 * What was in the editor (`sent`, of that `session`) is stored. That closes the
 * editor, unless something was changed meanwhile: then it goes on from there.
 */
export function themeDraftStored(
  { theme: sent }: ThemeDraft,
  session: number,
  { id, revision, theme: saved }: { id: string; revision: number; theme: MadeTheme }
): void {
  const now = current();
  if (!now.draft || now.session !== session) return;
  if (same(now.draft.theme, sent)) {
    dropThemeDraft();
    return;
  }
  // Stored as a copy: it goes on under that name.
  const name = now.draft.theme.name === sent.name ? saved.name : now.draft.theme.name;
  const { tone, theme } = now.draft;
  set({ draft: { id, revision, saved, tone, theme: { ...theme, name } } });
  paintThemeDraft();
}

/** Change the draft. `key` names the value, so that dragging it is one step back. */
export function changeTheme(change: (theme: MadeTheme) => MadeTheme, key: string): void {
  const { draft, past } = current();
  if (!draft) return;
  // The copy drops what a change set to undefined.
  const changed = JSON.parse(JSON.stringify(change(draft.theme))) as MadeTheme;
  const theme = tidy(changed) ?? changed;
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
  ownTab = '';
  takenFrom = null;
  listeners.clear();
}
