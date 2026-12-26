// The safety pairs of themeSchema.json, for every built-in theme: alarms, errors,
// warnings, dialogs and messages have to stay readable. A made theme cannot do
// better than the built-in one under it, so a new or edited built-in theme fails
// here instead of carrying weak text into every theme made from it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { THEME_SCHEMA, type ThemeColors } from '../lib/themes/parseTheme';
import { pairContrast, SAFE_RATIO } from '../lib/themes/safeColors';
import { contrastRatio, hslTripletToHex } from '../utils/cvd/colorMath';
import { FOLLOW_OS_THEME_ID, MCEU_FOLLOW_OS_THEME_ID, THEMES } from '../utils/theme';

/**
 * Pairs that stay below the limit, each with the ratio it may not drop under.
 *
 * All are on the teal page of Windows 95. No warning or error colour with a hue
 * can be read there, so themes.css gives such text a grey window surface (tested
 * below); the pairs still compare with the page itself.
 */
const EXCEPTIONS: Record<string, number> = {
  'windows-95: warning on background': 1.23,
  'windows-95: destructive on background': 1.86,
  'windows-95: destructive on destructive/15 background': 1.46,
  'windows-95: muted-foreground on destructive/15 background': 2.38,
};

// Vitest serves CSS imports empty, so the built-in colours are read from the files.
const css = ['index', 'themes', 'themes-mceu']
  .map((file) => readFileSync(`src/${file}.css`, 'utf-8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const RULES = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head, body]) => ({
  selectors: head.split(',').map((part) => part.trim()),
  body,
}));

/** Whether a rule of the stylesheets sets the tokens of `theme` on <html>. */
function appliesTo(selector: string, theme: string): boolean {
  if (selector === ':root') return true;
  const match = /^:root\[data-theme(\^?)='([\w-]+)'\]$/.exec(selector);
  if (!match) return false;
  return match[1] ? theme.startsWith(match[2]) : theme === match[2];
}

function colorsOf(theme: string): ThemeColors {
  const out: ThemeColors = {};
  for (const { selectors, body } of RULES) {
    if (!selectors.some((selector) => appliesTo(selector, theme))) continue;
    for (const [, token, value] of body.matchAll(/--([\w-]+):\s*([\d.]+ [\d.]+% [\d.]+%)\s*;/g)) {
      out[token] = hslTripletToHex(value);
    }
  }
  return out;
}

const PAIRS = [THEME_SCHEMA.safety.text, THEME_SCHEMA.safety.tinted].flatMap((group) =>
  Object.entries(group as Record<string, string[]>).flatMap(([text, grounds]) =>
    grounds.map((ground) => [text, ground] as const)
  )
);

const BUILT_IN = THEMES.map((theme) => theme.id).filter(
  (id) => id !== FOLLOW_OS_THEME_ID && id !== MCEU_FOLLOW_OS_THEME_ID
);

describe('safety text of the built-in themes', () => {
  it.each(BUILT_IN)('%s', (theme) => {
    const colors = colorsOf(theme);
    const weak = PAIRS.flatMap(([text, ground]) => {
      const name = `${theme}: ${text} on ${ground}`;
      const ratio = pairContrast(text, ground, colors);
      // null: a token that was not found, which must not pass as readable.
      if (ratio !== null && ratio >= (EXCEPTIONS[name] ?? SAFE_RATIO)) return [];
      return [`${name} ${ratio?.toFixed(2) ?? 'not found'}`];
    });
    expect(weak).toEqual([]);
  });

  it('lists no exception that is no longer needed', () => {
    for (const name of Object.keys(EXCEPTIONS)) {
      const [theme, pair] = name.split(': ');
      const [text, ground] = pair.split(' on ');
      expect(pairContrast(text, ground, colorsOf(theme)), name).toBeLessThan(SAFE_RATIO);
    }
  });

  it('gives warning and error text a grey surface on the Windows 95 page', () => {
    const found = RULES.map(({ selectors, body }) => ({
      head: selectors.join(', ').replace(/\s+/g, ' '),
      body,
    })).find(({ head }) => head.startsWith(":root[data-theme='windows-95'] :is("));
    expect(found?.head).toContain('.text-warning,');
    expect(found?.head).toContain('.text-destructive,');
    expect(found?.body).toContain('background-color: hsl(var(--card))');
  });

  it('keeps warning and error apart in Windows 95', () => {
    const colors = colorsOf('windows-95');
    const apart = (a: string, b: string) => contrastRatio(colors[a], colors[b]);
    expect(apart('warning', 'destructive')).toBeGreaterThanOrEqual(1.4);
    expect(apart('warning', 'foreground')).toBeGreaterThanOrEqual(3);
    expect(apart('destructive', 'foreground')).toBeGreaterThanOrEqual(2);
  });
});
