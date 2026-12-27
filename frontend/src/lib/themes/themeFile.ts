// Sharing a theme: as a file, or as a text code that also fits in a QR code. What
// comes in goes through parseTheme, whichever way it came. Nothing here makes an
// address or sends anything.

import { downloadBlob, fileSlug } from '../../utils/download';
import { packText, TextCodeError, unpackText } from '../textCode';
import { parseTheme, THEME_SCHEMA, writeTheme } from './parseTheme';
import type { MadeTheme, ThemeErrorCode } from './parseTheme';

export const THEME_CODE_PREFIX = 'RTFMTHEME1:';
/** The longest code that a phone still reads as a QR code from a screen. */
export const THEME_QR_MAX = 1200;

export type SharedTheme =
  | { ok: true; theme: MadeTheme; ignored: string[] }
  | { ok: false; code: ThemeErrorCode | 'bad-code'; path: string };

const MAX_BYTES = THEME_SCHEMA.limits.bytes;

/** Read what somebody pasted, scanned or opened: a theme file or a text code. */
export async function readSharedTheme(text: string): Promise<SharedTheme> {
  if (!text.trimStart().startsWith(THEME_CODE_PREFIX)) return parseTheme(text);
  try {
    return parseTheme(await unpackText(THEME_CODE_PREFIX, text, MAX_BYTES));
  } catch (error) {
    const large = error instanceof TextCodeError && error.reason === 'too-large';
    return { ok: false, code: large ? 'too-large' : 'bad-code', path: '' };
  }
}

export async function readThemeFile(file: File): Promise<SharedTheme> {
  // Before it is read: any file can be picked. A code is longer than what it holds.
  if (file.size > MAX_BYTES * 2) return { ok: false, code: 'too-large', path: '' };
  return readSharedTheme(await file.text());
}

export const themeCode = (theme: MadeTheme): Promise<string> =>
  packText(THEME_CODE_PREFIX, JSON.stringify(theme));

/** The name of a file for this theme, without the extension. */
export const themeFileName = (theme: MadeTheme): string => `theme-${fileSlug(theme.name, 'made')}`;

export function saveThemeFile(theme: MadeTheme): void {
  const blob = new Blob([writeTheme(theme)], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, `${themeFileName(theme)}.json`);
}
