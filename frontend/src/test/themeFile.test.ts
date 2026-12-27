import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';

import { packText } from '../lib/textCode';
import { COLOR_TOKENS, THEME_SCHEMA, type MadeTheme } from '../lib/themes/parseTheme';
import {
  readSharedTheme,
  readThemeFile,
  THEME_CODE_PREFIX,
  THEME_QR_MAX,
  themeCode,
} from '../lib/themes/themeFile';

interface Example {
  name: string;
  doc?: unknown;
  text?: string;
}
const examples = JSON.parse(readFileSync('../tests/fixtures/theme_documents.json', 'utf-8')) as {
  accepted: (Example & { theme: MadeTheme; ignored: string[] })[];
  refused: (Example & { code: string; path: string })[];
};
const textOf = ({ doc, text }: Example) => text ?? JSON.stringify(doc);
const pack = (text: string) => packText(THEME_CODE_PREFIX, text);

const theme: MadeTheme = {
  format: THEME_SCHEMA.format,
  version: 1,
  name: 'Night',
  variants: { dark: { base: 'original', colors: { background: '#101018' } } },
};

describe('a shared theme', () => {
  // The code is another way in, not another set of rules.
  it.each(examples.accepted)('reads from a code: $name', async (example) => {
    expect(await readSharedTheme(await pack(textOf(example)))).toEqual({
      ok: true,
      theme: example.theme,
      ignored: example.ignored,
    });
  });

  it.each(examples.refused)('is refused from a code: $name', async (example) => {
    expect(await readSharedTheme(await pack(textOf(example)))).toEqual({
      ok: false,
      code: example.code,
      path: example.path,
    });
  });

  it('is written as a code that reads the same', async () => {
    const code = await themeCode(theme);
    expect(code).toMatch(/^RTFMTHEME1:[A-Za-z0-9_-]+$/);
    expect(await readSharedTheme(`\n${code} `)).toEqual({ ok: true, theme, ignored: [] });
  });

  it('is refused when the code is cut short', async () => {
    const code = await themeCode(theme);
    const cut = { ok: false, code: 'bad-code', path: '' };
    expect(await readSharedTheme(code.slice(0, -5))).toEqual(cut);
    expect(await readSharedTheme(THEME_CODE_PREFIX)).toEqual(cut);
  });

  it('is refused when it is packed small and unpacks large', async () => {
    const huge = JSON.stringify({ ...theme, x: 'a'.repeat(8 * 1024 * 1024) });
    const code = await pack(huge);
    expect(code.length).toBeLessThan(12_000);
    expect(await readSharedTheme(code)).toEqual({ ok: false, code: 'too-large', path: '' });
  });

  it.each([
    ['a dashboard code', 'RTFMDASH1:abc'],
    ['an address', 'https://example.org/theme.json'],
    ['a style sheet', ':root{--background:red}'],
    ['nothing', '   '],
  ])('is not %s', async (_, text) => {
    expect(await readSharedTheme(text)).toEqual({ ok: false, code: 'not-json', path: '' });
  });

  it('comes from a file with the theme or with its code, and a large file is not read', async () => {
    const read = { ok: true, theme, ignored: [] };
    expect(await readThemeFile(new File([JSON.stringify(theme)], 'a.json'))).toEqual(read);
    expect(await readThemeFile(new File([await themeCode(theme)], 'a.txt'))).toEqual(read);
    const large = new File(['x'], 'a.json');
    Object.defineProperty(large, 'size', { value: 1024 ** 3 });
    large.text = () => Promise.reject(new Error('read'));
    expect(await readThemeFile(large)).toEqual({ ok: false, code: 'too-large', path: '' });
  });

  it('fits in a QR code of at most 121 modules when its code is short enough for one', async () => {
    const { data } = encode('a'.repeat(THEME_QR_MAX), { ecc: 'L' });
    expect(data.length).toBeLessThanOrEqual(121 + 2);
    const colors = Object.fromEntries(
      COLOR_TOKENS.slice(0, 42).map((token, i) => [
        token,
        `#${(i * 397_123 + 99).toString(16).padStart(6, '0').slice(-6)}`,
      ])
    );
    const code = await themeCode({ ...theme, variants: { dark: { base: 'original', colors } } });
    expect(code.length).toBeLessThan(THEME_QR_MAX);
  });
});
