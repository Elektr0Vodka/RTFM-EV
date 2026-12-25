import * as React from 'react';
import type { LucideIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  /** A lucide icon, drawn muted above the title. */
  icon?: LucideIcon;
  /** The one line that says what is empty. Translated by the caller. */
  title: React.ReactNode;
  /** A second, smaller line: why, or what to do. */
  description?: React.ReactNode;
  /** A button that fills the emptiness (Add column, Import, ...). */
  action?: React.ReactNode;
  /** Root classes: padding, a dashed frame (`rounded-lg border border-dashed border-border p-6`), flex-1. */
  className?: string;
  iconClassName?: string;
  /** Classes for the title and description lines, e.g. `max-w-md`. */
  textClassName?: string;
}

/**
 * What a list, table or page shows when it has nothing to show. Centred,
 * muted, small text; optional icon, second line and action.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
  iconClassName,
  textClassName,
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        'flex flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground',
        className
      )}
    >
      {Icon && (
        <Icon
          data-slot="empty-state-icon"
          className={cn('h-8 w-8 opacity-40', iconClassName)}
          aria-hidden="true"
        />
      )}
      <p className={textClassName}>{title}</p>
      {description && <p className={cn('text-xs', textClassName)}>{description}</p>}
      {action}
    </div>
  );
}
