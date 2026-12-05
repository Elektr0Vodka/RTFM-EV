import { useSyncExternalStore } from 'react';

// Browser-local chat preferences, both on by default and stored per browser in
// localStorage (only the "off" state is saved):
// - render chat markup (bold, italic, colours, mono) and quote replies in
//   message bodies; when off, messages show exactly as received, markers included;
// - quote the replied message: the reply button puts "@[Name] >fragment" in the
//   composer instead of only "@[Name] ". This changes the text that goes on air.

export const CHAT_MARKUP_KEY = 'remoteterm-chat-markup';
export const CHAT_MARKUP_CHANGE_EVENT = 'remoteterm-chat-markup-change';
export const REPLY_QUOTE_KEY = 'remoteterm-reply-quote';
export const REPLY_QUOTE_CHANGE_EVENT = 'remoteterm-reply-quote-change';

function getSavedFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) !== 'false';
  } catch {
    return true;
  }
}

function setSavedFlag(key: string, changeEvent: string, enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, 'false');
    }
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(changeEvent));
}

function subscribeTo(key: string, changeEvent: string) {
  return (onChange: () => void): (() => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) onChange();
    };
    window.addEventListener(changeEvent, onChange);
    // The chat popup is a separate window: follow changes saved there too.
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(changeEvent, onChange);
      window.removeEventListener('storage', onStorage);
    };
  };
}

export function getSavedChatMarkup(): boolean {
  return getSavedFlag(CHAT_MARKUP_KEY);
}

export function setSavedChatMarkup(enabled: boolean): void {
  setSavedFlag(CHAT_MARKUP_KEY, CHAT_MARKUP_CHANGE_EVENT, enabled);
}

const subscribeChatMarkup = subscribeTo(CHAT_MARKUP_KEY, CHAT_MARKUP_CHANGE_EVENT);

/** The saved preference, re-read whenever the settings toggle changes it. */
export function useChatMarkup(): boolean {
  return useSyncExternalStore(subscribeChatMarkup, getSavedChatMarkup, () => true);
}

export function getSavedReplyQuote(): boolean {
  return getSavedFlag(REPLY_QUOTE_KEY);
}

export function setSavedReplyQuote(enabled: boolean): void {
  setSavedFlag(REPLY_QUOTE_KEY, REPLY_QUOTE_CHANGE_EVENT, enabled);
}

const subscribeReplyQuote = subscribeTo(REPLY_QUOTE_KEY, REPLY_QUOTE_CHANGE_EVENT);

/** Whether replies quote the replied message, re-read when the toggle changes it. */
export function useReplyQuote(): boolean {
  return useSyncExternalStore(subscribeReplyQuote, getSavedReplyQuote, () => true);
}
