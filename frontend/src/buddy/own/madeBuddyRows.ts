import { useEffect, useState } from 'react';
import { api } from '../../api';
import type { MadeBuddy } from '../../types';

/**
 * The made buddies as the server lists them: id, name and share code. Enough
 * for a picker, and free of the character system, so the settings page does
 * not pull it into the main bundle. `madeBuddies.ts` reads the codes.
 */

/** Fired on `window` after a made buddy was saved or deleted in this browser. */
export const MADE_BUDDIES_CHANGE_EVENT = 'rtfm-made-buddies-change';

/** The rows, kept up to date while the component is mounted. */
export function useMadeBuddyRows(): MadeBuddy[] {
  const [rows, setRows] = useState<MadeBuddy[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      // Started inside the promise, so a client without this call cannot throw here.
      Promise.resolve()
        .then(() => api.listMadeBuddies())
        .then((list) => {
          if (live) setRows(list);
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
  return rows;
}
