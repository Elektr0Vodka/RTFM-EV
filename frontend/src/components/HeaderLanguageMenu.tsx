import { Check, ChevronDown } from 'lucide-react';

import { LOCALES, useLocale, useT, type Locale } from '../i18n';
import { cn } from '@/lib/utils';
import { FOOT_ICON_CLASS } from './shell/footIcon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';

const LANG_LABELS: Record<Locale, { flag: string; name: string }> = {
  en: { flag: '🇬🇧', name: 'English' },
  nl: { flag: '🇳🇱', name: 'Nederlands' },
  de: { flag: '🇩🇪', name: 'Deutsch' },
};

/**
 * Compact language switcher for the header, modeled on the DutchMeshCore
 * toolbox: a flag + uppercase code trigger that opens a menu of flag + name
 * options with a check on the active one. Mirrors the full LanguageSelector in
 * Settings but sized for the status bar.
 *
 * The other two sit at the foot of the Atlas sidebar and open their menu
 * upwards: `variant="icon"` is the two-letter code in the row of icon buttons
 * (its menu hangs from that row, so it stays inside the sidebar), and
 * `variant="row"` is a full-width row with the language name (phone drawer).
 */
export function HeaderLanguageMenu({
  variant = 'header',
}: {
  variant?: 'header' | 'icon' | 'row';
}) {
  const row = variant === 'row';
  const icon = variant === 'icon';
  const { locale, setLocale } = useLocale();
  const t = useT();
  const handleSelect = (l: Locale) => setLocale(l);

  return (
    <DropdownMenu className={icon ? 'flex flex-1' : undefined}>
      <DropdownMenuTrigger
        aria-label={t('settings_language')}
        title={t('settings_language')}
        className={cn(
          icon ? FOOT_ICON_CLASS : 'flex items-center transition-colors',
          row &&
            'atlas-foot-row w-full gap-2 border-l-2 border-transparent px-3 py-2 text-left text-compact hover:bg-accent focus-visible:ring-inset',
          variant === 'header' &&
            'gap-1 px-1.5 py-1 pointer-coarse:min-h-10 rounded-sm text-muted-foreground hover:text-foreground'
        )}
      >
        {icon ? (
          <span className="text-compact font-medium">{locale.toUpperCase()}</span>
        ) : row ? (
          <>
            <span className="flex h-4 w-4 items-center justify-center" aria-hidden="true">
              {LANG_LABELS[locale].flag}
            </span>
            <span className="flex-1 truncate">{LANG_LABELS[locale].name}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </>
        ) : (
          <>
            <span aria-hidden="true">{LANG_LABELS[locale].flag}</span>
            {/* Phones show the flag only, which leaves room for the app name. */}
            <span className="text-tiny font-medium max-sm:hidden">{locale.toUpperCase()}</span>
            <ChevronDown className="h-3 w-3 max-sm:hidden" aria-hidden="true" />
          </>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        className={cn(
          'min-w-36 bg-card',
          row && 'bottom-full left-2 mb-1',
          icon && 'inset-x-2 bottom-full mb-1',
          variant === 'header' && 'right-0 mt-1'
        )}
      >
        {LOCALES.map((l) => (
          <DropdownMenuItem
            key={l}
            role="menuitemradio"
            aria-checked={locale === l}
            onClick={() => handleSelect(l)}
            className={locale === l ? 'text-foreground' : 'text-muted-foreground'}
          >
            <span aria-hidden="true">{LANG_LABELS[l].flag}</span>
            <span className="flex-1 whitespace-nowrap">{LANG_LABELS[l].name}</span>
            {locale === l && <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
