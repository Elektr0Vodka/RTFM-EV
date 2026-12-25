import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
} from './hooks';
import { loadViewpoints, useViewpoint } from './stores/viewpointStore';
import { useAutoFocusMessageInput } from './hooks/useAutoFocusMessageInput';
import { useBlockToggles } from './hooks/useBlockToggles';
import { useCadToggle } from './hooks/useCadToggle';
import { useChannelUnreadMarker } from './hooks/useChannelUnreadMarker';
import { useConversationAlertToggles } from './hooks/useConversationAlertToggles';
import { useCreateCrackedChannel } from './hooks/useCreateCrackedChannel';
import { useToggleFavorite, useToggleMute } from './hooks/useFavoriteAndMuteToggles';
import { useGatedAlerts } from './hooks/useGatedAlerts';
import { useInitialAppData } from './hooks/useInitialAppData';
import { useLiveMessageFilters } from './hooks/useLiveMessageFilters';
import { useMentionTicker } from './hooks/useMentionTicker';
import { useNewMessageDialog } from './hooks/useNewMessageDialog';
import { useNotifyGate } from './hooks/useNotifyGate';
import { useRegistryNames } from './hooks/useRegistryNames';
import { useRoomOrderedMessages } from './hooks/useRoomOrderedMessages';
import { useSpamFeedback } from './hooks/useSpamFeedback';
import { useUnreadRefreshTriggers } from './hooks/useUnreadRefreshTriggers';
import { AppDialogs } from './app/AppDialogs';
import { AppProviders } from './app/AppProviders';
import { buildConversationPaneProps } from './app/conversationPaneProps';
import { buildInfoPaneProps } from './app/infoPaneProps';
import { buildSettingsModalProps } from './app/settingsModalProps';
import { closeSettingsThen } from './utils/closeSettingsThen';
import { brandingProps, sidebarSettingsProps } from './app/settingsProps';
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
import type { MessageInputHandle } from './components/MessageInput';
import { useEventSounds } from './hooks/useEventSounds';
import { useSoundSettings } from './hooks/useSharedSettings';
import { CONTACT_TYPE_ROOM } from './types';
import type { Channel, Contact, ContactGroup, Conversation } from './types';
import { computeRegionSeed } from './lib/regionSeed';
import { useLocale, useT } from './i18n';
import { getSettingsHash } from './utils/urlHash';
import { resolveDateTimeFormat, setActiveDateTimeFormat } from './utils/dateTimeFormat';
import { setManualLocationFirst } from './utils/pathUtils';
import { DEFAULT_BATTERY_CHEMISTRY, setActiveBatteryChemistry } from './utils/batteryDisplay';
import { setSoundscapeContacts } from './soundscape/controller';

export { resolveUnreadMarkerId } from './hooks/useChannelUnreadMarker';

/**
 * The application root: wires the hook layer together and assembles the props
 * of the shell. State, derivations and handlers live in `hooks/`; `app/` holds
 * prop builders, providers and dialogs.
 *
 * The order of the hook calls is the order their effects run in. Keep it when
 * adding one: the live filters and the channels ref are filled before
 * useWebSocket opens the socket, and useInitialAppData comes after both.
 */
