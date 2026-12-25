import { Loader2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';

export interface LoadingProps {
  /** What is loading; defaults to the shared "Loading..." text. */
  label?: string;
  /** Show a small spinner before the text. */
  spinner?: boolean;
  className?: string;
}

/**
 * The loading line of a page, card or list: muted small text in a
 * `role="status"`, with an optional spinner. For a layout-shaped placeholder use
 * `Skeleton`/`PaneSkeleton` from `skeleton.tsx`; for a button that is busy, its
 * own spinner icon.
 */
export function Loading({ label, spinner = false, className }: LoadingProps) {
  const t = useT();
  return (
    <p
      role="status"
      data-slot="loading"
      className={cn(
        'text-sm text-muted-foreground',
        spinner && 'flex items-center justify-center gap-2',
        className
      )}
    >
      {spinner && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {label ?? t('common_loading')}
    </p>
  );
}
