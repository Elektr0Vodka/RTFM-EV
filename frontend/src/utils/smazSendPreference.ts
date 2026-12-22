import { useSyncExternalStore } from 'react';

// Browser-local choice to send SMAZ-compressed text, per conversation
// (`getStateKey` keys). Only chats that are on are saved, so a new browser or a
// new chat sends plain text. Per chat, not app-wide: everyone in the chat needs
// an app that reads SMAZ.

export const SMAZ_SEND_KEY = 'remoteterm-smaz-send';
const SMAZ_SEND_CHANGE_EVENT = 'remoteterm-smaz-send-change';

function readKeys(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(SMAZ_SEND_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

export function getSavedSmazSend(stateKey: string): boolean {
  return readKeys().includes(stateKey);
}

export function setSavedSmazSend(stateKey: string, enabled: boolean): void {
  const keys = readKeys().filter((key) => key !== stateKey);
  if (enabled) keys.push(stateKey);
  try {
    if (keys.length > 0) localStorage.setItem(SMAZ_SEND_KEY, JSON.stringify(keys));
    else localStorage.removeItem(SMAZ_SEND_KEY);
  } catch {
    // localStorage may be unavailable
  }
  window.dispatchEvent(new Event(SMAZ_SEND_CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  // The chat popup is a separate window: follow changes saved there too.
  const onStorage = (event: StorageEvent) => {
    if (event.key === SMAZ_SEND_KEY) onChange();
  };
  window.addEventListener(SMAZ_SEND_CHANGE_EVENT, onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(SMAZ_SEND_CHANGE_EVENT, onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether this chat sends compressed, re-read whenever it is switched. */
export function useSmazSend(stateKey: string | null): boolean {
  return useSyncExternalStore(
    subscribe,
    () => stateKey !== null && getSavedSmazSend(stateKey),
    () => false
  );
}