export function App() {
  const t = useT();
  // Chat popup (`?popout=`): the same app with a chat-only shell. Fixed for the
  // lifetime of the page, since it comes from the URL the window was opened with.
  const [popoutMode] = useState(getPopoutMode);
  // Channel Finder window (`?popout=finder`): only the finder, never sound or notifications.
  const [finderPopout] = useState(() => isFinderPopout());
  const shouldNotifyHere = useNotifyGate(popoutMode, finderPopout);

  const messageInputRef = useRef<MessageInputHandle>(null);
  // Contact waiting for the user's answer in DeleteContactDialog.
  const [pendingDeleteContactKey, setPendingDeleteContactKey] = useState<string | null>(null);
  const [visibilityVersion, setVisibilityVersion] = useState(0);
  const [showChannelImportExport, setShowChannelImportExport] = useState(false);
  const notifications = useBrowserNotifications();
  const {
    isConversationNotificationsEnabled,
    toggleConversationNotifications,
    notifyIncomingMessage,
  } = notifications;
  const newNode = useNewNodeNotifications();
  const appShell = useAppShell();
  const {
    showNewMessage,
    showSettings,
    settingsSection,
    sidebarOpen,
    showCracker,
    crackerRunning,
    localLabel,
    setSettingsSection,
    setSidebarOpen,
    setCrackerRunning,
    setLocalLabel,
    handleCloseSettingsView,
    handleToggleSettingsView,
    handleOpenNewMessage: openNewMessageModal,
    handleCloseNewMessage: closeNewMessageModal,
    handleToggleCracker,
  } = appShell;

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

  const radio = useRadioControl();
  const { health, setHealth, config, prevHealthRef, fetchConfig } = radio;

  const cad = useCadToggle(health);

  const settings = useAppSettings();
  const {
    appSettings,
    fetchAppSettings,
    handleSaveAppSettings,
    hiddenHopWidthsVersion,
    handleToggleBlockedKey,
    handleToggleBlockedName,
    handleToggleTrackedTelemetryContact,
  } = settings;

  // Keep the app-wide date/time format in sync with the setting + UI language.
  // A pure derivation done in render so descendants read the current format on
  // their next render (App re-renders when the setting or locale changes).
  const { locale: uiLocale } = useLocale();
  setActiveDateTimeFormat(resolveDateTimeFormat(appSettings?.date_time_format ?? 'auto', uiLocale));

  // Keep the global default battery chemistry in sync with the setting. Callers
  // that display a specific node's battery (e.g. the telemetry map layer) pass
  // that node's own override instead; everything else falls back to this.
  // Same pattern, for the few screens that fetch contacts themselves.
  setManualLocationFirst(appSettings?.manual_location_first ?? false);
  setActiveBatteryChemistry(appSettings?.battery_chemistry ?? DEFAULT_BATTERY_CHEMISTRY);

  // Event sounds. Message sounds play via the websocket message path below.
  const { own: ownSounds, events, volume } = useSoundSettings(appSettings);
  const soundSettings = {
    events,
    volume,
    customVersion: appSettings?.mention_sound_custom?.updated_at ?? null,
  };
  const soundContactsRef = useRef<Contact[]>([]);
  const isRoomContact = useCallback(
    (key: string) =>
      soundContactsRef.current.some((c) => c.public_key === key && c.type === CONTACT_TYPE_ROOM),
    []
  );
  const { notifyMentionSound, playAlertSound } = useMentionSound({
    ...soundSettings,
    ownSwitches: ownSounds,
    isRoomContact,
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

  const radioIsOpenHop = health?.radio_device_info?.is_openhop ?? false;
  const filters = useLiveMessageFilters({ appSettings, config, radioIsOpenHop });
  const handleSpamFeedback = useSpamFeedback();

  // useContactsAndChannels is called first - it uses the ref bridge for setActiveConversation
  const directory = useContactsAndChannels({
    setActiveConversation: setActiveConversationViaRef,
    pendingDeleteFallbackRef,
    hasSetDefaultConversation,
    removeConversationMessages: removeConversationMessagesViaRef,
    manualLocationFirst: appSettings?.manual_location_first ?? false,
  });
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
    handleImportChannelLink,
    handleCreateChannel,
    handleCreateHashtagChannel,
    handleBulkCreateHashtagChannels,
    handleDeleteContact,
  } = directory;

  // Keep channels in a ref for WS callback mute filtering
  const channelsRef = useRef<Channel[]>([]);
  useEffect(() => {
    channelsRef.current = channels;
  }, [channels]);

  const { pendingMentions, handleChannelMention, handleDismissMention } =
    useMentionTicker(channelsRef);
  const handleToggleFavorite = useToggleFavorite(setContacts, setChannels);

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
  soundContactsRef.current = contacts;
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

  const nav = useConversationNavigation({
    channels,
    contacts,
    handleSelectConversation,
    // The popup has no room for the full-page contact view; use the sheet.
    forceInfoSheet: popoutMode !== null,
  });
  const {
    targetMessageId,
    setTargetMessageId,
    searchPrefillRequest,
    handleSelectConversationWithTargetReset,
    handleNavigateToChannel,
    handleNavigateToMessage,
  } = nav;

  // Custom hooks for conversation-specific functionality
  const conversation = useConversationMessages(activeConversation, targetMessageId);
  const {
    messages,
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
  } = conversation;
  removeConversationMessagesRef.current = removeConversationMessages;

  useAutoFocusMessageInput(activeConversation, contacts, messageInputRef);

  const room = useRoomOrderedMessages(activeConversation, contacts, messages);
  const viewpoint = useViewpoint();
  useEffect(() => void loadViewpoints(), []);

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
  } = useUnreadCounts(channels, contacts, activeConversation, !viewpoint.isOwn);
  useFaviconBadge(unreadCounts, mentions, channels, appSettings?.brand_icon || undefined);
  useUnreadTitle(unreadCounts, contacts, channels, appSettings?.brand_name || undefined);
  useAppBadge(unreadCounts, mentions, contacts, channels);
  useReloadAfterUpdate(health?.app_info);

  useUnreadRefreshTriggers(hiddenHopWidthsVersion, filters.hideBotsRef, refreshUnreads);

  useEventSounds({
    ...soundSettings,
    ownBatteryMv: health?.radio_stats?.battery_mv,
    shouldNotifyHere,
  });

  const handleToggleMute = useToggleMute(setChannels, refreshUnreads);
  const { openMarker, handleDismissUnreadMarker } = useChannelUnreadMarker({
    activeConversation,
    unreadCounts,
    firstUnreadIds,
    unreadLastReadAts,
  });

  const { gatedNotifyIncomingMessage, gatedNotifyNewNode, gatedNotifyMentionSound } =
    useGatedAlerts({
      shouldNotifyHere,
      notifyIncomingMessage,
      handleNewNodeEvent: newNode.handleNewNodeEvent,
      notifyMentionSound,
    });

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
    blockedKeysRef: filters.blockedKeysRef,
    blockedNamesRef: filters.blockedNamesRef,
    hiddenHopWidthsRef: filters.hiddenHopWidthsRef,
    hiddenRadioSfsRef: filters.hiddenRadioSfsRef,
    hideMalformedRef: filters.hideMalformedRef,
    hideNameFilteredRef: filters.hideNameFilteredRef,
    hideSpamRef: filters.hideSpamRef,
    hideBotsRef: filters.hideBotsRef,
    channelsRef,
    activeConversationRef,
    observeMessage,
    recordMessageEvent,
    renameConversationState,
    removeConversationState,
    applyRemoteReadState,
    applySharedSettings: settings.applySharedSettings,
    checkMention: filters.checkMention,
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

  const { handleBlockKey, handleBlockName } = useBlockToggles(
    handleToggleBlockedKey,
    handleToggleBlockedName,
    handleVisibilityPolicyChanged
  );
  const actions = useConversationActions({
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
  const handleCreateCrackedChannel = useCreateCrackedChannel(setChannels, fetchUndecryptedCount);

  const newMessage = useNewMessageDialog({
    channels,
    openNewMessageModal,
    closeNewMessageModal,
    handleNavigateToChannel,
    handleBulkCreateHashtagChannels,
  });
  const registry = useRegistryNames();
  const alerts = useConversationAlertToggles(
    activeConversation,
    isConversationNotificationsEnabled,
    toggleConversationNotifications
  );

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
  const handleOpenPushSettings = useCallback(() => {
    if (popoutMode !== null) {
      openMainAppAt(getSettingsHash('notifications'));
      return;
    }
    setSettingsSection('notifications');
    if (!showSettings) handleToggleSettingsView();
  }, [popoutMode, setSettingsSection, showSettings, handleToggleSettingsView]);
  const { contactInfoViewProps, contactInfoPaneProps, channelInfoPaneProps } = buildInfoPaneProps({
    t,
    nav,
    contacts,
    channels,
    config,
    health,
    appSettings,
    onToggleFavorite: handleToggleFavorite,
    onToggleBlockedKey: handleBlockKey,
    onToggleBlockedName: handleBlockName,
    onToggleTrackedTelemetryContact: handleToggleTrackedTelemetryContact,
    onUpdateContactGroups: handleUpdateContactGroups,
  });
  const statusProps = { health, config, ...brandingProps(appSettings) };
  const sidebarProps = {
    ...sidebarSettingsProps(appSettings),
    contacts,
    channels,
    activeConversation,
    spamGuardEnabled: filters.spamGuardEnabled,
    wardriveEnabled: health?.wardrive_enabled === true,
    onSelectConversation: handleSelectConversationWithTargetReset,
    onNewMessage: newMessage.handleOpenNewMessage,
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
    ownPublicKey: config?.public_key ?? null,
    ownedKeys,
    onSaveSidebarOrder: handleSaveAppSettings,
  };
  const conversationPaneProps = buildConversationPaneProps({
    activeConversation,
    nav,
    radio,
    cad,
    settings,
    filters,
    directory,
    conversation,
    actions,
    notifications,
    alerts,
    newMessage,
    registry,
    room,
    openMarker,
    unreadLastReadAts,
    messageInputRef,
    contactInfoViewProps,
    handleDismissUnreadMarker,
    handleToggleFavorite,
    handleToggleMute,
    handleAskDeleteContact,
    handleAddSharedContact,
    handleSpamFeedback,
    handleCoordinateClick,
    handleTargetReached,
    handleOpenPushSettings,
    handleSeedKnownRegions,
    handleBlockKey,
    handleBlockName,
    handleVisibilityPolicyChanged,
  });
  const searchProps = {
    contacts,
    channels,
    visibilityVersion,
    onNavigateToMessage: handleNavigateToMessage,
    prefillRequest: searchPrefillRequest,
  };
  const settingsProps = buildSettingsModalProps({
    radio,
    settings,
    directory,
    newNode,
  });
  const crackerProps = {
    channels,
    onChannelCreate: handleCreateCrackedChannel,
  };
  const newMessageModalProps = {
    undecryptedCount,
    showBulkAddChannelTab: newMessage.showBulkAddChannelTab,
    prefillRequest: newMessage.newMessagePrefillRequest,
    analyzerSites: appSettings?.analyzer_sites ?? [],
    onCreateContact: handleCreateContact,
    contacts,
    radioPosition: config,
    onCreateChannel: handleCreateChannel,
    onCreateHashtagChannel: handleCreateHashtagChannel,
    onBulkAddHashtagChannels: newMessage.handleBulkAddChannels,
    onImportContactUri: handleImportContactUri,
    onImportChannelLink: handleImportChannelLink,
  };
  // What both shells (the app and the chat popup) take.
  const sharedShellProps = {
    showNewMessage,
    showBulkAddResults: newMessage.bulkAddResult !== null,
    onCloseNewMessage: newMessage.handleCloseNewMessage,
    onCloseBulkAddResults: newMessage.handleCloseBulkAddResults,
    statusProps,
    sidebarProps,
    conversationPaneProps,
    searchProps,
    newMessageModalProps,
    bulkAddChannelResultModalProps: { result: newMessage.bulkAddResult },
    channelInfoPaneProps,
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

  const initialDataLoaded = useInitialAppData({
    fetchConfig,
    fetchAppSettings,
    fetchUndecryptedCount,
    fetchAllContacts,
    setChannels,
    setContacts,
    setContactsLoaded,
    popoutMode,
  });

  return (
    <AppProviders {...appShell}>
      {finderPopout ? (
        <FinderPopoutShell crackerProps={crackerProps} />
      ) : popoutMode !== null ? (
        <ChatPopoutShell
          {...sharedShellProps}
          mode={popoutMode}
          // The chat window has no Fleet page to open.
          contactInfoPaneProps={{ ...contactInfoPaneProps, onOpenFleetAsset: undefined }}
        />
      ) : (
        <AppShell
          {...sharedShellProps}
          onOpenChatWindow={handleOpenChatWindow}
          initialDataLoaded={initialDataLoaded}
          localLabel={localLabel}
          showSettings={showSettings}
          settingsSection={settingsSection}
          sidebarOpen={sidebarOpen}
          showCracker={showCracker}
          onSettingsSectionChange={setSettingsSection}
          onSidebarOpenChange={setSidebarOpen}
          onCrackerRunningChange={setCrackerRunning}
          onToggleSettingsView={handleToggleSettingsView}
          onCloseSettingsView={handleCloseSettingsView}
          onLocalLabelChange={setLocalLabel}
          settingsProps={settingsProps}
          crackerProps={crackerProps}
          contactInfoPaneProps={contactInfoPaneProps}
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
                const messageId = event.message_id;
                const open = () => {
                  const ch =
                    event.msg_type === 'CHAN'
                      ? channelsRef.current.find((c) => c.key === event.conversation_key)
                      : undefined;
                  handleNavigateToMessage({
                    id: messageId,
                    type: event.msg_type,
                    conversation_key: event.conversation_key,
                    conversation_name: ch
                      ? `#${ch.name}`
                      : (event.conversation_name ?? event.conversation_key.slice(0, 12)),
                  });
                };
                // Same as the buddy's jump to a message: leave Settings first.
                if (showSettings) closeSettingsThen(handleCloseSettingsView, open);
                else open();
              }}
              onShowOnMap={(lat, lon, label) => {
                const show = () => handleCoordinateClick(lat, lon, label);
                if (showSettings) closeSettingsThen(handleCloseSettingsView, show);
                else show();
              }}
            />
          }
        />
      )}
      <AppDialogs
        channels={channels}
        setChannels={setChannels}
        contacts={contacts}
        showChannelImportExport={showChannelImportExport}
        setShowChannelImportExport={setShowChannelImportExport}
        pendingDeleteContactKey={pendingDeleteContactKey}
        setPendingDeleteContactKey={setPendingDeleteContactKey}
        onDeleteContact={handleDeleteContact}
      />
    </AppProviders>
  );
}
