import { useSyncExternalStore } from 'react';

// Whether the "Report a bug" button shows in the top bar. Off by default and
// stored per browser (only the "on" state is saved).
const KEY = 'remoteterm-report-button';
const CHANGE_EVENT = 'remoteterm-report-button-change';

function getSaved(): boolean {
  try {
    return localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSavedReportButton(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(KEY, 'true');
    else localStorage.removeItem(KEY);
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

export function useReportButton(): boolean {
  return useSyncExternalStore(subscribe, getSaved, () => false);
}
