// Trying an imported theme: it is on this page for 15 seconds, unless the user keeps
// it. Until then it is stored nowhere, not in this browser either, so a reload, a
// crash or `?theme=reset` ends in the theme that was chosen before.

import { useSyncExternalStore } from 'react';

import { applyTheme, isTryingTheme, THEME_CHANGE_EVENT, tryTheme } from '../../utils/theme';
import type { ListedTheme } from './madeThemes';
import { saveMadeTheme } from './madeThemeSync';
import type { MadeTheme } from './parseTheme';
import { closeThemeEditor, getThemeDraft } from './themeDraft';

export const TRIAL_MS = 15_000;

export interface ThemeTrial {
  theme: MadeTheme;
  /** When it goes back by itself; null once the user keeps it and it is being stored. */
  endsAt: number | null;
}

let trial: ThemeTrial | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: ThemeTrial | null): void {
  trial = next;
  listeners.forEach((listener) => listener());
}

/** Another theme was chosen, or opened in the editor: that one is on the page now. */
function onThemeChange(): void {
  if (!isTryingTheme()) endThemeTrial();
}

/** Show `theme` on this page; `onMissed` is called when nobody kept it in time. */
export function startThemeTrial(theme: MadeTheme, onMissed?: () => void): void {
  // What was changed there waits in the list.
  if (getThemeDraft().open) closeThemeEditor();
  endThemeTrial();
  tryTheme(theme);
  window.addEventListener(THEME_CHANGE_EVENT, onThemeChange);
  timer = setTimeout(() => {
    endThemeTrial();
    onMissed?.();
  }, TRIAL_MS);
  set({ theme, endsAt: Date.now() + TRIAL_MS });
}

/** Go back to the chosen theme. */
export function endThemeTrial(): void {
  clearTimeout(timer);
  window.removeEventListener(THEME_CHANGE_EVENT, onThemeChange);
  if (isTryingTheme()) tryTheme(null);
  if (trial) set(null);
}

/**
 * Store the theme that is being tried, and choose it unless the user went back
 * meanwhile. When it cannot be stored the page goes back too.
 */
export async function keepThemeTrial(): Promise<{ saved: ListedTheme; chosen: boolean } | null> {
  if (!trial || trial.endsAt === null) return null;
  clearTimeout(timer);
  const kept: ThemeTrial = { theme: trial.theme, endsAt: null };
  set(kept);
  try {
    const saved = await saveMadeTheme(kept.theme);
    const chosen = trial === kept;
    if (chosen) applyTheme(saved.id);
    return { saved, chosen };
  } catch (error) {
    if (trial === kept) endThemeTrial();
    throw error;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useThemeTrial = (): ThemeTrial | null => useSyncExternalStore(subscribe, () => trial);
