import { useSyncExternalStore } from 'react';

// Browser-local preference: render chat markup (bold, italic, colours, mono)
// and quote replies in message bodies. On by default; when off, messages show
// exactly as received, markers included. Stored per browser in localStorage.

export const CHAT_MARKUP_KEY = 'remoteterm-chat-markup';
export const CHAT_MARKUP_CHANGE_EVENT = 'remoteterm-chat-markup-change';

export function getSavedChatMarkup(): boolean {
  try {
    return localStorage.getItem(CHAT_MARKUP_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setSavedChatMarkup(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.removeItem(CHAT_MARKUP_KEY);
    } else {
      localStorage.setItem(CHAT_MARKUP_KEY, 'false');
    }
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(CHAT_MARKUP_CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === CHAT_MARKUP_KEY) onChange();
  };
  window.addEventListener(CHAT_MARKUP_CHANGE_EVENT, onChange);
  // The chat popup is a separate window: follow changes saved there too.
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHAT_MARKUP_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The saved preference, re-read whenever the settings toggle changes it. */
export function useChatMarkup(): boolean {
  return useSyncExternalStore(subscribe, getSavedChatMarkup, () => true);
}
