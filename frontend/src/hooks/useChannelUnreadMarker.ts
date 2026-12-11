import { useCallback, useEffect, useState } from 'react';

import type { Conversation, Message } from '../types';
import { getStateKey } from '../utils/conversationState';

interface ChannelUnreadMarker {
  channelId: string;
  /** Id of the oldest unread message, straight from the server. */
  messageId: number | null;
  /**
   * The channel's last_read_at as it stood when the channel was opened. Opening
   * also marks the channel read, so this is captured with the marker; reading
   * it later would race with mark-read and leave nothing to summarize.
   */
  summarizeAfter: number;
}

/**
 * Which message the unread divider should sit on.
 *
 * Normally the server's first-unread id. The exception is a channel that has
 * never been read: its true boundary is the first message ever sent there, so
 * offering to jump would haul the reader to the start of history for no gain.
 * Everything loaded is unread in that case, so the divider belongs at the top of
 * the window - which is what the pre-id behaviour did, and it is genuinely the
 * more useful answer.
 */
export function resolveUnreadMarkerId(
  boundaryId: number | null,
  lastReadAt: number | null,
  messages: Message[]
): number | null {
  if (boundaryId === null) return null;
  if (lastReadAt !== null) return boundaryId;
  if (messages.length === 0) return boundaryId;
  if (messages.some((msg) => msg.id === boundaryId)) return boundaryId;

  const oldestLoaded = messages.reduce((oldest, msg) => {
    if (msg.received_at < oldest.received_at) return msg;
    if (msg.received_at === oldest.received_at && msg.id < oldest.id) return msg;
    return oldest;
  }, messages[0]);
  return oldestLoaded.id;
}

interface UseChannelUnreadMarkerArgs {
  activeConversation: Conversation | null;
  unreadCounts: Record<string, number>;
  firstUnreadIds: Record<string, number | null>;
  unreadLastReadAts: Record<string, number | null>;
}

/** The unread divider of the open channel, kept from the moment it was opened. */
export function useChannelUnreadMarker({
  activeConversation,
  unreadCounts,
  firstUnreadIds,
  unreadLastReadAts,
}: UseChannelUnreadMarkerArgs) {
  const [channelUnreadMarker, setChannelUnreadMarker] = useState<ChannelUnreadMarker | null>(null);

  useEffect(() => {
    if (activeConversation?.type !== 'channel') {
      setChannelUnreadMarker(null);
      return;
    }

    const activeChannelId = activeConversation.id;
    const activeChannelUnreadCount = unreadCounts[getStateKey('channel', activeChannelId)] ?? 0;

    const boundaryId = firstUnreadIds[getStateKey('channel', activeChannelId)] ?? null;
    const summarizeAfter = unreadLastReadAts[getStateKey('channel', activeChannelId)] ?? 0;

    setChannelUnreadMarker((prev) => {
      if (prev?.channelId === activeChannelId) {
        // Same channel: hold the marker steady so it does not move under the
        // reader, except to fill in a boundary we did not have yet. A marker
        // created before /unreads resolved would otherwise stay blank for as long
        // as the user stays put.
        if (prev.messageId === null && boundaryId !== null) {
          return { ...prev, messageId: boundaryId };
        }
        return prev;
      }
      if (activeChannelUnreadCount <= 0) {
        return null;
      }
      return { channelId: activeChannelId, messageId: boundaryId, summarizeAfter };
    });
  }, [activeConversation, unreadCounts, firstUnreadIds, unreadLastReadAts]);

  const handleDismissUnreadMarker = useCallback(() => setChannelUnreadMarker(null), []);

  // Only while its own channel is open: the effect above clears it a render later.
  const openMarker =
    activeConversation?.type === 'channel' &&
    channelUnreadMarker?.channelId === activeConversation.id
      ? channelUnreadMarker
      : null;

  return { openMarker, handleDismissUnreadMarker };
}
