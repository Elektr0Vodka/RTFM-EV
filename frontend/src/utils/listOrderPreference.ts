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

// Sort-by choice for the lists that page on the server (Mentions, Bookmarks and
// Message Search). `time` is the default and keeps the Newest/Oldest switch; the
// other keys order by a name, with an A to Z / Z to A direction of their own.

export type ListSort = 'time' | 'message' | 'conversation' | 'sender';
export type NameDirection = 'asc' | 'desc';
/** What the server's `order` parameter takes: time lists use newest/oldest, name sorts asc/desc. */
export type ListOrderParam = ListOrder | NameDirection;

export const isNameSort = (sort: ListSort): boolean => sort === 'conversation' || sort === 'sender';

const SORT_EVENT = 'rtfm-list-sort-change';
const sortKey = (id: ListOrderId) => `rtfm-list-sort-${id}`;
const dirKey = (id: ListOrderId) => `rtfm-list-dir-${id}`;
const SORTS: readonly ListSort[] = ['time', 'message', 'conversation', 'sender'];

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(SORT_EVENT));
}

function subscribeSort(onChange: () => void): () => void {
  window.addEventListener(SORT_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(SORT_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export interface ListSortState {
  sort: ListSort;
  /** What to send as the server's `order` parameter. */
  order: ListOrderParam;
  /** The Newest/Oldest direction (time sorts). */
  timeOrder: ListOrder;
  /** The A to Z / Z to A direction (name sorts). */
  nameDirection: NameDirection;
  setSort: (sort: ListSort) => void;
  setTimeOrder: (order: ListOrder) => void;
  setNameDirection: (direction: NameDirection) => void;
}

/**
 * Sort key and direction of one list, per browser. A saved key the list does not
 * offer falls back to `time`.
 */
export function useListSortState(id: ListOrderId, allowed: readonly ListSort[]): ListSortState {
  const rawSort = useSyncExternalStore(
    subscribeSort,
    () => readRaw(sortKey(id)),
    () => null
  );
  const rawDir = useSyncExternalStore(
    subscribeSort,
    () => readRaw(dirKey(id)),
    () => null
  );
  const [timeOrder, setTimeOrderRaw] = useListOrder(id);
  const sort: ListSort =
    SORTS.includes(rawSort as ListSort) && allowed.includes(rawSort as ListSort)
      ? (rawSort as ListSort)
      : 'time';
  const nameDirection: NameDirection = rawDir === 'desc' ? 'desc' : 'asc';
  const setSort = useCallback(
    (next: ListSort) => writeRaw(sortKey(id), next === 'time' ? null : next),
    [id]
  );
  const setNameDirection = useCallback(
    (next: NameDirection) => writeRaw(dirKey(id), next === 'asc' ? null : next),
    [id]
  );
  return {
    sort,
    order: isNameSort(sort) ? nameDirection : timeOrder,
    timeOrder,
    nameDirection,
    setSort,
    setTimeOrder: setTimeOrderRaw,
    setNameDirection,
  };
}
