// The made themes and the server (`/api/themes/made`). Not for the wardrive page
// or the chat popup: they learn a theme from the page and from the other tabs.

import { useEffect, useState } from 'react';

import { api } from '../../api';
import { applyTheme, getSavedTheme, THEME_CHANGE_EVENT } from '../../utils/theme';
import {
  getMadeTheme,
  isMadeThemeId,
  listMadeThemes,
  MADE_THEME_PREFIX,
  MADE_THEMES_CHANGE_EVENT,
  MADE_THEMES_STALE_EVENT,
  readEntry,
  receiveMadeThemes,
  type MadeThemeEntry,
} from './madeThemes';
import type { MadeTheme } from './parseTheme';

const serverId = (themeId: string) => themeId.slice(MADE_THEME_PREFIX.length);
const same = (a: MadeTheme | null, b: MadeTheme | null) => JSON.stringify(a) === JSON.stringify(b);

let latest = 0;

/** Read the themes, and repaint when the one on the screen is another one now. */
export async function loadMadeThemes(): Promise<void> {
  const mine = ++latest;
  const rows = await api.listMadeThemes();
  // An older answer must not undo a newer one.
  if (mine !== latest) return;
  const before = getMadeTheme(getSavedTheme());
  receiveMadeThemes(
    rows.flatMap((row) => readEntry({ id: MADE_THEME_PREFIX + row.id, theme: row.theme }) ?? [])
  );
  const choice = getSavedTheme();
  if (isMadeThemeId(choice) && !same(before, getMadeTheme(choice))) applyTheme(choice);
}

/** Store a theme: a new one without `themeId`, else that one. Returns its id. */
export async function saveMadeTheme(theme: MadeTheme, themeId?: string): Promise<string> {
  const row = themeId
    ? await api.saveMadeTheme(serverId(themeId), theme)
    : await api.createMadeTheme(theme);
  await loadMadeThemes();
  return MADE_THEME_PREFIX + row.id;
}

export async function deleteMadeTheme(themeId: string): Promise<void> {
  await api.deleteMadeTheme(serverId(themeId));
  await loadMadeThemes();
}

/**
 * Keeps this window up to date: at the start, when the server says that a theme
 * changed, and when a theme was chosen elsewhere that this window has never seen.
 * Asks nothing while no made theme is in use. Returns a function that stops it.
 */
export function followMadeThemes(): () => void {
  // Offline: what this browser kept is still on the screen.
  const load = () => void loadMadeThemes().catch(() => {});
  const onTheme = () => {
    const choice = getSavedTheme();
    if (isMadeThemeId(choice) && !getMadeTheme(choice)) load();
  };
  if (isMadeThemeId(getSavedTheme())) load();
  window.addEventListener(MADE_THEMES_STALE_EVENT, load);
  window.addEventListener(THEME_CHANGE_EVENT, onTheme);
  return () => {
    window.removeEventListener(MADE_THEMES_STALE_EVENT, load);
    window.removeEventListener(THEME_CHANGE_EVENT, onTheme);
  };
}

/** The made themes of this install, kept up to date while mounted. */
export function useMadeThemes(): readonly MadeThemeEntry[] {
  const [themes, setThemes] = useState(listMadeThemes);
  useEffect(() => {
    const update = () => setThemes(listMadeThemes());
    window.addEventListener(MADE_THEMES_CHANGE_EVENT, update);
    // Offline or an older server: the built-in themes are still there to pick.
    loadMadeThemes().catch(() => {});
    return () => window.removeEventListener(MADE_THEMES_CHANGE_EVENT, update);
  }, []);
  return themes;
}
