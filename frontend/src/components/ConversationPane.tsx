import { Map as MapIcon } from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';

import { ChatHeader } from './ChatHeader';
import { ContactBlockedNotice } from './contactInfo/ContactBlockedNotice';
import { ChannelUnreadSummaryBanner } from './ChannelUnreadSummaryBanner';
import { MessageInput, type MessageInputHandle } from './MessageInput';
import { DmOutboxStrip } from './DmOutbox';
import { loadDmOutbox } from '../stores/dmOutboxStore';
import { MessageList } from './MessageList';
import { PacketsPage } from './PacketsPage';
import { RoomServerPanel } from './RoomServerPanel';
import { TracePane } from './TracePane';
import type {
  Channel,
  Contact,
  Conversation,
  HealthStatus,
  Message,
  PathDiscoveryResponse,
  RadioAdvertMode,
  RadioConfig,
  RadioDiscoveryResponse,
  RadioDiscoveryTarget,
  RadioRegionDiscoveryResponse,
  RadioTraceHopRequest,
  RadioTraceResponse,
} from '../types';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../types';
import { CompanionCliConsole } from './CompanionCliConsole';
import { MeshcomodContactNotice } from './MeshcomodContactNotice';
import { SensorDashboardPanel } from './repeater/SensorDashboardPanel';
import {
  getContactDisplayName,
  isPrefixOnlyContact,
  isUnknownFullKeyContact,
} from '../utils/pubkey';
import type { NodeRoutes } from './visualizer/NodeLinks';
import { api } from '../api';
import { useT } from '../i18n';
import { useConfirm } from './ui/confirm-dialog';
import { canSendSmaz } from '../utils/smaz';
import { useSmazSend } from '../utils/smazSendPreference';
import { getStateKey } from '../utils/conversationState';
import { isMeshcomodCommandContact, isRiskyMeshcomodCommand } from '../utils/meshcomodContact';
import { useIsMobile } from '../map/controls/breakpoints';
import type { SearchNavigateTarget } from './SearchView';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { PaneSkeleton } from './ui/skeleton';
import { PAGE_VIEWS } from '../navigation/pageRegistry';
import { useViewpoint } from '../stores/viewpointStore';
import { isBotMessage, useBotLists } from '../utils/botLists';
import type { ContactsViewProps } from './contacts/ContactsView';

// The map, the node list and the channels of a viewpoint: their own components, see ViewpointMap.
const ViewpointMap = lazy(() =>
  import('./viewpoint/ViewpointMap').then((m) => ({ default: m.ViewpointMap }))
);
const ViewpointChat = lazy(() =>
  import('./viewpoint/ViewpointChat').then((m) => ({ default: m.ViewpointChat }))
);
const ViewpointLinkPage = lazy(() =>
  import('./viewpoint/ViewpointLinkPage').then((m) => ({ default: m.ViewpointLinkPage }))
);
const ViewpointNodes = lazy(() =>
  import('./viewpoint/ViewpointNodes').then((m) => ({ default: m.ViewpointNodes }))
);
const RepeaterDashboard = lazy(() =>
  import('./RepeaterDashboard').then((m) => ({ default: m.RepeaterDashboard }))
);
const {
  MapView,
  VisualizerView,
  ChannelRegistryView,
  ContactsView,
  MeshHealthView,
  WatchesView,
  EventLogView,
  SpamGuardView,
  MeshDeckView,
  DashboardsListView,
  DashboardView,
  MentionsView,
  BookmarksView,
  LanScanView,
  LanObserversView,
  WardrivePage,
  PerformanceView,
  SoundscapeView,
  CockpitPage,
  MeshDiscoveryView,
  SnmpView,
  FleetView,
  ManualView,
  KnowledgeBaseView,
  LinkDetailView,
} = PAGE_VIEWS;
/** Id of the built-in My Node dashboard (seeded by migration 188). */
const MY_NODE_DASHBOARD_ID = 'my-node';
const SnmpNodeView = lazy(() =>
  import('./SnmpNodeView').then((m) => ({ default: m.SnmpNodeView }))
);
const FleetAssetView = lazy(() =>
  import('./FleetAssetView').then((m) => ({ default: m.FleetAssetView }))
);
const FleetOnboardView = lazy(() =>
  import('./FleetOnboardView').then((m) => ({ default: m.FleetOnboardView }))
);
const FleetTemplatesView = lazy(() =>
  import('./FleetTemplatesView').then((m) => ({ default: m.FleetTemplatesView }))
);
const ContactInfoView = lazy(() =>
  import('./ContactInfoView').then((m) => ({ default: m.ContactInfoView }))
);

