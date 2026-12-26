import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { colorProperties } from '../lib/themes/paintTheme';
import { THEME_SCHEMA, type ThemeColors } from '../lib/themes/parseTheme';
import { safeColors, SAFE_TOKENS } from '../lib/themes/safeColors';
import { contrastRatio, hslTripletToHex } from '../utils/cvd/colorMath';

// Vitest serves CSS imports empty, so the built-in colours are read from the files.
const css = ['index', 'themes', 'themes-mceu']
  .map((file) => readFileSync(`src/${file}.css`, 'utf-8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const RULES = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, head, body]) => ({
  selectors: head.split(',').map((part) => part.trim()),
  body,
}));

/** The colours of a built-in theme, as in the stylesheets. */
function builtIn(base: string): ThemeColors {
  const wanted = [':root', `:root[data-theme='${base}']`];
  const out: ThemeColors = {};
  for (const { selectors, body } of RULES) {
    if (!selectors.some((selector) => wanted.includes(selector))) continue;
    for (const [, token, value] of body.matchAll(/--([\w-]+):\s*([\d.]+ [\d.]+% [\d.]+%)\s*;/g)) {
      out[token] = hslTripletToHex(value);
    }
  }
  return out;
}

const PAIRS = Object.entries(THEME_SCHEMA.safety.text).flatMap(([text, grounds]) =>
  grounds.map((ground) => [text, ground] as const)
);
/** What is less readable than it may be, over the built-in theme `base`. */
function unsafe(base: string, colors: ThemeColors): string[] {
  const usual = builtIn(base);
  const shown = { ...usual, ...safeColors(colors, usual) };
  return PAIRS.filter(([text, ground]) => {
    const min = Math.min(3, contrastRatio(usual[text], usual[ground]));
    return contrastRatio(shown[text], shown[ground]) < min;
  }).map((pair) => pair.join(' on '));
}
const all = (hex: string) => Object.fromEntries(SAFE_TOKENS.map((token) => [token, hex]));

describe.each(THEME_SCHEMA.bases)('text that has to stay readable, on %s', (base) => {
  const usual = builtIn(base);

  it('is known, and is left alone in a theme that says nothing about it', () => {
    expect(SAFE_TOKENS.filter((token) => !usual[token])).toEqual([]);
    expect(safeColors({}, usual)).toEqual({});
    expect(safeColors({ primary: '#101010' }, usual)).toEqual({ primary: '#101010' });
  });

  it.each(['#101010', '#ffffff', '#808080', '#ff0000'])('stays so with everything %s', (hex) => {
    expect(unsafe(base, all(hex))).toEqual([]);
    // The surfaces are the theme's: only text is changed.
    const colors = safeColors(all(hex), usual);
    expect([colors.background, colors.card, colors.popover]).toEqual([hex, hex, hex]);
  });

  it('stays so on surfaces of any colour, and in any mix', () => {
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let round = 0; round < 60; round++) {
      const colors: ThemeColors = {};
      for (const token of SAFE_TOKENS) {
        if (next() % 3) colors[token] = `#${(next() % 0x1000000).toString(16).padStart(6, '0')}`;
      }
      expect(unsafe(base, colors)).toEqual([]);
    }
  });
});

describe('what is shown instead', () => {
  const usual = builtIn('original');

  it('is the text of the built-in theme where that can be read', () => {
    expect(safeColors({ destructive: '#1a1a1a' }, usual).destructive).toBe(usual.destructive);
  });

  it('is that colour, lighter or darker, where it cannot: a light card on a dark theme', () => {
    const colors = safeColors(
      { background: '#ffffff', card: '#ffffff', popover: '#ffffff' },
      usual
    );
    expect(colors.card).toBe('#ffffff');
    expect(colors.warning).not.toBe(usual.warning);
    expect(contrastRatio(colors.warning, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(colors.foreground, '#ffffff')).toBeGreaterThanOrEqual(3);
  });

  it('is nothing for a readable theme, and for a weak pair the built-in theme has too', () => {
    const fine = { background: '#101820', card: '#182430', foreground: '#f0f4f8' };
    expect(safeColors(fine, usual)).toEqual(fine);
    // Warning text on Light is 2.6:1 of itself.
    expect(safeColors({ primary: '#004488' }, builtIn('light'))).toEqual({ primary: '#004488' });
  });

  it('are the built-in surfaces when no text can be read on all three', () => {
    const colors = { background: '#000000', card: '#767676', popover: '#ffffff', ring: '#123456' };
    const shown = safeColors(colors, usual);
    expect(shown).toEqual({ ring: '#123456' });
  });
});

describe('the lit tab of the MCEU themes', () => {
  const lit = (base: string, colors: ThemeColors) => {
    const usual = builtIn(base);
    const values = Object.fromEntries(colorProperties({ base, colors }, usual));
    const color = (name: string) => {
      const value = values[`--${name}`];
      return value ? hslTripletToHex(value) : usual[name];
    };
    // MCEU Dark names another property for the text; a made accent replaces it.
    return { ground: color('mceu-selected'), text: color('mceu-selected-foreground') };
  };

  it.each([
    ['mceu-light', { card: '#182430', foreground: '#f0f4f8', primary: '#20c060' }],
    ['mceu-light', { card: '#182430' }],
    ['mceu-light', { primary: '#ffee00' }],
    ['mceu-dark', { card: '#ffffff', foreground: '#101010' }],
    ['mceu-dark', { primary: '#101010' }],
    ['mceu-dark', { 'msg-outgoing': '#ffffff', primary: '#eeeeee' }],
  ] as [string, ThemeColors][])('can be read: %s with %o', (base, colors) => {
    const { ground, text } = lit(base, colors);
    expect(contrastRatio(text, ground)).toBeGreaterThanOrEqual(4.5);
  });
});
