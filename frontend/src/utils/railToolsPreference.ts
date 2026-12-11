import { useSyncExternalStore } from 'react';

// What the collapsed sidebar (the icon rail) shows for the tools: one icon per
// tool group with a menu beside it, or one icon per tool. Per browser
// (localStorage), like the rail itself and the chat list setting.

export type RailToolsMode = 'groups' | 'tools';

export const RAIL_TOOLS_KEY = 'rtfm-sidebar-rail-tools';
const CHANGE_EVENT = 'rtfm-sidebar-rail-tools-change';

export const DEFAULT_RAIL_TOOLS_MODE: RailToolsMode = 'groups';

export function getSavedRailToolsMode(): RailToolsMode {
  try {
    return localStorage.getItem(RAIL_TOOLS_KEY) === 'tools' ? 'tools' : DEFAULT_RAIL_TOOLS_MODE;
  } catch {
    return DEFAULT_RAIL_TOOLS_MODE;
  }
}

export function setSavedRailToolsMode(mode: RailToolsMode): void {
  try {
    localStorage.setItem(RAIL_TOOLS_KEY, mode);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

/** The saved choice, re-read whenever the setting changes. */
export function useRailToolsMode(): RailToolsMode {
  return useSyncExternalStore(subscribe, getSavedRailToolsMode, () => DEFAULT_RAIL_TOOLS_MODE);
}
