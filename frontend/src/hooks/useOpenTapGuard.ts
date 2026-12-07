import { useLayoutEffect, useMemo, useRef, type SyntheticEvent } from 'react';

/** How long taps on a freshly opened layer are ignored: the sheet's slide-in time. */
export const OPEN_TAP_GUARD_MS = 500;

/**
 * Ignore taps on a layer for a moment after it opens (upstream #366).
 *
 * On a phone the drawer slides in with "Add Channel/Contact" right where the
 * menu button was, so a quick second tap on the menu landed on that button and
 * opened the dialog. Spread the returned handlers on the layer's root: during
 * the guard window they stop pointer-down and click in the capture phase,
 * before any control inside sees them. Outside the window they do nothing.
 */
export function useOpenTapGuard(open: boolean, guardMs: number = OPEN_TAP_GUARD_MS) {
  const openedAtRef = useRef<number | null>(null);

  // Layout effect: the time is set before the browser can deliver the next tap.
  useLayoutEffect(() => {
    openedAtRef.current = open ? performance.now() : null;
  }, [open]);

  return useMemo(() => {
    const guarded = () => {
      const openedAt = openedAtRef.current;
      return openedAt !== null && performance.now() - openedAt < guardMs;
    };
    return {
      // Propagation only: Radix's own pointer-down handler on the layer runs
      // after this one and is skipped when the default is prevented, which
      // would make it treat the tap as outside and close the drawer.
      onPointerDownCapture: (event: SyntheticEvent) => {
        if (guarded()) event.stopPropagation();
      },
      onClickCapture: (event: SyntheticEvent) => {
        if (!guarded()) return;
        event.preventDefault();
        event.stopPropagation();
      },
    };
  }, [guardMs]);
}
