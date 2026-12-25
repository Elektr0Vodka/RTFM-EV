import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { useT } from '../../i18n';
import { SIDEBAR_WIDTH_MAX, SIDEBAR_WIDTH_MIN, setSidebarWidth } from '../../utils/sidebarWidth';

const KEY_STEP = 16;

/**
 * The drag handle on the sidebar's right edge. It stands beside the sidebar, not
 * on it, so it never covers the list's scrollbar.
 */
export function SidebarResizeHandle({ width }: { width: number }) {
  const t = useT();
  // Where the drag began: the pointer's x and the width at that moment.
  const drag = useRef<{ x: number; width: number } | null>(null);
  const stop = () => {
    drag.current = null;
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { x: event.clientX, width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) setSidebarWidth(drag.current.width + event.clientX - drag.current.x);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: SIDEBAR_WIDTH_MIN,
      End: SIDEBAR_WIDTH_MAX,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setSidebarWidth(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('nav_sidebar_width')}
      aria-valuenow={width}
      aria-valuemin={SIDEBAR_WIDTH_MIN}
      aria-valuemax={SIDEBAR_WIDTH_MAX}
      tabIndex={0}
      title={t('nav_sidebar_width_hint')}
      className="h-full w-1 shrink-0 cursor-col-resize touch-none transition-colors hover:bg-primary/50 focus-visible:bg-primary focus-visible:outline-hidden active:bg-primary"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onDoubleClick={() => setSidebarWidth(null)}
      onKeyDown={handleKeyDown}
    />
  );
}
