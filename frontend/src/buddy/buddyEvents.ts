/**
 * Browser-local fan-out of app happenings the desktop buddy can announce. The
 * realtime WS handlers emit; the buddy (when shown) listens. Emitting with no
 * listener is a no-op, so the app pays nothing when the buddy is off.
 */
export type BuddyEvent =
  | {
      kind: 'new-node';
      /** Number of first-ever-seen nodes in this (server-batched) event. */
      count: number;
      publicKey: string | null;
      name: string | null;
    }
  | { kind: 'radio'; state: 'connected' | 'disconnected' | 'paused' }
  | { kind: 'dm'; publicKey: string; senderName: string | null }
  /** An own direct message got no ACK after all retries, in a chat that is not on screen. */
  | { kind: 'send-failed'; publicKey: string; name: string | null }
  | {
      kind: 'mention';
      channelKey: string;
      messageId: number;
      senderName: string | null;
    }
  /** A received distress call that raises an alarm (Distress alerts). Said even in quiet hours. */
  | {
      kind: 'distress';
      eventId: number;
      messageId: number | null;
      msgType: 'PRIV' | 'CHAN';
      conversationKey: string;
      senderName: string | null;
      /** MECP severity (0 MAYDAY, 1 URGENT); null for FieldMesh and keyword alerts. */
      severity: number | null;
      distressKind: 'mecp' | 'fieldmesh' | 'keyword';
    }
  /** Node watch raised a condition for a watched node, or a silent one is back. */
  | {
      kind: 'node-watch';
      phase: 'fired' | 'cleared';
      watchKind: 'silent' | 'battery' | 'snr';
      publicKey: string;
      name: string | null;
      /** silent: hours since heard; battery: volts; snr: drop in dB. */
      value: number | null;
      detail: Record<string, number | null>;
      /** The back note: when the node was heard again (unix seconds). */
      clearValue: number | null;
    }
  /** Route watch: a watched route turned bad after being healthy, or is healthy again. */
  | {
      kind: 'route-watch';
      phase: 'fired' | 'cleared';
      state: 'healthy' | 'unhealthy' | 'no_coverage';
      routeId: number;
      name: string | null;
      /** Matching packets in the window when it turned bad. */
      matched: number | null;
      /** Matching packets in the window when it was healthy again. */
      clearMatched: number | null;
      /** Route nodes not heard as a hop (no coverage), comma separated. */
      missing: string;
    };

const EVENT_NAME = 'rtfm:buddy';

export function emitBuddyEvent(event: BuddyEvent): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<BuddyEvent>(EVENT_NAME, { detail: event }));
}

export function subscribeBuddyEvents(handler: (event: BuddyEvent) => void): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<BuddyEvent>).detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
