import {
  buildTeamTelemetryPayload,
  buildTeamWaypointPayload,
  type TeamLocationFormat,
} from '../utils/teamPayloads';
import { useCallback, useRef, type MutableRefObject, type RefObject } from 'react';
import { api } from '../api';
import { toast } from '../components/ui/sonner';
import type { MessageInputHandle } from '../components/MessageInput';
import type { Channel, Contact, Conversation, Message, PathDiscoveryResponse } from '../types';
import { useT } from '../i18n';
import { getContactDisplayName } from '../utils/pubkey';
import { useConfirm } from '../components/ui/confirm-dialog';
import { mergeContactIntoList } from '../utils/contactMerge';
import { buildMarkerPayload } from '../utils/meshcoreOpenPayloads';
import { parseSenderFromText } from '../utils/messageParser';
import { buildReplyText } from '../utils/replyText';
import { getSavedReplyQuote } from '../utils/chatMarkupPreference';

interface UseConversationActionsArgs {
  activeConversation: Conversation | null;
  activeConversationRef: MutableRefObject<Conversation | null>;
  setContacts: React.Dispatch<React.SetStateAction<Contact[]>>;
  /** Current contacts, read when a DM reply needs the contact's advertised name. */
  contactsRef?: MutableRefObject<Contact[]>;
  setChannels: React.Dispatch<React.SetStateAction<Channel[]>>;
  observeMessage: (msg: Message) => { added: boolean; activeConversation: boolean };
  /** Drop a message locally: a local delete, or a failed DM replaced by its retry. */
  removeMessage: (messageId: number) => void;
  messageInputRef: RefObject<MessageInputHandle | null>;
  markConversationUnreadFromMessage: (args: {
    type: 'channel' | 'contact';
    id: string;
    messageId: number;
  }) => Promise<void>;
  /** Latest radio battery reading, put in a TEAM #TEL: beacon built for the composer. */
  radioBatteryMv?: number | null;
}

interface UseConversationActionsResult {
  /** `smaz`: send the text SMAZ-compressed when that is smaller. */
  handleSendMessage: (text: string, smaz?: boolean) => Promise<void>;
  handleResendChannelMessage: (messageId: number, newTimestamp?: boolean) => Promise<void>;
  handleRetryDirectMessage: (messageId: number) => Promise<void>;
  /** The override setters resolve true once saved, false when saving failed. */
  handleSetContactFloodScopeOverride: (
    publicKey: string,
    floodScopeOverride: string
  ) => Promise<boolean>;
  handleSetChannelFloodScopeOverride: (
    channelKey: string,
    floodScopeOverride: string
  ) => Promise<boolean>;
  handleSetChannelPathHashModeOverride: (
    channelKey: string,
    pathHashModeOverride: number | null
  ) => Promise<boolean>;
  handleSenderClick: (sender: string) => void;
  handleReactToMessage: (messageId: number, emoji: string) => Promise<void>;
  handleReplyToMessage: (message: Message) => void;
  handleDeleteMessage: (message: Message) => Promise<void>;
  handleMarkUnreadFromMessage: (message: Message) => Promise<void>;
  handleInsertLocation: (
    lat: number,
    lon: number,
    label: string,
    options?: TeamLocationFormat
  ) => void;
  handleTrace: () => Promise<void>;
  handlePathDiscovery: (publicKey: string) => Promise<PathDiscoveryResponse>;
}

