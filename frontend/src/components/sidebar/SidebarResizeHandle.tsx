import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { useT } from '../../i18n';
import {
  SIDE_COLUMNS,
  setColumnWidth,
  setSidebarResizing,
  useColumnMaxWidth,
  type SideColumn,
} from '../../utils/sidebarWidth';

const KEY_STEP = 16;

const LABELS = {
  sidebar: ['nav_sidebar_width', 'nav_sidebar_width_hint'],
  chatlist: ['chat_list_width', 'chat_list_width_hint'],
} as const;

/**
 * The drag handle on the right edge of the sidebar or the chat list column. It
 * stands beside the column, not on it, so it never covers the list's scrollbar.
 */
export function SidebarResizeHandle({
  width,
  column = 'sidebar',
}: {
  width: number;
  column?: SideColumn;
}) {
  const t = useT();
  // Where the drag began: the pointer's x and the width at that moment.
  const drag = useRef<{ x: number; width: number } | null>(null);
  const max = useColumnMaxWidth(column);
  const { min } = SIDE_COLUMNS[column];
  const [label, hint] = LABELS[column];
  const stop = () => {
    if (!drag.current) return;
    drag.current = null;
    setSidebarResizing(false);
  };
  // The sidebar can go to the rail under a finger that is still dragging.
  useEffect(() => () => setSidebarResizing(false), []);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { x: event.clientX, width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (column === 'sidebar') setSidebarResizing(true);
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setColumnWidth(column, Math.min(max, drag.current.width + event.clientX - drag.current.x));
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: min,
      End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setColumnWidth(column, Math.min(max, next));
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t(label)}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={t(hint)}
      className="h-full w-1 shrink-0 cursor-col-resize pointer-coarse:relative pointer-coarse:z-10 pointer-coarse:-ml-3 pointer-coarse:w-4 touch-none transition-colors hover:bg-primary/50 focus-visible:bg-primary focus-visible:outline-hidden active:bg-primary"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onDoubleClick={() => setColumnWidth(column, null)}
      onKeyDown={handleKeyDown}
    />
  );
}
