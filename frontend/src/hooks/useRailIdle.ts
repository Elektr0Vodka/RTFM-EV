import { useEffect, useState, type RefObject } from 'react';

export type RailIdle = 'awake' | 'faded' | 'gone';

export const RAIL_FADE_MS = 3_000;
export const RAIL_GONE_MS = 15_000;
/** While awake, a stream of pointer moves restarts the timers this often at most. */
const WAKE_THROTTLE_MS = 250;
const WAKE_EVENTS = ['pointermove', 'wheel', 'scroll', 'keydown', 'focusin'] as const;

/**
 * Fades a list's jump rail when nothing happens in the list or the rail, then
 * takes it away. Only those two wake it: in an app that is always in use,
 * movement anywhere would keep it up for good. `held` (the pointer or the
 * keyboard is on the rail) keeps it awake.
 */
export function useRailIdle(
  listRef: RefObject<HTMLElement | null>,
  railRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  held: boolean
): RailIdle {
  const [idle, setIdle] = useState<RailIdle>('awake');
  useEffect(() => {
    if (!enabled) return;
    let fade = 0;
    let gone = 0;
    let last = -Infinity;
    const stop = () => {
      window.clearTimeout(fade);
      window.clearTimeout(gone);
    };
    const wake = () => {
      const now = Date.now();
      if (now - last < WAKE_THROTTLE_MS) return;
      last = now;
      stop();
      setIdle('awake');
      if (held || document.hidden) return;
      fade = window.setTimeout(() => {
        last = -Infinity;
        setIdle('faded');
      }, RAIL_FADE_MS);
      gone = window.setTimeout(() => setIdle('gone'), RAIL_GONE_MS);
    };
    const onVisibility = () => {
      last = -Infinity;
      if (document.hidden) stop();
      else wake();
    };
    const targets = [listRef.current, railRef.current];
    for (const target of targets) {
      for (const name of WAKE_EVENTS) target?.addEventListener(name, wake, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibility);
    wake();
    return () => {
      stop();
      for (const target of targets) {
        for (const name of WAKE_EVENTS) target?.removeEventListener(name, wake);
      }
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [listRef, railRef, enabled, held]);
  return idle;
}
