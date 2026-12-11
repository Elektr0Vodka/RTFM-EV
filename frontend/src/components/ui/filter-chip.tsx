import * as React from 'react';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { useT } from '../../i18n';
import { Button } from './button';

export interface FilterChipProps extends React.HTMLAttributes<HTMLSpanElement> {
  /** What is filtered, with its value ("Since: 24h"). */
  label: string;
  /** Clears this one filter; omitted shows the chip without a remove button. */
  onRemove?: () => void;
  /** Opens the filter (click on the label). */
  onOpen?: () => void;
}

/**
 * An active filter shown outside its panel, with a remove button. The remove
 * button is named "Remove <label>".
 */
const FilterChip = React.forwardRef<HTMLSpanElement, FilterChipProps>(
  ({ label, onRemove, onOpen, className, ...props }, ref) => {
    const t = useT();
    return (
      <span
        ref={ref}
        data-slot="filter-chip"
        className={cn(
          'pointer-events-auto inline-flex h-7 max-w-full shrink-0 items-center gap-0.5 rounded-full border border-border bg-card pl-2.5 pr-0.5 text-xs text-card-foreground shadow-sm pointer-coarse:h-9',
          !onRemove && 'pr-2.5',
          className
        )}
        {...props}
      >
        {onOpen ? (
          <Button
            variant="link"
            size="inline"
            className="truncate text-card-foreground"
            onClick={onOpen}
          >
            {label}
          </Button>
        ) : (
          <span className="truncate">{label}</span>
        )}
        {onRemove && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="rounded-full pointer-coarse:h-8 pointer-coarse:w-8"
            aria-label={t('filter_chip_remove', { label })}
            title={t('filter_chip_remove', { label })}
            onClick={onRemove}
          >
            <X size={12} aria-hidden />
          </Button>
        )}
      </span>
    );
  }
);
FilterChip.displayName = 'FilterChip';

export { FilterChip };
