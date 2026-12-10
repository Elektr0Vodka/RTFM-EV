import { useEffect, useCallback, useRef, useState, useMemo, type MouseEvent } from 'react';
import { api } from './api';
import { MAX_RAW_PACKETS, seedRawPacketStore } from './stores/rawPacketStore';
import { takePrefetchOrFetch } from './prefetch';
import { useWebSocket } from './useWebSocket';
import {
  useAppShell,
  useUnreadCounts,
  useConversationMessages,
  useRadioControl,
  useAppSettings,
  useConversationRouter,
  useContactsAndChannels,
  useConversationActions,
  useConversationNavigation,
  useRealtimeAppState,
  useBrowserNotifications,
  useNewNodeNotifications,
  useMentionSound,
  useAppBadge,
  useFaviconBadge,
  useUnreadTitle,
  useReloadAfterUpdate,
  useMeshcomodConfig,
} from './hooks';
import { toast } from './components/ui/sonner';
import { useOtherRadioAlerts } from './gateway/useOtherRadioAlerts';
import { AppShell } from './components/AppShell';
import { DistressBanner } from './components/DistressBanner';
import { ChatPopoutShell } from './popout/ChatPopoutShell';
import { FinderPopoutShell } from './popout/FinderPopoutShell';
import {
  getPopoutMode,
  isFinderPopout,
  isChatConversation,
  isPopoutView,
  openChatPopout,
  openInMainApp,
  openMainAppAt,
} from './popout/popoutMode';
import { createMainPresenceTracker, type MainPresenceTracker } from './popout/mainPresence';
import { ChannelImportExportModal } from './components/ChannelImportExportModal';
import { DeleteContactDialog } from './components/DeleteContactDialog';
import type { MessageInputHandle } from './components/MessageInput';
import { DistanceUnitProvider } from './contexts/DistanceUnitContext';
import { PathHopWidthProvider } from './contexts/PathHopWidthContext';
import { RichPayloadProvider } from './contexts/RichPayloadContext';
import { LocationPreviewProvider } from './contexts/LocationPreviewContext';
import { usePush } from './contexts/PushSubscriptionContext';
import { messageContainsMention } from './utils/messageParser';
import { buildMentionEvent, type MentionEvent } from './components/MentionTicker';
import { getStateKey } from './utils/conversationState';
import { isConversationSoundMuted, toggleConversationSoundMuted } from './lib/mentionSoundMute';
import { getContactDisplayName } from './utils/pubkey';
import type { SearchNavigateTarget } from './components/SearchView';
import type {
  AnalyzerSite,
  BulkCreateHashtagChannelsResult,
  Channel,
  ContactGroup,
  Conversation,
  Message,
} from './types';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM } from './types';
import { shouldAutoFocusInput } from './utils/autoFocusInput';
import { computeRegionSeed } from './lib/regionSeed';
import { loadRegistry, recordMention, saveRegistry } from './lib/channelManager';
import { buildNameSet } from './lib/hashtagChannelState';
import { useLocale, useT } from './i18n';
import { getSettingsHash } from './utils/urlHash';
import { useAddContactHashRoute } from './hooks/useAddContactHashRoute';
import { resolveDateTimeFormat, setActiveDateTimeFormat } from './utils/dateTimeFormat';
import { DEFAULT_BATTERY_CHEMISTRY, setActiveBatteryChemistry } from './utils/batteryDisplay';
import { loadBotLists, subscribeBotLists } from './utils/botLists';
import { loadTempRadio, setCurrentRadioStamp, setTempRadioSupported } from './utils/tempRadio';
import { setSoundscapeContacts } from './soundscape/controller';
import { pageConversation } from './navigation/pageRegistry';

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

type NewMessagePrefillRequest =
  | {
      tab: 'hashtag';
      hashtagName: string;
      nonce: number;
    }
  | {
      tab: 'new-contact';
      publicKey: string;
      name: string;
      fromLink: boolean;
      nonce: number;
    }
  | {
      /** Contacts page "Import link": open on the Contact link tab, empty. */
      tab: 'contact-link';
      nonce: number;
    };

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

// Fallbacks with one reference, so a missing setting does not defeat a memo boundary.
const NO_STRINGS: string[] = [];
const NO_CONTACT_GROUPS: ContactGroup[] = [];
const NO_ANALYZER_SITES: AnalyzerSite[] = [];

