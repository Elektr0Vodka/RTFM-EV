import { useSyncExternalStore } from 'react';
import { radioKey } from '../gateway/context';

// Where the chat list sits on desktop, plus the column's own view state. All
// of it is per browser (localStorage), like the sidebar rail and the theme:
// it is a layout choice for this screen, not something to carry to a phone or
// another computer. The column itself only appears from CHAT_LIST_COLUMN_QUERY
// up; below it the sidebar keeps the chats whatever the setting says.

/** `column-chats`: the column, but only while a chat is the open page. */
export type ChatListMode = 'sidebar' | 'column' | 'column-chats';
export type ChatListSort = 'recent' | 'name';

export const CHAT_LIST_MODE_KEY = 'rtfm-chat-list-mode';
export const CHAT_LIST_COLLAPSED_KEY = 'rtfm-chat-list-collapsed';
export const CHAT_LIST_FILTER_KEY = 'rtfm-chat-list-filter';
export const CHAT_LIST_SORT_KEY = 'rtfm-chat-list-sort';
export const CHAT_LIST_LAST_CHAT_KEY = 'rtfm-chat-list-last-chat';
const CHANGE_EVENT = 'rtfm-chat-list-change';

/**
 * Used when nothing is stored: a browser from before new installs started with
 * `column-chats` (buddy/buddyTourBoot.ts stores that on the very first load).
 */
export const DEFAULT_CHAT_LIST_MODE: ChatListMode = 'column';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

export function getSavedChatListMode(): ChatListMode {
  const value = read(CHAT_LIST_MODE_KEY);
  return value === 'sidebar' || value === 'column' || value === 'column-chats'
    ? value
    : DEFAULT_CHAT_LIST_MODE;
}

export function setSavedChatListMode(mode: ChatListMode): void {
  write(CHAT_LIST_MODE_KEY, mode);
}

/** The saved chat list mode, re-read whenever the setting changes. */
export function useChatListMode(): ChatListMode {
  return useSyncExternalStore(subscribe, getSavedChatListMode, () => DEFAULT_CHAT_LIST_MODE);
}

export function getSavedChatListCollapsed(): boolean {
  return read(CHAT_LIST_COLLAPSED_KEY) === 'true';
}

export function setSavedChatListCollapsed(collapsed: boolean): void {
  write(CHAT_LIST_COLLAPSED_KEY, collapsed ? 'true' : 'false');
}

export function useChatListCollapsed(): boolean {
  return useSyncExternalStore(subscribe, getSavedChatListCollapsed, () => false);
}

/** 'all', 'channels', 'contacts', 'favorites' or 'group:<id>'. */
export function getSavedChatListFilter(): string {
  return read(CHAT_LIST_FILTER_KEY) || 'all';
}

export function setSavedChatListFilter(filter: string): void {
  write(CHAT_LIST_FILTER_KEY, filter);
}

export function getSavedChatListSort(): ChatListSort {
  return read(CHAT_LIST_SORT_KEY) === 'name' ? 'name' : 'recent';
}

export function setSavedChatListSort(sort: ChatListSort): void {
  write(CHAT_LIST_SORT_KEY, sort);
}

export interface LastChat {
  type: 'channel' | 'contact';
  id: string;
}

/** The chat that was open last, for the sidebar's "Chats" entry. Per radio. */
export function getSavedLastChat(): LastChat | null {
  try {
    const value = JSON.parse(read(radioKey(CHAT_LIST_LAST_CHAT_KEY)) ?? 'null');
    const known = value?.type === 'channel' || value?.type === 'contact';
    return known && typeof value.id === 'string' ? { type: value.type, id: value.id } : null;
  } catch {
    return null;
  }
}

export function setSavedLastChat(chat: LastChat): void {
  try {
    localStorage.setItem(radioKey(CHAT_LIST_LAST_CHAT_KEY), JSON.stringify(chat));
  } catch {
    // localStorage may be unavailable
  }
}
