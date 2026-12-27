import { Check, TriangleAlert } from 'lucide-react';

import { useT } from '../../i18n';
import type { AlikePair } from '../../lib/themes/alikeColors';
import { isWeak, ratioText, type ContrastPair } from '../../lib/themes/pageColors';
import type { ThemeColors } from '../../lib/themes/parseTheme';
import { cn } from '../../lib/utils';
import { useAlikeText, usePairName, useTokenName } from './tokenNames';

/** How many of the colours that look alike are named. */
const ALIKE_SHOWN = 12;

interface ContrastTabProps {
  pairs: ContrastPair[];
  alike: AlikePair[];
  shown: ThemeColors;
  /** Colours the page shows another one for, because nobody could read them. */
  replaced: string[];
}

/** The text and ground colours that meet in the app, the hardest to read first. */
export function ContrastTab({ pairs, alike, shown, replaced }: ContrastTabProps) {
  const t = useT();
  const nameOf = useTokenName();
  const pairName = usePairName();
  const alikeText = useAlikeText();
  return (
    <>
      <p className="pb-2 text-xs text-muted-foreground">{t('theme_editor_contrast_hint')}</p>
      {replaced.length > 0 && (
        <p className="pb-2 text-xs text-warning">
          {t('theme_editor_replaced', { names: replaced.map(nameOf).join(', ') })}
        </p>
      )}
      {alike.length > 0 && (
        <div className="pb-2 text-xs">
          <p className="font-semibold text-warning">
            {t('theme_editor_alike_count', { count: alike.length })}
          </p>
          <p className="py-1 text-muted-foreground">{t('theme_editor_alike_hint')}</p>
          <ul data-alike>
            {alike.slice(0, ALIKE_SHOWN).map((pair) => (
              <li key={`${pair.a} ${pair.b}`} className="flex min-h-7 items-center gap-2">
                <span aria-hidden className="flex shrink-0 rounded border border-border">
                  {[pair.a, pair.b].map((token) => (
                    <span
                      key={token}
                      className="h-4 w-5"
                      style={{ backgroundColor: shown[token] }}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1 break-words">{alikeText(pair)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="flex flex-col">
        {pairs.map((pair) => {
          const { text, ground, ratio, min, worse } = pair;
          const weak = isWeak(pair);
          const says = weak
            ? t(worse ? 'theme_editor_weak' : 'theme_editor_weak_built_in', { min })
            : t('theme_editor_fine', { min });
          const tone = worse ? 'text-warning' : 'text-muted-foreground';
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
              <span className={cn(tone, worse && 'font-semibold')}>{ratioText(ratio)}:1</span>
              <span role="img" aria-label={says} title={says} className={tone}>
                {weak ? <TriangleAlert size={14} aria-hidden /> : <Check size={14} aria-hidden />}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
