import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { useT } from '../../i18n';
import {
  SIDE_COLUMNS,
  setColumnPreview,
  setColumnWidth,
  useColumnMaxWidth,
  type SideColumn,
} from '../../utils/sidebarWidth';

const KEY_STEP = 16;

/** Where the drag began, and the width it has come to. */
type Drag = { x: number; from: number; to: number };

/** Stores the dragged width, unless the drag moved nothing. */
function finishDrag(drag: { current: Drag | null }, column: SideColumn) {
  const done = drag.current;
  if (!done) return;
  drag.current = null;
  if (done.to !== done.from) setColumnWidth(column, done.to);
  setColumnPreview(column, null);
}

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
  const drag = useRef<Drag | null>(null);
  const max = useColumnMaxWidth(column);
  const { min } = SIDE_COLUMNS[column];
  const [label, hint] = LABELS[column];
  const within = (next: number) => Math.round(Math.max(min, Math.min(max, next)));
  // The sidebar can go to the rail under a finger that is still dragging.
  useEffect(() => () => finishDrag(drag, column), [column]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = { x: event.clientX, from: width, to: width };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setColumnPreview(column, width);
  };
  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current.to = within(drag.current.from + event.clientX - drag.current.x);
    setColumnPreview(column, drag.current.to);
  };
  const stop = () => finishDrag(drag, column);
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: min,
      End: max,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    // A window can hold the column narrower than the stored width: a key that
    // moves nothing must not replace that width.
    if (within(next) !== width) setColumnWidth(column, within(next));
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
      className="h-full w-1 shrink-0 cursor-col-resize pointer-coarse:relative pointer-coarse:z-10 pointer-coarse:-ml-3 pointer-coarse:w-6 touch-none transition-colors hover:bg-primary/50 focus-visible:bg-primary focus-visible:outline-hidden active:bg-primary"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stop}
      onLostPointerCapture={stop}
      onDoubleClick={() => setColumnWidth(column, null)}
      onKeyDown={handleKeyDown}
    />
  );
}
