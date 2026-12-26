// Opening a theme file: it goes to the editor as a new theme that is not stored
// yet, so the user sees it, and what was left out of it, before keeping it.

import { parseTheme, THEME_SCHEMA, type ThemeErrorCode } from './parseTheme';
import { firstTone, type ThemeDraft } from './themeDraft';

export type OpenedThemeFile =
  { ok: true; draft: ThemeDraft } | { ok: false; code: ThemeErrorCode; path: string };

export async function openThemeFile(file: File): Promise<OpenedThemeFile> {
  // Before it is read: any file can be picked.
  if (file.size > THEME_SCHEMA.limits.bytes) return { ok: false, code: 'too-large', path: '' };
  const result = parseTheme(await file.text());
  if (!result.ok) return result;
  const { theme, ignored } = result;
  return {
    ok: true,
    draft: { theme, tone: firstTone(theme), ...(ignored.length > 0 && { leftOut: ignored }) },
  };
}
