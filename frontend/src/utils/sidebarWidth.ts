import { useLayoutEffect, useSyncExternalStore } from 'react';

// Widths of the two desktop side columns, each set by dragging its right edge:
// the expanded sidebar and the chat list column. Per browser (localStorage): it
// depends on the screen in front of you. The rail, the folded chat list and the
// phone drawer keep widths of their own.

export const SIDEBAR_WIDTH_KEY = 'remoteterm-sidebar-width';
export const SIDEBAR_WIDTH_DEFAULT = 240;
export const SIDEBAR_WIDTH_MIN = 200;
export const SIDEBAR_WIDTH_MAX = 480;
export const CHAT_LIST_WIDTH_KEY = 'remoteterm-chat-list-width';
export const CHAT_LIST_WIDTH_DEFAULT = 300;
export const CHAT_LIST_WIDTH_MIN = 240;
export const CHAT_LIST_WIDTH_MAX = 640;
/** What the two columns leave the conversation beside them. */
export const CHAT_PANE_MIN = 520;
/** The layout width of both drag handles together: wider for a finger. */
const handlesWidth = () => (window.matchMedia?.('(pointer: coarse)').matches ? 24 : 8);
/** What a folded column takes: the sidebar rail and the folded chat list. */
const FOLDED_WIDTH = 56;

export type SideColumn = 'sidebar' | 'chatlist';

export const SIDE_COLUMNS = {
  sidebar: {
    key: SIDEBAR_WIDTH_KEY,
    initial: SIDEBAR_WIDTH_DEFAULT,
    min: SIDEBAR_WIDTH_MIN,
    max: SIDEBAR_WIDTH_MAX,
  },
  chatlist: {
    key: CHAT_LIST_WIDTH_KEY,
    initial: CHAT_LIST_WIDTH_DEFAULT,
    min: CHAT_LIST_WIDTH_MIN,
    max: CHAT_LIST_WIDTH_MAX,
  },
} as const;

const CHANGE_EVENT = 'rtfm-sidebar-width-change';

const clamp = (column: SideColumn, width: number) =>
  Math.round(Math.min(SIDE_COLUMNS[column].max, Math.max(SIDE_COLUMNS[column].min, width)));

// The width under a dragging pointer. It is stored when the pointer lets go.
let preview: { column: SideColumn; width: number } | null = null;

function getSavedWidth(column: SideColumn): number {
  if (preview?.column === column) return preview.width;
  const { key, initial } = SIDE_COLUMNS[column];
  try {
    const width = Number.parseInt(localStorage.getItem(key) ?? '', 10);
    return Number.isNaN(width) ? initial : clamp(column, width);
  } catch {
    return initial;
  }
}

/** `null` goes back to the default width. */
function setWidth(column: SideColumn, width: number | null): void {
  const { key } = SIDE_COLUMNS[column];
  try {
    if (width === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(clamp(column, width)));
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export const setSidebarWidth = (width: number | null) => setWidth('sidebar', width);
export const setChatListWidth = (width: number | null) => setWidth('chatlist', width);
export const setColumnWidth = setWidth;

// How the columns are set up: each one's limit depends on the room the other
// takes. The chat list counts whenever it is switched on, also on a page that
// does not show it, so the sidebar is as wide on every page.
let sidebarFolded = false;
let chatList: 'open' | 'folded' | 'none' = 'none';

const windowRoom = () => window.innerWidth - CHAT_PANE_MIN - handlesWidth();

function getMaxWidth(column: SideColumn): number {
  if (column === 'sidebar') {
    // Leaves the chat list its narrowest width.
    const reserved = { open: CHAT_LIST_WIDTH_MIN, folded: FOLDED_WIDTH, none: 0 }[chatList];
    return clamp('sidebar', windowRoom() - reserved);
  }
  const taken = sidebarFolded ? FOLDED_WIDTH : getDrawnWidth('sidebar');
  return clamp('chatlist', windowRoom() - taken);
}

function getDrawnWidth(column: SideColumn): number {
  return Math.min(getSavedWidth(column), getMaxWidth(column));
}

/** Shows a width while dragging, without storing it; `null` ends that. */
export function setColumnPreview(column: SideColumn, width: number | null): void {
  preview = width === null ? null : { column, width };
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
export function useColumnWidth(column: SideColumn): number {
  return useSyncExternalStore(
    subscribe,
    () => getDrawnWidth(column),
    () => SIDE_COLUMNS[column].initial
  );
}

export function useColumnMaxWidth(column: SideColumn): number {
  return useSyncExternalStore(
    subscribe,
    () => getMaxWidth(column),
    () => SIDE_COLUMNS[column].max
  );
}

export const useSidebarWidth = () => useColumnWidth('sidebar');

/** Whether the sidebar is being dragged: it must then follow at once. */
export function useSidebarResizing(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => preview?.column === 'sidebar',
    () => false
  );
}

/** The fixed sidebar says whether it is the rail; `null` from any other. */
export function useReportSidebarRail(rail: boolean | null): void {
  useLayoutEffect(() => {
    if (rail === null) return;
    sidebarFolded = rail;
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return () => {
      sidebarFolded = false;
    };
  }, [rail]);
}

/** The app shell says whether the chat list column is switched on, and folded. */
export function useReportChatList(state: 'open' | 'folded' | 'none'): void {
  useLayoutEffect(() => {
    chatList = state;
    window.dispatchEvent(new Event(CHANGE_EVENT));
    return () => {
      chatList = 'none';
      window.dispatchEvent(new Event(CHANGE_EVENT));
    };
  }, [state]);
}
