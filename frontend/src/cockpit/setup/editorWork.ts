/**
 * What the cockpit editor is waiting for, kept outside the component: an
 * editor that is closed and opened again while the server answers still
 * knows a save or delete is under way, and does not start a second one.
 */
import { useSyncExternalStore } from 'react';

let busy = false;
let picks = 0;
const listeners = new Set<() => void>();

function setBusy(next: boolean): void {
  busy = next;
  for (const listener of [...listeners]) listener();
}

/** Run one save or delete. Returns false, and runs nothing, while another is under way. */
export async function oneAtATime(work: () => Promise<void>): Promise<boolean> {
  if (busy) return false;
  setBusy(true);
  try {
    await work();
  } finally {
    setBusy(false);
  }
  return true;
}

/** Whether a save or delete is under way, in any editor of this page. */
export function useEditorBusy(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => busy
  );
}

/** Another cockpit was picked from the list. */
export function notePick(): void {
  picks += 1;
}

/**
 * How often a cockpit was picked so far. An answer to a save that began at
 * another count belongs to a cockpit that is no longer the one on screen.
 */
export function pickCount(): number {
  return picks;
}
