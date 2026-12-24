import { Search } from 'lucide-react';

import { useT } from '../../i18n';
import { openCommandPalette } from '../../utils/commandPalette';
import { Button } from '../ui/button';

const IS_APPLE =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/**
 * The search field in the middle of the Atlas top bar: a button that opens the
 * command palette. What it shows follows its own width: the key hint goes first,
 * then the label.
 */
export function TopBarSearch() {
  const t = useT();
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={openCommandPalette}
      aria-label={t('nav_search_anything')}
      aria-keyshortcuts="Control+K Meta+K"
      title={t('nav_search_anything')}
      className="@container/search h-8 w-full min-w-0 gap-2 overflow-hidden px-2.5 text-compact font-normal text-muted-foreground hover:text-foreground pointer-coarse:h-10"
    >
      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="hidden min-w-0 flex-1 truncate text-left @min-[6rem]/search:inline">
        {t('nav_search_anything')}
      </span>
      <kbd className="hidden shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-micro @min-[12rem]/search:inline">
        {IS_APPLE ? '⌘K' : 'Ctrl K'}
      </kbd>
    </Button>
  );
}
