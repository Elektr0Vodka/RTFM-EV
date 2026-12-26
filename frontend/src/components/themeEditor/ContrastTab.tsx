import { Check, TriangleAlert } from 'lucide-react';

import { useT } from '../../i18n';
import { isWeak, ratioText, type ContrastPair } from '../../lib/themes/pageColors';
import type { ThemeColors } from '../../lib/themes/parseTheme';
import { usePairName, useTokenName } from './tokenNames';

interface ContrastTabProps {
  pairs: ContrastPair[];
  shown: ThemeColors;
  /** Colours the page shows another one for, because nobody could read them. */
  replaced: string[];
}

/** The text and ground colours that meet in the app, the hardest to read first. */
export function ContrastTab({ pairs, shown, replaced }: ContrastTabProps) {
  const t = useT();
  const nameOf = useTokenName();
  const pairName = usePairName();
  return (
    <>
      <p className="pb-2 text-xs text-muted-foreground">{t('theme_editor_contrast_hint')}</p>
      {replaced.length > 0 && (
        <p className="pb-2 text-xs text-warning">
          {t('theme_editor_replaced', { names: replaced.map(nameOf).join(', ') })}
        </p>
      )}
      <ul className="flex flex-col">
        {pairs.map((pair) => {
          const { text, ground, ratio, min } = pair;
          const weak = isWeak(pair);
          return (
            <li
              key={`${text} ${ground}`}
              data-weak={weak || undefined}
              className="flex min-h-9 items-center gap-2 border-b border-border py-1 text-xs"
            >
              <span
                aria-hidden
                className="w-10 shrink-0 rounded border border-border py-1 text-center font-semibold"
                style={{ color: shown[text], backgroundColor: shown[ground] }}
              >
                {t('theme_editor_sample')}
              </span>
              <span className="min-w-0 flex-1 break-words">{pairName(text, ground)}</span>
              <span className={weak ? 'font-semibold text-warning' : 'text-muted-foreground'}>
                {ratioText(ratio)}:1
              </span>
              <span
                role="img"
                aria-label={t(weak ? 'theme_editor_weak' : 'theme_editor_fine', { min })}
                title={t(weak ? 'theme_editor_weak' : 'theme_editor_fine', { min })}
                className={weak ? 'text-warning' : 'text-muted-foreground'}
              >
                {weak ? <TriangleAlert size={14} aria-hidden /> : <Check size={14} aria-hidden />}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
