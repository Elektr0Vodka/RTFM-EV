import type { CSSProperties } from 'react';

import { cn } from '@/lib/utils';
import { useSeriesColor } from '../hooks/useCvdColors';
import type { EventCategory } from '../types';

/** A category's own colour as CSS: a theme token, or the colour somebody picked. */
export const colourCss = (colour: string): string =>
  colour.startsWith('#') ? colour : `var(--cat-${colour})`;

/** The colour of each category, from the colourblind palette while that is on. */
export function useMarkColour(): (category: EventCategory) => string {
  const seriesColour = useSeriesColor();
  return (category) => seriesColour(category.sort, colourCss(category.colour));
}

/** Set on the element that carries `event-mark-*` classes (index.css). */
export const markStyle = (colour: string): CSSProperties =>
  ({ '--mark-colour': colour }) as CSSProperties;

/** The flag of a category: its shape in its colour. Decoration, the name goes beside it. */
export function MarkShape({
  shape,
  colour,
  className,
}: {
  shape: string;
  /** Any CSS colour. */
  colour: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      data-mark-shape={shape}
      className={cn('event-mark-shape inline-block h-3 w-3 shrink-0', className)}
      style={{ ...markStyle(colour), clipPath: `var(--mark-shape-${shape})` }}
    />
  );
}
