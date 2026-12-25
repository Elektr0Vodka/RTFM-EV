import type { HTMLAttributes } from 'react';

const BADGE_BASE = 'inline-block rounded px-1.5 py-0.5 text-micro font-medium';

/**
 * A small status or kind chip. Pass the tone as `className` (background and
 * text colour, e.g. `bg-success/15 text-success`); it is appended to the base
 * classes as given.
 */
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      data-slot="badge"
      className={className ? `${BADGE_BASE} ${className}` : BADGE_BASE}
      {...props}
    />
  );
}
