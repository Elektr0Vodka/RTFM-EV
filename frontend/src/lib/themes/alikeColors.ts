// Colours that have to be told apart and cannot: the series of a chart, the packet
// types, the kinds of node. Only a warning, in the editor and before an import.

import { deltaE2000, simulateCvd, type CvdType } from '../../utils/cvd/colorMath';
import { MIN_SIMULATED_DE2000 } from '../../utils/cvd/palettes';
import { THEME_SCHEMA, type ThemeColors } from './parseTheme';

export interface AlikePair {
  a: string;
  b: string;
  /** CIEDE2000 for the readers who have it hardest; below MIN_SIMULATED_DE2000. */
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
 * alike first. `colors` and `before` are all colours with the theme and without it, `own`
 * the ones the theme names: a pair of others is not its doing. Each kind of sight is
 * compared with itself: a pair that some readers could not tell apart in the built-in
 * theme either still counts when it is now lost for others.
 */
export function alikePairs(
  colors: ThemeColors,
  before: ThemeColors,
  own: ThemeColors
): AlikePair[] {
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
        if (!own[a] && !own[b]) continue;
        if (colors[a] === before[a] && colors[b] === before[b]) continue;
        const now = differences(colors[a], colors[b]);
        const was = before[a] && before[b] ? differences(before[a], before[b]) : [];
        const lost = now.filter((d, i) => d < MIN_SIMULATED_DE2000 && d < (was[i] ?? Infinity));
        if (lost.length === 0) continue;
        out.push({
          a,
          b,
          difference: Math.min(...lost),
          onlyCvd: now[0] >= MIN_SIMULATED_DE2000,
        });
      }
    });
  }
  return out.sort((a, b) => a.difference - b.difference);
}
