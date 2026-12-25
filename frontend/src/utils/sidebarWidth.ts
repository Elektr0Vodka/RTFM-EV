import { useSyncExternalStore } from 'react';

// Width of the expanded desktop sidebar, set by dragging its right edge. Per
// browser (localStorage): it depends on the screen in front of you. The rail and
// the phone drawer keep widths of their own.

export const SIDEBAR_WIDTH_KEY = 'remoteterm-sidebar-width';
export const SIDEBAR_WIDTH_DEFAULT = 240;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 480;

const CHANGE_EVENT = 'rtfm-sidebar-width-change';

const clamp = (width: number) =>
  Math.round(Math.min(SIDEBAR_WIDTH_MAX, Math.max(SIDEBAR_WIDTH_MIN, width)));

function getSavedSidebarWidth(): number {
  try {
    const width = Number.parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY) ?? '', 10);
    return Number.isNaN(width) ? SIDEBAR_WIDTH_DEFAULT : clamp(width);
  } catch {
    return SIDEBAR_WIDTH_DEFAULT;
  }
}

/** `null` goes back to the default width. */
export function setSidebarWidth(width: number | null): void {
  try {
    if (width === null) localStorage.removeItem(SIDEBAR_WIDTH_KEY);
    else localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamp(width)));
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

export function useSidebarWidth(): number {
  return useSyncExternalStore(subscribe, getSavedSidebarWidth, () => SIDEBAR_WIDTH_DEFAULT);
}
