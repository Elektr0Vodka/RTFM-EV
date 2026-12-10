import { useEffect, type RefObject } from 'react';

/**
 * Scroll a list so the row of the page that is open can be seen, after it was
 * opened from somewhere else (command palette, a link, a notification). Does
 * nothing while any copy of that row is already in view, so clicking a row in
 * the list never moves it.
 */
export function useRevealActiveRow(listRef: RefObject<HTMLElement | null>, activeKey: string) {
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const rows = [...list.querySelectorAll<HTMLElement>('[aria-current="page"]')];
    if (rows.length === 0) return;
    const view = list.getBoundingClientRect();
    const inView = rows.some((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= view.top && box.bottom <= view.bottom;
    });
    if (!inView) rows[0].scrollIntoView?.({ block: 'nearest' });
  }, [listRef, activeKey]);
}
