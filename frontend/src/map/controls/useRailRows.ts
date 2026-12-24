import { useLayoutEffect, useState, type RefObject } from 'react';

/** Button height (`h-10`) and the gap between buttons (`gap-2.5`), in rem. */
const BUTTON_REM = 2.5;
const GAP_REM = 0.625;

/** How many buttons fit under each other in `height` px; at least one. */
export function railRowsThatFit(height: number, rem: number): number {
  const button = BUTTON_REM * rem;
  const gap = GAP_REM * rem;
  return Math.max(1, Math.floor((height + gap) / (button + gap)));
}

/**
 * The number of rows for the map's button column: as many buttons as fit in
 * the height of the column's parent, and never more than there are buttons.
 *
 * Counted here and not left to `repeat(auto-fit, ...)`: Firefox sizes a grid
 * of auto-fit rows as if every button had its own column, so the column was
 * as wide as four and the open panel sat 150 px away from its buttons.
 *
 * `enabled` says whether the column is on screen at all. `null` while it is not,
 * and until it is laid out (a hidden map, a test); the caller then keeps its
 * CSS fallback.
 */
export function useRailRows(
  railRef: RefObject<HTMLElement | null>,
  enabled: boolean
): number | null {
  const [rows, setRows] = useState<number | null>(null);

  useLayoutEffect(() => {
    const rail = enabled ? railRef.current : null;
    const box = rail?.parentElement;
    if (!rail || !box) {
      setRows(null);
      return;
    }

    const update = () => {
      const height = box.clientHeight;
      const buttons = rail.childElementCount;
      if (height <= 0 || buttons === 0) {
        setRows(null);
        return;
      }
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setRows(Math.min(buttons, railRowsThatFit(height, rem)));
    };

    update();
    const resize = new ResizeObserver(update);
    resize.observe(box);
    // A button that comes or goes (the tools menu, a panel) changes the count.
    const children = new MutationObserver(update);
    children.observe(rail, { childList: true });
    return () => {
      resize.disconnect();
      children.disconnect();
    };
  }, [railRef, enabled]);

  return rows;
}
