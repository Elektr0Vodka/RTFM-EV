/**
 * The current time in unix seconds, ticking every 30 s. One interval serves
 * every card that reads it and stops when the last one unmounts.
 */
import { useSyncExternalStore } from 'react';

const TICK_MS = 30_000;
let nowSec = Math.floor(Date.now() / 1000);
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    nowSec = Math.floor(Date.now() / 1000);
    timer = setInterval(() => {
      nowSec = Math.floor(Date.now() / 1000);
      for (const l of listeners) l();
    }, TICK_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const getSnapshot = () => nowSec;

export function useNowSec(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
