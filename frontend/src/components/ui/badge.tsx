import type { HTMLAttributes } from 'react';

const BADGE_BASE = 'inline-block rounded px-1.5 py-0.5 text-[10px] font-medium';

/**
 * A small status or kind chip. Pass the tone as `className` (background and
 * text colour, e.g. `bg-success/15 text-success`); it is appended to the base
 * classes as given.
 */
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={className ? `${BADGE_BASE} ${className}` : BADGE_BASE} {...props} />;
}
