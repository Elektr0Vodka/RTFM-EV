// The text colours that index.css mixes out of the tokens of a theme: status text
// on light surfaces, category text and the colours of chat markup. Two readable
// colours can give a mix that is not (a dark warning colour and white text on a
// purple card), so the mixes are looked at too, after safeColors.
//
// The recipes are those of index.css: derivedText.test.ts compares the two.

import { contrastRatio, hexToHsl, mixOklab } from '../../utils/cvd/colorMath';
import { THEME_SCHEMA, type ThemeColors, type ThemeTone } from './parseTheme';
import { groundColor, readableOn, SAFE_RATIO } from './safeColors';

/** A token, or `share` percent of the first with the second. */
export type Recipe = string | [first: Recipe, share: number, second: Recipe];

const SURFACES = ['background', 'card', 'popover'];
const MESSAGES = ['msg-incoming', 'msg-outgoing'];
const TEXT = 'foreground';

/** Percent of the colour itself in the mix, on dark and on light cards. */
const STATUS: Record<string, Record<ThemeTone, number>> = {
  success: { dark: 100, light: 60 },
  warning: { dark: 100, light: 45 },
  info: { dark: 100, light: 50 },
};
const CATEGORY_SHARE: Record<ThemeTone, number> = { dark: 45, light: 50 };
const MARKUP: [name: string, of: Recipe, share: Record<ThemeTone, number>][] = [
  ['r', 'destructive', { dark: 70, light: 55 }],
  ['g', 'success', { dark: 80, light: 55 }],
  ['b', 'info', { dark: 80, light: 45 }],
  ['y', 'warning', { dark: 70, light: 45 }],
  ['o', ['warning', 50, 'destructive'], { dark: 75, light: 50 }],
  ['p', ['info', 50, 'destructive'], { dark: 75, light: 55 }],
  ['lb', ['info', 60, 'success'], { dark: 75, light: 50 }],
  ['gr', 'muted-foreground', { dark: 70, light: 55 }],
];

/** The category colours of the app; a theme can name its own. */
export const CATEGORY_COLORS: Record<ThemeTone, ThemeColors> = {
  dark: {
    'cat-red': '#ef4444',
    'cat-orange': '#f97316',
    'cat-amber': '#f59e0b',
    'cat-yellow': '#eab308',
    'cat-lime': '#84cc16',
    'cat-green': '#22c55e',
    'cat-emerald': '#10b981',
    'cat-teal': '#14b8a6',
    'cat-cyan': '#06b6d4',
    'cat-sky': '#0ea5e9',
    'cat-blue': '#3b82f6',
    'cat-indigo': '#6366f1',
    'cat-violet': '#8b5cf6',
    'cat-purple': '#a855f7',
    'cat-fuchsia': '#d946ef',
    'cat-pink': '#ec4899',
    'cat-rose': '#f43f5e',
    'cat-slate': '#64748b',
  },
  light: {
    'cat-red': '#dc2626',
    'cat-orange': '#ea580c',
    'cat-amber': '#d97706',
    'cat-yellow': '#ca8a04',
    'cat-lime': '#65a30d',
    'cat-green': '#16a34a',
    'cat-emerald': '#059669',
    'cat-teal': '#0d9488',
    'cat-cyan': '#0891b2',
    'cat-sky': '#0284c7',
    'cat-blue': '#2563eb',
    'cat-indigo': '#4f46e5',
    'cat-violet': '#7c3aed',
    'cat-purple': '#9333ea',
    'cat-fuchsia': '#c026d3',
    'cat-pink': '#db2777',
    'cat-rose': '#e11d48',
    'cat-slate': '#475569',
  },
};

export interface DerivedText {
  /** The CSS custom property. */
  name: string;
  recipe: Recipe;
  /** What it is read on, as the grounds in themeSchema.json. */
  on: readonly string[];
}

