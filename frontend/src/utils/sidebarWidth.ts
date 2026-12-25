import { useSyncExternalStore } from 'react';

// Width of the expanded desktop sidebar, set by dragging its right edge. Per
// browser (localStorage): it depends on the screen in front of you. The rail and
// the phone drawer keep widths of their own.

export const SIDEBAR_WIDTH_KEY = 'remoteterm-sidebar-width';
export const SIDEBAR_WIDTH_DEFAULT = 240;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 480;
/** The share of the window the sidebar may take at most. */
const WINDOW_SHARE = 0.45;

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

const getMaxWidth = () => clamp(Math.floor(window.innerWidth * WINDOW_SHARE));

// Whether the handle is being dragged: the sidebar must then follow at once.
let resizing = false;

export function setSidebarResizing(next: boolean): void {
  resizing = next;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener('resize', onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener('resize', onChange);
  };
}

/** The width to draw: the saved one, within what this window allows. */
export function useSidebarWidth(): number {
  return useSyncExternalStore(
    subscribe,
    () => Math.min(getSavedSidebarWidth(), getMaxWidth()),
    () => SIDEBAR_WIDTH_DEFAULT
  );
}

export function useSidebarMaxWidth(): number {
  return useSyncExternalStore(subscribe, getMaxWidth, () => SIDEBAR_WIDTH_MAX);
}

export function useSidebarResizing(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => resizing,
    () => false
  );
}
