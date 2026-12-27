// Colours that have to be told apart and cannot: the series of a chart, the packet
// types, the kinds of node. Only a warning, in the editor and before an import.

import { deltaE2000, simulateCvd, type CvdType } from '../../utils/cvd/colorMath';
import { MIN_SIMULATED_DE2000 } from '../../utils/cvd/palettes';
import { THEME_SCHEMA, type ThemeColors } from './parseTheme';

export interface AlikePair {
  a: string;
  b: string;
  /** CIEDE2000; below MIN_SIMULATED_DE2000. */
  difference: number;
  /** Only for people with a colour vision deficiency; others see two colours. */
  onlyCvd: boolean;
}

const CVD_TYPES: readonly CvdType[] = ['protan', 'deutan', 'tritan'];
const GROUPS = THEME_SCHEMA.dataColors.map(
  (group) => THEME_SCHEMA.colors[group as keyof typeof THEME_SCHEMA.colors]
);

/**
 * The pairs that are hard to tell apart because of the theme's own colours, the most
 * alike first. `colors` and `before` are all colours with the theme and without it: a
 * pair that is as much alike in the built-in theme does not count.
 */
export function alikePairs(colors: ThemeColors, before: ThemeColors): AlikePair[] {
  // Every colour as each kind of reader sees it, once: there are a hundred pairs.
  const seen = new Map<string, string[]>();
  const seenAs = (hex: string) => {
    const views = seen.get(hex) ?? [hex, ...CVD_TYPES.map((type) => simulateCvd(hex, type))];
    seen.set(hex, views);
    return views;
  };
  const differences = (a: string, b: string) => {
    const other = seenAs(b);
    return seenAs(a).map((view, i) => deltaE2000(view, other[i]));
  };
  const out: AlikePair[] = [];
  for (const tokens of GROUPS) {
    const known = tokens.filter((token) => colors[token]);
    known.forEach((a, i) => {
      for (const b of known.slice(i + 1)) {
        if (colors[a] === before[a] && colors[b] === before[b]) continue;
        const [plain, ...simulated] = differences(colors[a], colors[b]);
        const difference = Math.min(plain, ...simulated);
        if (difference >= MIN_SIMULATED_DE2000) continue;
        if (before[a] && before[b] && difference >= Math.min(...differences(before[a], before[b])))
          continue;
        out.push({ a, b, difference, onlyCvd: plain >= MIN_SIMULATED_DE2000 });
      }
    });
  }
  return out.sort((a, b) => a.difference - b.difference);
}
