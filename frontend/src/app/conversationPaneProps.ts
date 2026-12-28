import type { ComponentProps, RefObject } from 'react';

import { api } from '../api';
import type { AppShell } from '../components/AppShell';
import type { MessageInputHandle } from '../components/MessageInput';
import type {
  useAppSettings,
  useBrowserNotifications,
  useContactsAndChannels,
  useConversationActions,
  useConversationMessages,
  useConversationNavigation,
  useRadioControl,
} from '../hooks';
import {
  resolveUnreadMarkerId,
  type useChannelUnreadMarker,
} from '../hooks/useChannelUnreadMarker';
import type { useConversationAlertToggles } from '../hooks/useConversationAlertToggles';
import type { useLiveMessageFilters } from '../hooks/useLiveMessageFilters';
import type { useNewMessageDialog } from '../hooks/useNewMessageDialog';
import type { useRegistryNames } from '../hooks/useRegistryNames';
import type { useRoomOrderedMessages } from '../hooks/useRoomOrderedMessages';
import type { Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';
import { conversationSettingsProps } from './settingsProps';

type ConversationPaneProps = ComponentProps<typeof AppShell>['conversationPaneProps'];
type ContactsPageProps = ConversationPaneProps['contactsPageProps'];

interface ConversationPaneDeps {
  activeConversation: Conversation | null;
  nav: ReturnType<typeof useConversationNavigation>;
  radio: ReturnType<typeof useRadioControl>;
  cad: {
    isMeshcomod: boolean;
    cadSupported: ConversationPaneProps['cadSupported'];
    cadEnabled: ConversationPaneProps['cadEnabled'];
    handleToggleCad: () => Promise<void>;
  };
  settings: ReturnType<typeof useAppSettings>;
  filters: ReturnType<typeof useLiveMessageFilters>;
  directory: ReturnType<typeof useContactsAndChannels>;
  conversation: ReturnType<typeof useConversationMessages>;
  actions: ReturnType<typeof useConversationActions>;
  notifications: ReturnType<typeof useBrowserNotifications>;
  alerts: ReturnType<typeof useConversationAlertToggles>;
  newMessage: ReturnType<typeof useNewMessageDialog>;
  registry: ReturnType<typeof useRegistryNames>;
  room: ReturnType<typeof useRoomOrderedMessages>;
  openMarker: ReturnType<typeof useChannelUnreadMarker>['openMarker'];
  unreadLastReadAts: Record<string, number | null>;
  messageInputRef: RefObject<MessageInputHandle | null>;
  contactInfoViewProps: ConversationPaneProps['contactInfoViewProps'];
  handleDismissUnreadMarker: () => void;
  handleToggleFavorite: ConversationPaneProps['onToggleFavorite'];
  handleToggleMute: ConversationPaneProps['onToggleMute'];
  handleAskDeleteContact: ConversationPaneProps['onDeleteContact'];
  handleAddSharedContact: ConversationPaneProps['onAddSharedContact'];
  handleSpamFeedback: ConversationPaneProps['onSpamFeedback'];
  handleCoordinateClick: ConversationPaneProps['onCoordinateClick'];
  handleTargetReached: () => void;
  handleOpenPushSettings: () => void;
  handleSeedKnownRegions: ConversationPaneProps['onSeedKnownRegions'];
  handleBlockKey: (key: string) => Promise<void>;
  handleBlockName: (name: string) => Promise<void>;
  handleVisibilityPolicyChanged: () => void;
}

/**
 * Props of the conversation pane. ChatHeader and MessageList below it are memo
 * boundaries: pass handlers on as they come from the hooks, an inline arrow here
 * redraws them on every App render (see frontend/AGENTS.md).
 */
export function buildConversationPaneProps({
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
}: ConversationPaneDeps): ConversationPaneProps {
  const {
    targetMessageId,
    setTargetMessageId,
    handleOpenContactInfo,
    handleOpenChannelInfo,
    handleSelectConversationWithTargetReset,
    handleNavigateToMessage,
  } = nav;
  const {
    health,
    config,
    handleAdvertise,
    meshDiscovery,
    meshDiscoveryLoadingTarget,
    handleDiscoverMesh,
    regionDiscovery,
    regionDiscoveryLoading,
    handleDiscoverRegions,
  } = radio;
  const {
    appSettings,
    handleSaveAppSettings,
    handleSetHiddenHopWidths,
    handleSetHiddenRadioSfs,
    handleSetHideMalformed,
    handleSetHideSpam,
    handleSetHideDuplicates,
    handleSetHideBots,
    handleSetHideNameFiltered,
    handleToggleTrackedTelemetry,
  } = settings;
  const {
    hiddenHopWidths,
    hiddenRadioSfs,
    hideMalformed,
    hideNameFiltered,
    spamGuardEnabled,
    hideSpam,
    hideDuplicates,
    hideBots,
  } = filters;
  const { contacts, channels, setContacts, fetchAllContacts, handleDeleteChannel } = directory;
  const {
    messages,
    messagesLoading,
    loadingOlder,
    hasOlderMessages,
    hasNewerMessages,
    loadingNewer,
    fetchOlderMessages,
    fetchNewerMessages,
    loadMessagesAround,
    jumpToBottom,
  } = conversation;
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
  } = actions;
  const { notificationsSupported, notificationsPermission } = notifications;
  const { registryNames, handleHashtagAdded } = registry;
  const { activeContactIsRoom, sortedMessages } = room;

  const contactsPageProps: ContactsPageProps = {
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
    onAddContact: () => newMessage.openContactDialog('new-contact'),
    onImportLink: () => newMessage.openContactDialog('contact-link'),
  };

  return {
    ...conversationSettingsProps(appSettings),
    activeConversation,
    contactsPageProps,
    onNavigateToMessage: handleNavigateToMessage,
    contacts,
    channels,
    config,
    health,
    cadCapable: cad.isMeshcomod,
    cadSupported: cad.cadSupported,
    cadEnabled: cad.cadEnabled,
    onToggleCad: cad.handleToggleCad,
    messages: sortedMessages,
    preSorted: activeContactIsRoom,
    messagesLoading,
    loadingOlder,
    hasOlderMessages,
    unreadSummaryAfter:
      openMarker && appSettings?.ollama_enabled ? openMarker.summarizeAfter : null,
    unreadMarkerMessageId: openMarker
      ? resolveUnreadMarkerId(
          openMarker.messageId,
          unreadLastReadAts[getStateKey('channel', openMarker.channelId)] ?? null,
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
    onAddRegistryChannels: (channelNames: string[]) =>
      newMessage.handleBulkAddChannels(channelNames, false),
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
    onChannelReferenceClick: newMessage.handleChannelReferenceClick,
    registryNames,
    meshDiscovery,
    meshDiscoveryLoadingTarget,
    onDiscoverMesh: handleDiscoverMesh,
    onAdvertise: handleAdvertise,
    regionDiscovery,
    regionDiscoveryLoading,
    onDiscoverRegions: handleDiscoverRegions,
    onSaveAppSettings: handleSaveAppSettings,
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
    onHashtagAdded: handleHashtagAdded,
    onInsertLocation: handleInsertLocation,
    onCoordinateClick: handleCoordinateClick,
    onLoadOlder: fetchOlderMessages,
    onResendChannelMessage: handleResendChannelMessage,
    onTargetReached: handleTargetReached,
    onLoadNewer: fetchNewerMessages,
    onLoadAround: loadMessagesAround,
    onJumpToBottom: jumpToBottom,
    onSendMessage: handleSendMessage,
    onDismissUnreadMarker: handleDismissUnreadMarker,
    notificationsSupported,
    notificationsPermission,
    notificationsEnabled: alerts.notificationsEnabled,
    onToggleNotifications: alerts.handleToggleNotifications,
    soundMuted: alerts.soundMuted,
    onToggleSoundMute: alerts.handleToggleSoundMute,
    pushSupported: alerts.pushSupported,
    pushSubscribed: alerts.pushSubscribed,
    pushEnabledForConversation: alerts.pushEnabledForConversation,
    onTogglePush: alerts.handleTogglePush,
    onOpenPushSettings: handleOpenPushSettings,
    onToggleTrackedTelemetry: handleToggleTrackedTelemetry,
    onSeedKnownRegions: handleSeedKnownRegions,
    contactInfoViewProps,
  };
}
