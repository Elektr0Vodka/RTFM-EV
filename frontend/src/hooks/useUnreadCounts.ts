import { useState, useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { requestConversationPreviewRefresh } from '../stores/conversationPreviewStore';
import {
  getLastMessageTimes,
  setLastMessageTime,
  renameConversationTimeKey,
  getStateKey,
  type ConversationTimes,
} from '../utils/conversationState';
import type { Channel, Contact, Conversation, Message, UnreadCounts } from '../types';
import { takePrefetchOrFetch } from '../prefetch';
import type { ReadStatePayload } from '../wsEvents';

type UnreadTrackedConversation = Conversation & { type: 'channel' | 'contact' };

type PendingReadBoundary = {
  type: 'channel' | 'contact';
  id: string;
  messageId: number;
  receivedAt: number;
};

const ACTIVE_READ_DEBOUNCE_MS = 250;
// A /unreads answer is a snapshot. When live state changed while it was in
// flight it is fetched again, up to this many attempts in total; the last
// answer is applied regardless so a busy mesh cannot keep the badges empty.
const UNREAD_FETCH_MAX_ATTEMPTS = 3;
// Read events that leave unread messages behind ask /unreads for the real
// count. Several in a row (two browsers on one busy channel) share one fetch.
const REMOTE_READ_REFETCH_DEBOUNCE_MS = 500;

function isUnreadTrackedConversation(
  conversation: Conversation | null
): conversation is UnreadTrackedConversation {
  return conversation?.type === 'channel' || conversation?.type === 'contact';
}

interface UseUnreadCountsResult {
  unreadCounts: Record<string, number>;
  /** Tracks which conversations have unread messages that mention the user */
  mentions: Record<string, boolean>;
  lastMessageTimes: ConversationTimes;
  unreadLastReadAts: Record<string, number | null>;
  /** stateKey -> id of the oldest unread message, for placing the unread divider. */
  firstUnreadIds: Record<string, number | null>;
  recordMessageEvent: (args: {
    msg: Message;
    activeConversation: boolean;
    isNewMessage: boolean;
    hasMention?: boolean;
  }) => void;
  renameConversationState: (oldStateKey: string, newStateKey: string) => void;
  removeConversationState: (stateKey: string) => void;
  markAllRead: () => void;
  markConversationsRead: (items: { type: 'channel' | 'contact'; id: string }[]) => void;
  markConversationUnreadFromMessage: (args: {
    type: 'channel' | 'contact';
    id: string;
    messageId: number;
  }) => Promise<void>;
  refreshUnreads: () => Promise<void>;
  /** Apply a `read_state` WebSocket event (read state changed, maybe in another browser). */
  applyRemoteReadState: (payload: ReadStatePayload) => void;
}

export function useUnreadCounts(
  channels: Channel[],
  contacts: Contact[],
  openConversation: Conversation | null,
  /** Another viewpoint is chosen, so our own chat is not (all) shown: nothing in it is read. */
  chatHidden = false
): UseUnreadCountsResult {
  const activeConversation = chatHidden ? null : openConversation;
  const chatHiddenRef = useRef(chatHidden);
  chatHiddenRef.current = chatHidden;
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [mentions, setMentions] = useState<Record<string, boolean>>({});
  const [lastMessageTimes, setLastMessageTimes] = useState<ConversationTimes>(getLastMessageTimes);
  const [unreadLastReadAts, setUnreadLastReadAts] = useState<Record<string, number | null>>({});
  const [firstUnreadIds, setFirstUnreadIds] = useState<Record<string, number | null>>({});

  // Track active conversation via ref so applyUnreads can filter without
  // destabilizing the callback chain (avoids re-creating fetchUnreads on
  // every conversation switch).
  const activeConvRef = useRef(activeConversation);
  activeConvRef.current = activeConversation;

  // Newest message shown in the open conversation that the server has not yet
  // been told about. Messages arriving in the conversation the user is looking
  // at are read, but nothing persisted that until the next navigation or
  // /unreads refresh, so another device (or a reload) showed them as unread.
  const pendingReadBoundaryRef = useRef<PendingReadBoundary | null>(null);
  const pendingReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistReadBoundary = useCallback((boundary: PendingReadBoundary) => {
    const request =
      boundary.type === 'channel'
        ? api.markChannelRead(boundary.id, boundary.messageId)
        : api.markContactRead(boundary.id, boundary.messageId);
    request.catch((err) => {
      console.error(`Failed to mark active ${boundary.type} as read on server:`, err);
    });
  }, []);

  const flushPendingRead = useCallback(() => {
    if (pendingReadTimerRef.current !== null) {
      clearTimeout(pendingReadTimerRef.current);
      pendingReadTimerRef.current = null;
    }
    const boundary = pendingReadBoundaryRef.current;
    pendingReadBoundaryRef.current = null;
    if (boundary) {
      persistReadBoundary(boundary);
    }
  }, [persistReadBoundary]);

  const scheduleReadBoundary = useCallback(
    (boundary: PendingReadBoundary) => {
      const pending = pendingReadBoundaryRef.current;
      if (pending && (pending.type !== boundary.type || pending.id !== boundary.id)) {
        flushPendingRead();
      }

      const current = pendingReadBoundaryRef.current;
      if (
        !current ||
        boundary.receivedAt > current.receivedAt ||
        (boundary.receivedAt === current.receivedAt && boundary.messageId > current.messageId)
      ) {
        pendingReadBoundaryRef.current = boundary;
      }

      if (pendingReadTimerRef.current !== null) {
        clearTimeout(pendingReadTimerRef.current);
      }
      pendingReadTimerRef.current = setTimeout(flushPendingRead, ACTIVE_READ_DEBOUNCE_MS);
    },
    [flushPendingRead]
  );

  // stateKey of a conversation that was just "marked unread from here" while
  // it is still the open/active conversation. The app normally re-marks the
  // active conversation as read every time it re-fetches unreads (WS
  // reconnect, mute toggle, etc.) - see fetchUnreads below - which would
  // otherwise immediately undo the manual unread mark. While a key is
  // suppressed here, that auto re-mark-read is skipped for it. Suppression is
  // lifted the next time the user actually navigates away and back to that
  // conversation (see the activeConversation effect below), which is the
  // point where "viewing it again" should legitimately clear the unread mark.
  const suppressAutoReadKeyRef = useRef<string | null>(null);
  // stateKey of the conversation the previous run of the activeConversation
  // effect saw, used to tell a genuine navigation apart from an incidental
  // re-render with a new activeConversation object for the same conversation.
  const prevActiveKeyRef = useRef<string | null>(null);

  // Apply unreads data to state, filtering out the active conversation
  // (the user is already viewing it, so its count should stay at 0).
  const applyUnreads = useCallback((data: UnreadCounts) => {
    const ac = activeConvRef.current;
    const activeKey = isUnreadTrackedConversation(ac) ? getStateKey(ac.type, ac.id) : null;

    if (activeKey) {
      const counts = { ...data.counts };
      const mentionsData = { ...data.mentions };
      delete counts[activeKey];
      delete mentionsData[activeKey];
      setUnreadCounts(counts);
      setMentions(mentionsData);
    } else {
      setUnreadCounts(data.counts);
      setMentions(data.mentions);
    }

    setUnreadLastReadAts(data.last_read_ats);
    setFirstUnreadIds(data.first_unread_ids ?? {});

    if (Object.keys(data.last_message_times).length > 0) {
      for (const [key, ts] of Object.entries(data.last_message_times)) {
        setLastMessageTime(key, ts);
      }
      setLastMessageTimes(getLastMessageTimes());
    }
  }, []);

  // Bumped by every local change to unread state (live message, navigation,
  // mark read). loadUnreads compares it before and after a request to tell
  // whether the snapshot it got back is already out of date.
  const unreadMutationVersionRef = useRef(0);
  // Only the newest loadUnreads call may apply its result.
  const unreadRequestVersionRef = useRef(0);

  const loadUnreads = useCallback(
    async (first?: Promise<UnreadCounts>) => {
      const requestVersion = ++unreadRequestVersionRef.current;
      let pending = first ?? api.getUnreads();
      for (let attempt = 1; ; attempt++) {
        const mutationVersion = unreadMutationVersionRef.current;
        const data = await pending;
        // A newer call started meanwhile and owns the state now.
        if (requestVersion !== unreadRequestVersionRef.current) return;
        if (
          mutationVersion === unreadMutationVersionRef.current ||
          attempt >= UNREAD_FETCH_MAX_ATTEMPTS
        ) {
          applyUnreads(data);
          return;
        }
        // Live state moved on during the request: applying this snapshot would
        // undo it (for example drop the count of a message that just arrived).
        pending = api.getUnreads();
      }
    },
    [applyUnreads]
  );

  // Fetch unreads from the server-side endpoint.
  // Also re-marks the active conversation as read so the server's last_read_at
  // stays current (otherwise subsequent fetches would re-report the same unreads).
  // Skipped when the active conversation was just "marked unread from here" -
  // otherwise this would immediately undo that manual mark.
  const fetchUnreads = useCallback(async () => {
    try {
      await loadUnreads();
    } catch (err) {
      console.error('Failed to fetch unreads:', err);
    }
    // Whatever made the counts stale (a deletion, a spam flag, a hide filter,
    // a reconnect) can change a conversation's newest message too.
    requestConversationPreviewRefresh();
    const ac = activeConvRef.current;
    if (!isUnreadTrackedConversation(ac)) return;
    const key = getStateKey(ac.type, ac.id);
    if (suppressAutoReadKeyRef.current === key) return;
    if (ac.type === 'channel') {
      api.markChannelRead(ac.id).catch(() => {});
    } else {
      api.markContactRead(ac.id).catch(() => {});
    }
  }, [loadUnreads]);

  // On mount, consume the prefetched promise (started in index.html before
  // React loaded) or fall back to a fresh fetch.
  // Re-fetch when channel/contact count changes mid-session (new sync, cracker
  // channel created, etc.). Skip the very first run of this effect and each
  // list's first fill from empty: that is the boot load, which the mount fetch
  // already covers, since /unreads does not depend on the lists. After that,
  // any count change triggers a refresh, even if the other list is still empty.
  const channelsLen = channels.length;
  const contactsLen = contacts.length;
  const observedCountsRef = useRef<{
    channels: number;
    contacts: number;
    channelsFilled: boolean;
    contactsFilled: boolean;
  } | null>(null);
  useEffect(() => {
    loadUnreads(takePrefetchOrFetch('unreads', api.getUnreads)).catch((err) => {
      console.error('Failed to fetch unreads:', err);
    });
  }, [loadUnreads]);
  useEffect(() => {
    const prev = observedCountsRef.current;
    observedCountsRef.current = {
      channels: channelsLen,
      contacts: contactsLen,
      channelsFilled: (prev?.channelsFilled ?? false) || channelsLen > 0,
      contactsFilled: (prev?.contactsFilled ?? false) || contactsLen > 0,
    };
    if (!prev) return;
    const changed = (before: number, after: number, filled: boolean) =>
      before !== after && !(before === 0 && !filled);
    if (
      changed(prev.channels, channelsLen, prev.channelsFilled) ||
      changed(prev.contacts, contactsLen, prev.contactsFilled)
    ) {
      fetchUnreads();
    }
  }, [channelsLen, contactsLen, fetchUnreads]);

  // Mark conversation as read when user views it
  // Calls server API to persist read state across devices.
  //
  // Guarded so this only runs on a genuine navigation into the conversation
  // (prevActiveKeyRef changes), not on every re-render that produces a new
  // activeConversation object for the *same* conversation (e.g. a contact
  // list refresh). Without that guard, a conversation the user just "marked
  // unread from here" while still viewing it would be re-marked read on the
  // very next unrelated re-render. Leaving the conversation and coming back
  // is a real navigation, so it still clears the manual unread mark, same as
  // opening any other unread conversation.
  useEffect(() => {
    const key = isUnreadTrackedConversation(activeConversation)
      ? getStateKey(activeConversation.type, activeConversation.id)
      : null;
    const isNavigation = prevActiveKeyRef.current !== key;
    const leftConversation = isNavigation && prevActiveKeyRef.current !== null;
    prevActiveKeyRef.current = key;
    // Leaving a conversation makes an in-flight snapshot stale: its count there
    // was hidden while it was open and is now shown. Opening one does not, since
    // applyUnreads always drops the open conversation from a snapshot, so the
    // boot mark-read of the default conversation no longer forces a second fetch.
    if (leftConversation) {
      unreadMutationVersionRef.current += 1;
    }

    if (isUnreadTrackedConversation(activeConversation) && key) {
      if (isNavigation && suppressAutoReadKeyRef.current === key) {
        suppressAutoReadKeyRef.current = null;
      } else if (!isNavigation && suppressAutoReadKeyRef.current === key) {
        // Re-render of the same conversation while its unread mark is
        // suppressed: skip re-marking it read.
        return;
      }

      // Update local state immediately for responsive UI
      setUnreadCounts((prev) => {
        if (prev[key]) {
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return prev;
      });

      // Also clear mentions for this conversation
      setMentions((prev) => {
        if (prev[key]) {
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return prev;
      });

      // Persist to server (fire-and-forget, errors logged but not blocking)
      if (activeConversation.type === 'channel') {
        api.markChannelRead(activeConversation.id).catch((err) => {
          console.error('Failed to mark channel as read on server:', err);
        });
      } else if (activeConversation.type === 'contact') {
        api.markContactRead(activeConversation.id).catch((err) => {
          console.error('Failed to mark contact as read on server:', err);
        });
      }
    }

    // Flush the latest exact message boundary before leaving. The backend
    // advances monotonically through that message, so arrivals after the view
    // changed cannot be consumed by a delayed request.
    return flushPendingRead;
  }, [activeConversation, flushPendingRead]);

  const incrementUnread = useCallback(
    (stateKey: string, messageId: number, hasMention?: boolean) => {
      unreadMutationVersionRef.current += 1;
      setUnreadCounts((prev) => ({
        ...prev,
        [stateKey]: (prev[stateKey] || 0) + 1,
      }));
      // Counts move live over the socket, but first_unread_ids only arrives with a
      // full /unreads fetch. Without seeding it here, a conversation that goes from
      // read to unread while the app is open has a count but no boundary, and the
      // divider silently never renders. Only the transition matters: once a
      // boundary exists, later messages are not the *first* unread.
      setFirstUnreadIds((prev) =>
        prev[stateKey] != null ? prev : { ...prev, [stateKey]: messageId }
      );
      if (hasMention) {
        setMentions((prev) => ({
          ...prev,
          [stateKey]: true,
        }));
      }
    },
    []
  );

  const recordMessageEvent = useCallback(
    ({
      msg,
      activeConversation: isOpenConversation,
      isNewMessage,
      hasMention,
    }: {
      msg: Message;
      activeConversation: boolean;
      isNewMessage: boolean;
      hasMention?: boolean;
    }) => {
      let stateKey: string | null = null;
      if (msg.type === 'CHAN' && msg.conversation_key) {
        stateKey = getStateKey('channel', msg.conversation_key);
      } else if (msg.type === 'PRIV' && msg.conversation_key) {
        stateKey = getStateKey('contact', msg.conversation_key);
      }

      if (!stateKey) {
        return;
      }

      const timestamp = msg.received_at || Math.floor(Date.now() / 1000);
      // Decrypting stored history broadcasts old messages too; those must not
      // move a conversation back in time.
      const known = getLastMessageTimes()[stateKey] ?? 0;
      const updated = setLastMessageTime(stateKey, Math.max(known, timestamp));
      setLastMessageTimes(updated);

      const isActiveConversation = isOpenConversation && !chatHiddenRef.current;
      if (isActiveConversation && !msg.outgoing && isNewMessage) {
        // A conversation the user just "marked unread from here" stays unread
        // while it is open; do not advance its read state behind their back.
        if (suppressAutoReadKeyRef.current !== stateKey) {
          scheduleReadBoundary({
            type: msg.type === 'CHAN' ? 'channel' : 'contact',
            id: msg.conversation_key,
            messageId: msg.id,
            receivedAt: timestamp,
          });
        }
      } else if (!isActiveConversation && !msg.outgoing && isNewMessage) {
        incrementUnread(stateKey, msg.id, hasMention);
      }
    },
    [incrementUnread, scheduleReadBoundary]
  );

  const renameConversationState = useCallback((oldStateKey: string, newStateKey: string) => {
    if (oldStateKey === newStateKey) return;
    unreadMutationVersionRef.current += 1;

    setUnreadCounts((prev) => {
      if (!(oldStateKey in prev)) return prev;
      const next = { ...prev };
      next[newStateKey] = (next[newStateKey] || 0) + next[oldStateKey];
      delete next[oldStateKey];
      return next;
    });

    setMentions((prev) => {
      if (!(oldStateKey in prev)) return prev;
      const next = { ...prev };
      next[newStateKey] = next[newStateKey] || next[oldStateKey];
      delete next[oldStateKey];
      return next;
    });

    setFirstUnreadIds((prev) => {
      if (!(oldStateKey in prev)) return prev;
      const next = { ...prev };
      next[newStateKey] = next[newStateKey] ?? next[oldStateKey];
      delete next[oldStateKey];
      return next;
    });

    setLastMessageTimes(renameConversationTimeKey(oldStateKey, newStateKey));
  }, []);

  const removeConversationState = useCallback((stateKey: string) => {
    unreadMutationVersionRef.current += 1;
    setUnreadCounts((prev) => {
      if (!(stateKey in prev)) return prev;
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });
    setMentions((prev) => {
      if (!(stateKey in prev)) return prev;
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });
    setFirstUnreadIds((prev) => {
      if (!(stateKey in prev)) return prev;
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });
    setUnreadLastReadAts((prev) => {
      if (!(stateKey in prev)) return prev;
      const next = { ...prev };
      delete next[stateKey];
      return next;
    });
  }, []);

  // Mark all conversations as read
  // Calls single bulk API endpoint to persist read state
  const markAllRead = useCallback(() => {
    unreadMutationVersionRef.current += 1;
    // Update local state immediately
    setUnreadCounts({});
    setMentions({});
    setUnreadLastReadAts({});
    setFirstUnreadIds({});

    // Persist to server with single bulk request
    api.markAllRead().catch((err) => {
      console.error('Failed to mark all as read on server:', err);
    });
  }, []);

  // Mark a specific set of conversations read (used for per-section clear).
  const markConversationsRead = useCallback(
    (items: { type: 'channel' | 'contact'; id: string }[]) => {
      if (items.length === 0) return;
      unreadMutationVersionRef.current += 1;
      const keys = items.map((i) => getStateKey(i.type, i.id));
      const clear = <T>(prev: Record<string, T>): Record<string, T> => {
        let changed = false;
        const next = { ...prev };
        for (const key of keys) {
          if (key in next) {
            delete next[key];
            changed = true;
          }
        }
        return changed ? next : prev;
      };
      setUnreadCounts((prev) => clear(prev));
      setMentions((prev) => clear(prev));
      setFirstUnreadIds((prev) => clear(prev));
      for (const { type, id } of items) {
        if (type === 'channel') {
          api.markChannelRead(id).catch(() => {});
        } else {
          api.markContactRead(id).catch(() => {});
        }
      }
    },
    []
  );

  // Mark a conversation unread from a specific message onward ("mark unread
  // from here"). The server moves last_read_at to just before that message,
  // so it and every incoming message after it count as unread again.
  //
  // If this is the currently open conversation, suppresses the auto
  // re-mark-read that a later /unreads refresh would otherwise perform for
  // it (see fetchUnreads and the activeConversation effect above) - without
  // this, the unread mark would be wiped out the moment anything else
  // triggers a refresh (WS reconnect, mute toggle, etc.) while the user is
  // still looking at the conversation. Decision: least-surprising fix is to
  // hold the suppression only until the user actually leaves and returns to
  // the conversation, at which point it is treated as read again, same as
  // any other unread conversation.
  const markConversationUnreadFromMessage = useCallback(
    async ({
      type,
      id,
      messageId,
    }: {
      type: 'channel' | 'contact';
      id: string;
      messageId: number;
    }) => {
      const key = getStateKey(type, id);

      if (type === 'channel') {
        await api.markChannelUnread(id, messageId);
      } else {
        await api.markContactUnread(id, messageId);
      }

      const ac = activeConvRef.current;
      if (isUnreadTrackedConversation(ac) && getStateKey(ac.type, ac.id) === key) {
        suppressAutoReadKeyRef.current = key;
      }

      // Resync counts/first_unread_ids/last_read_ats from the server rather
      // than guessing the new unread count locally.
      await fetchUnreads();
    },
    [fetchUnreads]
  );

  // A read state change reached us over the WebSocket. It may be our own
  // request echoed back, so everything here is idempotent and only sets
  // state, never posts: a browser answering with its own mark-read would set
  // off the others. The conversation open here is left alone, so its unread
  // divider and "summarize after" point do not move under the reader.
  const remoteRefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (remoteRefetchTimerRef.current !== null) clearTimeout(remoteRefetchTimerRef.current);
    },
    []
  );

  const applyRemoteReadState = useCallback(
    (payload: ReadStatePayload) => {
      const ac = activeConvRef.current;
      const activeKey = isUnreadTrackedConversation(ac) ? getStateKey(ac.type, ac.id) : null;

      if (payload.type === 'all') {
        unreadMutationVersionRef.current += 1;
        const keepActive = <T>(prev: Record<string, T>): Record<string, T> => {
          const keys = Object.keys(prev);
          if (keys.length === 0 || (keys.length === 1 && keys[0] === activeKey)) return prev;
          return activeKey && activeKey in prev ? { [activeKey]: prev[activeKey] } : {};
        };
        setUnreadCounts((prev) => (Object.keys(prev).length === 0 ? prev : {}));
        setMentions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
        setFirstUnreadIds(keepActive);
        setUnreadLastReadAts(keepActive);
        return;
      }

      if (!payload.key) return;
      const key = getStateKey(payload.type, payload.key);
      if (key === activeKey) return;

      unreadMutationVersionRef.current += 1;
      if (payload.has_unread) {
        if (remoteRefetchTimerRef.current !== null) clearTimeout(remoteRefetchTimerRef.current);
        remoteRefetchTimerRef.current = setTimeout(() => {
          remoteRefetchTimerRef.current = null;
          loadUnreads().catch((err) => {
            console.error('Failed to fetch unreads:', err);
          });
        }, REMOTE_READ_REFETCH_DEBOUNCE_MS);
        return;
      }

      const drop = <T>(prev: Record<string, T>): Record<string, T> => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      };
      setUnreadCounts(drop);
      setMentions(drop);
      setFirstUnreadIds(drop);
      setUnreadLastReadAts((prev) =>
        prev[key] === payload.last_read_at ? prev : { ...prev, [key]: payload.last_read_at }
      );
    },
    [loadUnreads]
  );

  return {
    unreadCounts,
    mentions,
    lastMessageTimes,
    unreadLastReadAts,
    firstUnreadIds,
    recordMessageEvent,
    renameConversationState,
    removeConversationState,
    markAllRead,
    markConversationsRead,
    markConversationUnreadFromMessage,
    refreshUnreads: fetchUnreads,
    applyRemoteReadState,
  };
}
