import { useCallback, useSyncExternalStore } from 'react';

// "Newest first" or "Oldest first" for the time-ordered lists outside the chat
// (Mentions, Bookmarks, Message Search, Spam Guard, contact history, fleet log).
// One choice per list, per browser (localStorage), like the chat list sort. The
// default is what each list always did: newest first. The chat itself, MeshDeck
// and the Packets pages keep their own order setting.

export type ListOrder = 'newest' | 'oldest';

/** The lists that have the choice; the id is part of the storage key. */
export type ListOrderId =
  | 'mentions'
  | 'bookmarks'
  | 'bookmarks-chat'
  | 'search'
  | 'spam-messages'
  | 'spam-held'
  | 'spam-activity'
  | 'contact-positions'
  | 'contact-beacons'
  | 'contact-tracker-fixes'
  | 'fleet-log';

export const DEFAULT_LIST_ORDER: ListOrder = 'newest';
const CHANGE_EVENT = 'rtfm-list-order-change';

export function listOrderKey(id: ListOrderId): string {
  return `rtfm-list-order-${id}`;
}

export function getSavedListOrder(id: ListOrderId): ListOrder {
  try {
    return localStorage.getItem(listOrderKey(id)) === 'oldest' ? 'oldest' : DEFAULT_LIST_ORDER;
  } catch {
    return DEFAULT_LIST_ORDER;
  }
}

export function setSavedListOrder(id: ListOrderId, order: ListOrder): void {
  try {
    if (order === DEFAULT_LIST_ORDER) localStorage.removeItem(listOrderKey(id));
    else localStorage.setItem(listOrderKey(id), order);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/** The saved order of one list and its setter, re-read when it changes. */
export function useListOrder(id: ListOrderId): [ListOrder, (order: ListOrder) => void] {
  const order = useSyncExternalStore(
    subscribe,
    () => getSavedListOrder(id),
    () => DEFAULT_LIST_ORDER
  );
  const setOrder = useCallback((next: ListOrder) => setSavedListOrder(id, next), [id]);
  return [order, setOrder];
}

/** Items held newest first, in the shown order (a copy; the input is left alone). */
export function inListOrder<T>(itemsNewestFirst: readonly T[], order: ListOrder): T[] {
  return order === 'oldest' ? [...itemsNewestFirst].reverse() : [...itemsNewestFirst];
}
