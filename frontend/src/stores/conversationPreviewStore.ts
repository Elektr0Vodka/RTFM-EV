import { useCallback, useSyncExternalStore } from 'react';

import { api } from '../api';
import type { ConversationPreview } from '../types';
import { getStateKey } from '../utils/conversationState';
import { subscribeLiveMessageEvents, type LiveMessageEvent } from '../utils/messageEvents';

/**
 * The newest shown message of every conversation, for the chat list column.
 *
 * Kept outside React like `rawPacketStore`: a new message changes one entry,
 * and only the row that shows that conversation subscribes to it, so the
 * column does not redraw every row per message.
 *
 * Source: `GET /read-state/previews` once when the first column mounts, then
 * live `message` events from `useRealtimeAppState` (`utils/messageEvents.ts`).
 * Everything that changes which message is newest in a way a single event
 * cannot tell (a deletion, a spam flag, a hide filter, a reconnect) also
 * refetches the unread counts, and `useUnreadCounts` calls
 * `requestConversationPreviewRefresh` after each of those fetches. Nothing is
 * fetched while no column is mounted.
 */

const REFRESH_DEBOUNCE_MS = 250;

const previews = new Map<string, ConversationPreview>();
const keyListeners = new Map<string, Set<() => void>>();
let users = 0;
let stopFeed: (() => void) | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let loadVersion = 0;
// Keys a live event changed while a fetch was out: the fetch must not put an
// older message back over them.
let touchedDuringLoad: Set<string> | null = null;

function notify(key: string): void {
  const listeners = keyListeners.get(key);
  if (listeners) for (const listener of listeners) listener();
}

function isNewer(next: ConversationPreview, current: ConversationPreview | undefined): boolean {
  if (!current) return true;
  if (next.message_id === current.message_id) return true;
  if (next.received_at !== current.received_at) return next.received_at > current.received_at;
  return next.message_id > current.message_id;
}

function samePreview(a: ConversationPreview | undefined, b: ConversationPreview): boolean {
  return (
    !!a &&
    a.message_id === b.message_id &&
    a.text === b.text &&
    a.sender_name === b.sender_name &&
    a.outgoing === b.outgoing &&
    a.received_at === b.received_at
  );
}

function applyLiveEvent(event: LiveMessageEvent): void {
  if (event.kind !== 'message' || event.hidden) return;
  const msg = event.message;
  if (msg.type !== 'CHAN' && msg.type !== 'PRIV') return;
  const key = getStateKey(msg.type === 'CHAN' ? 'channel' : 'contact', msg.conversation_key);
  const next: ConversationPreview = {
    message_id: msg.id,
    text: msg.text,
    sender_name: msg.sender_name ?? null,
    outgoing: !!msg.outgoing,
    received_at: msg.received_at,
  };
  const current = previews.get(key);
  if (!isNewer(next, current) || samePreview(current, next)) return;
  previews.set(key, next);
  touchedDuringLoad?.add(key);
  notify(key);
}

async function load(): Promise<void> {
  const version = ++loadVersion;
  const touched = new Set<string>();
  touchedDuringLoad = touched;
  let data: Record<string, ConversationPreview>;
  try {
    data = (await api.getConversationPreviews()).previews ?? {};
  } catch (err) {
    console.error('Failed to load chat previews', err);
    return;
  } finally {
    if (touchedDuringLoad === touched) touchedDuringLoad = null;
  }
  if (version !== loadVersion) return;
  const changed: string[] = [];
  for (const key of previews.keys()) {
    if (!(key in data) && !touched.has(key)) {
      previews.delete(key);
      changed.push(key);
    }
  }
  for (const [key, next] of Object.entries(data)) {
    const current = previews.get(key);
    if (touched.has(key) && current && !isNewer(next, current)) continue;
    if (samePreview(current, next)) continue;
    previews.set(key, next);
    changed.push(key);
  }
  for (const key of changed) notify(key);
}

/** Keep the previews loaded and live while the caller is mounted. */
export function retainConversationPreviews(): () => void {
  users += 1;
  if (users === 1) {
    stopFeed = subscribeLiveMessageEvents(applyLiveEvent);
    void load();
  }
  return () => {
    users -= 1;
    if (users > 0) return;
    stopFeed?.();
    stopFeed = null;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
  };
}

/** Refetch soon (debounced). Does nothing while no chat list is mounted. */
export function requestConversationPreviewRefresh(): void {
  if (users === 0) return;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    if (users > 0) void load();
  }, REFRESH_DEBOUNCE_MS);
}

export function getConversationPreview(key: string): ConversationPreview | undefined {
  return previews.get(key);
}

/** One conversation's preview; re-renders only when that entry changes. */
export function useConversationPreview(key: string): ConversationPreview | undefined {
  const subscribe = useCallback(
    (listener: () => void) => {
      let set = keyListeners.get(key);
      if (!set) {
        set = new Set();
        keyListeners.set(key, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
        if (set.size === 0) keyListeners.delete(key);
      };
    },
    [key]
  );
  const snapshot = useCallback(() => previews.get(key), [key]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function resetConversationPreviewsForTests(): void {
  previews.clear();
  keyListeners.clear();
  users = 0;
  stopFeed?.();
  stopFeed = null;
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = null;
  loadVersion = 0;
  touchedDuringLoad = null;
}
