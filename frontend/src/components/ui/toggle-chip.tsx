import * as React from 'react';

import { cn } from '@/lib/utils';

export interface ToggleChipProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-pressed'
> {
  /** On or off. Rendered as `aria-pressed`. */
  pressed: boolean;
}

/**
 * One on/off chip: a filter pill, a time window or a mode in a row of chips
 * that wraps. 22px high, 12px text, a border in both states so on and off are
 * the same size; on is filled with the primary colour. Use SegmentedControl
 * for a compact "pick one of N" on a track; use ToggleChip when the chips sit
 * apart, wrap, or each toggles on its own. Handlers stay the caller's
 * (`onClick`).
 */
const ToggleChip = React.forwardRef<HTMLButtonElement, ToggleChipProps>(
  ({ pressed, className, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      aria-pressed={pressed}
      data-slot="toggle-chip"
      data-state={pressed ? 'on' : 'off'}
      className={cn(
        'inline-flex h-5.5 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded border px-2 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        pressed
          ? 'border-primary bg-primary font-medium text-primary-foreground'
          : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
        className
      )}
      {...props}
    />
  )
);
ToggleChip.displayName = 'ToggleChip';

export { ToggleChip };
