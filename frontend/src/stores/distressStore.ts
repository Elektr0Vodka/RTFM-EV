import { useSyncExternalStore } from 'react';

import type { DistressEvent, DistressEventPayload } from '../types';

/**
 * Distress alerts known to this tab: loaded from `/api/distress` and kept up to
 * date by the WS `distress` / `distress_ack` events. The banner reads the open
 * alarms, message rows read the alert of their message, and alarm listeners
 * (the siren) hear each new alert that should sound.
 */
export const MAX_DISTRESS_EVENTS = 500;

let events: DistressEvent[] = [];
let byMessageId = new Map<number, DistressEvent>();
let openAlarms: DistressEvent[] = [];
const listeners = new Set<() => void>();
const alarmListeners = new Set<(event: DistressEvent) => void>();
const arrivalListeners = new Set<(event: DistressEvent) => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function commit(next: DistressEvent[]): void {
  events = next
    .slice()
    .sort((a, b) => b.received_at - a.received_at || b.id - a.id)
    .slice(0, MAX_DISTRESS_EVENTS);
  byMessageId = new Map(
    events.filter((e) => e.message_id !== null).map((e) => [e.message_id as number, e])
  );
  openAlarms = events.filter((e) => e.alarm && e.acknowledged_at === null);
  for (const listener of listeners) listener();
}

/** An alert counts as open while it raises an alarm and nobody acknowledged it. */
export function isOpenAlarm(event: DistressEvent): boolean {
  return event.alarm && event.acknowledged_at === null;
}

/** Merge alerts from the API (by id; a newer copy replaces the old one). */
export function mergeDistressEvents(incoming: DistressEvent[]): void {
  if (incoming.length === 0) return;
  const known = new Map(events.map((e) => [e.id, e]));
  for (const event of incoming) known.set(event.id, event);
  commit([...known.values()]);
}

/** A WS `distress` event: store it and, when it should sound, tell the alarm listeners. */
export function recordDistressEvent(payload: DistressEventPayload): void {
  const { notify, ...event } = payload;
  const isNew = !events.some((e) => e.id === event.id);
  mergeDistressEvents([event]);
  if (isNew && notify) {
    for (const listener of alarmListeners) listener(event);
  }
  if (isNew && isOpenAlarm(event)) {
    for (const listener of arrivalListeners) listener(event);
  }
}

/**
 * Hear each open alarm at the moment it comes in, whether or not it sounds
 * here. Not for alerts that are read from the server afterwards, and not for
 * a change to one that was already known: for something that has to give way
 * when a call arrives (a layer that lies over the banner).
 */
export function subscribeDistressArrivals(handler: (event: DistressEvent) => void): () => void {
  arrivalListeners.add(handler);
  return () => {
    arrivalListeners.delete(handler);
  };
}

export function markDistressAcknowledged(ids: number[], at = Math.floor(Date.now() / 1000)): void {
  const wanted = new Set(ids);
  let changed = false;
  const next = events.map((e) => {
    if (!wanted.has(e.id) || e.acknowledged_at !== null) return e;
    changed = true;
    return { ...e, acknowledged_at: at };
  });
  if (changed) commit(next);
}

export function subscribeDistressAlarms(handler: (event: DistressEvent) => void): () => void {
  alarmListeners.add(handler);
  return () => {
    alarmListeners.delete(handler);
  };
}

export function getDistressEvents(): DistressEvent[] {
  return events;
}

export function resetDistressStore(): void {
  commit([]);
}

export function useOpenDistressAlarms(): DistressEvent[] {
  return useSyncExternalStore(subscribe, () => openAlarms);
}

export function useDistressForMessage(messageId: number): DistressEvent | undefined {
  return useSyncExternalStore(subscribe, () => byMessageId.get(messageId));
}
