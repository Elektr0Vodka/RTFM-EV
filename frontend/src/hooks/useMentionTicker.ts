import { useCallback, useState, type RefObject } from 'react';

import { buildMentionEvent, type MentionEvent } from '../components/MentionTicker';
import type { Channel, Message } from '../types';

const MENTION_EXPIRE_MS = 10 * 60 * 1_000;

/** Pending @mentions surfaced by the WS callback for channels not being viewed. */
export function useMentionTicker(channelsRef: RefObject<Channel[]>) {
  const [pendingMentions, setPendingMentions] = useState<MentionEvent[]>([]);
  const handleChannelMention = useCallback(
    (msg: Message) => {
      const ch = channelsRef.current.find((c) => c.key === msg.conversation_key);
      const chName = ch ? `#${ch.name}` : msg.conversation_key.slice(0, 8).toUpperCase();
      const event = buildMentionEvent(msg, chName);
      const now = Date.now();
      setPendingMentions((prev) => {
        // Deduplicate by messageId and drop entries older than the expiry window.
        const filtered = prev.filter((m) => m.key !== event.key && now - m.at < MENTION_EXPIRE_MS);
        return [...filtered, event];
      });
    },
    [channelsRef]
  );
  const handleDismissMention = useCallback((key: number) => {
    setPendingMentions((prev) => prev.filter((m) => m.key !== key));
  }, []);

  return { pendingMentions, handleChannelMention, handleDismissMention };
}
