// The safety pairs of themeSchema.json, for every built-in theme: alarms, errors,
// warnings, dialogs and messages have to stay readable. A made theme cannot do
// better than the built-in one under it, so a new or edited built-in theme fails
// here instead of carrying weak text into every theme made from it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { THEME_SCHEMA, type ThemeColors } from '../lib/themes/parseTheme';
import { pairContrast, SAFE_RATIO } from '../lib/themes/safeColors';
import { hslTripletToHex } from '../utils/cvd/colorMath';
import { FOLLOW_OS_THEME_ID, MCEU_FOLLOW_OS_THEME_ID, THEMES } from '../utils/theme';

/** Pairs that stay below the limit, each with the reason. */
const EXCEPTIONS: Record<string, string> = {
  // 2.4:1. The page is teal and the box a see-through tint of the error colour.
  // Only a red that is nearly black passes there, and errors would no longer look
  // red. Error text on the plain page, on cards and on menus does pass.
  'windows-95: destructive on destructive/15 background': 'see-through box on the teal page',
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
      if (ratio !== null && (ratio >= SAFE_RATIO || name in EXCEPTIONS)) return [];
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
});
