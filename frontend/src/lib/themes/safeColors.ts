// Text that has to stay readable whatever a theme says: alarms, errors, dialogs.
// A made theme can be the one all browsers share, so one careless or unkind file
// must not blank a distress alarm.
//
// Only text is changed, never a surface: a light card on a dark built-in theme is
// a choice, not a mistake. Too close to its ground, a text gets the colour of the
// built-in theme; where that cannot be read there either, the same colour lighter
// or darker. The pairs and the limit are `safety` in themeSchema.json.

import { contrastRatio, hexToHsl, hslTripletToHex } from '../../utils/cvd/colorMath';
import { THEME_SCHEMA, type ThemeColors } from './parseTheme';

const { ratio: SAFE_RATIO, text: SAFE_TEXT } = THEME_SCHEMA.safety;
const PAIRS = Object.entries(SAFE_TEXT);

export const SAFE_TOKENS: readonly string[] = [
  ...new Set(PAIRS.flatMap(([text, grounds]) => [text, ...grounds])),
];

export interface Ground {
  color: string;
  /** The smallest contrast that will do on it. */
  min: number;
}

/** How good `color` is on the worst of its grounds; 1 or more will do. */
const score = (color: string, grounds: Ground[]): number =>
  Math.min(...grounds.map((ground) => contrastRatio(color, ground.color) / ground.min));

/**
 * The first of `colors` that can be read on every ground, else the last one as
 * much lighter or darker as it takes; null when no lightness will do.
 */
export function readableOn(grounds: Ground[], colors: string[]): string | null {
  const fine = colors.find((color) => score(color, grounds) >= 1);
  if (fine) return fine;
  const [h, s, l] = hexToHsl(colors[colors.length - 1]);
  for (let step = 1; step <= 100; step++) {
    const near = [l - step, l + step]
      .filter((value) => value > -1 && value < 101)
      .map((value) => hslTripletToHex(`${h} ${s}% ${Math.min(100, Math.max(0, value))}%`))
      .filter((color) => score(color, grounds) >= 1);
    if (near.length > 0) return near[0];
  }
  return null;
}

/**
 * The colours of a made theme as they are painted over a built-in one that has
 * the colours `builtIn`. A pair that the theme does not touch stays as it is in
 * the built-in theme, also where that is below the limit.
 */
export function safeColors(colors: ThemeColors, builtIn: ThemeColors): ThemeColors {
  const out = { ...colors };
  for (const [text, tokens] of PAIRS) {
    const grounds = tokens.flatMap((token): Ground[] => {
      const color = out[token] ?? builtIn[token];
      if (!color) return [];
      const usual =
        builtIn[text] && builtIn[token] ? contrastRatio(builtIn[text], builtIn[token]) : SAFE_RATIO;
      return [{ color, min: Math.min(SAFE_RATIO, usual) }];
    });
    const options = [out[text], builtIn[text]].filter((color) => color !== undefined);
    if (grounds.length === 0 || options.length === 0) continue;
    const color = readableOn(grounds, options);
    if (color === null) {
      // The surfaces are so far apart that no text goes on all of them: then
      // they are those of the built-in theme. The rest is looked at again.
      return safeColors(
        Object.fromEntries(Object.entries(colors).filter(([token]) => !tokens.includes(token))),
        builtIn
      );
    }
    if (color !== (out[text] ?? builtIn[text])) out[text] = color;
  }
  return out;
}
