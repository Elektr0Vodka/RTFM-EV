import { useLayoutEffect, useState } from 'react';
import { expandedChartHeight, useChartExpanded } from './ChartExpand';

// The custom SVG charts on Mesh Health draw in real pixels: the viewBox is the
// measured width of the chart box and a fixed height. A fixed viewBox stretched
// to the column width made the chart and its labels grow with the page (about 5x
// on a wide desktop). Here the plot gets wider, not taller, and text keeps its size.

/** Width used before the box is measured (and in jsdom, which has no layout). */
export const CHART_FALLBACK_WIDTH = 360;

/** Height of an inline chart; the "+" panel makes it taller. */
export const INLINE_CHART_HEIGHT = 200;

/**
 * Measured width of a chart box, in CSS pixels. Put the returned ref on the
 * element the SVG fills. Follows resizes.
 */
export function useChartWidth<T extends HTMLElement = HTMLDivElement>(): [
  (el: T | null) => void,
  number,
] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(CHART_FALLBACK_WIDTH);
  useLayoutEffect(() => {
    if (!el) return;
    // Layout width, not getBoundingClientRect(): that one includes transforms,
    // so a dialog's open animation (scale 95%) would stick as the width.
    const read = () => {
      const w = el.clientWidth;
      if (w > 0) setWidth(w);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

/** Chart height in pixels: `inline` on the page, taller in the "+" panel. */
export function useChartHeight(inline: number = INLINE_CHART_HEIGHT): number {
  const expanded = useChartExpanded();
  return expanded ? Math.max(inline, expandedChartHeight()) : inline;
}
