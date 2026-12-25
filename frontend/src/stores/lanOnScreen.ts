/**
 * Whether data from a LAN observer is on the screen. The optional report button can take
 * a screenshot for a public issue, so it is away while it is.
 */
import { useLayoutEffect, useSyncExternalStore } from 'react';

let shown = 0;
const listeners = new Set<() => void>();

function change(by: number): void {
  shown += by;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For whatever shows LAN data: marks it for as long as it is mounted and `active`. */
export function useMarkLanOnScreen(active = true): void {
  useLayoutEffect(() => {
    if (!active) return;
    change(1);
    return () => change(-1);
  }, [active]);
}

export function useLanOnScreen(): boolean {
  return useSyncExternalStore(subscribe, () => shown > 0);
}
