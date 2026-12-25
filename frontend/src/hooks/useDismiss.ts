import { useEffect, useRef, type RefObject } from 'react';

export type DismissReason = 'escape' | 'outside';

type Inside = RefObject<HTMLElement | null> | HTMLElement | null | undefined;

export interface DismissOptions {
  /** Listen only while this is true (the layer is open). */
  enabled: boolean;
  onDismiss: (reason: DismissReason) => void;
  /** A press inside any of these does not count as outside. */
  inside: Inside[];
  /** Close on Escape. Default true. */
  escape?: boolean;
  /** Close on a press outside. Default true. */
  outside?: boolean;
  /** Which presses count. Default mousedown; touch-first panels add touchstart. */
  outsideEvents?: ('mousedown' | 'touchstart' | 'pointerdown')[];
  /** Also see presses that what was pressed keeps to itself (`stopPropagation`).
   *  Default false. */
  outsideCapture?: boolean;
  /** Ignore an Escape another layer already handled (`defaultPrevented`, as a
   *  Radix dialog above this layer does). Default false. */
  skipHandledEscape?: boolean;
}

const DEFAULT_EVENTS: DismissOptions['outsideEvents'] = ['mousedown'];

function element(item: Inside): HTMLElement | null {
  if (!item) return null;
  return item instanceof HTMLElement ? item : item.current;
}

/**
 * Closes an overlay on Escape or a press outside it.
 *
 * The listeners sit on `document` in the bubble phase, the same place the
 * hand-written copies this replaces used. That keeps the Escape order the app
 * already has: a Radix dialog listens in the capture phase and closes first, and
 * a panel that stops an Escape keydown on itself (the buddy tour) keeps the
 * layers below it open.
 */
export function useDismiss({
  enabled,
  onDismiss,
  inside,
  escape = true,
  outside = true,
  outsideEvents = DEFAULT_EVENTS,
  outsideCapture = false,
  skipHandledEscape = false,
}: DismissOptions): void {
  const latest = useRef({ onDismiss, inside });
  latest.current = { onDismiss, inside };
  const eventsKey = (outsideEvents ?? []).join(',');

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (skipHandledEscape && event.defaultPrevented) return;
      latest.current.onDismiss('escape');
    };
    const onPress = (event: Event) => {
      const target = event.target as Node | null;
      if (target && latest.current.inside.some((item) => element(item)?.contains(target))) return;
      latest.current.onDismiss('outside');
    };
    const events = eventsKey ? eventsKey.split(',') : [];
    if (escape) document.addEventListener('keydown', onKeyDown);
    if (outside) {
      for (const name of events) document.addEventListener(name, onPress, outsideCapture);
    }
    return () => {
      if (escape) document.removeEventListener('keydown', onKeyDown);
      if (outside) {
        for (const name of events) document.removeEventListener(name, onPress, outsideCapture);
      }
    };
  }, [enabled, escape, outside, eventsKey, outsideCapture, skipHandledEscape]);
}
