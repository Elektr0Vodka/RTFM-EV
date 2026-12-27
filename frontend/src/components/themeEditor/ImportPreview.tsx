import { useLayoutEffect, useState } from 'react';

import { useT } from '../../i18n';
import {
  contrastPairs,
  ratioText,
  readBuiltInTheme,
  replacedText,
  shownColors,
  type BuiltInLook,
} from '../../lib/themes/pageColors';
import {
  THEME_SCHEMA,
  THEME_TONES,
  type MadeTheme,
  type ThemeTone,
  type ThemeVersion,
} from '../../lib/themes/parseTheme';
import { safeColors } from '../../lib/themes/safeColors';
import { isCrtThemeId } from '../../utils/crt';
import { repaintTheme, THEMES } from '../../utils/theme';
import { ThemeSwatch } from '../settings/ThemeSelector';
import { LeftOutNote } from './LeftOutNote';
import { swatches } from './swatches';
import { usePairName, useTokenName } from './tokenNames';

/** How many of the weak colour pairs are named. */
const WEAK_SHOWN = 4;

/**
 * What an imported theme is, before it is on the page: what its sender says about it,
 * its colours, what was left out of it and what is hard to read.
 */
export function ImportPreview({ theme, leftOut }: { theme: MadeTheme; leftOut: string[] }) {
  const t = useT();
  const { fonts, shape, effects = {} } = theme;
  // An effect that the theme does not name is as in the one it builds on.
  const onCrt = THEME_TONES.some((tone) => isCrtThemeId(theme.variants[tone]?.base ?? ''));
  const others = [
    fonts && t('theme_editor_fonts'),
    shape && t('theme_editor_shape'),
    ...THEME_SCHEMA.effects
      .filter((effect) => effects[effect] ?? onCrt)
      .map((effect) => t(`settings_crt_effect_${effect}`)),
  ].filter(Boolean);
  return (
    <div className="space-y-3 text-sm">
      <div className="space-y-1">
        <p className="font-semibold break-words">{theme.name}</p>
        <p className="break-words">
          {theme.author
            ? t('theme_import_author', { author: theme.author })
            : t('theme_import_no_author')}
        </p>
        {theme.description && (
          <p className="break-words text-muted-foreground">{theme.description}</p>
        )}
        <p className="text-xs text-muted-foreground">{t('theme_import_unverified')}</p>
      </div>
      {leftOut.length > 0 && <LeftOutNote theme={theme} leftOut={leftOut} />}
      {THEME_TONES.map((tone) => {
        const version = theme.variants[tone];
        return version && <Version key={tone} theme={theme} tone={tone} version={version} />;
      })}
      {others.length > 0 && (
        <p className="text-xs">{t('theme_import_sets', { names: others.join(', ') })}</p>
      )}
    </div>
  );
}

function Version({
  theme,
  tone,
  version,
}: {
  theme: MadeTheme;
  tone: ThemeTone;
  version: ThemeVersion;
}) {
  const t = useT();
  const nameOf = useTokenName();
  const pairName = usePairName();
  const { base, colors } = version;
  const [look, setLook] = useState<BuiltInLook | null>(null);
  useLayoutEffect(() => setLook(readBuiltInTheme(base, colors.card, repaintTheme)), [base, colors]);

  const builtIn = look?.colors ?? {};
  const shown = shownColors(version, builtIn);
  const weak = contrastPairs(shown, shownColors({ base, colors: {} }, builtIn)).filter(
    (pair) => pair.worse
  );
  const replaced = replacedText(version, builtIn);
  // As the page will look, with the colours that the app replaces.
  const seen = { ...shown, ...safeColors(colors, builtIn) };
  return (
    <div className="space-y-2 rounded-md border border-border p-2" data-theme-version={tone}>
      <div className="flex items-center gap-2">
        <ThemeSwatch colors={swatches(theme, version)} />
        <div className="min-w-0 text-xs">
          <p className="font-medium">{t(`theme_editor_${tone}`)}</p>
          <p className="text-muted-foreground">
            {t('theme_import_colors', {
              count: Object.keys(colors).length,
              base: THEMES.find(({ id }) => id === base)?.name ?? base,
            })}
          </p>
        </div>
      </div>
      <div
        aria-hidden
        className="flex items-center gap-2 rounded p-2 text-xs"
        style={{ backgroundColor: seen.background, color: seen.foreground }}
      >
        <span>{t('theme_editor_sample')}</span>
        <span
          className="flex flex-1 items-center gap-2 rounded px-2 py-1"
          style={{ backgroundColor: seen.card, color: seen['card-foreground'] }}
        >
          {t('theme_editor_sample')}
          <span style={{ color: seen['muted-foreground'] }}>{t('theme_editor_sample')}</span>
        </span>
        <span
          className="rounded px-2 py-1"
          style={{ backgroundColor: seen.primary, color: seen['primary-foreground'] }}
        >
          {t('theme_editor_sample')}
        </span>
      </div>
      {weak.length > 0 ? (
        <div className="text-xs">
          <p className="font-medium text-warning">
            {t('theme_import_weak', { count: weak.length })}
          </p>
          <ul className="list-disc pl-5">
            {weak.slice(0, WEAK_SHOWN).map(({ text, ground, ratio }) => (
              <li key={`${text} ${ground}`}>
                {pairName(text, ground)}: {ratioText(ratio)}:1
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t('theme_import_fine')}</p>
      )}
      {replaced.length > 0 && (
        <p className="text-xs">
          {t('theme_editor_replaced', { names: replaced.map(nameOf).join(', ') })}
        </p>
      )}
    </div>
  );
}
