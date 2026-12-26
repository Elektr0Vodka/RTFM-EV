import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { CATEGORY_COLORS, derivedTexts, mixed, toneOf } from '../lib/themes/derivedText';
import { colorProperties, type StatusColors } from '../lib/themes/paintTheme';
import { THEME_SCHEMA, type ThemeColors } from '../lib/themes/parseTheme';
import { groundColor, safeColors, SAFE_TOKENS } from '../lib/themes/safeColors';
import { contrastRatio, hexToHsl, hslTripletToHex } from '../utils/cvd/colorMath';
import { getSemanticColors } from '../utils/cvd/palettes';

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
    // MCEU Dark: the text of the lit tab is its accent ink.
    for (const [, token, other] of body.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\)\s*;/g)) {
      if (out[other]) out[token] = out[other];
    }
  }
  return out;
}

/** Written out, so that a pair cannot leave the schema unnoticed. */
const PAIRS = `
  foreground on background card popover msg-incoming msg-outgoing
  card-foreground on card
  popover-foreground on popover
  muted-foreground on background card popover muted
  destructive on background card popover
  warning on background card popover
  destructive-foreground on destructive alarm-button
  warning-foreground on warning
  primary-foreground on primary
  toast-error-foreground on toast-error`
  .trim()
  .split('\n')
  .flatMap((line) => {
    const [text, , ...grounds] = line.trim().split(' ');
    return grounds.map((ground) => [text, ground] as const);
  });
const SURFACES = ['background', 'card', 'popover', 'msg-incoming', 'msg-outgoing'];
const MODES = ['protan', 'deutan', 'tritan'] as const;

/** The status colours of a colourblind mode by token, as accessibility.ts sets them. */
const statusOf =
  (mode: (typeof MODES)[number]): StatusColors =>
  (tone) => {
    const colors = getSemanticColors(mode, tone)!;
    return {
      success: colors.success,
      warning: colors.warning,
      'warning-foreground': colors.warningFg,
      destructive: colors.destructive,
      'destructive-foreground': colors.destructiveFg,
      info: colors.info,
    };
  };

/** What the page has with this theme: every token, and every mixed text colour. */
function shownOn(base: string, colors: ThemeColors, status?: StatusColors): ThemeColors {
  const usual = builtIn(base);
  const values = colorProperties({ base, colors }, usual, status).map(([name, value]) => [
    name.slice(2),
    hslTripletToHex(value.replace(/^hsl\(|\)$/g, '')),
  ]);
  const shown: ThemeColors = { ...usual, ...Object.fromEntries(values) };
  const tone = toneOf(shown.card);
  const all = { ...CATEGORY_COLORS[tone], ...shown };
  for (const { name, recipe } of derivedTexts(tone)) all[name.slice(2)] ??= mixed(recipe, all)!;
  return all;
}

/** What is less readable than it may be, over the built-in theme `base`. */
function unsafe(base: string, colors: ThemeColors, status?: StatusColors): string[] {
  const usual = builtIn(base);
  const before = status ? { ...usual, ...status(toneOf(usual.card)) } : usual;
  const shown = shownOn(base, colors, status);
  const tokens = PAIRS.map(([text, ground]) => {
    const least = Math.min(3, contrastRatio(before[text], groundColor(ground, before)!));
    return [text, ground, least] as const;
  });
  const mixesBefore = shownOn(base, {}, status);
  const mixes = derivedTexts(toneOf(shown.card)).flatMap(({ name, on }) =>
    on.map((ground) => {
      const weakest = [name.slice(2), 'foreground'].map((text) =>
        contrastRatio(mixesBefore[text], before[ground])
      );
      return [name.slice(2), ground, Math.min(3, ...weakest)] as const;
    })
  );
  const inks = base.startsWith('mceu-')
    ? ['mceu-accent-ink', 'mceu-ok-ink', 'mceu-bad-ink'].flatMap((ink) =>
        SURFACES.slice(0, 3).map((ground) => [ink, ground, 3] as const)
      )
    : [];
  // The painted values have two decimals.
  return [...tokens, ...mixes, ...inks]
    .filter(
      ([text, ground, least]) =>
        contrastRatio(shown[text], groundColor(ground, shown)!) < least - 0.02
    )
    .map((pair) => pair.join(' on '));
}
const all = (hex: string) => Object.fromEntries(SAFE_TOKENS.map((token) => [token, hex]));

