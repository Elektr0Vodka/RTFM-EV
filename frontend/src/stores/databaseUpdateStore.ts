import { useSyncExternalStore } from 'react';

/** Which step of a startup database migration the server reports. */
export interface DatabaseUpdate {
  step: number;
  total: number;
}

/**
 * Set while the server is up but still migrating its database. It then refuses
 * the WebSocket, and a browser does not say why, so `useWebSocket` asks
 * `/api/health` after every failed connection.
 */
let current: DatabaseUpdate | null = null;
const listeners = new Set<() => void>();

function setDatabaseUpdate(next: DatabaseUpdate | null): void {
  if (next?.step === current?.step && next?.total === current?.total) return;
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDatabaseUpdate(): DatabaseUpdate | null {
  return useSyncExternalStore(subscribe, () => current);
}

// Only the newest question counts: an answer that was still on its way when the
// WebSocket opened must not bring the notice back.
let asked = 0;

export function clearDatabaseUpdate(): void {
  asked += 1;
  setDatabaseUpdate(null);
}

export async function checkDatabaseUpdate(): Promise<void> {
  asked += 1;
  const question = asked;
  let next: DatabaseUpdate | null = null;
  try {
    const response = await fetch('./api/health', { cache: 'no-store' });
    const body = response.ok ? await response.json() : null;
    if (body?.status === 'migrating' && body.migration) {
      next = { step: body.migration.step, total: body.migration.total };
    }
  } catch {
    // No answer at all: the server is stopped, which is not an update.
  }
  if (question === asked) setDatabaseUpdate(next);
}
