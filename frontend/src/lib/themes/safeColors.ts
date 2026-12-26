// Text that has to stay readable whatever a theme says: alarms, errors, dialogs,
// messages. A made theme can be the one all browsers share, so one careless or
// unkind file must not blank a distress alarm.
//
// A text that can be read is never touched. One that cannot gets the shade that is
// easiest to read on everything it is on. Surfaces are the theme's: one is only
// replaced when they are so far apart that no text at all goes on all of them.
// The pairs and the limit are `safety` in themeSchema.json; the colours that the
// stylesheet mixes out of these are in derivedText.ts.

import {
  contrastRatio,
  hexToHsl,
  hexToRgb,
  hslTripletToHex,
  layered,
  layeredRgb,
  luminanceContrast,
  rgbLuminance,
  type Rgb,
} from '../../utils/cvd/colorMath';
import { THEME_SCHEMA, type ThemeColors } from './parseTheme';

const { ratio, aim: AIM } = THEME_SCHEMA.safety;
/** The smallest contrast such a text may have. */
export const SAFE_RATIO = ratio;
interface Parts {
  top: string;
  share: number;
  under?: string;
}
const read = new Map<string, Parts>();
/** `a/15 b` or `b`, as the schema writes a ground; `text/80` or `text` for a text. */
function parts(name: string): Parts {
  let found = read.get(name);
  if (!found) {
    const [layer, under] = name.split(' ');
    const [top, share] = layer.split('/');
    found = { top, share: share ? Number(share) / 100 : 1, under };
    read.set(name, found);
  }
  return found;
}

interface Pair {
  /** As in the schema. */
  text: string;
  ground: string;
  /** A see-through box: it counts as long as a shade goes on everything. */
  tinted: boolean;
}
/** The pairs of every colour that may get another shade, in the order of the schema. */
const PAIRS = new Map<string, Pair[]>();
const { text: TEXT, tinted: TINTED } = THEME_SCHEMA.safety;
for (const [text, grounds] of [...Object.entries(TEXT), ...Object.entries(TINTED)]) {
  const { top } = parts(text);
  const tinted = grounds === TINTED[text as keyof typeof TINTED];
  const pairs = grounds.map((ground) => ({ text, ground, tinted }));
  PAIRS.set(top, [...(PAIRS.get(top) ?? []), ...pairs]);
}

/** The tokens a ground is made of. */
const tokensOf = (ground: string): string[] => {
  const { top, under } = parts(ground);
  return [top, under].filter((token): token is string => !!token && token !== 'white');
};

export const SAFE_TOKENS: readonly string[] = [
  ...new Set(
    [...PAIRS].flatMap(([token, pairs]) => [token, ...pairs.flatMap((p) => tokensOf(p.ground))])
  ),
];

const WHITE = hslTripletToHex('0 0% 100%');

/** The colour of a ground of the schema, a token or a see-through one over another. */
export function groundColor(ground: string, colors: ThemeColors): string | undefined {
  const { top, share, under } = parts(ground);
  const color = top === 'white' ? WHITE : colors[top];
  if (!under) return color;
  return color && colors[under] && layered(color, share, colors[under]);
}

/** The contrast of a pair of the schema with these colours, as it is drawn. */
export function pairContrast(text: string, ground: string, colors: ThemeColors): number | null {
  const on = groundColor(ground, colors);
  const { top, share } = parts(text);
  if (!on || !colors[top]) return null;
  return contrastRatio(share < 1 ? layered(colors[top], share, on) : colors[top], on);
}

/**
 * The texts that cannot be read on one of their grounds as the theme is written, and
 * not because the built-in theme is like that.
 */
