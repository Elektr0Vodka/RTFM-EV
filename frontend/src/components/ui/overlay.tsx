import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';

import { cn } from '@/lib/utils';
import { useDismiss } from '../../hooks/useDismiss';

/**
 * The shared mechanics of the dropdown menu and the popover: open state, the
 * trigger's ARIA, closing on Escape and a press outside, focus back to the
 * trigger, and keeping the panel on screen. The panel is drawn in place (under
 * a `relative` wrapper), not in a portal, so it stacks and scrolls like the
 * hand-built panels it replaces.
 */

export type OverlayKind = 'menu' | 'dialog';
type FocusRequest = 'first' | 'last' | null;

interface OverlayContextValue {
  kind: OverlayKind;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Close and put focus back on the trigger (Escape, a chosen item). */
  closeAndReturn: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  contentRef: React.RefObject<HTMLDivElement | null>;
  contentId: string;
  focusRequest: React.RefObject<FocusRequest>;
}

const OverlayContext = React.createContext<OverlayContextValue | null>(null);

export function useOverlay(component: string): OverlayContextValue {
  const ctx = React.useContext(OverlayContext);
  if (!ctx) throw new Error(`${component} must be used inside its Root`);
  return ctx;
}

export function composeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (node) => {
    for (const ref of refs) {
      if (typeof ref === 'function') ref(node);
      else if (ref) (ref as React.RefObject<T | null>).current = node;
    }
  };
}

export const MENU_ITEM_SELECTOR =
  '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]';

/** The items of a menu that keyboard focus may land on. */
export function menuItems(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR)).filter(
    (item) => item.getAttribute('aria-disabled') !== 'true' && !item.hasAttribute('disabled')
  );
}

/**
 * Arrow keys, Home and End move focus between the items of a menu, wrapping
 * at the ends. Returns true when it handled the key.
 */
export function moveMenuFocus(container: HTMLElement | null, key: string): boolean {
  const items = menuItems(container);
  if (items.length === 0) return false;
  const index = items.indexOf(document.activeElement as HTMLElement);
  let next: number;
  if (key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % items.length;
  else if (key === 'ArrowUp')
    next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = items.length - 1;
  else return false;
  items[next].focus();
  return true;
}

export interface OverlayRootProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Classes of the wrapper that holds trigger and panel. Default `relative`. */
  className?: string;
  /** Presses that count as outside. Touch-first panels add `touchstart`. */
  outsideEvents?: ('mousedown' | 'touchstart' | 'pointerdown')[];
  children: React.ReactNode;
  ref?: React.Ref<HTMLDivElement>;
}

export function OverlayRoot({
  kind,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className = 'relative',
  outsideEvents,
  children,
  ref,
}: OverlayRootProps & { kind: OverlayKind }) {
  const [uncontrolled, setUncontrolled] = React.useState(defaultOpen);
  const open = openProp ?? uncontrolled;
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const focusRequest = React.useRef<FocusRequest>(null);
  const contentId = React.useId();

  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (openProp === undefined) setUncontrolled(next);
      onOpenChangeRef.current?.(next);
    },
    [openProp]
  );
  const closeAndReturn = React.useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, [setOpen]);

  useDismiss({
    enabled: open,
    // The panel too: it may be drawn in a portal (the sidebar rail's flyouts).
    inside: [rootRef, contentRef],
    outsideEvents,
    onDismiss: (reason) => (reason === 'escape' ? closeAndReturn() : setOpen(false)),
  });

  const value = React.useMemo(
    () => ({
      kind,
      open,
      setOpen,
      closeAndReturn,
      triggerRef,
      contentRef,
      contentId,
      focusRequest,
    }),
    [kind, open, setOpen, closeAndReturn, contentId]
  );

  return (
    <OverlayContext.Provider value={value}>
      <div ref={composeRefs(ref, rootRef)} className={className}>
        {children}
      </div>
    </OverlayContext.Provider>
  );
}

