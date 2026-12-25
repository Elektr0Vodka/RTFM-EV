import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

import { cn } from '@/lib/utils';
import { useDismiss } from '../../hooks/useDismiss';

const MARGIN = 8;
const GAP = 4;

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * A small panel beside `anchor` that is not cut off by the card the chart sits
 * in: it is drawn at the end of the page (or of the dialog around the chart, so
 * the focus trap and the press outside of that dialog count it as inside).
 */
export function AnchoredPanel({
  anchor,
  label,
  onDismiss,
  focus = false,
  interactive = true,
  className,
  children,
  ...rest
}: {
  anchor: HTMLElement;
  /** Accessible name; the panel is a non-modal dialog. */
  label: string;
  onDismiss: () => void;
  /** Move the focus into the panel when it opens, and back when Escape closes it. */
  focus?: boolean;
  /** Off for a card that only shows something while the pointer is on its anchor. */
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
  'data-testid'?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const host = anchor.closest<HTMLElement>('[role="dialog"]') ?? document.body;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useLayoutEffect(() => {
    const place = () => {
      const panel = ref.current;
      if (!panel) return;
      if (!anchor.isConnected) {
        dismiss.current();
        return;
      }
      // A dialog with a transform is what `fixed` counts from, so measure where
      // 0,0 ends up and correct for that.
      // With less motion asked for, the app gives everything a very short
      // transition, and a box in transition still measures where it was.
      panel.style.setProperty('transition', 'none', 'important');
      panel.style.left = '0px';
      panel.style.top = '0px';
      const zero = panel.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      const left = Math.max(
        MARGIN,
        Math.min(a.left + a.width / 2 - zero.width / 2, window.innerWidth - zero.width - MARGIN)
      );
      let top = a.bottom + GAP;
      if (top + zero.height > window.innerHeight - MARGIN) {
        const above = a.top - GAP - zero.height;
        top = above >= MARGIN ? above : Math.max(MARGIN, window.innerHeight - MARGIN - zero.height);
      }
      panel.style.left = `${left - zero.left}px`;
      panel.style.top = `${top - zero.top}px`;
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  });

  useEffect(() => {
    if (!focus) return;
    const panel = ref.current;
    const active = document.activeElement as HTMLElement | null;
    if (!panel?.contains(active)) returnTo.current = active;
    const first = panel?.querySelector<HTMLElement>('button, input, a[href]');
    (first ?? panel)?.focus();
  }, [focus]);

  // Escape closes only this panel. A dialog around the chart listens on the
  // document in the capture phase, so this has to be earlier still.
  useEffect(() => {
    if (!interactive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dismiss.current();
      returnTo.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [interactive]);

  useDismiss({
    enabled: interactive,
    escape: false,
    outsideEvents: ['mousedown', 'touchstart'],
    // The buttons on a chart keep their presses from it, so catch them earlier.
    outsideCapture: true,
    inside: [ref, anchor],
    onDismiss,
  });

  // It also closes when the focus goes elsewhere, as when a dialog opens: one
  // panel is open at a time, and Escape is for what is on top.
  useEffect(() => {
    if (!interactive) return;
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor.contains(target)) dismiss.current();
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [interactive, anchor]);

  return createPortal(
    <div
      ref={ref}
      role={interactive ? 'dialog' : undefined}
      aria-label={interactive ? label : undefined}
      aria-hidden={interactive ? undefined : true}
      tabIndex={-1}
      className={cn(
        'fixed z-50 w-64 max-w-[calc(100vw-1rem)] rounded-md border border-border bg-popover p-2 text-xs text-popover-foreground shadow-lg outline-hidden',
        interactive ? 'pointer-events-auto' : 'pointer-events-none',
        className
      )}
      // Portalled, but React events still bubble to the chart (pan, reset).
      onMouseDown={stop}
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={stop}
      {...rest}
    >
      {children}
    </div>,
    host
  );
}