export function unreadableText(colors: ThemeColors, builtIn: ThemeColors): string[] {
  const wrote = { ...builtIn, ...colors };
  return [...PAIRS].flatMap(([token, pairs]) => {
    const unreadable = pairs.some(({ text, ground, tinted }) => {
      const before = pairContrast(text, ground, builtIn) ?? SAFE_RATIO;
      const written = pairContrast(text, ground, wrote) ?? SAFE_RATIO;
      return !tinted && written < Math.min(SAFE_RATIO, before);
    });
    // The quiet area is in the list as what stands under the text.
    return unreadable ? [token === 'muted' ? 'foreground' : token] : [];
  });
}

export interface Ground {
  color: string;
  /** The smallest contrast that will do on it. */
  min: number;
  /** The text is see-through there: how much of it is left, from 0 to 1. */
  share?: number;
  /** The ground is this much of the text colour itself over `color`. */
  tint?: number;
}

/** A colour in the forms that the search below needs: it looks at many. */
interface Shade {
  hex: string;
  rgb: Rgb;
  light: number;
}
const shadeFrom = (hex: string): Shade => {
  const rgb = hexToRgb(hex);
  return { hex, rgb, light: rgbLuminance(rgb) };
};

/** The smallest contrast of a text on `grounds`; 0 when it is too small on one of them. */
function contrastOn(grounds: Ground[]): (text: Shade) => number {
  const on = grounds.map((ground) => ({ ...ground, ...shadeFrom(ground.color) }));
  return (text) => {
    let least = Infinity;
    for (const { min, share, tint, rgb, light } of on) {
      const ground = tint ? layeredRgb(text.rgb, tint, rgb) : rgb;
      const contrast = luminanceContrast(
        share ? rgbLuminance(layeredRgb(text.rgb, share, ground)) : text.light,
        tint ? rgbLuminance(ground) : light
      );
      if (contrast < min) return 0;
      if (contrast < least) least = contrast;
    }
    return least;
  };
}

const HUES_KEPT = 200;
const shades = new Map<string, Shade[]>();
/** `color` from black to white, one shade for every percent of lightness. */
function shadesOf(color: string): Shade[] {
  const kept = shades.get(color);
  if (kept) return kept;
  const [h, s] = hexToHsl(color);
  const found = Array.from({ length: 101 }, (_, l) =>
    shadeFrom(hslTripletToHex(`${h} ${s}% ${l}%`))
  );
  if (shades.size >= HUES_KEPT) shades.clear();
  shades.set(color, found);
  return found;
}

/** The nearest shade of `color` that is easy to read, or the one closest to that. */
function bestShade(
  color: string,
  contrastOf: (text: Shade) => number
): { shade: string; contrast: number } {
  const all = shadesOf(color);
  const middle = Math.round(hexToHsl(color)[2]);
  let best = { shade: color, contrast: 0 };
  for (let step = 0; step <= 100 && best.contrast < AIM; step++) {
    for (const shade of [all[middle - step], all[middle + step]]) {
      const contrast = shade ? contrastOf(shade) : 0;
      if (contrast > best.contrast) best = { shade: shade.hex, contrast };
      if (contrast >= AIM) break;
    }
  }
  return best;
}

/**
 * `color` when it can be read on every ground. Else one of `others` that is easy to
 * read there, or the best shade (the same hue, lighter or darker) of `color` or of
 * one of them: the first of `hues`, unless another is clearly better. Null when
 * nothing will do.
 */
export function readableOn(
  grounds: Ground[],
  color: string,
  others: string[] = [],
  hues: string[] = [color, ...others]
): string | null {
  const contrastOf = contrastOn(grounds);
  if (contrastOf(shadeFrom(color)) > 0) return color;
  const easy = others.find((other) => contrastOf(shadeFrom(other)) >= AIM);
  if (easy) return easy;
  const best = hues
    .map((hue) => bestShade(hue, contrastOf))
    .reduce((a, b) => (b.contrast > a.contrast * 1.1 ? b : a));
  return best.contrast > 0 ? best.shade : null;
}

/** Status text: an error stays red and a warning amber, whatever the theme had. */
const OWN_HUE_LAST = ['destructive', 'warning'];

