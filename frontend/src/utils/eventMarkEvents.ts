/**
 * Browser-local fan-out for the Event log: an event or a category changed (the
 * WS `event_marks` event, this tab's own change, or a reconnect after which
 * something may have been missed). Listeners read again what they show.
 */
const EVENT_NAME = 'rtfm:event-marks';

export function eventMarksChanged(): void {
  window.dispatchEvent(new Event(EVENT_NAME));
}

export function subscribeEventMarksChanged(listener: () => void): () => void {
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