let seed = 7;
const next = () => (seed = (seed * 48271) % 2147483647);
/** Any colours, greys, or shades that are all close to each other. */
function anyColors(round: number): ThemeColors {
  const colors: ThemeColors = {};
  const middle = next() % 256;
  const grey = (value: number) =>
    `#${Math.min(255, Math.max(0, value)).toString(16).padStart(2, '0').repeat(3)}`;
  for (const token of [...SAFE_TOKENS, 'success', 'info', 'cat-sky']) {
    if (next() % 4 === 0) continue;
    if (round % 3 === 0) colors[token] = `#${(next() % 0x1000000).toString(16).padStart(6, '0')}`;
    else colors[token] = grey(round % 3 === 1 ? next() % 256 : middle + (next() % 30) - 15);
  }
  return colors;
}

it('the pairs of the schema are these', () => {
  const inSchema = Object.entries(THEME_SCHEMA.safety.text).flatMap(([text, grounds]) =>
    grounds.map((ground) => [text, ground])
  );
  expect(inSchema).toEqual(PAIRS);
  expect(THEME_SCHEMA.safety).toMatchObject({
    ratio: 3,
    tints: { 'alarm-button': ['destructive', 30] },
  });
});

it('a repainted text has all its grounds of the contrast list among them', () => {
  const texts = Object.keys(THEME_SCHEMA.safety.text);
  const others = (THEME_SCHEMA.contrast as [string, string, number][])
    .filter(([text]) => texts.includes(text))
    .filter(([text, ground]) => !PAIRS.some((pair) => pair[0] === text && pair[1] === ground));
  expect(others).toEqual([]);
});

describe.each(THEME_SCHEMA.bases)('text that has to stay readable, on %s', (base) => {
  const usual = builtIn(base);

  it('is known, and is left alone in a theme that says nothing about it', () => {
    expect(SAFE_TOKENS.filter((token) => !usual[token])).toEqual([]);
    expect(safeColors({}, usual)).toEqual({});
    expect(safeColors({ secondary: '#101010' }, usual)).toEqual({ secondary: '#101010' });
    expect(colorProperties({ base, colors: {} }, usual)).toEqual([]);
  });

  it.each(['#101010', '#ffffff', '#767676', '#808080', '#ff0000'])(
    'stays so with everything %s',
    (hex) => {
      expect(unsafe(base, all(hex))).toEqual([]);
      // The surfaces are the theme's: only text is changed.
      const colors = safeColors(all(hex), usual);
      expect(SURFACES.map((token) => colors[token])).toEqual(SURFACES.map(() => hex));
    }
  );

  it('stays so on surfaces of any colour, and in any mix', () => {
    for (let round = 0; round < 90; round++) {
      const colors = anyColors(round);
      expect(unsafe(base, colors), JSON.stringify(colors)).toEqual([]);
    }
  });

  it.each(MODES)('stays so with the colourblind mode %s', (mode) => {
    const status = statusOf(mode);
    for (const hex of ['#101010', '#7d7d7d', '#828282', '#ffffff']) {
      expect(unsafe(base, all(hex), status)).toEqual([]);
    }
    for (let round = 0; round < 30; round++) {
      const colors = anyColors(round);
      expect(unsafe(base, colors, status), JSON.stringify(colors)).toEqual([]);
    }
  });

  it('is not repainted where it can be read, nor made worse', () => {
    for (let round = 0; round < 150; round++) {
      const colors = anyColors(round);
      const written = { ...usual, ...colors };
      const shown = { ...usual, ...safeColors(colors, usual) };
      const ratio = (from: ThemeColors, [text, ground]: readonly [string, string]) =>
        contrastRatio(from[text], groundColor(ground, from)!);
      const lost = PAIRS.filter((pair) => ratio(written, pair) >= 3 && ratio(shown, pair) < 3);
      // What a text is on in the built-in theme may be weaker than 3:1.
      expect(lost.filter((pair) => ratio(usual, pair) >= 3)).toEqual([]);
      if (SURFACES.some((token) => shown[token] !== written[token])) continue;
      for (const text of Object.keys(THEME_SCHEMA.safety.text)) {
        const own = PAIRS.filter((pair) => pair[0] === text);
        const sameGrounds = own.every(
          ([, ground]) => groundColor(ground, shown) === groundColor(ground, written)
        );
        if (sameGrounds && own.every((pair) => ratio(written, pair) >= 3)) {
          expect(shown[text]).toBe(written[text]);
        }
      }
    }
  });
});

