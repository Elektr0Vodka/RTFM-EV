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
  hslTripletToHex,
  luminanceContrast,
  overWhite,
  relativeLuminance,
} from '../../utils/cvd/colorMath';
import { THEME_SCHEMA, type ThemeColors } from './parseTheme';

const { ratio, aim: AIM, text: SAFE_TEXT } = THEME_SCHEMA.safety;
/** The smallest contrast such a text may have. */
export const SAFE_RATIO = ratio;
/** Fills that let the colour under them through: the token, and how much white. */
const TINTS = THEME_SCHEMA.safety.tints as unknown as Record<string, [string, number]>;
const PAIRS = Object.entries(SAFE_TEXT);

/** The token a ground is made of. */
const tokenOf = (ground: string): string => TINTS[ground]?.[0] ?? ground;

export const SAFE_TOKENS: readonly string[] = [
  ...new Set(PAIRS.flatMap(([text, grounds]) => [text, ...grounds.map(tokenOf)])),
];

/** The colour of a ground of the schema, a token or a tint of one. */
export function groundColor(ground: string, colors: ThemeColors): string | undefined {
  const color = colors[tokenOf(ground)];
  return color && TINTS[ground] ? overWhite(color, TINTS[ground][1] / 100) : color;
}

export interface Ground {
  color: string;
  /** The smallest contrast that will do on it. */
  min: number;
}

/** The smallest contrast of a text on `grounds`; 0 when it is too small on one of them. */
function contrastOn(grounds: Ground[]): (color: string) => number {
  const on = grounds.map(({ color, min }) => ({ light: relativeLuminance(color), min }));
  return (color) => {
    const own = relativeLuminance(color);
    const found = on.map(({ light, min }) => {
      const contrast = luminanceContrast(own, light);
      return contrast < min ? 0 : contrast;
    });
    return Math.min(...found);
  };
}

/**
 * `colors[0]` when it can be read on every ground. Else the best shade of any of
 * `colors` (the same hue, lighter or darker): the nearest one that is easy to read
 * everywhere, or the one that comes closest to that. Null when none will do.
 */
export function readableOn(grounds: Ground[], colors: string[], aim = AIM): string | null {
  const contrastOf = contrastOn(grounds);
  if (contrastOf(colors[0]) > 0) return colors[0];
  let best: string | null = null;
  let contrast = 0;
  // From the last one: that is the colour of the built-in theme.
  for (const color of [...colors].reverse()) {
    const [h, s, l] = hexToHsl(color);
    for (let step = 0; step <= 100; step++) {
      for (const lightness of step ? [l - step, l + step] : [l]) {
        const shade = step
          ? hslTripletToHex(`${h} ${s}% ${Math.min(100, Math.max(0, lightness))}%`)
          : color;
        const reached = contrastOf(shade);
        if (reached <= contrast) continue;
        if (reached >= aim) return shade;
        [best, contrast] = [shade, reached];
      }
    }
  }
  return best;
}

/**
 * The colours of a made theme as they are painted over a built-in one that has
 * the colours `builtIn`. A pair that the theme does not touch stays as it is in
 * the built-in theme, also where that is below the limit.
 */
export function safeColors(colors: ThemeColors, builtIn: ThemeColors): ThemeColors {
  const out = { ...colors };
  for (const [text, tokens] of PAIRS) {
    const groundsWith = (from: ThemeColors) =>
      tokens.flatMap((ground): Ground[] => {
        const color = groundColor(ground, { ...builtIn, ...from });
        if (!color) return [];
        const before = groundColor(ground, builtIn);
        const usual = builtIn[text] && before ? contrastRatio(builtIn[text], before) : SAFE_RATIO;
        return [{ color, min: Math.min(SAFE_RATIO, usual) }];
      });
    const grounds = groundsWith(out);
    const options = [out[text], builtIn[text]].filter((color) => color !== undefined);
    if (grounds.length === 0 || options.length === 0) continue;
    const color = readableOn(grounds, options);
    if (color === null) {
      // No text goes on all of them. The surface that is most in the way becomes
      // that of the built-in theme, and everything is looked at again.
      const without = (token: string) =>
        Object.fromEntries(Object.entries(colors).filter(([name]) => name !== token));
      const ways = tokens
        .filter((token) => colors[token])
        .map((token) => {
          const left = groundsWith(without(token));
          const text = readableOn(left, options);
          return { token, contrast: text ? contrastOn(left)(text) : 0 };
        });
      if (ways.length === 0) continue;
      const best = ways.reduce((a, b) => (b.contrast > a.contrast ? b : a));
      return safeColors(without(best.token), builtIn);
    }
    if (color !== (out[text] ?? builtIn[text])) out[text] = color;
  }
  return out;
}
