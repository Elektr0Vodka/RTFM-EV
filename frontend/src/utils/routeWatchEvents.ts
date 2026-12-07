import type { RouteWatchEventPayload } from '../types';

/**
 * Browser-local fan-out for Route watch: the WS `route_watch` event (an alert
 * raised or cleared) and this tab's own route changes (payload null). The
 * Route watch panel listens and reloads.
 */
const EVENT_NAME = 'rtfm:route-watch';

export function emitRouteWatchEvent(payload: RouteWatchEventPayload | null): void {
  window.dispatchEvent(
    new CustomEvent<RouteWatchEventPayload | null>(EVENT_NAME, { detail: payload })
  );
}

export function subscribeRouteWatchEvents(
  handler: (payload: RouteWatchEventPayload | null) => void
): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<RouteWatchEventPayload | null>).detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