describe('what is shown instead', () => {
  const usual = builtIn('original');

  it('is the colour of the built-in theme, a little lighter where it needs that', () => {
    expect(safeColors({ foreground: '#1a1a1a' }, usual).foreground).toBe(usual.foreground);
    const { destructive } = safeColors({ destructive: '#1a1a1a' }, usual);
    expect(hexToHsl(destructive)[0]).toBeCloseTo(hexToHsl(usual.destructive)[0], 0);
    expect(contrastRatio(destructive, usual.card)).toBeGreaterThanOrEqual(4.5);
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

  it('is the best shade, not the first that will do: white cards on a dark page', () => {
    const colors = safeColors(
      {
        background: '#101828',
        card: '#ffffff',
        popover: '#ffffff',
        foreground: '#f0f0f0',
        'card-foreground': '#111111',
        'popover-foreground': '#111111',
        'msg-incoming': '#ffffff',
        'msg-outgoing': '#e8f0ff',
      },
      builtIn('light')
    );
    // One colour is on the page and on the cards. 17.7:1 between those two leaves
    // about 4:1 on both at best.
    expect(contrastRatio(colors.foreground, '#101828')).toBeGreaterThan(3.8);
    expect(contrastRatio(colors.foreground, '#ffffff')).toBeGreaterThan(3.8);
    // Still the neutral grey of the theme, not the blue of the text on Light.
    expect(hexToHsl(colors.foreground)[1]).toBe(0);
    expect(colors['card-foreground']).toBe('#111111');
  });

  it('is easy to read where a shade allows it', () => {
    const { foreground } = safeColors({ foreground: '#26334d' }, usual);
    expect(contrastRatio(foreground, usual.background)).toBeGreaterThanOrEqual(4.5);
    const warning = safeColors({ background: '#ffffff', card: '#ffffff' }, usual).warning;
    expect(contrastRatio(warning, '#ffffff')).toBeGreaterThanOrEqual(4.1);
  });

  it('a surface is only replaced when no text goes on all of them, and only that one', () => {
    const colors = {
      background: '#000000',
      card: '#767676',
      popover: '#ffffff',
      'msg-incoming': '#ffffff',
      'msg-outgoing': '#ffffff',
      muted: '#ffffff',
      ring: '#123456',
    };
    const shown = safeColors(colors, usual);
    const replaced = Object.keys(colors).filter(
      (token) => (shown[token] ?? usual[token]) !== colors[token as keyof typeof colors]
    );
    expect(replaced).toEqual(['card']);
  });
});

describe('mixed text colours', () => {
  const PURPLE = Object.fromEntries(SURFACES.map((token) => [token, '#b866fb']));

  it('status text on a card where the colour itself can be read but the mix cannot', () => {
    const shown = shownOn('original', { ...PURPLE, foreground: '#ffffff' });
    for (const name of ['success-text', 'warning-text', 'info-text']) {
      expect(contrastRatio(shown[name], '#b866fb')).toBeGreaterThanOrEqual(3);
    }
  });

  it('error text on a tint follows a card of the other kind on the MCEU themes', () => {
    const dark = shownOn('mceu-light', { card: '#182430', background: '#101820' });
    expect(contrastRatio(dark['mceu-bad-ink'], '#182430')).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(builtIn('mceu-light')['mceu-bad-ink'], '#182430')).toBeLessThan(3);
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

  it('is a dark card on MCEU Light when the cards are dark: no white tab', () => {
    const { ground } = lit('mceu-light', { card: '#182430' });
    expect(ground).not.toBe(builtIn('mceu-light')['mceu-selected']);
    expect(contrastRatio(ground, '#182430')).toBeLessThan(1.5);
    expect(lit('mceu-light', { card: '#fafafa' }).ground).toBe('#fafafa');
  });

  it.each(['mceu-light', 'mceu-dark'])('can be read with any colours on %s', (base) => {
    for (let round = 0; round < 400; round++) {
      const colors = anyColors(round);
      const { ground, text } = lit(base, colors);
      expect(contrastRatio(text, ground), JSON.stringify(colors)).toBeGreaterThanOrEqual(4.48);
    }
  });
});