/** Every mixed text colour, as it is on dark or on light cards. */
export function derivedTexts(tone: ThemeTone): DerivedText[] {
  const mix = (of: Recipe, share: number): Recipe => (share === 100 ? of : [of, share, TEXT]);
  return [
    ...Object.entries(STATUS).map(([token, share]) => ({
      name: `--${token}-text`,
      recipe: mix(token, share[tone]),
      on: [...SURFACES, ...SURFACES.map((surface) => `${token}/15 ${surface}`)],
    })),
    ...THEME_SCHEMA.colors.categories.map((token) => ({
      name: `--color-${token}-text`,
      recipe: mix(token, CATEGORY_SHARE[tone]),
      on: SURFACES,
    })),
    ...MARKUP.map(([key, of, share]) => ({
      name: `--chat-markup-${key}`,
      recipe: mix(of, share[tone]),
      on: MESSAGES,
    })),
  ];
}

/** Which set of colours the page takes: `data-tone` in utils/accessibility.ts. */
export const toneOf = (card: string | undefined): ThemeTone =>
  card && hexToHsl(card)[2] >= 50 ? 'light' : 'dark';

export function mixed(recipe: Recipe, colors: ThemeColors): string | undefined {
  if (typeof recipe === 'string') return colors[recipe];
  const first = mixed(recipe[0], colors);
  const second = mixed(recipe[2], colors);
  return first && second && mixOklab(first, second, recipe[1] / 100);
}

/**
 * `color`, or its best shade where it is hard to read on one of the `on` grounds. As
 * in safeColors, a pair may be as weak as it is in the built-in theme (`usual`, with
 * the colours `builtIn`), unless it was better as the theme `wrote` it. `colors`: all
 * colours on the page.
 */
export function readableAs(
  color: string,
  on: readonly string[],
  colors: ThemeColors,
  usual: string | undefined,
  builtIn: ThemeColors,
  wrote?: { color: string | undefined; colors: ThemeColors }
): string {
  const grounds = on.flatMap((ground) => {
    const now = groundColor(ground, colors);
    const was = groundColor(ground, builtIn);
    if (!now) return [];
    const before = usual && was ? contrastRatio(usual, was) : SAFE_RATIO;
    const first = wrote && groundColor(ground, wrote.colors);
    const written = wrote?.color && first ? contrastRatio(wrote.color, first) : 0;
    return [{ color: now, min: Math.min(SAFE_RATIO, Math.max(before, written)) }];
  });
  // See-through grounds count as long as a shade goes on those too. The text colour
  // has been looked at before: it is there when no shade will do.
  const solid = grounds.filter((_, i) => i < on.filter((ground) => !ground.includes(' ')).length);
  return readableOn(grounds, color) ?? readableOn(solid, color) ?? colors[TEXT] ?? color;
}

/**
 * The mixes that nobody could read with `colors` (all colours on the page), each
 * with the colour to show instead. `builtIn`: those of the built-in theme; `wrote`:
 * those that would be there as the theme says it.
 */
export function derivedFixes(
  colors: ThemeColors,
  builtIn: ThemeColors,
  wrote: ThemeColors = colors
): [name: string, hex: string][] {
  const [tone, usualTone] = [toneOf(colors.card), toneOf(builtIn.card)];
  const all = { ...CATEGORY_COLORS[tone], ...colors };
  const before = { ...CATEGORY_COLORS[usualTone], ...builtIn };
  const usual = derivedTexts(usualTone);
  const wroteTone = toneOf(wrote.card);
  const first = { ...CATEGORY_COLORS[wroteTone], ...wrote };
  const written = derivedTexts(wroteTone);
  return derivedTexts(tone).flatMap(({ name, recipe, on }, i): [string, string][] => {
    const color = mixed(recipe, all);
    if (!color) return [];
    const shown = readableAs(color, on, all, mixed(usual[i].recipe, before), before, {
      color: mixed(written[i].recipe, first),
      colors: first,
    });
    return shown === color ? [] : [[name, shown]];
  });
}
