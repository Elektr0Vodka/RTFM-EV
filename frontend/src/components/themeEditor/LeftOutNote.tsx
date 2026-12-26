import { useT } from '../../i18n';
import { THEME_TONES, type MadeTheme } from '../../lib/themes/parseTheme';
import { THEMES } from '../../utils/theme';

/** What a theme file had that this version of the app does not know. */
export function LeftOutNote({ theme, leftOut }: { theme: MadeTheme; leftOut: string[] }) {
  const t = useT();
  const bases = THEME_TONES.filter((tone) => leftOut.includes(`variants.${tone}.base`));
  const others = leftOut.filter((name) => !bases.some((tone) => name === `variants.${tone}.base`));
  const names = [...new Set(bases.map((tone) => theme.variants[tone]?.base))]
    .map((base) => THEMES.find((builtIn) => builtIn.id === base)?.name)
    .filter(Boolean);
  return (
    <div
      role="note"
      className="space-y-1 rounded-md border border-warning/50 bg-warning/10 px-2 py-1.5 text-xs"
    >
      {names.length > 0 && <p>{t('theme_file_base', { names: names.join(', ') })}</p>}
      {others.length > 0 && (
        <p className="max-h-24 overflow-y-auto break-words">
          {t('theme_file_left_out', { names: others.join(', ') })}
        </p>
      )}
    </div>
  );
}
