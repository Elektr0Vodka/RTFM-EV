import { X } from 'lucide-react';

import { useT } from '../../i18n';
import { AppBrand, type AppBrandProps } from './AppBrand';

interface Props extends AppBrandProps {
  onClose: () => void;
}

/**
 * Top row of the phone drawer: the brand on the left, close on the right.
 *
 * The drawer opens under the menu button, so nothing that can be tapped sits
 * where that button was: a quick second tap lands on the logo, and the
 * sidebar's own actions ("Add Channel/Contact") start below this row
 * (upstream #366).
 */
export function PhoneDrawerHead({ onClose, ...brand }: Props) {
  const t = useT();
  return (
    <div className="flex items-center gap-2 px-3 py-2 border-b border-border bg-card">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-base font-semibold tracking-tight text-foreground">
        <AppBrand {...brand} />
      </div>
      <button
        type="button"
        onClick={onClose}
        className="h-8 w-8 shrink-0 flex items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t('a11y_close_menu')}
        title={t('a11y_close_menu')}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
