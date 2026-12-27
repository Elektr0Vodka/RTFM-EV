import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  checkTheme,
  COLOR_TOKENS,
  nameProblem,
  parseTheme,
  THEME_SCHEMA,
  writeTheme,
  type MadeTheme,
} from '../lib/themes/parseTheme';
import { DATA_TOKENS } from '../lib/themes/paintTheme';
import { CRT_EFFECTS } from '../utils/crt';
import { ROLE_TOKENS } from '../map/layers/nodeRoleColors';
import { CHART_SLOT_HUES, PACKET_TYPE_COLORS } from '../utils/dataPalette';
import { FOLLOW_OS_THEME_ID, MCEU_FOLLOW_OS_THEME_ID, THEMES } from '../utils/theme';

interface Example {
  name: string;
  doc?: unknown;
  text?: string;
}
const examples = JSON.parse(readFileSync('../tests/fixtures/theme_documents.json', 'utf-8')) as {
  accepted: (Example & { theme: MadeTheme; ignored: string[] })[];
  refused: (Example & { code: string; path: string })[];
};
const fileOf = ({ doc, text }: Example) => text ?? JSON.stringify(doc);

describe('reading a theme file', () => {
  it.each(examples.accepted)('takes: $name', (example) => {
    expect(parseTheme(fileOf(example))).toEqual({
      ok: true,
      theme: example.theme,
      ignored: example.ignored,
    });
  });

  it.each(examples.refused)('refuses: $name', (example) => {
    expect(parseTheme(fileOf(example))).toEqual({
      ok: false,
      code: example.code,
      path: example.path,
    });
  });

  it.each(examples.accepted)('writes a file that reads the same: $name', ({ theme }) => {
    expect(parseTheme(writeTheme(theme))).toEqual({ ok: true, theme, ignored: [] });
  });

  it('keeps a stored theme when a built-in theme gets its name later', () => {
    const theme = { ...(examples.accepted[0].doc as MadeTheme), name: 'Original' };
    expect(checkTheme(theme)).toMatchObject({ ok: true });
    expect(parseTheme(writeTheme(theme))).toMatchObject({ ok: false, code: 'reserved-name' });
    expect(nameProblem(' ori\u200bginal ')).toBe('reserved-name');
    expect(nameProblem('\u3164 ')).toBe('bad-value');
    expect(nameProblem('Original 2')).toBeNull();
  });

  it('writes the lowest version that covers what is in the theme', () => {
    const schema = THEME_SCHEMA as { version: number; newIn: Record<string, number> };
    const before = { version: schema.version, newIn: schema.newIn };
    schema.version = 3;
    schema.newIn = { 'shape.shadow': 2, 'colors.overlay': 3 };
    try {
      const doc = examples.accepted[0].doc as MadeTheme;
      const versionOf = (theme: MadeTheme) => {
        const result = checkTheme(theme);
        return result.ok && result.theme.version;
      };
      expect(versionOf(doc)).toBe(1);
      expect(versionOf({ ...doc, version: 3, shape: { shadow: 'none' } })).toBe(2);
      const colors = { overlay: '#000000' };
      expect(versionOf({ ...doc, variants: { light: { base: 'light', colors } } })).toBe(3);
    } finally {
      Object.assign(schema, before);
    }
  });

  it('refuses a large file before it is parsed', () => {
    const { bytes } = THEME_SCHEMA.limits;
    const pad = (n: number) => JSON.stringify({ format: THEME_SCHEMA.format, pad: 'x'.repeat(n) });
    expect(parseTheme(pad(bytes))).toEqual({ ok: false, code: 'too-large', path: '' });
    // Counted in bytes: these are two each.
    const wide = JSON.stringify({ pad: '\u00e9'.repeat(bytes / 2) });
    expect(wide.length).toBeLessThan(bytes);
    expect(parseTheme(wide)).toMatchObject({ code: 'too-large' });
    expect(parseTheme('['.repeat(bytes))).toMatchObject({ code: 'too-deep' });
  });

  it('lists at most twenty names it left out, each cut short', () => {
    const extra = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [`${i}${'x'.repeat(200)}`, 1])
    );
    const result = checkTheme({ ...(examples.accepted[0].doc as object), ...extra });
    expect(result.ok && result.ignored.length).toBe(20);
    expect(result.ok && Math.max(...result.ignored.map((s) => s.length))).toBe(60);
  });
});

describe('the theme schema', () => {
  // Vitest serves CSS imports empty, so read the file from disk.
  const css = readFileSync('src/index.css', 'utf-8');

  it('names tokens the app has, each once', () => {
    for (const token of COLOR_TOKENS) {
      const inCss = new RegExp(`^\\s*--${token}:`, 'm').test(css);
      // Those of charts, packets and nodes are only there while a made theme names them.
      expect([token, inCss]).toEqual([token, !DATA_TOKENS.has(token)]);
    }
    expect(new Set(COLOR_TOKENS).size).toBe(COLOR_TOKENS.length);
  });

  it('has a colour for every packet type and node role, and the series of a chart', () => {
    const { charts, packets, nodes } = THEME_SCHEMA.colors;
    expect(charts).toEqual(CHART_SLOT_HUES.map((_, i) => `chart-${i + 1}`));
    expect([...packets].sort()).toEqual(
      Object.keys(PACKET_TYPE_COLORS)
        .map((name) => `packet-${name}`)
        .sort()
    );
    expect([...nodes].sort()).toEqual(['node-self', ...Object.values(ROLE_TOKENS)].sort());
    // Whole colours: they stand alone in `var(--chart-1, ...)`.
    expect(THEME_SCHEMA.wholeColors).toEqual(expect.arrayContaining(THEME_SCHEMA.dataColors));
  });

  it('never offers what could hide or move something', () => {
    expect(COLOR_TOKENS.filter((token) => /^z-|opacity|display/.test(token))).toEqual([]);
  });

  it('can build on every built-in theme', () => {
    // The two that follow the system are choices between bases, not bases.
    const pairs = [FOLLOW_OS_THEME_ID, MCEU_FOLLOW_OS_THEME_ID];
    const builtIn = THEMES.map((theme) => theme.id).filter((id) => !pairs.includes(id));
    expect([...THEME_SCHEMA.bases].sort()).toEqual(builtIn.sort());
  });

  it('reserves the names of the built-in themes, and falls back to bases that exist', () => {
    expect(THEME_SCHEMA.reservedNames).toEqual(THEMES.map((theme) => theme.name));
    expect(THEME_SCHEMA.bases).toEqual(
      expect.arrayContaining(Object.values(THEME_SCHEMA.fallbackBases))
    );
  });

  it('knows the screen effects of the app', () => {
    expect(THEME_SCHEMA.effects).toEqual([...CRT_EFFECTS]);
  });

  it('checks contrast between tokens that exist, also for every safety pair', () => {
    const safety = Object.entries(THEME_SCHEMA.safety.text).flatMap(([text, grounds]) =>
      grounds
        // See-through grounds are the painter's own; `muted` is a ground, not a text.
        .filter((ground) => !/[ /]/.test(text + ground) && text !== 'muted')
        .map((ground) => `${text} ${ground}`)
    );
    const listed = THEME_SCHEMA.contrast.map(([text, ground]) => `${text} ${ground}`);
    expect(listed).toEqual(expect.arrayContaining(safety));
    expect(new Set(listed).size).toBe(listed.length);
    for (const [text, ground] of THEME_SCHEMA.contrast) {
      expect(COLOR_TOKENS).toContain(text);
      expect(COLOR_TOKENS).toContain(ground);
    }
  });
});