export type OverlayTriggerProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Use the single child element as the trigger instead of a new button. */
  asChild?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
};

export function OverlayTrigger({
  asChild,
  onClick,
  onKeyDown,
  ref,
  ...props
}: OverlayTriggerProps) {
  const ctx = useOverlay('Trigger');
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      ref={composeRefs(ref, ctx.triggerRef as React.Ref<HTMLButtonElement>)}
      type={asChild ? undefined : 'button'}
      aria-haspopup={ctx.kind}
      aria-expanded={ctx.open}
      aria-controls={ctx.open ? ctx.contentId : undefined}
      {...props}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        // detail 0: Enter or Space, so focus goes into an opening menu.
        ctx.focusRequest.current = !ctx.open && event.detail === 0 ? 'first' : null;
        ctx.setOpen(!ctx.open);
      }}
      onKeyDown={(event: React.KeyboardEvent<HTMLButtonElement>) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || ctx.kind !== 'menu') return;
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const where = event.key === 'ArrowDown' ? 'first' : 'last';
        if (ctx.open) {
          moveMenuFocus(ctx.contentRef.current, where === 'first' ? 'Home' : 'End');
        } else {
          ctx.focusRequest.current = where;
          ctx.setOpen(true);
        }
      }}
    />
  );
}

/** Space kept between a panel and the edge of the screen. */
const EDGE_PX = 8;

/**
 * How far a panel must move sideways to stay on screen. Panels are placed with
 * classes (`right-0`, `left-0`); on a narrow phone such a panel can stick out,
 * and this pulls it back in.
 */
function useStayOnScreen(ref: React.RefObject<HTMLDivElement | null>, open: boolean): number {
  const [shift, setShift] = React.useState(0);
  const shiftRef = React.useRef(0);
  React.useLayoutEffect(() => {
    if (!open) {
      shiftRef.current = 0;
      setShift(0);
      return;
    }
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0) return;
      const left = rect.left - shiftRef.current;
      const right = left + rect.width;
      const width = window.innerWidth;
      let next = 0;
      if (rect.width > width - EDGE_PX * 2 || left < EDGE_PX) next = EDGE_PX - left;
      else if (right > width - EDGE_PX) next = width - EDGE_PX - right;
      next = Math.round(next);
      if (next !== shiftRef.current) {
        shiftRef.current = next;
        setShift(next);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, ref]);
  return shift;
}

export type OverlayContentProps = React.HTMLAttributes<HTMLDivElement> & {
  ref?: React.Ref<HTMLDivElement>;
};

export function OverlayContent({
  baseClassName,
  className,
  style,
  onKeyDown,
  ref,
  children,
  ...props
}: OverlayContentProps & { baseClassName: string }) {
  const ctx = useOverlay('Content');
  const shift = useStayOnScreen(ctx.contentRef, ctx.open);

  React.useEffect(() => {
    if (!ctx.open) return;
    const where = ctx.focusRequest.current;
    ctx.focusRequest.current = null;
    if (where && ctx.kind === 'menu') {
      moveMenuFocus(ctx.contentRef.current, where === 'first' ? 'Home' : 'End');
    }
  }, [ctx.open, ctx.kind, ctx.contentRef, ctx.focusRequest]);

  if (!ctx.open) return null;
  return (
    <div
      ref={composeRefs(ref, ctx.contentRef)}
      id={ctx.contentId}
      role={ctx.kind}
      tabIndex={-1}
      className={cn(baseClassName, 'outline-hidden', className)}
      style={shift ? { ...style, translate: `${shift}px 0` } : style}
      {...props}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.defaultPrevented || ctx.kind !== 'menu') return;
        if (event.key === 'Tab') {
          ctx.setOpen(false);
          return;
        }
        if (moveMenuFocus(ctx.contentRef.current, event.key)) event.preventDefault();
      }}
    >
      {children}
    </div>
  );
}
