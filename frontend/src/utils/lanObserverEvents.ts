import type { LanObserverEventPayload } from '../types';

/** Browser-local fan-out of the WS `lan_observer` event to the LAN Observers page. */
const EVENT_NAME = 'rtfm:lan-observer';

export function emitLanObserverEvent(payload: LanObserverEventPayload): void {
  window.dispatchEvent(new CustomEvent<LanObserverEventPayload>(EVENT_NAME, { detail: payload }));
}

export function subscribeLanObserverEvents(
  handler: (payload: LanObserverEventPayload) => void
): () => void {
  const listener = (event: Event) => {
    handler((event as CustomEvent<LanObserverEventPayload>).detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
