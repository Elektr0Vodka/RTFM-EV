import type { LanObserverEventPayload, LanPacketsEventPayload } from '../types';

/**
 * Browser-local fan-out of the WS events `lan_observer` (LAN Observers page) and
 * `lan_packets` (Packets page and packet details).
 */
function channel<Payload>(name: string) {
  return {
    emit: (payload: Payload): void => {
      window.dispatchEvent(new CustomEvent<Payload>(name, { detail: payload }));
    },
    subscribe: (handler: (payload: Payload) => void): (() => void) => {
      const listener = (event: Event) => handler((event as CustomEvent<Payload>).detail);
      window.addEventListener(name, listener);
      return () => window.removeEventListener(name, listener);
    },
  };
}

export const { emit: emitLanObserverEvent, subscribe: subscribeLanObserverEvents } =
  channel<LanObserverEventPayload>('rtfm:lan-observer');
export const { emit: emitLanPacketsEvent, subscribe: subscribeLanPacketsEvents } =
  channel<LanPacketsEventPayload>('rtfm:lan-packets');
