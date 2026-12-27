// The "Blocked" filter of the sidebar and of the chat list column is remembered
// like their other filters. It ends when nothing is blocked any more.
import { useEffect, useRef } from 'react';

import { getSavedChatListFilter, setSavedChatListFilter } from './chatListPreference';
import { loadContactPill, saveContactPill } from './contactPillPreference';

const LEFT_EVENT = 'rtfm-blocked-filter-left';

/** Put a remembered "Blocked" filter back to All, and tell the open lists. */
export function leaveBlockedFilter(): void {
  if (loadContactPill() === 'blocked') saveContactPill('all');
  if (getSavedChatListFilter() === 'blocked') setSavedChatListFilter('all');
  window.dispatchEvent(new Event(LEFT_EVENT));
}

/** Call `onLeft` when the Blocked filter ends, to drop it from state. */
export function useOnBlockedFilterLeft(onLeft: () => void): void {
  const latest = useRef(onLeft);
  latest.current = onLeft;
  useEffect(() => {
    const handle = () => latest.current();
    window.addEventListener(LEFT_EVENT, handle);
    return () => window.removeEventListener(LEFT_EVENT, handle);
  }, []);
}