interface ConversationPaneProps {
  activeConversation: Conversation | null;
  sidebarOpen?: boolean;
  /** Rendered at the start of the chat header (the phone "Switch chat" button). */
  chatHeaderLeading?: ReactNode;
  contacts: Contact[];
  channels: Channel[];
  config: RadioConfig | null;
  health: HealthStatus | null;
  notificationsSupported: boolean;
  notificationsEnabled: boolean;
  notificationsPermission: NotificationPermission | 'unsupported';
  messages: Message[];
  preSorted?: boolean;
  messagesLoading: boolean;
  loadingOlder: boolean;
  hasOlderMessages: boolean;
  unreadMarkerMessageId?: number | null;
  /** Read boundary to summarize unreads from, or null when no summary applies. */
  unreadSummaryAfter?: number | null;
  /** Offer Translate on messages (a model provider is on and set up). */
  translateEnabled?: boolean;
  onNavigateToUnread?: (messageId: number) => void;
  onJumpToMessage?: (messageId: number) => void;
  onReactToMessage?: (messageId: number, emoji: string) => void;
  onReplyToMessage?: (message: Message) => void;
  onDeleteMessage?: (message: Message) => void;
  /** Retry a failed outgoing DM (sends a new copy that replaces it). */
  onRetryDirectMessage?: (messageId: number) => void | Promise<void>;
  onMarkUnreadFromMessage?: (message: Message) => void;
  targetMessageId: number | null;
  hasNewerMessages: boolean;
  loadingNewer: boolean;
  messageInputRef: Ref<MessageInputHandle>;
  onTrace: () => Promise<void>;
  onRunTracePath: (
    hopHashBytes: 1 | 2 | 4,
    hops: RadioTraceHopRequest[]
  ) => Promise<RadioTraceResponse>;
  onPathDiscovery: (publicKey: string) => Promise<PathDiscoveryResponse>;
  onToggleFavorite: (type: 'channel' | 'contact', id: string) => Promise<void>;
  onToggleMute: (key: string) => Promise<void>;
  onDeleteContact: (publicKey: string) => Promise<void>;
  onDeleteChannel: (key: string) => Promise<void>;
  onAddRegistryChannels?: (channelNames: string[]) => Promise<void>;
  /** Contacts page wiring (App owns settings, block lists and the New message dialog). */
  contactsPageProps?: Omit<ContactsViewProps, 'contacts'>;
  onSetChannelFloodScopeOverride: (
    channelKey: string,
    floodScopeOverride: string
  ) => Promise<boolean>;
  onSetContactFloodScopeOverride: (
    publicKey: string,
    floodScopeOverride: string
  ) => Promise<boolean>;
  onSetChannelPathHashModeOverride?: (
    channelKey: string,
    pathHashModeOverride: number | null
  ) => Promise<boolean>;
  cadCapable?: boolean;
  cadSupported?: boolean;
  cadEnabled?: boolean | null;
  onToggleCad?: () => void;
  onSelectConversation: (conversation: Conversation) => void;
  onOpenContactInfo: (publicKey: string, fromChannel?: boolean) => void;
  /** Add a contact shared inline as `<pubkey:type:Name>` in a message. */
  onAddSharedContact?: (publicKey: string, name: string, type: number) => void | Promise<void>;
  onOpenChannelInfo: (channelKey: string) => void;
  onSenderClick: (sender: string) => void;
  onChannelReferenceClick?: (channelName: string) => void;
  registryNames?: Set<string>;
  autoAddMentionedChannels?: boolean;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  showUrlPreviews?: boolean;
  hiddenHopWidths?: readonly number[];
  onHiddenHopWidthsChange?: (widths: number[]) => void;
  hiddenRadioSfs?: readonly number[];
  onHiddenRadioSfsChange?: (sfs: number[]) => void;
  hideMalformed?: boolean;
  onHideMalformedChange?: (hide: boolean) => void;
  hideNameFiltered?: boolean;
  onHideNameFilteredChange?: (hide: boolean) => void;
  /** RichGuard master switch: the page and the chat spam actions exist only while on. */
  spamGuardEnabled?: boolean;
  hideSpam?: boolean;
  onHideSpamChange?: (hide: boolean) => void;
  hideDuplicates?: boolean;
  onHideDuplicatesChange?: (hide: boolean) => void;
  hideBots?: boolean;
  onHideBotsChange?: (hide: boolean) => void;
  onSpamFeedback?: (message: Message, spam: boolean) => void;
  analyzerSites?: import('../types').AnalyzerSite[];
  onHashtagAdded?: (channelName: string) => void;
  onInsertLocation?: (
    lat: number,
    lon: number,
    label: string,
    options?: import('../utils/teamPayloads').TeamLocationFormat
  ) => void;
  onCoordinateClick?: (lat: number, lon: number, label: string) => void;
  /** Open a chat message by id (map shared-locations popup). */
  onNavigateToMessage?: (target: SearchNavigateTarget) => void;
  onLoadOlder: () => Promise<void>;
  onResendChannelMessage: (messageId: number, newTimestamp?: boolean) => Promise<void>;
  onTargetReached: () => void;
  onLoadNewer: () => Promise<void>;
  onLoadAround: (messageId: number) => Promise<boolean>;
  onJumpToBottom: () => void;
  onDismissUnreadMarker: () => void;
  onSendMessage: (text: string, smaz?: boolean) => Promise<void>;
  onToggleNotifications: () => void;
  soundMuted?: boolean;
  onToggleSoundMute?: () => void;
  pushSupported?: boolean;
  pushSubscribed?: boolean;
  pushEnabledForConversation?: boolean;
  onTogglePush?: () => void;
  onOpenPushSettings?: () => void;
  trackedTelemetryRepeaters: string[];
  onToggleTrackedTelemetry: (publicKey: string) => Promise<void>;
  onSeedKnownRegions?: (codes: string[]) => Promise<number>;
  blockedKeys?: string[];
  blockedNames?: string[];
  packetFeedSort?: 'oldest' | 'newest';
  packetHistorySort?: 'oldest' | 'newest';
  packetGroupByContent?: boolean;
  meshHealthPageSize?: number;
  mapHomeMode?: import('../map/homeView').MapHomeMode;
  mapHomeLat?: number | null;
  mapHomeLon?: number | null;
  mapHomeZoom?: number | null;
  /** Settings > Map: tracker reports without a key are shown. */
  keylessTrackers?: boolean;
  meshDiscovery?: RadioDiscoveryResponse | null;
  meshDiscoveryLoadingTarget?: RadioDiscoveryTarget | null;
  onDiscoverMesh?: (target: RadioDiscoveryTarget) => Promise<void>;
  onAdvertise?: (mode: RadioAdvertMode) => Promise<void>;
  regionDiscovery?: RadioRegionDiscoveryResponse | null;
  regionDiscoveryLoading?: boolean;
  onDiscoverRegions?: (publicKeys?: string[]) => Promise<void>;
  onSaveAppSettings?: (update: import('../types').AppSettingsUpdate) => Promise<void> | void;
  /** Handy Info overlay; the Knowledge base view lists its flagged links. */
  handyInfo?: import('../types').HandyInfoSettings | null;
  /** Handlers the desktop full-page contact-info view needs beyond the ones
   *  ConversationPane already receives (contacts/config/favorite/blocked/analyzer). */
  contactInfoViewProps?: {
    onNavigateToChannel?: (channelKey: string) => void;
    onNavigateToMessage?: (target: SearchNavigateTarget) => void;
    onSearchMessagesByKey?: (publicKey: string) => void;
    onToggleBlockedKey?: (key: string) => void;
    onToggleBlockedName?: (name: string) => void;
    trackedTelemetryContacts?: string[];
    onToggleTrackedTelemetryContact?: (publicKey: string) => Promise<void>;
    contactGroups?: import('../types').ContactGroup[];
    onUpdateContactGroups?: (next: import('../types').ContactGroup[]) => void | Promise<void>;
    onOpenConversation?: (publicKey: string) => void;
    onOpenFleetAsset?: (assetId: number) => void;
  };
}

