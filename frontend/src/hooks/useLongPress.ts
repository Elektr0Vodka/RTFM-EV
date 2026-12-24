import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const LONG_PRESS_MS = 500;
/** A finger is never quite still; past this it is a scroll or a swipe. */
const MOVE_TOLERANCE_PX = 10;

/**
 * Swallow the click that ends the press, wherever it lands: on the entry it
 * would open the page, on a menu that came up under the finger it would choose
 * from it. The next press or key means that click never came.
 */
function swallowNextClick(): () => void {
  const done = new AbortController();
  const options = { capture: true, signal: done.signal };
  const stop = () => done.abort();
  window.addEventListener(
    'click',
    (event) => {
      stop();
      event.preventDefault();
      event.stopPropagation();
    },
    options
  );
  window.addEventListener('pointerdown', stop, options);
  window.addEventListener('keydown', stop, options);
  return stop;
}

/**
 * Handlers for "press and hold" with a finger or pen. A mouse is left alone: it
 * has hover and keeps its own context menu.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef({ x: 0, y: 0 });
  const touch = useRef(false);
  const allowClicks = useRef<(() => void) | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  useEffect(
    () => () => {
      cancel();
      allowClicks.current?.();
    },
    []
  );

  return {
    onPointerDown: (event: PointerEvent) => {
      cancel();
      touch.current = event.pointerType === 'touch' || event.pointerType === 'pen';
      if (!touch.current) return;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        allowClicks.current = swallowNextClick();
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: PointerEvent) => {
      const { x, y } = start.current;
      if (Math.hypot(event.clientX - x, event.clientY - y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    // Android shows its own menu at the same moment.
    onContextMenu: (event: MouseEvent) => {
      if (touch.current) event.preventDefault();
    },
  };
}
