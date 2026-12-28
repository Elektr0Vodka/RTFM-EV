import { useSyncExternalStore } from 'react';

import { startOfLocalDay } from '../utils/dayLabel';

// One shared clock that ticks once a minute while anything subscribes, for
// relative times ("5m") that must move on without a timer per row.

const TICK_MS = 60_000;
let now = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

function snapshot(): number {
  return now;
}

/** Date.now(), refreshed once a minute. */
export function useMinuteNow(): number {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

const today = () => startOfLocalDay(Date.now());

/** Local midnight of today in ms. Renders again when the day changes, not every minute. */
export function useToday(): number {
  return useSyncExternalStore(subscribe, today, today);
}
