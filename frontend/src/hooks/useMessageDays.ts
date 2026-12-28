import { useEffect, useRef, useState } from 'react';

import { api } from '../api';
import type { MessageDaysResponse } from '../types';

/** A filter shows at once and is saved after that; the count needs the saved one. */
const RELOAD_DELAY_MS = 1_000;

/**
 * The days of a conversation with their message counts, for the chat's jump
 * rail. Null until they are there, and when they cannot be read: the rail is
 * then left out. Read again when `version` changes.
 */
export function useMessageDays(
  type: 'PRIV' | 'CHAN' | null,
  conversationKey: string | null,
  version: string
): MessageDaysResponse | null {
  const [days, setDays] = useState<MessageDaysResponse | null>(null);
  const loadedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!type || !conversationKey) {
      loadedForRef.current = null;
      setDays(null);
      return;
    }
    const conversation = `${type}-${conversationKey}`;
    const again = loadedForRef.current === conversation;
    if (!again) setDays(null);
    loadedForRef.current = conversation;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        api
          .getMessageDays(type, conversationKey, controller.signal)
          .then((response) => {
            if (!controller.signal.aborted) setDays(response);
          })
          .catch((err) => {
            if (!controller.signal.aborted) console.debug('Message days failed:', err);
          });
      },
      again ? RELOAD_DELAY_MS : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [type, conversationKey, version]);
  return days;
}
