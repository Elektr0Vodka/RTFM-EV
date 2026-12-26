import {
  useCallback,
  useRef,
  useMemo,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { api } from '../api';
import type { UseWebSocketOptions } from '../useWebSocket';
import { toast } from '../components/ui/sonner';
import { getStateKey } from '../utils/conversationState';
import { mergeContactIntoList } from '../utils/contactMerge';
import { getContactDisplayName } from '../utils/pubkey';
import {
  clearRawPackets,
  MAX_RAW_PACKETS,
  recordRawPacket,
  seedRawPacketStore,
} from '../stores/rawPacketStore';
import { emitStatusDotPulse } from '../utils/statusDotPulse';
import { emitBuddyEvent } from '../buddy/buddyEvents';
import { emitLiveMessageEvent } from '../utils/messageEvents';
import { MADE_THEMES_STALE_EVENT } from '../lib/themes/madeThemes';
import { conversationMessageCache } from './useConversationMessages';
import { isMessageHiddenByHopWidth } from '../utils/pathUtils';
import { botSenderName, isBotMessage, loadBotLists } from '../utils/botLists';
import { loadTempRadio } from '../utils/tempRadio';
import { sfBucket } from '../utils/radioSf';
import { isMeshcomodCommandContact } from '../utils/meshcomodContact';
import { jsonEqual } from '../utils/jsonEqual';
import { errorToastText } from '../utils/radioErrors';
import type {
  Channel,
  Contact,
  Conversation,
  HealthStatus,
  Message,
  MessagePath,
  RawPacket,
  SharedSettingsPayload,
} from '../types';
import { TXT_TYPE_CLI_COMMAND } from '../types';
import type { NewNodePayload, ReadStatePayload } from '../wsEvents';
import { useT } from '../i18n';
import { nameListed } from '../utils/meshNames';

interface UseRealtimeAppStateArgs {
  prevHealthRef: MutableRefObject<HealthStatus | null>;
  setHealth: Dispatch<SetStateAction<HealthStatus | null>>;
  fetchConfig: () => void | Promise<void>;
  reconcileOnReconnect: () => void;
  refreshUnreads: () => Promise<void>;
  setChannels: Dispatch<SetStateAction<Channel[]>>;
  fetchAllContacts: () => Promise<Contact[]>;
  setContacts: Dispatch<SetStateAction<Contact[]>>;
  blockedKeysRef: MutableRefObject<string[]>;
  blockedNamesRef: MutableRefObject<string[]>;
  /** Per-hop byte widths hidden by the chat "Hide by hop size" filter. */
  hiddenHopWidthsRef?: MutableRefObject<ReadonlySet<number>>;
  /** SFs hidden by the chat SF filter (0 = no stored radio settings). */
  hiddenRadioSfsRef?: MutableRefObject<ReadonlySet<number>>;
  /** Whether the chat "Hide malformed" filter is on. */
  hideMalformedRef?: MutableRefObject<boolean>;
  /** Whether the chat "Hide by name pattern" filter is on. */
  hideNameFilteredRef?: MutableRefObject<boolean>;
  /** Whether the chat "Hide spam" filter is on. */
  hideSpamRef?: MutableRefObject<boolean>;
  /** Whether the chat "Hide bots" filter is on. */
  hideBotsRef?: MutableRefObject<boolean>;
  channelsRef: MutableRefObject<Channel[]>;
  activeConversationRef: MutableRefObject<Conversation | null>;
  observeMessage: (msg: Message) => { added: boolean; activeConversation: boolean };
  recordMessageEvent: (args: {
    msg: Message;
    activeConversation: boolean;
    isNewMessage: boolean;
    hasMention?: boolean;
  }) => void;
  renameConversationState: (oldStateKey: string, newStateKey: string) => void;
  removeConversationState: (stateKey: string) => void;
  /** A `read_state` event: read state changed, possibly in another browser. */
  applyRemoteReadState?: (payload: ReadStatePayload) => void;
  applySharedSettings?: (payload: SharedSettingsPayload) => void;
  checkMention: (text: string) => boolean;
  pendingDeleteFallbackRef: MutableRefObject<boolean>;
  setActiveConversation: (conv: Conversation | null) => void;
  renameConversationMessages: (oldId: string, newId: string) => void;
  removeConversationMessages: (conversationId: string) => void;
  receiveMessageAck: (
    messageId: number,
    ackCount: number,
    paths?: MessagePath[],
    packetId?: number | null
  ) => void;
  /** An outgoing DM ran out of retries without an ACK. */
  receiveMessageFailed?: (messageId: number, failedAt: number) => void;
  /** Spam Guard set or cleared the spam flag on messages already in chat. */
  receiveMessageSpam?: (messageIds: number[], spam: boolean, duplicate?: boolean) => void;
  /** New name patterns changed the flag on stored messages: load them again. */
  reloadForNameFilter?: () => void;
  /** A message row was removed on the server (e.g. a failed DM replaced by a retry). */
  removeMessage?: (messageId: number) => void;
  /** Drop a sender's messages everywhere (its node was deleted with its messages). */
  removeMessagesFromSender?: (senderKey: string) => void;
  notifyIncomingMessage?: (msg: Message) => void;
  /** Fired for a WS `new_node` event (a first-ever-seen contact, or a batched
   *  summary on a busy mesh) so the caller can decide whether to show a
   *  browser notification for it. */
  notifyNewNode?: (payload: NewNodePayload) => void;
  /** Fired for a new incoming channel message that @mentions the user while
   *  they are not viewing that channel - drives the mention ticker. */
  onChannelMention?: (msg: Message) => void;
  /** Fired for every new, incoming, non-silenced message (and for a mention on a
   *  muted channel) so the caller can decide which event sound to play. ctx
   *  carries the active-conversation, mention and muted flags computed here. */
  notifyMentionSound?: (
    msg: Message,
    ctx: { isForActiveConversation: boolean; hasMention: boolean; isMutedChannel?: boolean }
  ) => void;
  /** Buffer cap override. Defaults to the store's own cap; tests use it to force eviction. */
  maxRawPackets?: number;
}

function isMessageBlocked(msg: Message, blockedKeys: string[], blockedNames: string[]): boolean {
  if (msg.outgoing) {
    return false;
  }

  if (blockedKeys.length > 0) {
    if (msg.type === 'PRIV' && blockedKeys.includes(msg.conversation_key.toLowerCase())) {
      return true;
    }
    if (
      msg.type === 'CHAN' &&
      msg.sender_key &&
      blockedKeys.includes(msg.sender_key.toLowerCase())
    ) {
      return true;
    }
  }

  // The name chat shows: for a name with brackets that is the prefix of the text.
  return nameListed(blockedNames, botSenderName(msg));
}

export function useRealtimeAppState({
  prevHealthRef,
  setHealth,
  fetchConfig,
  reconcileOnReconnect,
  refreshUnreads,
  setChannels,
  fetchAllContacts,
  setContacts,
  blockedKeysRef,
  blockedNamesRef,
  hiddenHopWidthsRef,
  hiddenRadioSfsRef,
  hideMalformedRef,
  hideNameFilteredRef,
  hideSpamRef,
  hideBotsRef,
  channelsRef,
  activeConversationRef,
  observeMessage,
  recordMessageEvent,
  renameConversationState,
  removeConversationState,
  applyRemoteReadState,
  applySharedSettings,
  checkMention,
  pendingDeleteFallbackRef,
  setActiveConversation,
  renameConversationMessages,
  removeConversationMessages,
  receiveMessageAck,
  receiveMessageFailed,
  receiveMessageSpam,
  reloadForNameFilter,
  removeMessage,
  removeMessagesFromSender,
  notifyIncomingMessage,
  notifyNewNode,
  onChannelMention,
  notifyMentionSound,
  maxRawPackets = MAX_RAW_PACKETS,
}: UseRealtimeAppStateArgs): UseWebSocketOptions {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;
  const mergeChannelIntoList = useCallback(
    (updated: Channel) => {
      setChannels((prev) => {
        const existingIndex = prev.findIndex((channel) => channel.key === updated.key);
        if (existingIndex === -1) {
          return [...prev, updated].sort((a, b) => a.name.localeCompare(b.name));
        }
        const next = [...prev];
        next[existingIndex] = updated;
        return next;
      });
    },
    [setChannels]
  );

  return useMemo(
    () => ({
      onHealth: (data: HealthStatus) => {
        const prev = prevHealthRef.current;
        prevHealthRef.current = data;
        // Health is re-broadcast on many backend events, often unchanged. Keep
        // the current object when nothing differs so the app does not re-render.
        setHealth((current) => (jsonEqual(current, data) ? current : data));
        const nextRadioState =
          data.radio_state ??
          (data.radio_initializing
            ? 'initializing'
            : data.radio_connected
              ? 'connected'
              : 'disconnected');
        const initializationCompleted =
          prev !== null &&
          prev.radio_connected &&
          prev.radio_initializing &&
          data.radio_connected &&
          !data.radio_initializing;

        if (prev !== null && prev.radio_connected !== data.radio_connected) {
          if (data.radio_connected) {
            toast.success(tRef.current('popout_status_connected'), {
              description: data.connection_info
                ? tRef.current('toast_radio_connected_via', { info: data.connection_info })
                : undefined,
            });
            fetchConfig();
            emitBuddyEvent({ kind: 'radio', state: 'connected' });
          } else {
            emitBuddyEvent({
              kind: 'radio',
              state: nextRadioState === 'paused' ? 'paused' : 'disconnected',
            });
            if (nextRadioState === 'paused') {
              toast.success(tRef.current('settings_radio_toast_connection_paused'));
            } else {
              toast.error(tRef.current('toast_radio_disconnected'), {
                description: tRef.current('toast_check_radio_connection'),
              });
            }
          }
        }

        if (initializationCompleted) {
          fetchConfig();
        }
      },
      onError: (error: { message: string; details?: string; code?: string }) => {
        const { title, description } = errorToastText(error, tRef.current);
        toast.error(title, { description });
      },
      onSuccess: (success: { message: string; details?: string }) => {
        toast.success(success.message, {
          description: success.details,
        });
      },
      onReconnect: () => {
        // Re-seed the packet feed from the DB so history survives reconnects
        // instead of being wiped. Falls back to clearing if the fetch fails.
        api
          .getRecentPackets({ limit: maxRawPackets })
          .then((data) => seedRawPacketStore({ packets: Array.isArray(data) ? data : [] }))
          .catch(() => clearRawPackets());
        reconcileOnReconnect();
        refreshUnreads();
        api.getChannels().then(setChannels).catch(console.error);
        fetchAllContacts()
          .then((data) => setContacts(data))
          .catch(console.error);
        // `bot_lists` events sent while the socket was down are gone.
        void loadBotLists().catch(console.error);
        // Settings another browser changed meanwhile.
        if (applySharedSettings) api.getSettings().then(applySharedSettings).catch(console.error);
        // Same for the made themes: the one on the screen may have been edited.
        window.dispatchEvent(new Event(MADE_THEMES_STALE_EVENT));
        // Same for the temporary radio session, scan and contact sightings.
        void loadTempRadio().catch(console.error);
        // And for views that follow messages outside the open chat.
        emitLiveMessageEvent({ kind: 'reconnected' });
      },
      onMessage: (msg: Message) => {
        if (isMessageBlocked(msg, blockedKeysRef.current, blockedNamesRef.current)) {
          return;
        }
        const isMutedChannel =
          msg.type === 'CHAN' &&
          !!msg.conversation_key &&
          channelsRef.current.some((c) => c.key === msg.conversation_key && c.muted);
        // Hidden by the chat hop-size, malformed, name or spam filter: stored (the list
        // filters it from view) but treated like a muted channel, so it raises
        // no unread count, notification, sound or mention ticker. Matches the
        // server's /unreads and Web Push, which apply the same settings.
        const isHopHidden =
          !msg.outgoing &&
          !!hiddenHopWidthsRef &&
          isMessageHiddenByHopWidth(msg.paths, hiddenHopWidthsRef.current);
        const isSfHidden =
          !msg.outgoing &&
          !!hiddenRadioSfsRef &&
          hiddenRadioSfsRef.current.has(sfBucket(msg.radio_stamp));
        const isMalformedHidden = !msg.outgoing && !!msg.malformed && !!hideMalformedRef?.current;
        const isNameHidden = !msg.outgoing && !!msg.name_filtered && !!hideNameFilteredRef?.current;
        const isSpamHidden = !msg.outgoing && !!msg.spam && !!hideSpamRef?.current;
        const isBotHidden = !!hideBotsRef?.current && isBotMessage(msg);
        // A command another companion sent to our radio (MeshCore 1.18 txt_type 3)
        // is not chat: stored and shown as a line, but never counted or notified.
        const isRemoteCliCommand = msg.txt_type === TXT_TYPE_CLI_COMMAND;
        // MeshDeck columns and the chat list previews follow every
        // conversation, not only the open one.
        emitLiveMessageEvent({
          kind: 'message',
          message: msg,
          hidden:
            isHopHidden ||
            isSfHidden ||
            isMalformedHidden ||
            isNameHidden ||
            isSpamHidden ||
            isBotHidden ||
            isRemoteCliCommand,
        });
        const isSilenced =
          isMutedChannel ||
          isHopHidden ||
          isSfHidden ||
          isMalformedHidden ||
          isNameHidden ||
          isSpamHidden ||
          isBotHidden ||
          isRemoteCliCommand;

        // Replies from meshcomod's command contact answer a command sent from
        // here: they count as unread, but notify nothing.
        const isLocalCommandReply =
          msg.type === 'PRIV' && isMeshcomodCommandContact(msg.conversation_key);

        const { added: isNewMessage, activeConversation: isForActiveConversation } =
          observeMessage(msg);

        if (!isSilenced) {
          recordMessageEvent({
            msg,
            activeConversation: isForActiveConversation,
            isNewMessage,
            hasMention: checkMention(msg.text),
          });
        }

        if (!msg.outgoing && isNewMessage && !isSilenced && !isLocalCommandReply) {
          notifyIncomingMessage?.(msg);
          notifyMentionSound?.(msg, {
            isForActiveConversation,
            // Rooms post as PRIV: whether it is one is up to the sound hook.
            hasMention: checkMention(msg.text),
          });
        }
        // A mention on a muted channel may still sound (mention mode "always").
        // Anything else that silences a message silences this too.
        const isMutedOnly =
          isMutedChannel &&
          !(isHopHidden || isSfHidden || isMalformedHidden || isNameHidden) &&
          !(isSpamHidden || isBotHidden || isRemoteCliCommand);
        if (!msg.outgoing && isNewMessage && isMutedOnly && checkMention(msg.text)) {
          notifyMentionSound?.(msg, {
            isForActiveConversation,
            hasMention: true,
            isMutedChannel: true,
          });
        }

        if (
          msg.type === 'PRIV' &&
          !msg.outgoing &&
          isNewMessage &&
          !isForActiveConversation &&
          !isSilenced &&
          !isLocalCommandReply
        ) {
          emitBuddyEvent({
            kind: 'dm',
            publicKey: msg.conversation_key,
            senderName: msg.sender_name ?? null,
          });
        }

        // Surface the mention ticker only for a new channel message that
        // @mentions the user while they are not viewing that channel. Muted
        // channels are excluded - muting means "don't surface this channel".
        if (
          msg.type === 'CHAN' &&
          !msg.outgoing &&
          isNewMessage &&
          !isForActiveConversation &&
          !isSilenced &&
          checkMention(msg.text)
        ) {
          onChannelMention?.(msg);
          emitBuddyEvent({
            kind: 'mention',
            channelKey: msg.conversation_key,
            messageId: msg.id,
            senderName: msg.sender_name ?? null,
          });
        }
      },
      onContact: (contact: Contact) => {
        setContacts((prev) => mergeContactIntoList(prev, contact));
      },
      onContactResolved: (previousPublicKey: string, contact: Contact) => {
        setContacts((prev) =>
          mergeContactIntoList(
            prev.filter((candidate) => candidate.public_key !== previousPublicKey),
            contact
          )
        );
        renameConversationMessages(previousPublicKey, contact.public_key);
        renameConversationState(
          getStateKey('contact', previousPublicKey),
          getStateKey('contact', contact.public_key)
        );

        const active = activeConversationRef.current;
        if (active?.type === 'contact' && active.id === previousPublicKey) {
          setActiveConversation({
            type: 'contact',
            id: contact.public_key,
            name: getContactDisplayName(
              contact.name,
              contact.public_key,
              contact.last_advert,
              contact.nickname
            ),
          });
        }
      },
      onChannel: (channel: Channel) => {
        mergeChannelIntoList(channel);
      },
      onContactDeleted: (publicKey: string, messagesDeleted?: boolean) => {
        setContacts((prev) => prev.filter((c) => c.public_key !== publicKey));
        removeConversationMessages(publicKey);
        if (messagesDeleted) removeMessagesFromSender?.(publicKey);
        removeConversationState(getStateKey('contact', publicKey));
        const active = activeConversationRef.current;
        if (active?.type === 'contact' && active.id === publicKey) {
          pendingDeleteFallbackRef.current = true;
          setActiveConversation(null);
        }
      },
      onChannelDeleted: (key: string) => {
        setChannels((prev) => prev.filter((c) => c.key !== key));
        removeConversationMessages(key);
        removeConversationState(getStateKey('channel', key));
        const active = activeConversationRef.current;
        if (active?.type === 'channel' && active.id === key) {
          pendingDeleteFallbackRef.current = true;
          setActiveConversation(null);
        }
      },
      onRawPacket: (packet: RawPacket) => {
        emitStatusDotPulse(packet.payload_type);
        recordRawPacket(packet, maxRawPackets);
      },
      onMessageAcked: (
        messageId: number,
        ackCount: number,
        paths?: MessagePath[],
        packetId?: number | null
      ) => {
        receiveMessageAck(messageId, ackCount, paths, packetId);
        emitLiveMessageEvent({ kind: 'acked', messageId, ackCount, paths });
      },
      onMessageFailed: (messageId: number, failedAt: number) => {
        const cached = conversationMessageCache.find(messageId);
        receiveMessageFailed?.(messageId, failedAt);
        // The desktop buddy only tells about a chat that is not on screen;
        // there the failed mark is in view already. A message this browser
        // does not have cached (sent elsewhere) is not announced either.
        if (cached?.type === 'PRIV' && !(cached.acked > 0)) {
          const active = activeConversationRef.current;
          if (!(active?.type === 'contact' && active.id === cached.conversation_key)) {
            emitBuddyEvent({ kind: 'send-failed', publicKey: cached.conversation_key, name: null });
          }
        }
      },
      onMessageSpam: (messageIds: number[], spam: boolean, ...rest: [duplicate?: boolean]) => {
        receiveMessageSpam?.(messageIds, spam, ...rest);
        emitLiveMessageEvent({ kind: 'spam', messageIds, spam, duplicate: rest[0] });
        // With "Hide spam" on, earlier copies that were counted as unread
        // just left (or rejoined) the count: take the server's totals.
        if (hideSpamRef?.current) void refreshUnreads();
      },
      onNameFilterApplied: () => {
        reloadForNameFilter?.();
      },
      onReadState: (payload: ReadStatePayload) => {
        applyRemoteReadState?.(payload);
      },
      onSharedSettings: (payload: SharedSettingsPayload) => {
        applySharedSettings?.(payload);
      },
      onMessageDeleted: (messageId: number) => {
        removeMessage?.(messageId);
        emitLiveMessageEvent({ kind: 'deleted', messageId });
        // Deleting an unread message changes its conversation's count (and
        // possibly the first-unread boundary); re-fetch the server-computed
        // totals rather than reproduce that logic here.
        void refreshUnreads();
      },
      onNewNode: (payload: NewNodePayload) => {
        notifyNewNode?.(payload);
        emitBuddyEvent({
          kind: 'new-node',
          count: payload.count,
          publicKey: payload.public_key,
          name: payload.name,
        });
      },
    }),
    [
      activeConversationRef,
      blockedKeysRef,
      blockedNamesRef,
      channelsRef,
      hiddenHopWidthsRef,
      hiddenRadioSfsRef,
      hideMalformedRef,
      hideNameFilteredRef,
      hideSpamRef,
      hideBotsRef,
      checkMention,
      fetchAllContacts,
      fetchConfig,
      removeConversationState,
      applyRemoteReadState,
      applySharedSettings,
      renameConversationState,
      renameConversationMessages,
      maxRawPackets,
      mergeChannelIntoList,
      pendingDeleteFallbackRef,
      prevHealthRef,
      recordMessageEvent,
      receiveMessageAck,
      receiveMessageFailed,
      receiveMessageSpam,
      reloadForNameFilter,
      removeMessage,
      removeMessagesFromSender,
      observeMessage,
      refreshUnreads,
      reconcileOnReconnect,
      removeConversationMessages,
      setActiveConversation,
      setChannels,
      setContacts,
      setHealth,
      notifyIncomingMessage,
      notifyNewNode,
      onChannelMention,
      notifyMentionSound,
    ]
  );
}
