/**
 * One fetch per data source, shared by every card that needs it.
 *
 * Cards that call `useSharedQuery` with the same key share one in-flight
 * request, one cached value and one refresh timer. The timer and the cache
 * entry go away when the last card using the key unmounts.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { isAbortError } from '../../../api';
import { setVisibleInterval } from '../../../utils/visibleInterval';

export interface SharedQueryState<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

export interface SharedQueryOptions {
  /** Refetch every this many ms while anything is subscribed. */
  refreshMs?: number;
}

type Fetcher = (signal: AbortSignal) => Promise<unknown>;

interface Entry {
  state: SharedQueryState<unknown>;
  listeners: Set<() => void>;
  fetcher: Fetcher;
  refreshMs: number | undefined;
  /** Stops the refresh timer (paused while the page is hidden). */
  stopTimer: (() => void) | undefined;
  controller: AbortController | undefined;
  inFlight: boolean;
}

const IDLE: SharedQueryState<never> = { data: undefined, error: undefined, loading: false };
const LOADING: SharedQueryState<never> = { data: undefined, error: undefined, loading: true };

const entries = new Map<string, Entry>();

function setState(entry: Entry, next: SharedQueryState<unknown>): void {
  entry.state = next;
  for (const listener of entry.listeners) listener();
}

function run(entry: Entry): void {
  if (entry.inFlight) return;
  entry.inFlight = true;
  const controller = new AbortController();
  entry.controller = controller;
  let request: Promise<unknown>;
  try {
    request = Promise.resolve(entry.fetcher(controller.signal));
  } catch (error) {
    // A fetcher that throws before returning a promise is an error, not a crash.
    request = Promise.reject(error);
  }
  request
    .then((data) => {
      if (!controller.signal.aborted) setState(entry, { data, error: undefined, loading: false });
    })
    .catch((error: unknown) => {
      if (controller.signal.aborted || isAbortError(error)) return;
      setState(entry, { data: entry.state.data, error, loading: false });
    })
    .finally(() => {
      entry.inFlight = false;
    });
}

function startTimer(entry: Entry): void {
  entry.stopTimer?.();
  entry.stopTimer =
    entry.refreshMs && entry.refreshMs > 0
      ? setVisibleInterval(() => run(entry), entry.refreshMs)
      : undefined;
}

function subscribe(
  key: string,
  fetcher: Fetcher,
  refreshMs: number | undefined,
  listener: () => void
): () => void {
  let entry = entries.get(key);
  if (!entry) {
    entry = {
      state: LOADING,
      listeners: new Set(),
      fetcher,
      refreshMs,
      stopTimer: undefined,
      controller: undefined,
      inFlight: false,
    };
    entries.set(key, entry);
  }
  const current = entry;
  current.listeners.add(listener);
  if (current.listeners.size === 1) {
    run(current);
    startTimer(current);
  } else if (refreshMs && (!current.refreshMs || refreshMs < current.refreshMs)) {
    // The fastest refresh any subscriber asked for wins.
    current.refreshMs = refreshMs;
    startTimer(current);
  }
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size > 0) return;
    current.stopTimer?.();
    current.stopTimer = undefined;
    current.controller?.abort();
    if (entries.get(key) === current) entries.delete(key);
  };
}

/** Fetch every query that is in use again (the dashboard Refresh button). Data stays until the answer lands. */
export function refetchAllSharedQueries(): void {
  for (const entry of entries.values()) {
    if (entry.listeners.size > 0) run(entry);
  }
}

/** Fetch one query again if it is in use. Data stays until the answer lands. */
export function refetchSharedQuery(key: string): void {
  const entry = entries.get(key);
  if (entry && entry.listeners.size > 0) run(entry);
}

export function useSharedQuery<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  opts?: SharedQueryOptions
): SharedQueryState<T> {
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });
  const refreshMs = opts?.refreshMs;

  const subscribeKey = useCallback(
    (listener: () => void) => {
      if (key === null) return () => undefined;
      return subscribe(key, (signal) => fetcherRef.current(signal), refreshMs, listener);
    },
    [key, refreshMs]
  );
  const getSnapshot = useCallback(
    () => (key === null ? IDLE : (entries.get(key)?.state ?? LOADING)),
    [key]
  );
  return useSyncExternalStore(subscribeKey, getSnapshot, getSnapshot) as SharedQueryState<T>;
}
