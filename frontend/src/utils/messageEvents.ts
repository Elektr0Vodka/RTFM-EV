import type { Message, MessagePath } from '../types';

/**
 * Browser-local fan-out of live message changes for views that follow
 * messages outside the open chat (MeshDeck). `useRealtimeAppState` emits these
 * after its own handling, so a blocked sender's message never gets here.
 * Subscribers match in memory; nothing reads the database per event.
 */
export type LiveMessageEvent =
  | { kind: 'message'; message: Message }
  | { kind: 'acked'; messageId: number; ackCount: number; paths?: MessagePath[] }
  | { kind: 'deleted'; messageId: number }
  | { kind: 'spam'; messageIds: number[]; spam: boolean; duplicate?: boolean }
  /** The WebSocket came back: events sent while it was down are gone, so refetch. */
  | { kind: 'reconnected' };

const EVENT_NAME = 'rtfm:live-message';

export function emitLiveMessageEvent(event: LiveMessageEvent): void {
  window.dispatchEvent(new CustomEvent<LiveMessageEvent>(EVENT_NAME, { detail: event }));
}

export function subscribeLiveMessageEvents(handler: (event: LiveMessageEvent) => void): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<LiveMessageEvent>).detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
