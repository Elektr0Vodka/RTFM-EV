import { useSyncExternalStore } from 'react';

// Whether long lists show the jump rail (components/ui/list-rail.tsx). On by
// default and stored per browser (only the "off" state is saved): it is about
// this screen and its pointer, not something to carry to another device.
export const LIST_RAIL_KEY = 'rtfm-list-rail';
const CHANGE_EVENT = 'rtfm-list-rail-change';

function getSaved(): boolean {
  try {
    return localStorage.getItem(LIST_RAIL_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSavedListRail(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(LIST_RAIL_KEY);
    else localStorage.setItem(LIST_RAIL_KEY, 'false');
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function useListRailEnabled(): boolean {
  return useSyncExternalStore(subscribe, getSaved, () => true);
}