/** Text on the distress banner and on delete buttons. */
const ALARM = ['destructive-foreground'];

/**
 * The colours of a made theme as they are painted over a built-in one that has
 * the colours `builtIn`. A pair that the theme does not touch stays as it is in
 * the built-in theme, also where that is below the limit. A pair that could be
 * read as the theme `wrote` it can still be read, also when its ground got
 * another shade.
 */
export function safeColors(
  colors: ThemeColors,
  builtIn: ThemeColors,
  wrote: ThemeColors = { ...builtIn, ...colors }
): ThemeColors {
  const least = new Map<Pair, number>();
  const leastOf = (pair: Pair): number => {
    let min = least.get(pair);
    if (min === undefined) {
      const { text, ground } = pair;
      const own = pairContrast(text, ground, builtIn) ?? SAFE_RATIO;
      // A weak button of the built-in theme has some room under the pointer: a page
      // that is a little darker is no reason to repaint it. Not the distress banner
      // and the delete buttons.
      const room = own < SAFE_RATIO && ground.includes(' ') && !ALARM.includes(parts(text).top);
      const before = room ? own * 0.9 : own;
      const written = pairContrast(text, ground, wrote) ?? 0;
      min = Math.min(SAFE_RATIO, Math.max(before, written));
      least.set(pair, min);
    }
    return min;
  };
  /** What a colour is on, with the colours `from`; `all`: also the see-through boxes. */
  const groundsOf = (token: string, from: ThemeColors, all: boolean): Ground[] => {
    const now = { ...builtIn, ...from };
    return PAIRS.get(token)!.flatMap((pair) => {
      const { text, ground, tinted } = pair;
      if (tinted && !all) return [];
      const { top, share, under } = parts(ground);
      const tint = under && top === token;
      const color = tint ? now[under] : groundColor(ground, now);
      if (!color) return [];
      const min = leastOf(pair);
      const seen = parts(text).share;
      return [{ color, min, ...(tint && { tint: share }), ...(seen < 1 && { share: seen }) }];
    });
  };
  /** The colour to show for `token`, or null when none goes on all of its surfaces. */
  const shadeOf = (token: string, from: ThemeColors): string | null => {
    const usual = builtIn[token] ? [builtIn[token]] : [];
    const own = from[token] ?? builtIn[token];
    const hues = OWN_HUE_LAST.includes(token) ? [...usual, own] : [own, ...usual];
    return (
      readableOn(groundsOf(token, from, true), own, usual, hues) ??
      readableOn(groundsOf(token, from, false), own, usual, hues)
    );
  };

  const out = { ...colors };
  for (const [token, pairs] of PAIRS) {
    const own = out[token] ?? builtIn[token];
    if (!own || groundsOf(token, out, false).length === 0) continue;
    const color = shadeOf(token, out);
    if (color === null) {
      // No text goes on all of them. The surface that is most in the way becomes
      // that of the built-in theme, and everything is looked at again. Most in the
      // way of every text, so that no second one has to go after it.
      const without = (name: string) =>
        Object.fromEntries(Object.entries(colors).filter(([other]) => other !== name));
      const worst = (from: ThemeColors) =>
        Math.min(
          ...[...PAIRS.keys()].map((text) => {
            if (!(from[text] ?? builtIn[text])) return Infinity;
            const shade = shadeOf(text, from);
            return shade ? contrastOn(groundsOf(text, from, false))(shadeFrom(shade)) : 0;
          })
        );
      const surfaces = pairs.flatMap((pair) => (pair.tinted ? [] : tokensOf(pair.ground)));
      const ways = [...new Set(surfaces)]
        .filter((name) => name !== token && colors[name])
        .map((name) => ({ name, contrast: worst(without(name)) }));
      if (ways.length === 0) continue;
      const best = ways.reduce((a, b) => (b.contrast > a.contrast ? b : a));
      return safeColors(without(best.name), builtIn, wrote);
    }
    if (color !== own) out[token] = color;
  }
  return out;
}
