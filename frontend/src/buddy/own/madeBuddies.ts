import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { MadeBuddy } from '../../types';
import { decodeEvCustomBuddy, encodeEvCustomBuddy, type EvCustomBuddy } from './evEditor';

/**
 * Buddies made in the character editor live on the server (`/api/buddies/made`),
 * so every browser of an install has them. The server keeps each one as the
 * editor's share code; this turns the codes into buddies and drops what does
 * not read as one.
 */

export interface MadeBuddyEntry {
  /** Its id on the server. */
  id: string;
  buddy: EvCustomBuddy;
}

/** Fired on `window` after a made buddy was saved or deleted in this browser. */
export const MADE_BUDDIES_CHANGE_EVENT = 'rtfm-made-buddies-change';

const read = (rows: MadeBuddy[]): MadeBuddyEntry[] =>
  rows.flatMap((row) => {
    const buddy = decodeEvCustomBuddy(row.code);
    // The name column is what the server lists; the code agrees with it after a save.
    return buddy ? [{ id: row.id, buddy: { ...buddy, name: row.name } }] : [];
  });

export async function listMadeBuddies(): Promise<MadeBuddyEntry[]> {
  return read(await api.listMadeBuddies());
}

export async function findMadeBuddy(id: string): Promise<MadeBuddyEntry | null> {
  try {
    return (await listMadeBuddies()).find((entry) => entry.id === id) ?? null;
  } catch {
    return null;
  }
}

const changed = () => window.dispatchEvent(new Event(MADE_BUDDIES_CHANGE_EVENT));

/** Store a buddy: a new one without `id`, else the one with that id. */
export async function saveMadeBuddy(buddy: EvCustomBuddy, id?: string): Promise<MadeBuddyEntry> {
  const code = encodeEvCustomBuddy(buddy);
  const row = id
    ? await api.saveMadeBuddy(id, buddy.name, code)
    : await api.createMadeBuddy(buddy.name, code);
  changed();
  return read([row])[0] ?? { id: row.id, buddy };
}

export async function deleteMadeBuddy(id: string): Promise<void> {
  await api.deleteMadeBuddy(id);
  changed();
}

/** The made buddies, kept up to date while the component is mounted. */
export function useMadeBuddies(): MadeBuddyEntry[] {
  const [entries, setEntries] = useState<MadeBuddyEntry[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      listMadeBuddies()
        .then((list) => {
          if (live) setEntries(list);
        })
        .catch(() => {
          // No list (offline, old backend): the family is still there to pick.
        });
    };
    load();
    window.addEventListener(MADE_BUDDIES_CHANGE_EVENT, load);
    return () => {
      live = false;
      window.removeEventListener(MADE_BUDDIES_CHANGE_EVENT, load);
    };
  }, []);
  return entries;
}
