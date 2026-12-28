import type { Virtualizer } from '@tanstack/react-virtual';

import { prefersReducedMotion } from './a11y';

/** Scrolls a windowed list to a row that starts at about `top`, for a click on its jump rail. */
export function jumpToListRow(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  list: HTMLElement | null,
  row: number,
  top: number
): void {
  const smooth = !prefersReducedMotion();
  if (list && smooth) {
    // The browser takes about as long for any distance. Over a thousand rows
    // that is faster than they can be drawn, so only the last two screens
    // of a long jump are scrolled.
    const near = 2 * list.clientHeight;
    const end = Math.min(top, list.scrollHeight - list.clientHeight);
    if (Math.abs(end - list.scrollTop) > near) {
      list.scrollTop = end > list.scrollTop ? end - near : end + near;
    }
  }
  virtualizer.scrollToIndex(row, { align: 'start', behavior: smooth ? 'smooth' : 'auto' });
}
