import { useSyncExternalStore } from 'react';

import { COCKPIT_INSTRUMENT_IDS, type CockpitInstrumentId } from '../cockpitSettings';
import { checkCockpit, type CockpitDocument } from './parseCockpit';

/**
 * The cockpit this browser shows: the one the app starts with (nothing
 * stored), or one the user set up. It is kept here, in this browser, so the
 * screensaver has it without asking the server and a wall screen and a phone
 * can each show their own. `id` names the saved cockpit it came from, when
 * there is one (`madeCockpits.ts`); the editor works on the copy kept here.
 *
 * What is stored is read through `checkCockpit` like any other cockpit file:
 * local storage can be written by hand.
 */
export const ACTIVE_COCKPIT_KEY = 'rtfm-cockpit-active';
export const ACTIVE_COCKPIT_EVENT = 'rtfm-cockpit-active-change';

export interface ActiveCockpit {
  /** The saved cockpit this is a copy of; null for one that is not saved. */
  id: string | null;
  /** The revision of that saved cockpit this copy started from: a save names it. */
  revision?: number;
  cockpit: CockpitDocument;
}

const ID = /^[0-9a-f]{1,64}$/;

let cached: { raw: string | null; active: ActiveCockpit | null } | null = null;

function readStored(): string | null {
  try {
    return localStorage.getItem(ACTIVE_COCKPIT_KEY);
  } catch {
    return null;
  }
}

/** The same object until the stored text changes, as `useSyncExternalStore` needs. */
export function getActiveCockpit(): ActiveCockpit | null {
  const raw = readStored();
  if (cached && cached.raw === raw) return cached.active;
  let active: ActiveCockpit | null = null;
  if (raw !== null) {
    try {
      const stored = JSON.parse(raw) as {
        id?: unknown;
        revision?: unknown;
        cockpit?: unknown;
      } | null;
      const result = checkCockpit(stored?.cockpit);
      if (result.ok) {
        const id = typeof stored?.id === 'string' && ID.test(stored.id) ? stored.id : null;
        const revision = stored?.revision;
        active = { id, cockpit: result.cockpit };
        if (
          id !== null &&
          typeof revision === 'number' &&
          Number.isSafeInteger(revision) &&
          revision > 0
        ) {
          active.revision = revision;
        }
      }
    } catch {
      active = null;
    }
  }
  cached = { raw, active };
  return active;
}

/** Show this cockpit; null goes back to the one the app starts with. */
export function setActiveCockpit(active: ActiveCockpit | null): void {
  try {
    if (active === null) localStorage.removeItem(ACTIVE_COCKPIT_KEY);
    else localStorage.setItem(ACTIVE_COCKPIT_KEY, JSON.stringify(active));
  } catch {
    /* blocked or full storage: the choice lasts until the page is closed */
    cached = { raw: readStored(), active };
  }
  if (cached && cached.raw !== readStored()) cached = null;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ACTIVE_COCKPIT_EVENT));
}

/** The instruments a cockpit starts with, before a cockpit file changes anything. */
const STARTING: readonly CockpitInstrumentId[] = ['scope', 'radio', 'chat', 'speed', 'node-facts'];

/**
 * The instruments that can be on screen with this cockpit: the ones it starts
 * with and the ones its file names. The settings show a switch for each.
 */
export function instrumentsOfCockpit(cockpit: CockpitDocument | null): CockpitInstrumentId[] {
  const named = new Set<string>(STARTING);
  for (const slot of Object.values(cockpit?.slots ?? {})) {
    for (const id of slot?.instruments ?? []) named.add(id);
  }
  return COCKPIT_INSTRUMENT_IDS.filter((id) => named.has(id));
}

function subscribe(listener: () => void): () => void {
  window.addEventListener(ACTIVE_COCKPIT_EVENT, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(ACTIVE_COCKPIT_EVENT, listener);
    window.removeEventListener('storage', listener);
  };
}

export function useActiveCockpit(): ActiveCockpit | null {
  return useSyncExternalStore(subscribe, getActiveCockpit);
}
