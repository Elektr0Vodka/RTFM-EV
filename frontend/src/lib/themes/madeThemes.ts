// The made themes this page knows, by the id a theme choice holds: `made:<id>`,
// next to the ids of the built-in themes. No React and no API client: the
// wardrive page and the chat popup load this too.

import type { MadeTheme } from './parseTheme';

export const MADE_THEME_PREFIX = 'made:';

const known = new Map<string, MadeTheme>();

export const isMadeThemeId = (themeId: string): boolean => themeId.startsWith(MADE_THEME_PREFIX);

export function getMadeTheme(themeId: string): MadeTheme | null {
  return known.get(themeId) ?? null;
}

/** Make a theme known (or forget it, with null). Painting is `applyTheme`. */
export function setMadeTheme(themeId: string, theme: MadeTheme | null): void {
  if (theme) known.set(themeId, theme);
  else known.delete(themeId);
}