function LoadingPane({ label }: { label: string }) {
  return <PaneSkeleton label={label} />;
}

function ContactResolutionBanner({ variant }: { variant: 'unknown-full-key' | 'prefix-only' }) {
  const t = useT();
  if (variant === 'prefix-only') {
    return (
      <div className="mx-4 mt-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
        {t('chat_prefix_only_banner')}
      </div>
    );
  }

  return (
    <div className="mx-4 mt-3 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
      {t('chat_unknown_full_key_banner')}
    </div>
  );
}

export function ConversationPane({
  activeConversation,
  sidebarOpen,
  chatHeaderLeading,
  contacts,
  channels,
  config,
  health,
  notificationsSupported,
  notificationsEnabled,
  notificationsPermission,
  messages,
  preSorted,
  messagesLoading,
  loadingOlder,
  hasOlderMessages,
  unreadMarkerMessageId,
  unreadSummaryAfter = null,
  translateEnabled = false,
  onNavigateToUnread,
  onJumpToMessage,
  onReactToMessage,
  onReplyToMessage,
  onDeleteMessage,
  onRetryDirectMessage,
  onMarkUnreadFromMessage,
  targetMessageId,
  hasNewerMessages,
  loadingNewer,
  messageInputRef,
  onTrace,
  onRunTracePath,
  onPathDiscovery,
  onToggleFavorite,
  onToggleMute,
  onDeleteContact,
  onDeleteChannel,
  onAddRegistryChannels,
  contactsPageProps,
  onSetChannelFloodScopeOverride,
  onSetContactFloodScopeOverride,
  onSetChannelPathHashModeOverride,
  cadCapable,
  cadSupported,
  cadEnabled,
  onToggleCad,
  onSelectConversation,
  onOpenContactInfo,
  onAddSharedContact,
  onOpenChannelInfo,
  onSenderClick,
  onChannelReferenceClick,
  registryNames,
  autoAddMentionedChannels,
  parsePubkeys,
  parseCoordinates,
  linkifyUrls,
  showUrlPreviews,
  hiddenHopWidths,
  onHiddenHopWidthsChange,
  hiddenRadioSfs,
  onHiddenRadioSfsChange,
  hideMalformed,
  onHideMalformedChange,
  hideNameFiltered,
  onHideNameFilteredChange,
  spamGuardEnabled,
  hideSpam,
  onHideSpamChange,
  hideDuplicates,
  onHideDuplicatesChange,
  hideBots,
  onHideBotsChange,
  onSpamFeedback,
  analyzerSites,
  onHashtagAdded,
  onInsertLocation,
  onCoordinateClick,
  onNavigateToMessage,
  onLoadOlder,
  onResendChannelMessage,
  onTargetReached,
  onLoadNewer,
  onLoadAround,
  onJumpToBottom,
  onDismissUnreadMarker,
  onSendMessage,
  onToggleNotifications,
  soundMuted,
  onToggleSoundMute,
  pushSupported,
  pushSubscribed,
  pushEnabledForConversation,
  onTogglePush,
  onOpenPushSettings,
  trackedTelemetryRepeaters,
  onToggleTrackedTelemetry,
  onSeedKnownRegions,
  blockedKeys,
  blockedNames,
  packetFeedSort,
  packetHistorySort,
  packetGroupByContent,
  meshHealthPageSize,
  mapHomeMode,
  mapHomeLat,
  mapHomeLon,
  mapHomeZoom,
  keylessTrackers,
  meshDiscovery = null,
  meshDiscoveryLoadingTarget = null,
  onDiscoverMesh,
  onAdvertise,
  regionDiscovery = null,
  regionDiscoveryLoading = false,
  onDiscoverRegions,
  onSaveAppSettings,
  handyInfo,
  contactInfoViewProps,
}: ConversationPaneProps) {
  const t = useT();
  const confirm = useConfirm();
  // Commands to meshcomod's command contact that restart the radio or can cut
  // this app off from it are confirmed first; a "no" keeps the text in the box.
  const conversationIdRef = useRef(activeConversation?.id);
  conversationIdRef.current = activeConversation?.id;
  const confirmMeshcomodCommand = (text: string) => {
    if (!isRiskyMeshcomodCommand(text)) return true;
    const askedIn = conversationIdRef.current;
    return confirm({
      description: t('meshcomod_contact_confirm', { command: text }),
      confirmLabel: t('common_send'),
      destructive: true,
      // The send goes to whatever chat is open, so a "yes" only counts while it
      // is still the one the question was asked in (Back works under a dialog).
    }).then((ok) => ok && conversationIdRef.current === askedIn);
  };
  const isMobile = useIsMobile();
  const [roomAuthenticated, setRoomAuthenticated] = useState(false);
  // Chat contact whose DM shows the companion command line instead of the
  // message list; switching conversation closes it.
  const [cliConsoleOpenFor, setCliConsoleOpenFor] = useState<string | null>(null);
  const activeContactIsRepeater = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'contact') return false;
    const contact = contacts.find((candidate) => candidate.public_key === activeConversation.id);
    return contact?.type === CONTACT_TYPE_REPEATER;
  }, [activeConversation, contacts]);
  const activeContact = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'contact') return null;
    return contacts.find((candidate) => candidate.public_key === activeConversation.id) ?? null;
  }, [activeConversation, contacts]);
  // Per chat, in this browser: send text SMAZ-compressed (the chat header button).
  const smazSend = useSmazSend(
    activeConversation?.type === 'channel' || activeConversation?.type === 'contact'
      ? getStateKey(activeConversation.type, activeConversation.id)
      : null
  );
  const activeContactIsRoom = activeContact?.type === CONTACT_TYPE_ROOM;
  // Sensors keep their chat (alerts arrive as plain DMs) with the sensor
  // dashboard as a collapsible panel above it.
  const activeContactIsSensor = activeContact?.type === CONTACT_TYPE_SENSOR;
  // Reset the room login gate when the conversation changes, during render and
  // not from an effect: an effect here runs after the remounted RoomServerPanel
  // has reported its cached login, and would hide the chat of a logged-in room.
  const [roomGateConversationId, setRoomGateConversationId] = useState(activeConversation?.id);
  if (roomGateConversationId !== activeConversation?.id) {
    setRoomGateConversationId(activeConversation?.id);
    setRoomAuthenticated(false);
  }
  const isPrefixOnlyActiveContact = activeContact
    ? isPrefixOnlyContact(activeContact.public_key)
    : false;
  // meshcomod's command contact never adverts, so it has no profile to wait for.
  const isMeshcomodChat =
    activeContact !== null && isMeshcomodCommandContact(activeContact.public_key);
  const isUnknownFullKeyActiveContact =
    activeContact !== null &&
    !isPrefixOnlyActiveContact &&
    !isMeshcomodChat &&
    isUnknownFullKeyContact(activeContact.public_key, activeContact.last_advert);

  // Send later (DM outbox): messages to people only, not commands or room posts.
  const canSendLater =
    activeConversation?.type === 'contact' &&
    activeContact !== null &&
    !isPrefixOnlyActiveContact &&
    !isMeshcomodChat &&
    !activeContactIsRepeater &&
    !activeContactIsRoom;

  // ChatHeader is a memo boundary: its callbacks keep one reference per conversation.
  const activeConversationId = activeConversation?.id;
  const toggleCliConsole = useCallback(
    () =>
      setCliConsoleOpenFor((current) =>
        current === activeConversationId ? null : (activeConversationId ?? null)
      ),
    [activeConversationId]
  );
  const visualizerRoutes = useMemo<NodeRoutes>(
    () => ({
      onDetails: (contact) => onOpenContactInfo(contact.public_key),
      onLinkWalk: (publicKey) =>
        onSelectConversation({
          type: 'mesh-health',
          id: `link-walk/${publicKey.toLowerCase()}`,
          name: t('nav_mesh_health'),
        }),
      onMap: (contact) =>
        onSelectConversation({
          type: 'map',
          id: 'map',
          name: t('nav_node_map'),
          mapFocusKey: contact.public_key,
        }),
      onChat: (contact) =>
        onSelectConversation({
          type: 'contact',
          id: contact.public_key,
          name: getContactDisplayName(contact.name, contact.public_key, contact.last_advert),
        }),
    }),
    [onOpenContactInfo, onSelectConversation, t]
  );
  const openChannelInRegistry = useCallback(
    (channelKey: string) =>
      onSelectConversation({
        type: 'channel-registry',
        id: 'channel-registry',
        name: t('channel_registry_title'),
        registryEditKey: channelKey,
      }),
    [onSelectConversation, t]
  );

  const { isOwn: isOwnViewpoint } = useViewpoint();
  // For the chat of a viewpoint: the filters of the regular one.
  const botLists = useBotLists();
  const hidesOwn = useCallback(
    (message: Message) =>
      Boolean(
        !message.outgoing &&
        ((hideMalformed && message.malformed) ||
          (hideNameFiltered && message.name_filtered) ||
          (spamGuardEnabled && hideSpam && message.spam) ||
          (hideBots && botLists !== null && isBotMessage(message)))
      ),
    [hideMalformed, hideNameFiltered, spamGuardEnabled, hideSpam, hideBots, botLists]
  );

  if (!activeConversation) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        {t('chat_select_conversation')}
      </div>
    );
  }

  // Without the node: a key that only an observer heard stays out of the address.
  const openLinkWalk = () =>
    onSelectConversation({
      type: 'mesh-health',
      id: 'link-walk',
      name: t('nav_mesh_health'),
    });
  if (!isOwnViewpoint && activeConversation.type === 'map') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_map')} />}>
        <ViewpointMap
          contacts={contacts}
          config={config}
          home={{
            mode: mapHomeMode ?? 'auto',
            lat: mapHomeLat ?? null,
            lon: mapHomeLon ?? null,
            zoom: mapHomeZoom ?? null,
          }}
          onOpenLinkWalk={openLinkWalk}
        />
      </Suspense>
    );
  }
  if (!isOwnViewpoint && activeConversation.type === 'contacts') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <ViewpointNodes contacts={contacts} config={config} onOpenLinkWalk={openLinkWalk} />
      </Suspense>
    );
  }
  if (!isOwnViewpoint && activeConversation.type === 'channel') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <ViewpointChat
          key={activeConversation.id}
          channelKey={activeConversation.id}
          channelName={activeConversation.name}
          contacts={contacts}
          blockedNames={blockedNames}
          blockedKeys={blockedKeys}
          hidesOwn={hidesOwn}
          ownMessages={messages}
          radioName={config?.name}
          radioConnected={health?.radio_connected ?? false}
          smaz={smazSend && canSendSmaz(activeConversation, activeContact)}
          onSend={onSendMessage}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'map') {
    return (
      <PageShell>
        <PageHeader icon={MapIcon} title={t('nav_node_map')} />
        <PageBody padded={false} scroll={false} className="overflow-hidden">
          <Suspense fallback={<LoadingPane label={t('common_loading_map')} />}>
            <MapView
              contacts={contacts}
              sidebarOpen={sidebarOpen}
              focusedKey={activeConversation.mapFocusKey}
              focusedLatLon={activeConversation.mapFocusLatLon}
              focusedLabel={activeConversation.mapFocusLabel}
              walkKey={activeConversation.mapWalkKey}
              onWalk={(key) =>
                onSelectConversation({ ...activeConversation, mapWalkKey: key ?? undefined })
              }
              mapHomeMode={mapHomeMode}
              mapHomeLat={mapHomeLat}
              mapHomeLon={mapHomeLon}
              mapHomeZoom={mapHomeZoom}
              keylessTrackers={keylessTrackers}
              config={config}
              blockedKeys={blockedKeys}
              blockedNames={blockedNames}
              onSelectContact={(contact) =>
                onSelectConversation({
                  type: 'contact',
                  id: contact.public_key,
                  name: getContactDisplayName(
                    contact.name,
                    contact.public_key,
                    contact.last_advert,
                    contact.nickname
                  ),
                })
              }
              onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
              onOpenLink={(a, b) =>
                onSelectConversation({ type: 'link', id: `${a}~${b}`, name: 'Link' })
              }
              onNavigateToMessage={onNavigateToMessage}
            />
          </Suspense>
        </PageBody>
      </PageShell>
    );
  }

  if (activeConversation.type === 'visualizer') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_visualizer')} />}>
        <VisualizerView
          contacts={contacts}
          channels={channels}
          config={config}
          routes={visualizerRoutes}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'raw') {
    return (
      <PacketsPage
        tab={activeConversation.id}
        onTab={(tab) => onSelectConversation({ type: 'raw', id: tab, name: t('nav_packets') })}
        channels={channels}
        contacts={contacts}
        analyzerSites={analyzerSites}
        packetFeedSort={packetFeedSort}
        packetHistorySort={packetHistorySort}
        packetGroupByContent={packetGroupByContent}
        onSaveAppSettings={onSaveAppSettings}
      />
    );
  }

  if (activeConversation.type === 'event-log') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_event_log')} />}>
        <EventLogView
          tab={
            activeConversation.id === 'overview' ||
            activeConversation.id === 'categories' ||
            activeConversation.id === 'sources'
              ? activeConversation.id
              : 'event-log'
          }
          onTabChange={(tab) =>
            onSelectConversation({ type: 'event-log', id: tab, name: t('nav_event_log') })
          }
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'watches') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_watches')} />}>
        <WatchesView
          contacts={contacts}
          onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
          onOpenRouteWatch={() =>
            onSelectConversation({
              type: 'mesh-health',
              id: 'route-watch',
              name: t('nav_mesh_health'),
            })
          }
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'cockpit') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_cockpit')} />}>
        <CockpitPage />
      </Suspense>
    );
  }

  if (activeConversation.type === 'soundscape') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_soundscape')} />}>
        <SoundscapeView />
      </Suspense>
    );
  }

  if (activeConversation.type === 'performance') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_performance')} />}>
        <PerformanceView />
      </Suspense>
    );
  }

  if (activeConversation.type === 'spam-guard') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_spam_guard')} />}>
        <SpamGuardView
          contacts={contacts}
          channels={channels}
          health={health}
          hideBots={hideBots}
          onSaveAppSettings={onSaveAppSettings}
          onToggleFavorite={onToggleFavorite}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'mesh-discovery') {
    if (!onDiscoverMesh) return null;
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_mesh_discovery')} />}>
        <MeshDiscoveryView
          health={health}
          meshDiscovery={meshDiscovery}
          meshDiscoveryLoadingTarget={meshDiscoveryLoadingTarget}
          onDiscoverMesh={onDiscoverMesh}
          onAdvertise={onAdvertise}
          regionDiscovery={regionDiscovery}
          regionDiscoveryLoading={regionDiscoveryLoading}
          onDiscoverRegions={onDiscoverRegions}
          onSeedKnownRegions={onSeedKnownRegions}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'snmp') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_snmp')} />}>
        {activeConversation.id === 'snmp' ? (
          <SnmpView
            onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
            onOpenNode={(publicKey) =>
              onSelectConversation({ type: 'snmp', id: publicKey, name: t('nav_snmp') })
            }
          />
        ) : (
          <SnmpNodeView
            // A fresh page per node: no state of the previous node lingers.
            key={activeConversation.id}
            publicKey={activeConversation.id}
            onBack={() => onSelectConversation({ type: 'snmp', id: 'snmp', name: t('nav_snmp') })}
            onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
          />
        )}
      </Suspense>
    );
  }

  if (activeConversation.type === 'lan-observers') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_lan_observers')} />}>
        <LanObserversView
          observerKey={activeConversation.id === 'lan-observers' ? null : activeConversation.id}
          contacts={contacts}
          onOpen={(key) =>
            onSelectConversation({
              type: 'lan-observers',
              id: key ?? 'lan-observers',
              name: t('nav_lan_observers'),
            })
          }
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'lan-scan') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_lan_scan')} />}>
        <LanScanView onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)} />
      </Suspense>
    );
  }

  if (activeConversation.type === 'wardrive') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_wardrive')} />}>
        <WardrivePage
          tab={activeConversation.id}
          onTab={(tab) =>
            onSelectConversation({ type: 'wardrive', id: tab, name: t('nav_wardrive') })
          }
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'fleet') {
    const openFleetPage = (id: string) =>
      onSelectConversation({ type: 'fleet', id, name: t('nav_fleet') });
    const openFleetAsset = (assetId: number | 'new') => openFleetPage(String(assetId));
    const openFleetTemplates = () => openFleetPage('templates');
    const openFleetOnboard = () => openFleetPage('onboard');
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_fleet')} />}>
        {activeConversation.id === 'fleet' ? (
          <FleetView
            contacts={contacts}
            ownerKeys={[config?.public_key ?? '', ...(health?.radio_identity?.owned_keys ?? [])]}
            onOpenAsset={openFleetAsset}
            onOpenTemplates={openFleetTemplates}
            onOpenOnboard={openFleetOnboard}
            onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
          />
        ) : activeConversation.id === 'templates' ? (
          <FleetTemplatesView onBack={() => openFleetPage('fleet')} />
        ) : activeConversation.id === 'onboard' ? (
          <FleetOnboardView onBack={() => openFleetPage('fleet')} onOpenAsset={openFleetAsset} />
        ) : (
          <FleetAssetView
            // A fresh page per asset: no state of the previous one lingers.
            key={activeConversation.id}
            assetId={activeConversation.id === 'new' ? 'new' : Number(activeConversation.id)}
            onBack={() => openFleetPage('fleet')}
            onOpenAsset={openFleetAsset}
            onOpenTemplates={openFleetTemplates}
            onOpenContactInfo={(publicKey) => onOpenContactInfo(publicKey)}
          />
        )}
      </Suspense>
    );
  }

  if (activeConversation.type === 'link') {
    const [a, b] = activeConversation.id.split('~');
    if (!isOwnViewpoint) {
      return (
        <Suspense fallback={<LoadingPane label={t('common_loading_link_detail')} />}>
          <ViewpointLinkPage
            a={a}
            b={b}
            contacts={contacts}
            config={config}
            onBack={() => window.history.back()}
          />
        </Suspense>
      );
    }
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_link_detail')} />}>
        <LinkDetailView
          a={a}
          b={b}
          channels={channels}
          onBack={() => window.history.back()}
          onOpenContactInfo={onOpenContactInfo}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'manual') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_user_guide')} />}>
        <ManualView />
      </Suspense>
    );
  }

  if (activeConversation.type === 'knowledge-base') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <KnowledgeBaseView handyInfo={handyInfo} onSaveAppSettings={onSaveAppSettings} />
      </Suspense>
    );
  }

  if (activeConversation.type === 'search') {
    return null;
  }

  if (activeConversation.type === 'mentions') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <MentionsView
          contacts={contacts}
          channels={channels}
          radioName={config?.name ?? null}
          onNavigateToMessage={(target) => onNavigateToMessage?.(target)}
        />
      </Suspense>
    );
  }

  // The built-in My Node dashboard keeps its own route (#node) and sidebar entry.
  const openDashboard = (id: string, name: string) =>
    onSelectConversation(
      id === MY_NODE_DASHBOARD_ID
        ? { type: 'node', id: 'node', name: t('nav_my_node') }
        : { type: 'dashboard', id, name }
    );

  if (activeConversation.type === 'dashboard') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        {activeConversation.id === 'dashboards' ? (
          <DashboardsListView onOpen={openDashboard} />
        ) : (
          <DashboardView
            dashboardId={activeConversation.id}
            onOpen={openDashboard}
            onDeleted={() => openDashboard('dashboards', t('nav_dashboards'))}
            contacts={contacts}
            onCoordinateClick={onCoordinateClick}
          />
        )}
      </Suspense>
    );
  }

  if (activeConversation.type === 'meshdeck') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <MeshDeckView
          channels={channels}
          contacts={contacts}
          radioName={config?.name ?? null}
          parsePubkeys={parsePubkeys}
          parseCoordinates={parseCoordinates}
          linkifyUrls={linkifyUrls}
          analyzerSites={analyzerSites}
          spamGuardEnabled={spamGuardEnabled}
          hideSpam={hideSpam}
          hideDuplicates={hideDuplicates}
          hideMalformed={hideMalformed}
          hideNameFiltered={hideNameFiltered}
          hideBots={hideBots}
          onNavigateToMessage={(target) => onNavigateToMessage?.(target)}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'bookmarks') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <BookmarksView
          contacts={contacts}
          channels={channels}
          onSelect={(message, conversationName) =>
            onNavigateToMessage?.({
              id: message.id,
              type: message.type === 'CHAN' ? 'CHAN' : 'PRIV',
              conversation_key: message.conversation_key,
              conversation_name: conversationName,
            })
          }
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'trace') {
    return <TracePane contacts={contacts} config={config} onRunTracePath={onRunTracePath} />;
  }

  if (activeConversation.type === 'channel-registry') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_channel_registry')} />}>
        <ChannelRegistryView
          channels={channels}
          onAddToChannels={onAddRegistryChannels}
          editChannelKey={activeConversation.registryEditKey}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'contacts') {
    if (!contactsPageProps) return null;
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <ContactsView contacts={contacts} {...contactsPageProps} />
      </Suspense>
    );
  }

  if (activeConversation.type === 'node') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_node_analytics')} />}>
        <DashboardView
          dashboardId={MY_NODE_DASHBOARD_ID}
          onOpen={openDashboard}
          onDeleted={() => openDashboard('dashboards', t('nav_dashboards'))}
          contacts={contacts}
          onCoordinateClick={onCoordinateClick}
        />
      </Suspense>
    );
  }

  if (activeConversation.type === 'mesh-health') {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_mesh_health')} />}>
        <MeshHealthView
          config={config}
          contacts={contacts}
          channels={channels}
          onNavigateToMap={(focusKey?: string) =>
            onSelectConversation({
              type: 'map',
              id: 'map',
              name: t('nav_node_map'),
              ...(focusKey ? { mapFocusKey: focusKey } : {}),
            })
          }
          onOpenNode={(publicKey: string, name: string | null) =>
            onSelectConversation({
              type: 'contact',
              id: publicKey,
              name: name ?? publicKey,
            })
          }
          pageSize={meshHealthPageSize}
          onSaveAppSettings={onSaveAppSettings}
          tab={activeConversation.id}
          onTab={(tab) =>
            onSelectConversation({ type: 'mesh-health', id: tab, name: t('nav_mesh_health') })
          }
        />
      </Suspense>
    );
  }

  // Desktop full-page contact info: the dedicated `contact-info` route, and the
  // desktop convergence where a repeater `#contact/...` link lands on the
  // combined info + embedded login/dashboard page (mobile keeps the standalone
  // dashboard/panel below). Rooms are group chats, so they stay on the chat
  // path (login panel + message list + composer + favourite star) and are only
  // shown in the full-page view via the explicit `contact-info` route.
  const showContactInfoView =
    activeConversation.type === 'contact-info' ||
    (!isMobile && activeConversation.type === 'contact' && activeContactIsRepeater);

  if (showContactInfoView) {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading')} />}>
        <ContactInfoView
          publicKey={activeConversation.id}
          contacts={contacts}
          config={config}
          onBack={() => window.history.back()}
          onToggleFavorite={onToggleFavorite}
          analyzerSites={analyzerSites}
          onOpenContactInfo={onOpenContactInfo}
          blockedKeys={blockedKeys}
          blockedNames={blockedNames}
          radioLat={config?.lat ?? null}
          radioLon={config?.lon ?? null}
          radioName={config?.name ?? null}
          notificationsSupported={notificationsSupported}
          notificationsEnabled={notificationsEnabled}
          notificationsPermission={notificationsPermission}
          onToggleNotifications={onToggleNotifications}
          onTrace={onTrace}
          onPathDiscovery={onPathDiscovery}
          onDeleteContact={onDeleteContact}
          cliSupported={!!health?.radio_device_info?.cli_supported}
          trackedTelemetryRepeaters={trackedTelemetryRepeaters}
          onToggleTrackedTelemetry={onToggleTrackedTelemetry}
          onSeedKnownRegions={onSeedKnownRegions}
          {...contactInfoViewProps}
        />
      </Suspense>
    );
  }

  // `contact-info` is always handled by showContactInfoView above; this guard
  // narrows the union so the chat fall-through below only sees chat types.
  if (activeConversation.type === 'contact-info') {
    return null;
  }

  // A blocked contact is gone from the lists; its own page says why.
  const blockedNotice = activeConversation.type === 'contact' && activeContact && (
    <ContactBlockedNotice
      key={`blocked-notice-${activeContact.public_key}`}
      contact={activeContact}
      blockedKeys={blockedKeys ?? []}
      blockedNames={blockedNames ?? []}
      onToggleBlockedKey={contactInfoViewProps?.onToggleBlockedKey}
      onToggleBlockedName={contactInfoViewProps?.onToggleBlockedName}
      className="mx-4 mt-3"
    />
  );

  if (activeContactIsRepeater) {
    return (
      <Suspense fallback={<LoadingPane label={t('common_loading_dashboard')} />}>
        <RepeaterDashboard
          key={activeConversation.id}
          conversation={activeConversation}
          contacts={contacts}
          notificationsSupported={notificationsSupported}
          notificationsEnabled={notificationsEnabled}
          notificationsPermission={notificationsPermission}
          radioLat={config?.lat ?? null}
          radioLon={config?.lon ?? null}
          radioName={config?.name ?? null}
          onTrace={onTrace}
          onPathDiscovery={onPathDiscovery}
          onToggleNotifications={onToggleNotifications}
          onToggleFavorite={onToggleFavorite}
          onDeleteContact={onDeleteContact}
          onOpenContactInfo={onOpenContactInfo}
          trackedTelemetryRepeaters={trackedTelemetryRepeaters}
          onToggleTrackedTelemetry={onToggleTrackedTelemetry}
          onSeedKnownRegions={onSeedKnownRegions}
          notice={blockedNotice}
        />
      </Suspense>
    );
  }

  // meshcomod's command contact takes its commands as plain messages.
  const cliConsoleAvailable = activeContact?.type === CONTACT_TYPE_CLIENT && !isMeshcomodChat;
  const cliConsoleOpen =
    cliConsoleAvailable &&
    activeConversation.type === 'contact' &&
    cliConsoleOpenFor === activeConversation.id;
  const showRoomChat = (!activeContactIsRoom || roomAuthenticated) && !cliConsoleOpen;

  return (
    <>
      <ChatHeader
        conversation={activeConversation}
        leading={chatHeaderLeading}
        radioConnected={health?.radio_connected ?? false}
        contacts={contacts}
        channels={channels}
        config={config}
        analyzerSites={analyzerSites}
        notificationsSupported={notificationsSupported}
        notificationsEnabled={notificationsEnabled}
        notificationsPermission={notificationsPermission}
        pushSupported={pushSupported}
        pushSubscribed={pushSubscribed}
        pushEnabledForConversation={pushEnabledForConversation}
        onTogglePush={onTogglePush}
        onOpenPushSettings={onOpenPushSettings}
        onTrace={onTrace}
        onPathDiscovery={onPathDiscovery}
        onToggleNotifications={onToggleNotifications}
        soundMuted={soundMuted}
        onToggleSoundMute={onToggleSoundMute}
        onToggleFavorite={onToggleFavorite}
        onToggleMute={onToggleMute}
        onSetChannelFloodScopeOverride={onSetChannelFloodScopeOverride}
        onSetContactFloodScopeOverride={onSetContactFloodScopeOverride}
        onSetChannelPathHashModeOverride={onSetChannelPathHashModeOverride}
        cadCapable={cadCapable}
        cadSupported={cadSupported}
        cadEnabled={cadEnabled}
        onToggleCad={onToggleCad}
        onDeleteChannel={onDeleteChannel}
        onDeleteContact={onDeleteContact}
        onOpenContactInfo={onOpenContactInfo}
        onOpenChannelInfo={onOpenChannelInfo}
        onInsertLocation={onInsertLocation}
        onEditInRegistry={openChannelInRegistry}
        cliConsoleAvailable={cliConsoleAvailable}
        cliConsoleOpen={cliConsoleOpen}
        onToggleCliConsole={toggleCliConsole}
      />
      {blockedNotice}
      {activeConversation.type === 'contact' && isPrefixOnlyActiveContact && (
        <ContactResolutionBanner variant="prefix-only" />
      )}
      {activeConversation.type === 'contact' && isUnknownFullKeyActiveContact && (
        <ContactResolutionBanner variant="unknown-full-key" />
      )}
      {activeConversation.type === 'contact' && isMeshcomodChat && (
        <MeshcomodContactNotice
          onPick={(command) => {
            if (messageInputRef && typeof messageInputRef === 'object') {
              messageInputRef.current?.setText?.(command);
            }
          }}
        />
      )}
      {activeContactIsRoom && activeContact && (
        <RoomServerPanel
          // Must not collide with the MessageList sibling below, which is keyed
          // by activeConversation.id (== the room's public_key for a contact
          // conversation). Two siblings sharing a key breaks React reconciliation
          // and orphans a stale panel in the DOM on every re-render. Keep the
          // public_key so the panel still remounts per room (see 39c75a9).
          key={`room-server-panel-${activeContact.public_key}`}
          contact={activeContact}
          onAuthenticatedChange={setRoomAuthenticated}
          autoLogin
        />
      )}
      {activeContactIsSensor && activeContact && (
        <SensorDashboardPanel
          key={`sensor-panel-${activeContact.public_key}`}
          conversation={activeConversation}
          contacts={contacts}
        />
      )}
      {activeConversation.type === 'channel' && unreadSummaryAfter !== null && (
        <ChannelUnreadSummaryBanner
          // Must not collide with the MessageList sibling below, which is keyed by
          // activeConversation.id: a shared key remounts the banner on every
          // render (one summary request each time) and orphans a stale copy.
          key={`unread-summary-${activeConversation.id}`}
          channelKey={activeConversation.id}
          after={unreadSummaryAfter}
        />
      )}
      {cliConsoleOpen && activeContact && (
        <div className="flex-1 overflow-y-auto p-4">
          <CompanionCliConsole
            key={`cli-${activeContact.public_key}`}
            target={{ kind: 'contact', publicKey: activeContact.public_key }}
            cliSupported={!!health?.radio_device_info?.cli_supported}
          />
        </div>
      )}
      {showRoomChat && <div data-toast-anchor="conversation" aria-hidden="true" />}
      {showRoomChat && (
        <MessageList
          key={activeConversation.id}
          messages={messages}
          preSorted={preSorted}
          contacts={contacts}
          channels={channels}
          emptyHint={activeContact ? t('chat_dm_empty_hint') : undefined}
          loading={messagesLoading}
          loadingOlder={loadingOlder}
          hasOlderMessages={hasOlderMessages}
          unreadMarkerMessageId={
            activeConversation.type === 'channel' ? unreadMarkerMessageId : undefined
          }
          onNavigateToUnread={
            activeConversation.type === 'channel' ? onNavigateToUnread : undefined
          }
          onJumpToMessage={onJumpToMessage}
          onReactToMessage={onReactToMessage}
          onReplyToMessage={onReplyToMessage}
          onDeleteMessage={onDeleteMessage}
          onRetryDirectMessage={
            activeConversation.type === 'contact' ? onRetryDirectMessage : undefined
          }
          onMarkUnreadFromMessage={onMarkUnreadFromMessage}
          onDismissUnreadMarker={
            activeConversation.type === 'channel' ? onDismissUnreadMarker : undefined
          }
          onSenderClick={activeConversation.type === 'channel' ? onSenderClick : undefined}
          onChannelReferenceClick={onChannelReferenceClick}
          registryNames={registryNames}
          autoAddMentionedChannels={autoAddMentionedChannels}
          parsePubkeys={parsePubkeys}
          parseCoordinates={parseCoordinates}
          linkifyUrls={linkifyUrls}
          showUrlPreviews={showUrlPreviews}
          hiddenHopWidths={hiddenHopWidths}
          onHiddenHopWidthsChange={onHiddenHopWidthsChange}
          hiddenRadioSfs={hiddenRadioSfs}
          onHiddenRadioSfsChange={onHiddenRadioSfsChange}
          hideMalformed={hideMalformed}
          onHideMalformedChange={onHideMalformedChange}
          hideNameFiltered={hideNameFiltered}
          onHideNameFilteredChange={onHideNameFilteredChange}
          spamGuardEnabled={spamGuardEnabled}
          hideSpam={hideSpam}
          onHideSpamChange={onHideSpamChange}
          hideDuplicates={hideDuplicates}
          onHideDuplicatesChange={onHideDuplicatesChange}
          hideBots={hideBots}
          onHideBotsChange={onHideBotsChange}
          onSpamFeedback={onSpamFeedback}
          analyzerSites={analyzerSites}
          onHashtagAdded={onHashtagAdded}
          onCoordinateClick={onCoordinateClick}
          onLoadOlder={onLoadOlder}
          onResendChannelMessage={
            activeConversation.type === 'channel' ? onResendChannelMessage : undefined
          }
          radioName={config?.name}
          config={config}
          onOpenContactInfo={onOpenContactInfo}
          onAddSharedContact={onAddSharedContact}
          targetMessageId={targetMessageId}
          onTargetReached={onTargetReached}
          hasNewerMessages={hasNewerMessages}
          loadingNewer={loadingNewer}
          onLoadNewer={onLoadNewer}
          onLoadAround={onLoadAround}
          onJumpToBottom={onJumpToBottom}
          translateEnabled={translateEnabled}
        />
      )}
      {canSendLater && (
        <DmOutboxStrip
          contactKey={activeConversation.id}
          contactName={activeContact?.name || activeConversation.id.slice(0, 12)}
        />
      )}
      {showRoomChat && !(activeConversation.type === 'contact' && isPrefixOnlyActiveContact) ? (
        <MessageInput
          key={`${activeConversation.type}:${activeConversation.id}`}
          ref={messageInputRef}
          onSend={onSendMessage}
          confirmSend={isMeshcomodChat ? confirmMeshcomodCommand : undefined}
          disabled={!health?.radio_connected}
          conversationType={activeConversation.type}
          senderName={config?.name}
          smaz={smazSend && canSendSmaz(activeConversation, activeContact)}
          contactName={activeContact?.name || activeConversation.id.slice(0, 12)}
          onSendLater={
            canSendLater
              ? (text, mode, sendAt, smaz) =>
                  api
                    .queueDm({
                      contact_key: activeConversation.id,
                      text,
                      mode,
                      send_at: sendAt,
                      smaz,
                    })
                    .then(() => loadDmOutbox())
              : undefined
          }
          onSendPicture={
            activeConversation.type === 'channel'
              ? (bodyB64) =>
                  api
                    .sendPicture({ target: 'channel', key: activeConversation.id, bodyB64 })
                    .then(() => undefined)
              : activeConversation.type === 'contact' &&
                  activeContact?.type === CONTACT_TYPE_CLIENT &&
                  !isMeshcomodChat &&
                  !isPrefixOnlyActiveContact
                ? (bodyB64) =>
                    api
                      .sendPicture({ target: 'dm', key: activeConversation.id, bodyB64 })
                      .then(() => undefined)
                : undefined
          }
          placeholder={
            !health?.radio_connected
              ? t('chat_radio_not_connected_placeholder')
              : t('chat_message_placeholder', { name: activeConversation.name })
          }
        />
      ) : null}
    </>
  );
}