export function App() {
  const quoteSearchOperatorValue = useCallback((value: string) => {
    return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  }, []);

  const t = useT();
  // Chat popup (`?popout=`): the same app with a chat-only shell. Fixed for the
  // lifetime of the page, since it comes from the URL the window was opened with.
  const [popoutMode] = useState(getPopoutMode);
  // Channel Finder window (`?popout=finder`): only the finder, never sound or notifications.
  const [finderPopout] = useState(() => isFinderPopout());
  // A popup stays silent (sound, notifications) while a main tab is open: both
  // receive the same messages. Without a tracker (the main app) this is true.
  const mainPresenceRef = useRef<MainPresenceTracker | null>(null);
  useEffect(() => {
    if (popoutMode === null) return;
    const tracker = createMainPresenceTracker();
    mainPresenceRef.current = tracker;
    return () => {
      mainPresenceRef.current = null;
      tracker.close();
    };
  }, [popoutMode]);
  const shouldNotifyHere = useCallback(
    () => !finderPopout && !mainPresenceRef.current?.isMainOpen(),
    [finderPopout]
  );

  const messageInputRef = useRef<MessageInputHandle>(null);
  const [channelUnreadMarker, setChannelUnreadMarker] = useState<ChannelUnreadMarker | null>(null);
  const [newMessagePrefillRequest, setNewMessagePrefillRequest] =
    useState<NewMessagePrefillRequest | null>(null);
  const [showBulkAddChannelTab, setShowBulkAddChannelTab] = useState(false);
  const [bulkAddResult, setBulkAddResult] = useState<BulkCreateHashtagChannelsResult | null>(null);
  // Contact waiting for the user's answer in DeleteContactDialog.
  const [pendingDeleteContactKey, setPendingDeleteContactKey] = useState<string | null>(null);
  const [visibilityVersion, setVisibilityVersion] = useState(0);
  const [soundMuteVersion, setSoundMuteVersion] = useState(0);
  const [showChannelImportExport, setShowChannelImportExport] = useState(false);
  const {
    notificationsSupported,
    notificationsPermission,
    isConversationNotificationsEnabled,
    toggleConversationNotifications,
    notifyIncomingMessage,
  } = useBrowserNotifications();
  const {
    newNodeNotificationsSupported,
    newNodeNotificationsPermission,
    newNodeNotificationsEnabled,
    newNodeNotificationTypes,
    setNewNodeNotificationsEnabled,
    setNewNodeNotificationType,
    handleNewNodeEvent,
  } = useNewNodeNotifications();
  const pushSubscription = usePush();
  const {
    showNewMessage,
    showSettings,
    settingsSection,
    sidebarOpen,
    showCracker,
    crackerRunning,
    localLabel,
    distanceUnit,
    renderRichPayloads,
    showPathHopWidth,
    showLocationPreview,
    setSettingsSection,
    setSidebarOpen,
    setCrackerRunning,
    setLocalLabel,
    setDistanceUnit,
    setRenderRichPayloads,
    setShowPathHopWidth,
    setShowLocationPreview,
    handleCloseSettingsView,
    handleToggleSettingsView,
    handleOpenNewMessage: openNewMessageModal,
    handleCloseNewMessage: closeNewMessageModal,
    handleToggleCracker,
  } = useAppShell();

  // Shared refs between useConversationRouter and useContactsAndChannels
  const pendingDeleteFallbackRef = useRef(false);
  const hasSetDefaultConversation = useRef(false);

  // Stable ref bridge: useContactsAndChannels needs setActiveConversation from
  // useConversationRouter, but useConversationRouter needs channels/contacts from
  // useContactsAndChannels. We break the cycle with a ref-based indirection.
  const setActiveConversationRef = useRef<(conv: Conversation | null) => void>(() => {});
  const removeConversationMessagesRef = useRef<(conversationId: string) => void>(() => {});
  // Stable wrappers, so the handlers built on them keep one reference.
  const setActiveConversationViaRef = useCallback(
    (conv: Conversation | null) => setActiveConversationRef.current(conv),
    []
  );
  const removeConversationMessagesViaRef = useCallback(
    (conversationId: string) => removeConversationMessagesRef.current(conversationId),
    []
  );

  // --- Extracted hooks ---

  const {
    health,
    setHealth,
    config,
    prevHealthRef,
    fetchConfig,
    handleSaveConfig,
    handleSetPrivateKey,
    handleReboot,
    handleDisconnect,
    handleReconnect,
    handleAdvertise,
    meshDiscovery,
    meshDiscoveryLoadingTarget,
    handleDiscoverMesh,
    regionDiscovery,
    regionDiscoveryLoading,
    handleDiscoverRegions,
    handleHealthRefresh,
  } = useRadioControl();

  // Meshcomod (DMC-EV) CAD state, shared with the Settings panel via a cached hook.
  const isMeshcomod = health?.radio_device_info?.is_meshcomod ?? false;
  const { cadSupported, cadEnabled, toggleCad } = useMeshcomodConfig(isMeshcomod);
  const handleToggleCad = useCallback(async () => {
    const next = cadEnabled === true ? false : true;
    try {
      await toggleCad();
      toast.success(next ? t('toast_cad_enabled') : t('toast_cad_disabled'));
    } catch {
      toast.error(t('toast_cad_toggle_failed'));
    }
  }, [cadEnabled, toggleCad, t]);

  const {
    appSettings,
    fetchAppSettings,
    handleSaveAppSettings,
    handleSetHiddenHopWidths,
    handleSetHiddenRadioSfs,
    handleSetHideMalformed,
    handleSetHideSpam,
    handleSetHideDuplicates,
    handleSetHideBots,
    handleSetHideNameFiltered,
    hiddenHopWidthsVersion,
    handleToggleBlockedKey,
    handleToggleBlockedName,
    handleToggleTrackedTelemetry,
    handleToggleTrackedTelemetryContact,
  } = useAppSettings();

  // Keep the app-wide date/time format in sync with the setting + UI language.
  // A pure derivation done in render so descendants read the current format on
  // their next render (App re-renders when the setting or locale changes).
  const { locale: uiLocale } = useLocale();
  setActiveDateTimeFormat(resolveDateTimeFormat(appSettings?.date_time_format ?? 'auto', uiLocale));

  // Keep the global default battery chemistry in sync with the setting. Callers
  // that display a specific node's battery (e.g. the telemetry map layer) pass
  // that node's own override instead; everything else falls back to this.
  setActiveBatteryChemistry(appSettings?.battery_chemistry ?? DEFAULT_BATTERY_CHEMISTRY);

  // Mention/DM notification sound. Plays via the websocket message path below.
  const { notifyMentionSound, playAlertSound } = useMentionSound({
    enabled: appSettings?.mention_sound_enabled ?? false,
    choice: appSettings?.mention_sound_choice ?? 'beep',
    volume: appSettings?.mention_sound_volume ?? 80,
    customVersion: appSettings?.mention_sound_custom?.updated_at ?? null,
  });
  // Multi-radio mode: unread badges and the sound for the other radios. The
  // chat popup leaves it to the main tab.
  useOtherRadioAlerts(playAlertSound, popoutMode === null && !finderPopout);

  // Seed known_regions from a repeater's reported region codes. Merges into the
  // existing list (deduped, wildcard dropped) and persists so the region pill and
  // scoped-flood decode pick up the new regions. Returns the count added.
  const handleSeedKnownRegions = useCallback(
    async (codes: string[]): Promise<number> => {
      const { merged, added } = computeRegionSeed(appSettings?.known_regions ?? [], codes);
      if (added.length > 0) {
        await handleSaveAppSettings({ known_regions: merged });
      }
      return added.length;
    },
    [appSettings?.known_regions, handleSaveAppSettings]
  );

  // Keep user's name in ref for mention detection in WebSocket callback
  const myNameRef = useRef<string | null>(null);
  useEffect(() => {
    myNameRef.current = config?.name ?? null;
  }, [config?.name]);

  // Bot lists: the chat marks and filters from this copy; later changes
  // arrive as `bot_lists` WebSocket events.
  useEffect(() => {
    void loadBotLists().catch((err) => console.error('Failed to load bot lists:', err));
  }, []);

  // Temporary radio settings, scan state and contact sightings; later changes
  // arrive as WebSocket events.
  useEffect(() => {
    void loadTempRadio().catch((err) => console.error('Failed to load radio settings state:', err));
  }, []);

  // Keep block lists in refs for WS callback filtering
  const blockedKeysRef = useRef<string[]>([]);
  const blockedNamesRef = useRef<string[]>([]);
  useEffect(() => {
    blockedKeysRef.current = appSettings?.blocked_keys ?? [];
    blockedNamesRef.current = appSettings?.blocked_names ?? [];
  }, [appSettings?.blocked_keys, appSettings?.blocked_names]);

  // Chat "Hide by hop size" filter (server setting), for the WS callback and
  // the message list. Stable array identity per selection via the joined key.
  const hiddenHopWidthsKey = (appSettings?.hidden_hop_widths ?? []).join(',');
  const hiddenHopWidths = useMemo(
    () => (hiddenHopWidthsKey ? hiddenHopWidthsKey.split(',').map(Number) : []),
    [hiddenHopWidthsKey]
  );
  const hiddenHopWidthsRef = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => {
    hiddenHopWidthsRef.current = new Set(hiddenHopWidths);
  }, [hiddenHopWidths]);

  // Chat SF filter (server setting; 0 = no stored radio settings), same consumers.
  const hiddenRadioSfsKey = (appSettings?.hidden_radio_sfs ?? []).join(',');
  const hiddenRadioSfs = useMemo(
    () => (hiddenRadioSfsKey ? hiddenRadioSfsKey.split(',').map(Number) : []),
    [hiddenRadioSfsKey]
  );
  const hiddenRadioSfsRef = useRef<ReadonlySet<number>>(new Set());
  useEffect(() => {
    hiddenRadioSfsRef.current = new Set(hiddenRadioSfs);
  }, [hiddenRadioSfs]);

  // The radio's current settings count as normal for SF pills outside a session.
  useEffect(() => {
    setCurrentRadioStamp(config?.radio ?? null);
  }, [config?.radio]);

  // OpenHop keeps its own radio settings: temporary settings are off there.
  const radioIsOpenHop = health?.radio_device_info?.is_openhop ?? false;
  useEffect(() => {
    setTempRadioSupported(!radioIsOpenHop);
  }, [radioIsOpenHop]);

  // Chat "Hide malformed" filter (server setting), same consumers.
  const hideMalformed = appSettings?.hide_malformed ?? false;
  const hideMalformedRef = useRef(false);
  useEffect(() => {
    hideMalformedRef.current = hideMalformed;
  }, [hideMalformed]);

  // Chat "Hide by name pattern" filter (server setting), same consumers.
  const hideNameFiltered = appSettings?.hide_name_filtered ?? false;
  const hideNameFilteredRef = useRef(false);
  useEffect(() => {
    hideNameFilteredRef.current = hideNameFiltered;
  }, [hideNameFiltered]);

  // Spam Guard: the master switch decides whether the page and the chat
  // actions exist at all; "Hide spam" works like "Hide malformed".
  const spamGuardEnabled = appSettings?.spam_guard_enabled ?? false;
  const hideSpam = appSettings?.hide_spam ?? false;
  const hideDuplicates = appSettings?.hide_duplicates ?? false;
  const hideSpamRef = useRef(false);
  useEffect(() => {
    hideSpamRef.current = hideSpam;
  }, [hideSpam]);
  // Chat "Hide bots" filter (server setting): listed senders raise no unread
  // count, sound or mention while it is on.
  const hideBots = appSettings?.hide_bots ?? false;
  const hideBotsRef = useRef(false);
  useEffect(() => {
    hideBotsRef.current = hideBots;
  }, [hideBots]);
  // "This is spam" / "Not spam" on a chat message. The answer feeds the
  // detector (a text block, or a trusted name) and sets the message's flag,
  // which comes back to every browser as a `message_spam` event.
  const handleSpamFeedback = useCallback(
    async (message: Message, spam: boolean) => {
      const sender = message.sender_name ?? '';
      const prefix = sender ? `${sender}: ` : '';
      const text = message.text.startsWith(prefix)
        ? message.text.slice(prefix.length)
        : message.text;
      try {
        if (spam) {
          await api.spamGuardAction(
            'mark_spam',
            { text, channel: message.conversation_key },
            message.id
          );
        } else {
          await api.spamGuardAction('not_spam', { sender }, message.id);
        }
      } catch (err) {
        toast.error(t('common_action_failed'), {
          description: err instanceof Error ? err.message : undefined,
        });
      }
    },
    [t]
  );

  // Check if a message mentions the user
  const checkMention = useCallback(
    (text: string): boolean => messageContainsMention(text, myNameRef.current),
    []
  );

  // useContactsAndChannels is called first - it uses the ref bridge for setActiveConversation
  const {
    contacts,
    contactsLoaded,
    channels,
    undecryptedCount,
    setContacts,
    setContactsLoaded,
    setChannels,
    fetchAllContacts,
    fetchUndecryptedCount,
    handleCreateContact,
    handleImportContactUri,
    handleCreateChannel,
    handleCreateHashtagChannel,
    handleBulkCreateHashtagChannels,
    handleDeleteChannel,
    handleDeleteContact,
  } = useContactsAndChannels({
    setActiveConversation: setActiveConversationViaRef,
    pendingDeleteFallbackRef,
    hasSetDefaultConversation,
    removeConversationMessages: removeConversationMessagesViaRef,
  });

  // Keep channels in a ref for WS callback mute filtering
  const channelsRef = useRef<Channel[]>([]);
  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  // ── Mention ticker ─────────────────────────────────────────────────────────
  // Pending @mentions surfaced by the WS callback for channels not being viewed.
  const MENTION_EXPIRE_MS = 10 * 60 * 1_000;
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
    [MENTION_EXPIRE_MS]
  );
  const handleDismissMention = useCallback((key: number) => {
    setPendingMentions((prev) => prev.filter((m) => m.key !== key));
  }, []);

  const handleToggleFavorite = useCallback(
    async (type: 'channel' | 'contact', id: string) => {
      // Optimistically toggle the favorite flag
      if (type === 'contact') {
        setContacts((prev) =>
          prev.map((c) => (c.public_key === id ? { ...c, favorite: !c.favorite } : c))
        );
      } else {
        setChannels((prev) =>
          prev.map((c) => (c.key === id ? { ...c, favorite: !c.favorite } : c))
        );
      }

      try {
        await api.toggleFavorite(type, id);
      } catch {
        // Revert on failure
        if (type === 'contact') {
          setContacts((prev) =>
            prev.map((c) => (c.public_key === id ? { ...c, favorite: !c.favorite } : c))
          );
        } else {
          setChannels((prev) =>
            prev.map((c) => (c.key === id ? { ...c, favorite: !c.favorite } : c))
          );
        }
        toast.error(t('toast_favorite_update_failed'));
      }
    },
    [setContacts, setChannels, t]
  );

  // Full-list replace for user-defined contact/channel groups (server-persisted
  // in app_settings.contact_groups). Membership edits, create/rename/delete all
  // funnel through here from the sidebar, ContactInfoBody and ChannelInfoPane -
  // each computes the "next" array with the pure helpers in utils/sidebarLayout
  // and hands it to this single PATCH, matching the other sidebar arrays.
  const handleUpdateContactGroups = useCallback(
    (next: ContactGroup[]) => handleSaveAppSettings({ contact_groups: next }),
    [handleSaveAppSettings]
  );

  // In the chat popup, anything that is not a chat (map, registry, repeater
  // dashboards, ...) opens in the main app instead of rendering here.
  const contactsRef = useRef(contacts);
  contactsRef.current = contacts;
  // The soundscape places a packet where its sender is, when the sender's position is known.
  useEffect(() => setSoundscapeContacts(contacts), [contacts]);
  const redirectToMainApp = useCallback(
    (conv: Conversation) => {
      if (popoutMode === null || isPopoutView(conv, contactsRef.current)) return false;
      openInMainApp(conv);
      return true;
    },
    [popoutMode]
  );

  // useConversationRouter is called second - it receives channels/contacts as inputs
  const {
    activeConversation,
    setActiveConversation,
    activeConversationRef,
    handleSelectConversation,
  } = useConversationRouter({
    channels,
    contacts,
    contactsLoaded,
    suspendHashSync: showSettings,
    setSidebarOpen,
    pendingDeleteFallbackRef,
    hasSetDefaultConversation,
    redirectConversation: redirectToMainApp,
  });

  // Wire up the ref bridge so useContactsAndChannels handlers reach the real setter
  setActiveConversationRef.current = setActiveConversation;

  const {
    targetMessageId,
    setTargetMessageId,
    infoPaneContactKey,
    infoPaneFromChannel,
    infoPaneChannelKey,
    searchPrefillRequest,
    handleOpenContactInfo,
    handleCloseContactInfo,
    handleOpenChannelInfo,
    handleCloseChannelInfo,
    handleSelectConversationWithTargetReset,
    handleNavigateToChannel,
    handleNavigateToMessage,
    handleOpenSearchWithQuery,
  } = useConversationNavigation({
    channels,
    contacts,
    handleSelectConversation,
    // The popup has no room for the full-page contact view; use the sheet.
    forceInfoSheet: popoutMode !== null,
  });

  // Custom hooks for conversation-specific functionality
  const {
    messages,
    messagesLoading,
    loadingOlder,
    hasOlderMessages,
    hasNewerMessages,
    loadingNewer,
    fetchOlderMessages,
    fetchNewerMessages,
    jumpToBottom,
    reloadCurrentConversation,
    observeMessage,
    receiveMessageAck,
    receiveMessageFailed,
    receiveMessageSpam,
    removeMessage,
    removeMessagesFromSender,
    reconcileOnReconnect,
    renameConversationMessages,
    removeConversationMessages,
    clearConversationMessages,
  } = useConversationMessages(activeConversation, targetMessageId);
  removeConversationMessagesRef.current = removeConversationMessages;

  // Auto-focus the message input on conversation change (desktop only by default)
  useEffect(() => {
    if (!activeConversation) return;
    if (activeConversation.type !== 'channel' && activeConversation.type !== 'contact') return;
    // Repeaters show a login form, not a message input
    if (activeConversation.type === 'contact') {
      const contact = contacts.find((c) => c.public_key === activeConversation.id);
      if (contact?.type === CONTACT_TYPE_REPEATER) return;
    }
    if (!shouldAutoFocusInput()) return;
    // Defer to let the input mount/render first
    const raf = requestAnimationFrame(() => messageInputRef.current?.focus?.());
    return () => cancelAnimationFrame(raf);
  }, [activeConversation?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Room servers replay stored history as a burst of DMs, all arriving with similar received_at
  // but spanning a wide range of sender_timestamps. Sort by sender_timestamp for room contacts
  // so the display reflects the original send order rather than our radio's receipt order.
  const activeContactIsRoom =
    activeConversation?.type === 'contact' &&
    contacts.find((c) => c.public_key === activeConversation.id)?.type === CONTACT_TYPE_ROOM;
  const sortedMessages = useMemo(() => {
    if (!activeContactIsRoom || messages.length === 0) return messages;
    return [...messages].sort((a, b) => {
      const aTs = a.sender_timestamp ?? a.received_at;
      const bTs = b.sender_timestamp ?? b.received_at;
      return aTs !== bTs ? aTs - bTs : a.id - b.id;
    });
  }, [activeContactIsRoom, messages]);

  const {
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
    refreshUnreads,
    applyRemoteReadState,
  } = useUnreadCounts(channels, contacts, activeConversation);
  useFaviconBadge(unreadCounts, mentions, channels, appSettings?.brand_icon || undefined);
  useUnreadTitle(unreadCounts, contacts, channels, appSettings?.brand_name || undefined);
  useAppBadge(unreadCounts, mentions, contacts, channels);
  useReloadAfterUpdate(health?.app_info);

  // The server excludes hop-hidden and malformed-hidden messages from unread
  // counts, so re-fetch them once it has stored a new filter selection.
  useEffect(() => {
    if (hiddenHopWidthsVersion > 0) void refreshUnreads();
  }, [hiddenHopWidthsVersion, refreshUnreads]);

  // A bot list changed: with "Hide bots" on, the server's unread totals moved.
  useEffect(
    () =>
      subscribeBotLists(() => {
        if (hideBotsRef.current) void refreshUnreads();
      }),
    [refreshUnreads]
  );

  const handleToggleMute = useCallback(
    async (key: string) => {
      setChannels((prev) => prev.map((c) => (c.key === key ? { ...c, muted: !c.muted } : c)));
      try {
        await api.toggleChannelMute(key);
        await refreshUnreads();
      } catch {
        setChannels((prev) => prev.map((c) => (c.key === key ? { ...c, muted: !c.muted } : c)));
        toast.error(t('toast_mute_update_failed'));
      }
    },
    [setChannels, refreshUnreads, t]
  );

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

  const gatedNotifyIncomingMessage = useCallback(
    (...args: Parameters<typeof notifyIncomingMessage>) => {
      if (shouldNotifyHere()) notifyIncomingMessage(...args);
    },
    [notifyIncomingMessage, shouldNotifyHere]
  );
  const gatedNotifyNewNode = useCallback(
    (...args: Parameters<typeof handleNewNodeEvent>) => {
      if (shouldNotifyHere()) handleNewNodeEvent(...args);
    },
    [handleNewNodeEvent, shouldNotifyHere]
  );
  const gatedNotifyMentionSound = useCallback(
    (...args: Parameters<typeof notifyMentionSound>) => {
      if (shouldNotifyHere()) notifyMentionSound(...args);
    },
    [notifyMentionSound, shouldNotifyHere]
  );

  const handleVisibilityPolicyChanged = useCallback(() => {
    clearConversationMessages();
    reloadCurrentConversation();
    void refreshUnreads();
    setVisibilityVersion((current) => current + 1);
  }, [clearConversationMessages, refreshUnreads, reloadCurrentConversation]);

  const wsHandlers = useRealtimeAppState({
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
    checkMention,
    pendingDeleteFallbackRef,
    setActiveConversation,
    renameConversationMessages,
    removeConversationMessages,
    receiveMessageAck,
    receiveMessageFailed,
    receiveMessageSpam,
    reloadForNameFilter: handleVisibilityPolicyChanged,
    removeMessage,
    removeMessagesFromSender,
    notifyIncomingMessage: gatedNotifyIncomingMessage,
    notifyNewNode: gatedNotifyNewNode,
    onChannelMention: handleChannelMention,
    notifyMentionSound: gatedNotifyMentionSound,
  });

  const handleBlockKey = useCallback(
    async (key: string) => {
      await handleToggleBlockedKey(key);
      handleVisibilityPolicyChanged();
    },
    [handleToggleBlockedKey, handleVisibilityPolicyChanged]
  );

  const handleBlockName = useCallback(
    async (name: string) => {
      await handleToggleBlockedName(name);
      handleVisibilityPolicyChanged();
    },
    [handleToggleBlockedName, handleVisibilityPolicyChanged]
  );
  const {
    handleSendMessage,
    handleResendChannelMessage,
    handleRetryDirectMessage,
    handleReactToMessage,
    handleReplyToMessage,
    handleDeleteMessage,
    handleMarkUnreadFromMessage,
    handleSetChannelFloodScopeOverride,
    handleSetContactFloodScopeOverride,
    handleSetChannelPathHashModeOverride,
    handleSenderClick,
    handleInsertLocation,
    handleTrace,
    handlePathDiscovery,
  } = useConversationActions({
    activeConversation,
    activeConversationRef,
    setContacts,
    contactsRef,
    setChannels,
    observeMessage,
    removeMessage,
    messageInputRef,
    markConversationUnreadFromMessage,
    radioBatteryMv: health?.radio_stats?.battery_mv,
  });
  const handleCreateCrackedChannel = useCallback(
    async (name: string, key: string) => {
      const created = await api.createChannel(name, key);
      const updatedChannels = await api.getChannels();
      setChannels(updatedChannels);
      await api.decryptHistoricalPackets({
        key_type: 'channel',
        channel_key: created.key,
      });
      void fetchUndecryptedCount().catch((error) => {
        console.error('Failed to refresh undecrypted count after cracked channel create:', error);
      });
    },
    [fetchUndecryptedCount, setChannels]
  );

  const handleOpenNewMessage = useCallback(
    (event?: MouseEvent<HTMLButtonElement>) => {
      setNewMessagePrefillRequest(null);
      setShowBulkAddChannelTab(event?.altKey === true);
      openNewMessageModal();
    },
    [openNewMessageModal]
  );

  const handleCloseNewMessage = useCallback(() => {
    setNewMessagePrefillRequest(null);
    setShowBulkAddChannelTab(false);
    closeNewMessageModal();
  }, [closeNewMessageModal]);

  const handleCloseBulkAddResults = useCallback(() => {
    setBulkAddResult(null);
  }, []);

  const handleCoordinateClick = useCallback(
    (lat: number, lon: number, label: string) => {
      setActiveConversation({
        type: 'map',
        id: 'map',
        name: t('nav_node_map'),
        mapFocusLatLon: [lat, lon],
        ...(label && { mapFocusLabel: label }),
      });
    },
    [setActiveConversation, t]
  );

  const handleChannelReferenceClick = useCallback(
    (channelName: string) => {
      const existingChannel = channels.find((channel) => channel.name === channelName);
      if (existingChannel) {
        handleNavigateToChannel(existingChannel.key);
        return;
      }

      setNewMessagePrefillRequest((previous) => ({
        tab: 'hashtag',
        hashtagName: channelName.slice(1),
        nonce: (previous?.nonce ?? 0) + 1,
      }));
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    [channels, handleNavigateToChannel, openNewMessageModal]
  );

  // #add-contact?pubkey=<64 hex>&name=<text>: open the New contact form,
  // pre-filled. This never adds the contact; that takes the user's click.
  useAddContactHashRoute(
    (request) => {
      setNewMessagePrefillRequest((previous) => ({
        tab: 'new-contact',
        publicKey: request.publicKey,
        name: request.name,
        fromLink: true,
        nonce: (previous?.nonce ?? 0) + 1,
      }));
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    () => toast.error(t('toast_add_contact_link_invalid'))
  );

  // Channel Registry names (lowercased, '#'-normalised) for classifying #hashtag
  // references in chat. Re-derived when a mention is captured (nonce bump).
  const [registryNonce, setRegistryNonce] = useState(0);
  const registryNames = useMemo(
    // registryNonce is a deliberate cache-buster; loadRegistry() reads localStorage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    () => buildNameSet(loadRegistry().map((e) => e.channel)),
    [registryNonce]
  );
  const handleHashtagAdded = useCallback((channelName: string) => {
    const { result, added } = recordMention(channelName, loadRegistry());
    if (added) {
      saveRegistry(result);
      setRegistryNonce((n) => n + 1);
    }
  }, []);

  const handleBulkAddChannels = useCallback(
    async (channelNames: string[], tryHistorical: boolean) => {
      const result = await handleBulkCreateHashtagChannels(channelNames, tryHistorical);
      setBulkAddResult(result);
    },
    [handleBulkCreateHashtagChannels]
  );

  // Sidebar, StatusBar, ChatHeader and MessageList are memo boundaries: the
  // props below keep their reference while unchanged, so a health update or a
  // message elsewhere does not redraw them (see frontend/AGENTS.md).
  const handleMarkAllRead = useCallback(() => {
    void markAllRead();
  }, [markAllRead]);
  const handleOpenChannelImportExport = useCallback(() => setShowChannelImportExport(true), []);
  const ownedKeysKey = health?.radio_identity?.owned_keys?.join(',');
  const ownedKeys = useMemo(
    () => (ownedKeysKey === undefined ? undefined : ownedKeysKey.split(',').filter(Boolean)),
    [ownedKeysKey]
  );
  const handleTargetReached = useCallback(() => setTargetMessageId(null), [setTargetMessageId]);
  const handleDismissUnreadMarker = useCallback(() => setChannelUnreadMarker(null), []);
  const handleAskDeleteContact = useCallback(
    async (publicKey: string) => setPendingDeleteContactKey(publicKey),
    []
  );
  // Inline `<pubkey:type:Name>` share: add with the shared name/type, no
  // historical decrypt (a local radio command; nothing goes on air).
  const handleAddSharedContact = useCallback(
    (publicKey: string, name: string, type: number) =>
      handleCreateContact(name, publicKey, false, type),
    [handleCreateContact]
  );
  const handleToggleNotifications = useCallback(() => {
    if (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') {
      void toggleConversationNotifications(
        activeConversation.type,
        activeConversation.id,
        activeConversation.name
      );
    }
  }, [activeConversation, toggleConversationNotifications]);
  const handleToggleSoundMute = useCallback(() => {
    if (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') {
      toggleConversationSoundMuted(activeConversation.type, activeConversation.id);
      setSoundMuteVersion((v) => v + 1);
    }
  }, [activeConversation]);
  const handleTogglePush = useCallback(async () => {
    if (
      !activeConversation ||
      (activeConversation.type !== 'contact' && activeConversation.type !== 'channel')
    )
      return;
    const key = getStateKey(activeConversation.type, activeConversation.id);
    const pushEnabled = pushSubscription.isConversationPushEnabled(key);

    if (!pushEnabled && !pushSubscription.isSubscribed) {
      const subscriptionId = await pushSubscription.subscribe();
      if (!subscriptionId) {
        return;
      }
    }

    await pushSubscription.toggleConversation(key);
  }, [activeConversation, pushSubscription]);
  const handleOpenPushSettings = useCallback(() => {
    if (popoutMode !== null) {
      openMainAppAt(getSettingsHash('notifications'));
      return;
    }
    setSettingsSection('notifications');
    if (!showSettings) handleToggleSettingsView();
  }, [popoutMode, setSettingsSection, showSettings, handleToggleSettingsView]);
  const statusProps = {
    health,
    config,
    brandName: appSettings?.brand_name || undefined,
    brandHidden: appSettings?.brand_hidden ?? false,
    brandIcon: appSettings?.brand_icon || undefined,
  };
  const sidebarProps = {
    contacts,
    channels,
    activeConversation,
    spamGuardEnabled,
    wardriveEnabled: health?.wardrive_enabled === true,
    onSelectConversation: handleSelectConversationWithTargetReset,
    onNewMessage: handleOpenNewMessage,
    lastMessageTimes,
    unreadCounts,
    mentions,
    showCracker,
    crackerRunning,
    onToggleCracker: handleToggleCracker,
    onMarkAllRead: handleMarkAllRead,
    onMarkSectionRead: markConversationsRead,
    onOpenChannelImportExport: handleOpenChannelImportExport,
    isConversationNotificationsEnabled,
    blockedKeys: appSettings?.blocked_keys ?? NO_STRINGS,
    blockedNames: appSettings?.blocked_names ?? NO_STRINGS,
    sidebarSectionOrder: appSettings?.sidebar_section_order ?? NO_STRINGS,
    sidebarToolOrder: appSettings?.sidebar_tool_order ?? NO_STRINGS,
    sidebarFavoritesOrder: appSettings?.sidebar_favorites_order ?? NO_STRINGS,
    sidebarFavoriteSortOrders: appSettings?.sidebar_favorite_sort_orders,
    sidebarHidden: appSettings?.sidebar_hidden,
    contactGroups: appSettings?.contact_groups ?? NO_CONTACT_GROUPS,
    ownPublicKey: config?.public_key ?? null,
    ownedKeys,
    onSaveSidebarOrder: handleSaveAppSettings,
  };
  const bulkAddChannelResultModalProps = {
    result: bulkAddResult,
  };
  const handleOpenFleetAsset = (assetId: number) => {
    handleSelectConversationWithTargetReset({
      type: 'fleet',
      id: String(assetId),
      name: t('nav_fleet'),
    });
  };
  // Contacts page buttons: the New message dialog on its contact tabs, empty.
  const openContactDialog = useCallback(
    (tab: 'new-contact' | 'contact-link') => {
      setNewMessagePrefillRequest((previous) =>
        tab === 'new-contact'
          ? {
              tab,
              publicKey: '',
              name: '',
              fromLink: false,
              nonce: (previous?.nonce ?? 0) + 1,
            }
          : { tab, nonce: (previous?.nonce ?? 0) + 1 }
      );
      setShowBulkAddChannelTab(false);
      openNewMessageModal();
    },
    [openNewMessageModal]
  );
  const contactsPageProps = {
    appSettings,
    onSaveAppSettings: handleSaveAppSettings,
    onToggleBlockedKey: handleBlockKey,
    onToggleBlockedName: handleBlockName,
    onVisibilityPolicyChanged: handleVisibilityPolicyChanged,
    onContactsDeleted: (deletedKeys: string[]) => {
      const keySet = new Set(deletedKeys.map((k) => k.toLowerCase()));
      setContacts((prev) => prev.filter((c) => !keySet.has(c.public_key.toLowerCase())));
    },
    onRefreshContacts: () => fetchAllContacts().then(setContacts),
    onOpenContact: (publicKey: string) => handleOpenContactInfo(publicKey),
    onAddContact: () => openContactDialog('new-contact'),
    onImportLink: () => openContactDialog('contact-link'),
  };
  const conversationPaneProps = {
    activeConversation,
    contactsPageProps,
    onNavigateToMessage: handleNavigateToMessage,
    contacts,
    channels,
    config,
    health,
    cadCapable: isMeshcomod,
    cadSupported,
    cadEnabled,
    onToggleCad: handleToggleCad,
    messages: sortedMessages,
    preSorted: activeContactIsRoom,
    messagesLoading,
    loadingOlder,
    hasOlderMessages,
    unreadSummaryAfter:
      activeConversation?.type === 'channel' &&
      channelUnreadMarker?.channelId === activeConversation.id &&
      appSettings?.ollama_enabled
        ? channelUnreadMarker.summarizeAfter
        : null,
    translateEnabled: !!appSettings?.ollama_enabled && !!appSettings.ollama_model.trim(),
    unreadMarkerMessageId:
      activeConversation?.type === 'channel' &&
      channelUnreadMarker?.channelId === activeConversation.id
        ? resolveUnreadMarkerId(
            channelUnreadMarker.messageId,
            unreadLastReadAts[getStateKey('channel', activeConversation.id)] ?? null,
            messages
          )
        : undefined,
    onNavigateToUnread: setTargetMessageId,
    onJumpToMessage: setTargetMessageId,
    onReactToMessage: handleReactToMessage,
    onRetryDirectMessage: handleRetryDirectMessage,
    onReplyToMessage: handleReplyToMessage,
    onDeleteMessage: handleDeleteMessage,
    onMarkUnreadFromMessage: handleMarkUnreadFromMessage,
    targetMessageId,
    hasNewerMessages,
    loadingNewer,
    messageInputRef,
    onTrace: handleTrace,
    onRunTracePath: api.requestRadioTrace,
    onPathDiscovery: handlePathDiscovery,
    onToggleFavorite: handleToggleFavorite,
    onToggleMute: handleToggleMute,
    onDeleteContact: handleAskDeleteContact,
    onDeleteChannel: handleDeleteChannel,
    onAddRegistryChannels: (channelNames: string[]) => handleBulkAddChannels(channelNames, false),
    onSetChannelFloodScopeOverride: handleSetChannelFloodScopeOverride,
    onSetContactFloodScopeOverride: handleSetContactFloodScopeOverride,
    onSetChannelPathHashModeOverride: handleSetChannelPathHashModeOverride,
    onSelectConversation: handleSelectConversationWithTargetReset,
    onOpenContactInfo: handleOpenContactInfo,
    // Inline `<pubkey:type:Name>` share: add with the shared name/type, no
    // historical decrypt (a local radio command; nothing goes on air).
    onAddSharedContact: handleAddSharedContact,
    onOpenChannelInfo: handleOpenChannelInfo,
    onSenderClick: handleSenderClick,
    onChannelReferenceClick: handleChannelReferenceClick,
    registryNames,
    packetFeedSort: appSettings?.packet_feed_sort ?? 'oldest',
    packetHistorySort: appSettings?.packet_history_sort ?? 'oldest',
    packetGroupByContent: appSettings?.packet_group_by_content ?? false,
    meshHealthPageSize: appSettings?.mesh_health_page_size ?? 50,
    mapHomeMode: appSettings?.map_home_mode ?? 'auto',
    mapHomeLat: appSettings?.map_home_lat ?? null,
    mapHomeLon: appSettings?.map_home_lon ?? null,
    mapHomeZoom: appSettings?.map_home_zoom ?? null,
    meshDiscovery,
    meshDiscoveryLoadingTarget,
    onDiscoverMesh: handleDiscoverMesh,
    onAdvertise: handleAdvertise,
    regionDiscovery,
    regionDiscoveryLoading,
    onDiscoverRegions: handleDiscoverRegions,
    onSaveAppSettings: handleSaveAppSettings,
    handyInfo: appSettings?.handy_info ?? null,
    autoAddMentionedChannels: appSettings?.auto_add_mentioned_channels ?? false,
    parsePubkeys: appSettings?.chat_parse_pubkeys ?? false,
    parseCoordinates: appSettings?.chat_parse_coordinates ?? false,
    linkifyUrls: appSettings?.chat_linkify_urls ?? true,
    showUrlPreviews: appSettings?.chat_url_previews ?? false,
    hiddenHopWidths,
    onHiddenHopWidthsChange: handleSetHiddenHopWidths,
    hiddenRadioSfs,
    onHiddenRadioSfsChange: handleSetHiddenRadioSfs,
    hideMalformed,
    onHideMalformedChange: handleSetHideMalformed,
    hideNameFiltered,
    onHideNameFilteredChange: handleSetHideNameFiltered,
    spamGuardEnabled,
    hideSpam,
    onHideSpamChange: handleSetHideSpam,
    hideDuplicates,
    onHideDuplicatesChange: handleSetHideDuplicates,
    hideBots,
    onHideBotsChange: handleSetHideBots,
    onSpamFeedback: handleSpamFeedback,
    analyzerSites: appSettings?.analyzer_sites ?? NO_ANALYZER_SITES,
    onHashtagAdded: handleHashtagAdded,
    onInsertLocation: handleInsertLocation,
    onCoordinateClick: handleCoordinateClick,
    onLoadOlder: fetchOlderMessages,
    onResendChannelMessage: handleResendChannelMessage,
    onTargetReached: handleTargetReached,
    onLoadNewer: fetchNewerMessages,
    onJumpToBottom: jumpToBottom,
    onSendMessage: handleSendMessage,
    onDismissUnreadMarker: handleDismissUnreadMarker,
    notificationsSupported,
    notificationsPermission,
    notificationsEnabled:
      activeConversation?.type === 'contact' || activeConversation?.type === 'channel'
        ? isConversationNotificationsEnabled(activeConversation.type, activeConversation.id)
        : false,
    onToggleNotifications: handleToggleNotifications,
    soundMuted:
      (activeConversation?.type === 'contact' || activeConversation?.type === 'channel') &&
      // soundMuteVersion forces recompute after a toggle (localStorage read).
      soundMuteVersion >= 0 &&
      isConversationSoundMuted(activeConversation.type, activeConversation.id),
    onToggleSoundMute: handleToggleSoundMute,
    pushSupported: pushSubscription.isSupported,
    pushSubscribed: pushSubscription.isSubscribed,
    pushEnabledForConversation:
      activeConversation?.type === 'contact' || activeConversation?.type === 'channel'
        ? pushSubscription.isConversationPushEnabled(
            getStateKey(activeConversation.type, activeConversation.id)
          )
        : false,
    onTogglePush: handleTogglePush,
    onOpenPushSettings: handleOpenPushSettings,
    trackedTelemetryRepeaters: appSettings?.tracked_telemetry_repeaters ?? [],
    onToggleTrackedTelemetry: handleToggleTrackedTelemetry,
    onSeedKnownRegions: handleSeedKnownRegions,
    blockedKeys: appSettings?.blocked_keys,
    blockedNames: appSettings?.blocked_names,
    contactInfoViewProps: {
      onNavigateToChannel: handleNavigateToChannel,
      onNavigateToMessage: handleNavigateToMessage,
      onSearchMessagesByKey: (publicKey: string) => {
        handleOpenSearchWithQuery(`user:${publicKey}`);
      },
      onToggleBlockedKey: handleBlockKey,
      onToggleBlockedName: handleBlockName,
      trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
      onToggleTrackedTelemetryContact: handleToggleTrackedTelemetryContact,
      contactGroups: appSettings?.contact_groups ?? [],
      onUpdateContactGroups: handleUpdateContactGroups,
      onOpenConversation: (publicKey: string) => {
        const target = contacts.find((c) => c.public_key === publicKey);
        handleSelectConversationWithTargetReset({
          type: 'contact',
          id: publicKey,
          name: getContactDisplayName(
            target?.name ?? null,
            publicKey,
            target?.last_advert ?? null,
            target?.nickname
          ),
        });
      },
      onOpenFleetAsset: handleOpenFleetAsset,
    },
  };
  const searchProps = {
    contacts,
    channels,
    visibilityVersion,
    onNavigateToMessage: handleNavigateToMessage,
    prefillRequest: searchPrefillRequest,
  };
  const settingsProps = {
    config,
    health,
    appSettings,
    onSave: handleSaveConfig,
    onSaveAppSettings: handleSaveAppSettings,
    onSetPrivateKey: handleSetPrivateKey,
    onReboot: handleReboot,
    onDisconnect: handleDisconnect,
    onReconnect: handleReconnect,
    onAdvertise: handleAdvertise,
    onHealthRefresh: handleHealthRefresh,
    onRefreshAppSettings: fetchAppSettings,
    onOpenContactsPage: () => {
      handleCloseSettingsView();
      handleSelectConversation(pageConversation('contacts', t));
    },
    contacts,
    channels,
    onBulkDeleteChannels: (deletedKeys: string[]) => {
      const keySet = new Set(deletedKeys.map((k) => k.toLowerCase()));
      setChannels((prev) => prev.filter((c) => !keySet.has(c.key.toLowerCase())));
    },
    trackedTelemetryRepeaters: appSettings?.tracked_telemetry_repeaters ?? [],
    onToggleTrackedTelemetry: handleToggleTrackedTelemetry,
    trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
    onToggleTrackedTelemetryContact: handleToggleTrackedTelemetryContact,
    newNodeNotificationsSupported,
    newNodeNotificationsPermission,
    newNodeNotificationsEnabled,
    newNodeNotificationTypes,
    onSetNewNodeNotificationsEnabled: setNewNodeNotificationsEnabled,
    onSetNewNodeNotificationType: setNewNodeNotificationType,
  };
  const crackerProps = {
    channels,
    onChannelCreate: handleCreateCrackedChannel,
  };
  const newMessageModalProps = {
    undecryptedCount,
    showBulkAddChannelTab,
    prefillRequest: newMessagePrefillRequest,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    onCreateContact: handleCreateContact,
    onCreateChannel: handleCreateChannel,
    onCreateHashtagChannel: handleCreateHashtagChannel,
    onBulkAddHashtagChannels: handleBulkAddChannels,
    onImportContactUri: handleImportContactUri,
  };
  const contactInfoPaneProps = {
    cliSupported: !!health?.radio_device_info?.cli_supported,
    contactKey: infoPaneContactKey,
    fromChannel: infoPaneFromChannel,
    onClose: handleCloseContactInfo,
    contacts,
    config,
    onToggleFavorite: handleToggleFavorite,
    onNavigateToChannel: handleNavigateToChannel,
    onNavigateToMessage: (target: SearchNavigateTarget) => {
      handleCloseContactInfo();
      handleNavigateToMessage(target);
    },
    onSearchMessagesByKey: (publicKey: string) => {
      handleOpenSearchWithQuery(`user:${publicKey}`);
    },
    onSearchMessagesByName: (name: string) => {
      handleOpenSearchWithQuery(`user:${quoteSearchOperatorValue(name)}`);
    },
    onToggleBlockedKey: handleBlockKey,
    onToggleBlockedName: handleBlockName,
    blockedKeys: appSettings?.blocked_keys ?? [],
    blockedNames: appSettings?.blocked_names ?? [],
    trackedTelemetryContacts: appSettings?.tracked_telemetry_contacts ?? [],
    onToggleTrackedTelemetryContact: handleToggleTrackedTelemetryContact,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    contactGroups: appSettings?.contact_groups ?? [],
    onUpdateContactGroups: handleUpdateContactGroups,
    onOpenContactInfo: handleOpenContactInfo,
    onOpenConversation: (publicKey: string) => {
      const target = contacts.find((c) => c.public_key === publicKey);
      handleSelectConversationWithTargetReset({
        type: 'contact',
        id: publicKey,
        name: getContactDisplayName(
          target?.name ?? null,
          publicKey,
          target?.last_advert ?? null,
          target?.nickname
        ),
      });
      handleCloseContactInfo();
    },
    onOpenFleetAsset: (assetId: number) => {
      handleOpenFleetAsset(assetId);
      handleCloseContactInfo();
    },
  };
  const channelInfoPaneProps = {
    channelKey: infoPaneChannelKey,
    onClose: handleCloseChannelInfo,
    channels,
    onToggleFavorite: handleToggleFavorite,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    contactGroups: appSettings?.contact_groups ?? [],
    onUpdateContactGroups: handleUpdateContactGroups,
    onEditInRegistry: (channelKey: string) => {
      handleCloseChannelInfo();
      handleSelectConversationWithTargetReset({
        type: 'channel-registry',
        id: 'channel-registry',
        name: t('channel_registry_title'),
        registryEditKey: channelKey,
      });
    },
  };

  // Connect to WebSocket. The popup asks for the chat profile, which leaves
  // out the raw packet stream it never renders.
  useWebSocket(wsHandlers, popoutMode !== null ? 'chat' : undefined);

  // Reads the refs, so the status bar's button keeps one reference.
  const handleOpenChatWindow = useCallback(() => {
    const active = activeConversationRef.current;
    const conv = isChatConversation(active, contactsRef.current) ? active : null;
    if (!openChatPopout('chat', conv)) {
      toast.error(t('popout_blocked'));
    }
  }, [activeConversationRef, t]);

  // Initial fetch for config, settings, and data
  useEffect(() => {
    fetchConfig();
    fetchAppSettings();
    fetchUndecryptedCount();

    // Seed the raw packet feed from the DB so recent history is present on load
    // (and after a full reload), not just packets observed live over the WS.
    // The first screen does not need it, so it waits until the contacts are in
    // and the page is idle. The chat popup has no packet views, so it skips this.
    const seedRecentPackets = () => {
      if (popoutMode !== null) return;
      const load = () =>
        api
          .getRecentPackets({ limit: MAX_RAW_PACKETS })
          .then((data) => seedRawPacketStore({ packets: Array.isArray(data) ? data : [] }))
          .catch(console.error);
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(() => void load(), { timeout: 1000 });
      } else {
        window.setTimeout(() => void load(), 0);
      }
    };

    // Fetch contacts and channels via REST (parallel, faster than WS serial push)
    takePrefetchOrFetch('channels', api.getChannels).then(setChannels).catch(console.error);
    fetchAllContacts()
      .then((data) => {
        setContacts(data);
        setContactsLoaded(true);
      })
      .catch((err) => {
        console.error(err);
        setContactsLoaded(true);
      })
      .finally(seedRecentPackets);
  }, [
    fetchConfig,
    fetchAppSettings,
    fetchUndecryptedCount,
    fetchAllContacts,
    setChannels,
    setContacts,
    setContactsLoaded,
    popoutMode,
  ]);
  return (
    <DistanceUnitProvider distanceUnit={distanceUnit} setDistanceUnit={setDistanceUnit}>
      <RichPayloadProvider
        renderRichPayloads={renderRichPayloads}
        setRenderRichPayloads={setRenderRichPayloads}
      >
        <PathHopWidthProvider
          showPathHopWidth={showPathHopWidth}
          setShowPathHopWidth={setShowPathHopWidth}
        >
          <LocationPreviewProvider
            showLocationPreview={showLocationPreview}
            setShowLocationPreview={setShowLocationPreview}
          >
            {finderPopout ? (
              <FinderPopoutShell crackerProps={crackerProps} />
            ) : popoutMode !== null ? (
              <ChatPopoutShell
                mode={popoutMode}
                showNewMessage={showNewMessage}
                showBulkAddResults={bulkAddResult !== null}
                onCloseNewMessage={handleCloseNewMessage}
                onCloseBulkAddResults={handleCloseBulkAddResults}
                statusProps={statusProps}
                sidebarProps={sidebarProps}
                conversationPaneProps={conversationPaneProps}
                searchProps={searchProps}
                newMessageModalProps={newMessageModalProps}
                bulkAddChannelResultModalProps={bulkAddChannelResultModalProps}
                // The chat window has no Fleet page to open.
                contactInfoPaneProps={{ ...contactInfoPaneProps, onOpenFleetAsset: undefined }}
                channelInfoPaneProps={channelInfoPaneProps}
              />
            ) : (
              <AppShell
                onOpenChatWindow={handleOpenChatWindow}
                localLabel={localLabel}
                showNewMessage={showNewMessage}
                showBulkAddResults={bulkAddResult !== null}
                showSettings={showSettings}
                settingsSection={settingsSection}
                sidebarOpen={sidebarOpen}
                showCracker={showCracker}
                onSettingsSectionChange={setSettingsSection}
                onSidebarOpenChange={setSidebarOpen}
                onCrackerRunningChange={setCrackerRunning}
                onToggleSettingsView={handleToggleSettingsView}
                onCloseSettingsView={handleCloseSettingsView}
                onCloseNewMessage={handleCloseNewMessage}
                onCloseBulkAddResults={handleCloseBulkAddResults}
                onLocalLabelChange={setLocalLabel}
                statusProps={statusProps}
                sidebarProps={sidebarProps}
                conversationPaneProps={conversationPaneProps}
                searchProps={searchProps}
                settingsProps={settingsProps}
                crackerProps={crackerProps}
                newMessageModalProps={newMessageModalProps}
                bulkAddChannelResultModalProps={bulkAddChannelResultModalProps}
                contactInfoPaneProps={contactInfoPaneProps}
                channelInfoPaneProps={channelInfoPaneProps}
                showMentionTicker={appSettings?.show_mention_ticker ?? true}
                mentionTickerEvents={pendingMentions}
                onNavigateMentionToMessage={(channelKey, messageId) => {
                  const ch = channelsRef.current.find((c) => c.key === channelKey);
                  handleNavigateToMessage({
                    id: messageId,
                    type: 'CHAN',
                    conversation_key: channelKey,
                    conversation_name: ch ? `#${ch.name}` : channelKey,
                  });
                }}
                onDismissMention={handleDismissMention}
                distressBanner={
                  <DistressBanner
                    onOpenMessage={(event) => {
                      if (event.message_id === null) return;
                      // Same as the buddy's jump to a message: leave Settings first.
                      if (showSettings) handleCloseSettingsView();
                      const ch =
                        event.msg_type === 'CHAN'
                          ? channelsRef.current.find((c) => c.key === event.conversation_key)
                          : undefined;
                      handleNavigateToMessage({
                        id: event.message_id,
                        type: event.msg_type,
                        conversation_key: event.conversation_key,
                        conversation_name: ch
                          ? `#${ch.name}`
                          : (event.conversation_name ?? event.conversation_key.slice(0, 12)),
                      });
                    }}
                    onShowOnMap={(lat, lon, label) => {
                      if (showSettings) handleCloseSettingsView();
                      handleCoordinateClick(lat, lon, label);
                    }}
                  />
                }
              />
            )}
            <ChannelImportExportModal
              open={showChannelImportExport}
              onClose={() => setShowChannelImportExport(false)}
              channels={channels}
              crackerFoundChannels={[]}
              onChannelsImported={() => {
                api.getChannels().then(setChannels).catch(console.error);
              }}
            />
            {pendingDeleteContactKey && (
              <DeleteContactDialog
                open
                contactName={(() => {
                  const target = contacts.find((c) => c.public_key === pendingDeleteContactKey);
                  return getContactDisplayName(
                    target?.name ?? null,
                    pendingDeleteContactKey,
                    target?.last_advert ?? null,
                    target?.nickname
                  );
                })()}
                onCancel={() => setPendingDeleteContactKey(null)}
                onConfirm={(opts) => {
                  const key = pendingDeleteContactKey;
                  setPendingDeleteContactKey(null);
                  void handleDeleteContact(key, opts);
                }}
              />
            )}
          </LocationPreviewProvider>
        </PathHopWidthProvider>
      </RichPayloadProvider>
    </DistanceUnitProvider>
  );
}
