import type { NodeWatchEventPayload } from '../types';

/**
 * Browser-local fan-out for Node watch: the WS `node_watch` event (a condition
 * raised or cleared) and this tab's own watch changes (payload null). The
 * contact page section and the Watched nodes list listen and reload.
 */
const EVENT_NAME = 'rtfm:node-watch';

export function emitNodeWatchEvent(payload: NodeWatchEventPayload | null): void {
  window.dispatchEvent(
    new CustomEvent<NodeWatchEventPayload | null>(EVENT_NAME, { detail: payload })
  );
}

export function subscribeNodeWatchEvents(
  handler: (payload: NodeWatchEventPayload | null) => void
): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<NodeWatchEventPayload | null>).detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