export function useConversationActions({
  activeConversation,
  activeConversationRef,
  setContacts,
  contactsRef,
  setChannels,
  observeMessage,
  removeMessage,
  messageInputRef,
  markConversationUnreadFromMessage,
  radioBatteryMv,
}: UseConversationActionsArgs): UseConversationActionsResult {
  const t = useT();
  const confirm = useConfirm();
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

  const handleSendMessage = useCallback(
    async (text: string, smaz = false) => {
      if (!activeConversation) return;

      const conversationId = activeConversation.id;
      const sent =
        activeConversation.type === 'channel'
          ? await api.sendChannelMessage(activeConversation.id, text, smaz)
          : await api.sendDirectMessage(activeConversation.id, text, smaz);

      if (activeConversationRef.current?.id === conversationId) {
        observeMessage(sent);
      }
    },
    [activeConversation, activeConversationRef, observeMessage]
  );

  const handleResendChannelMessage = useCallback(
    async (messageId: number, newTimestamp?: boolean) => {
      try {
        const resent = await api.resendChannelMessage(messageId, newTimestamp);
        const resentMessage = resent.message;
        if (
          newTimestamp &&
          resentMessage &&
          activeConversationRef.current?.type === 'channel' &&
          activeConversationRef.current.id === resentMessage.conversation_key
        ) {
          observeMessage(resentMessage);
        }
        toast.success(
          tRef.current(newTimestamp ? 'toast_message_resent_new_timestamp' : 'toast_message_resent')
        );
      } catch (err) {
        toast.error(tRef.current('toast_resend_failed'), {
          description: err instanceof Error ? err.message : tRef.current('error_unknown'),
        });
      }
    },
    [activeConversationRef, observeMessage]
  );

  // Retry a failed DM: the server sends a new copy and deletes the failed row,
  // so the new bubble replaces the failed one.
  const handleRetryDirectMessage = useCallback(
    async (messageId: number) => {
      try {
        const resent = await api.resendDirectMessage(messageId);
        removeMessage?.(resent.replaced_message_id);
        if (activeConversationRef.current?.id === resent.message.conversation_key) {
          observeMessage(resent.message);
        }
        toast.success(t('chat_retry_sent'));
      } catch (err) {
        toast.error(t('chat_retry_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [activeConversationRef, observeMessage, removeMessage, t]
  );

  const handleSetChannelFloodScopeOverride = useCallback(
    async (channelKey: string, floodScopeOverride: string) => {
      try {
        const updated = await api.setChannelFloodScopeOverride(channelKey, floodScopeOverride);
        mergeChannelIntoList(updated);
        toast.success(
          tRef.current(
            updated.flood_scope_override
              ? 'toast_regional_override_saved'
              : 'toast_regional_override_cleared'
          )
        );
        return true;
      } catch (err) {
        toast.error(tRef.current('toast_regional_override_failed'), {
          description: err instanceof Error ? err.message : tRef.current('error_unknown'),
        });
        return false;
      }
    },
    [mergeChannelIntoList]
  );

  const handleSetContactFloodScopeOverride = useCallback(
    async (publicKey: string, floodScopeOverride: string) => {
      try {
        const updated = await api.setContactFloodScopeOverride(publicKey, floodScopeOverride);
        setContacts((prev) => mergeContactIntoList(prev, updated));
        toast.success(
          tRef.current(
            updated.flood_scope_override
              ? 'toast_regional_override_saved'
              : 'toast_regional_override_cleared'
          )
        );
        return true;
      } catch (err) {
        toast.error(tRef.current('toast_regional_override_failed'), {
          description: err instanceof Error ? err.message : tRef.current('error_unknown'),
        });
        return false;
      }
    },
    [setContacts]
  );

  const handleSetChannelPathHashModeOverride = useCallback(
    async (channelKey: string, pathHashModeOverride: number | null) => {
      try {
        const updated = await api.setChannelPathHashModeOverride(channelKey, pathHashModeOverride);
        mergeChannelIntoList(updated);
        toast.success(
          tRef.current(
            updated.path_hash_mode_override != null
              ? 'toast_hop_width_override_saved'
              : 'toast_hop_width_override_cleared'
          )
        );
        return true;
      } catch (err) {
        toast.error(tRef.current('toast_hop_width_override_failed'), {
          description: err instanceof Error ? err.message : tRef.current('error_unknown'),
        });
        return false;
      }
    },
    [mergeChannelIntoList]
  );

  const handleSenderClick = useCallback(
    (sender: string) => {
      messageInputRef.current?.appendText(`@[${sender}] `);
    },
    [messageInputRef]
  );

  const handleReactToMessage = useCallback(
    async (messageId: number, emoji: string) => {
      try {
        const sent = await api.reactToMessage(messageId, emoji);
        if (activeConversationRef.current?.id === sent.conversation_key) {
          observeMessage(sent);
        }
      } catch (err) {
        toast.error(t('chat_reaction_send_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [activeConversationRef, observeMessage, t]
  );

  // The name a DM reply mentions: the contact's advertised name. The
  // conversation's name can be a local nickname, which must not go on air.
  const dmMentionName = useCallback((): string | undefined => {
    const conv = activeConversationRef.current;
    if (!conv) return undefined;
    const contact = contactsRef?.current.find((c) => c.public_key === conv.id);
    if (!contact) return conv.name;
    // No nickname here: unnamed contacts keep the key prefix as before.
    return getContactDisplayName(contact.name, contact.public_key, contact.last_advert);
  }, [activeConversationRef, contactsRef]);

  const handleReplyToMessage = useCallback(
    (message: Message) => {
      // Channels mention the original sender; DMs mention the contact, as other
      // clients do. A room post names its author in sender_name (a plain DM names
      // the contact there too), so a room reply mentions the author, not the room.
      const parsed = parseSenderFromText(message.text);
      const isChannel = message.type === 'CHAN';
      const mentionName = isChannel
        ? parsed.sender
        : (!message.outgoing && message.sender_name) || dmMentionName();
      if (!mentionName) return;
      const body = isChannel ? parsed.content : message.text;
      messageInputRef.current?.appendText(buildReplyText(mentionName, body, getSavedReplyQuote()));
    },
    [dmMentionName, messageInputRef]
  );

  const handleDeleteMessage = useCallback(
    async (message: Message) => {
      const ok = await confirm({
        description: t('chat_delete_message_confirm'),
        confirmLabel: t('common_delete'),
        destructive: true,
      });
      if (!ok) return;
      try {
        await api.deleteMessage(message.id);
        // The backend also broadcasts message_deleted over WS (for other open
        // tabs); remove it here too so this tab updates without waiting on it.
        removeMessage(message.id);
      } catch (err) {
        toast.error(t('chat_delete_message_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [confirm, removeMessage, t]
  );

  const handleMarkUnreadFromMessage = useCallback(
    async (message: Message) => {
      const type = message.type === 'CHAN' ? 'channel' : 'contact';
      try {
        await markConversationUnreadFromMessage({
          type,
          id: message.conversation_key,
          messageId: message.id,
        });
        toast.success(t('chat_mark_unread_success'));
      } catch (err) {
        toast.error(t('chat_mark_unread_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [markConversationUnreadFromMessage, t]
  );

  // A ref: the battery changes with every health update, the handler should not.
  const radioBatteryMvRef = useRef(radioBatteryMv);
  radioBatteryMvRef.current = radioBatteryMv;
  const handleInsertLocation = useCallback(
    (lat: number, lon: number, label: string, options?: TeamLocationFormat) => {
      // Whatever the format, the text only lands in the composer; the user sends it.
      let payload: string;
      if (!options) {
        payload = buildMarkerPayload(lat, lon, label);
      } else if ('teamBeacon' in options) {
        payload = buildTeamTelemetryPayload(lat, lon, radioBatteryMvRef.current);
      } else {
        payload = buildTeamWaypointPayload({
          name: label,
          lat,
          lon,
          waypointType: options.teamWaypointType,
        });
      }
      messageInputRef.current?.appendText(`${payload} `);
    },
    [messageInputRef]
  );

  const handleTrace = useCallback(async () => {
    if (!activeConversation || activeConversation.type !== 'contact') return;
    toast(tRef.current('toast_trace_started'));
    try {
      const result = await api.requestTrace(activeConversation.id);
      const parts: string[] = [];
      if (result.remote_snr !== null) parts.push(`Remote SNR: ${result.remote_snr.toFixed(1)} dB`);
      if (result.local_snr !== null) parts.push(`Local SNR: ${result.local_snr.toFixed(1)} dB`);
      const detail = parts.join(', ');
      toast.success(
        detail
          ? tRef.current('toast_trace_complete_detail', { detail })
          : tRef.current('toast_trace_complete')
      );
    } catch (err) {
      toast.error(tRef.current('toast_trace_failed'), {
        description: err instanceof Error ? err.message : tRef.current('error_unknown'),
      });
    }
  }, [activeConversation]);

  const handlePathDiscovery = useCallback(
    async (publicKey: string) => {
      const result = await api.requestPathDiscovery(publicKey);
      setContacts((prev) => mergeContactIntoList(prev, result.contact));
      return result;
    },
    [setContacts]
  );

  return {
    handleSendMessage,
    handleResendChannelMessage,
    handleRetryDirectMessage,
    handleSetChannelFloodScopeOverride,
    handleSetContactFloodScopeOverride,
    handleSetChannelPathHashModeOverride,
    handleSenderClick,
    handleReactToMessage,
    handleReplyToMessage,
    handleDeleteMessage,
    handleMarkUnreadFromMessage,
    handleInsertLocation,
    handleTrace,
    handlePathDiscovery,
  };
}
