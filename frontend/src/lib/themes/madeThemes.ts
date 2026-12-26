// The made themes this page knows, by the id a theme choice holds: `made:<id>`,
// next to the ids of the built-in themes. No React and no API client: the
// wardrive page and the chat popup load this too (madeThemeSync.ts talks to the
// server).
//
// At a page start, before any request, a theme comes from the page itself (the
// shared one, app/shared_look.py) or from the copy this browser kept of the one
// it painted last. All of them are checked again on the way in.

import { checkTheme, type MadeTheme } from './parseTheme';

export const MADE_THEME_PREFIX = 'made:';
/** Fired on `window` when the list of made themes changed. */
export const MADE_THEMES_CHANGE_EVENT = 'rtfm-made-themes-change';
/** Fired on `window` when a made theme changed on the server, or may have. */
export const MADE_THEMES_STALE_EVENT = 'rtfm-made-themes-stale';

/**
 * The made theme on this browser's screen: `{id, theme, base, background}`. The
 * last two are for the first paint, before the bundle is there (index.html).
 */
export const KEPT_THEME_KEY = 'rtfm-made-theme';
const PAGE_META = 'meta[name="rtfm-shared-settings"]';

export interface MadeThemeEntry {
  /** As a theme choice holds it: `made:<id>`. */
  id: string;
  theme: MadeTheme;
}

/** A theme in the list of the server. */
export interface ListedTheme extends MadeThemeEntry {
  /** Goes up with every save; a save names the one it changes. */
  revision: number;
}

export interface MadeThemeList {
  themes: readonly ListedTheme[];
  /** The ids of stored themes that this version of the app cannot read. */
  unreadable: readonly string[];
}

const known = new Map<string, MadeTheme>();
/** The ones the server has, in its order; null until it was asked. */
let listed: MadeThemeList | null = null;
let started = false;

export const isMadeThemeId = (themeId: string): boolean => themeId.startsWith(MADE_THEME_PREFIX);

/** A `{id, theme}` from outside, or null when it is not a usable one. */
export function readEntry(value: unknown): MadeThemeEntry | null {
  const { id, theme } = (value ?? {}) as { id?: unknown; theme?: unknown };
  if (typeof id !== 'string' || !isMadeThemeId(id)) return null;
  const result = checkTheme(theme);
  return result.ok ? { id, theme: result.theme } : null;
}

function parse(text: string | null | undefined): unknown {
  try {
    return JSON.parse(text || 'null');
  } catch {
    return null;
  }
}

function readKept(text: string | null): MadeThemeEntry | null {
  return readEntry(parse(text));
}

/** What this browser has before anybody asks the server. */
function start(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  let kept: string | null = null;
  try {
    kept = localStorage.getItem(KEPT_THEME_KEY);
  } catch {
    // localStorage may be unavailable
  }
  const page = parse(document.querySelector(PAGE_META)?.getAttribute('content'));
  // The page is the newer one of the two.
  for (const entry of [readKept(kept), readEntry((page as Record<string, unknown>)?.made_theme)]) {
    if (entry) known.set(entry.id, entry.theme);
  }
}

export function getMadeTheme(themeId: string): MadeTheme | null {
  start();
  return known.get(themeId) ?? null;
}

/** Make a theme known (or forget it, with null). Painting is `applyTheme`. */
export function setMadeTheme(themeId: string, theme: MadeTheme | null): void {
  start();
  if (theme) known.set(themeId, theme);
  else known.delete(themeId);
}

const NONE: MadeThemeList = { themes: [], unreadable: [] };

/** The made themes the server has; empty until it was asked. */
export function listMadeThemes(): MadeThemeList {
  return listed ?? NONE;
}

/**
 * The list from the server. A theme that is not on it stays known until the page
 * is loaded again: this browser may be showing it (deleted elsewhere, or made on
 * another radio of a multi-radio install).
 */
export function receiveMadeThemes(list: MadeThemeList): void {
  listed = list;
  for (const { id, theme } of list.themes) setMadeTheme(id, theme);
  window.dispatchEvent(new Event(MADE_THEMES_CHANGE_EVENT));
}

/** Keep what is on the screen for the next page start and for the other tabs. */
export function keepPainted(entry: MadeThemeEntry, base: string, background?: string): void {
  try {
    const text = JSON.stringify({ ...entry, base, background });
    if (localStorage.getItem(KEPT_THEME_KEY) !== text) localStorage.setItem(KEPT_THEME_KEY, text);
  } catch {
    // localStorage may be unavailable
  }
}

/** Another tab kept a theme: make it known here. Returns its id. */
export function receiveKept(event: StorageEvent): string | null {
  const entry = event.key === KEPT_THEME_KEY ? readKept(event.newValue) : null;
  if (entry) setMadeTheme(entry.id, entry.theme);
  return entry?.id ?? null;
}

/** For tests: forget everything outside localStorage, as on a fresh page load. */
export function resetMadeThemesForTests(): void {
  known.clear();
  listed = null;
  started = false;
}
