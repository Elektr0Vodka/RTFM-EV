import * as React from 'react';

import { cn } from '@/lib/utils';

export interface MapControlButtonProps extends Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'aria-pressed' | 'aria-expanded' | 'aria-controls'
> {
  /** Accessible name and tooltip. */
  label: string;
  /** md: 40px (44px on touch), a floating round button; sm: 32px (40px on
   *  touch), a square cell inside a MapControlGroup; square: 40px (48px on
   *  touch and on a phone), a floating button with small corners. */
  size?: 'md' | 'sm' | 'square';
  /** A toggle: rendered as `aria-pressed`. */
  pressed?: boolean;
  /** Opens a panel or menu: rendered as `aria-expanded` (+ `aria-controls`). */
  expanded?: boolean;
  controls?: string;
  /** Small count in the top right corner (decorative; put the count in `label`). */
  badge?: React.ReactNode;
  /** Switched on but without effect right now (shown muted). */
  dimmed?: boolean;
}

const SIZES = {
  md: 'h-10 w-10 rounded-full border border-border shadow-lg pointer-coarse:h-11 pointer-coarse:w-11',
  sm: 'h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10',
  square:
    'h-10 w-10 rounded-md border border-border shadow-lg pointer-coarse:h-12 pointer-coarse:w-12 max-md:h-12 max-md:w-12',
} as const;

/**
 * One button on a map: the rail, the navigation group, the square buttons.
 * Panel triggers pass `expanded`, toggles pass `pressed`, plain actions pass
 * neither. Icon only; `label` is the name and the tooltip.
 */
const MapControlButton = React.forwardRef<HTMLButtonElement, MapControlButtonProps>(
  (
    {
      label,
      size = 'md',
      pressed,
      expanded,
      controls,
      badge,
      dimmed,
      className,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const on = pressed === true || expanded === true;
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        aria-controls={expanded ? controls : undefined}
        data-slot="map-control"
        data-state={on ? 'on' : 'off'}
        className={cn(
          // pointer-events-auto: map controls sit in rows that let presses through to the map.
          'pointer-events-auto relative flex shrink-0 items-center justify-center bg-card text-card-foreground transition-colors hover:bg-accent hover:text-accent-foreground disabled:cursor-not-allowed disabled:opacity-50',
          SIZES[size],
          on && 'text-primary',
          on && size !== 'sm' && 'border-primary',
          dimmed && 'opacity-60',
          className
        )}
        {...props}
      >
        {children}
        {badge != null && badge !== false && (
          <span
            aria-hidden
            data-slot="map-control-badge"
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-tiny font-semibold leading-none text-primary-foreground"
          >
            {badge}
          </span>
        )}
      </button>
    );
  }
);
MapControlButton.displayName = 'MapControlButton';

export interface MapControlGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  /** The group's name for screen readers ("Map navigation"). */
  label: string;
  orientation?: 'vertical' | 'horizontal';
  /** attached: one card with `sm` cells (zoom, compass); spaced: separate `md` buttons. */
  variant?: 'attached' | 'spaced';
}

/** A labelled row or column of MapControlButtons. */
const MapControlGroup = React.forwardRef<HTMLDivElement, MapControlGroupProps>(
  ({ label, orientation = 'vertical', variant = 'spaced', className, children, ...props }, ref) => (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      data-slot="map-control-group"
      className={cn(
        'pointer-events-auto flex',
        orientation === 'vertical' ? 'flex-col' : 'flex-row',
        variant === 'attached'
          ? cn(
              'overflow-hidden rounded-md border border-border bg-card shadow-lg',
              orientation === 'vertical' ? 'divide-y divide-border' : 'divide-x divide-border'
            )
          : 'gap-2.5',
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
);
MapControlGroup.displayName = 'MapControlGroup';

export { MapControlButton, MapControlGroup };
