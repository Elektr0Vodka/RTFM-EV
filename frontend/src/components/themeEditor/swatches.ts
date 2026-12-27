import { type MadeTheme, type ThemeVersion } from '../../lib/themes/parseTheme';
import { firstTone } from '../../lib/themes/themeDraft';
import { THEMES } from '../../utils/theme';

const TOKENS = ['background', 'card', 'primary', 'accent', 'warning', 'info'];

/** The six dots of the picker: the theme's own colours, else those it builds on. */
export function swatches(
  theme: MadeTheme,
  version: ThemeVersion | undefined = theme.variants[firstTone(theme)]
): string[] {
  const builtIn = THEMES.find((t) => t.id === version?.base)?.swatches ?? [];
  return TOKENS.map((token, i) => version?.colors[token] ?? builtIn[i]);
}
