import { useSyncExternalStore } from 'react';

import { api } from '../api';
import type { DmOutboxItem } from '../types';

/**
 * The DM outbox ("Send later") as this tab knows it: loaded from
 * `/api/dm-outbox` and replaced by every WS `dm_outbox` event, which carries
 * the whole list.
 */
let items: DmOutboxItem[] = [];
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function snapshot(): DmOutboxItem[] {
  return items;
}

export function setDmOutboxItems(next: DmOutboxItem[]): void {
  items = next;
  for (const listener of listeners) listener();
}

export function getDmOutboxItems(): DmOutboxItem[] {
  return items;
}

/** Fetch the outbox from the server; a failure keeps what is known. */
export async function loadDmOutbox(): Promise<void> {
  try {
    setDmOutboxItems(await api.getDmOutbox());
  } catch (err) {
    console.error('Failed to load the DM outbox:', err);
  }
}

export function useDmOutboxItems(): DmOutboxItem[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
