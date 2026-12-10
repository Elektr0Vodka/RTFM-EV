import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Antenna,
  Bell,
  BellOff,
  ChevronsLeftRight,
  EllipsisVertical,
  ExternalLink,
  Globe2,
  Info,
  Library,
  MapPin,
  Repeat,
  Route,
  Star,
  TerminalSquare,
  Trash2,
} from 'lucide-react';
import { toast } from './ui/sonner';
import { copyText } from '../utils/clipboard';
import { DirectTraceIcon } from './DirectTraceIcon';
import { ContactPathDiscoveryModal } from './ContactPathDiscoveryModal';
import { TempRadioModal } from './TempRadioModal';
import {
  setContactProfile,
  setTempRadioState,
  useContactProfile,
  useTempRadioState,
  useTempRadioSupported,
} from '../utils/tempRadio';
import { api } from '../api';
import { ChannelFloodScopeOverrideModal } from './ChannelFloodScopeOverrideModal';
import { ChannelPathHashModeOverrideModal } from './ChannelPathHashModeOverrideModal';
import { handleKeyboardActivate } from '../utils/a11y';
import { useT } from '../i18n';
import { BUDDY_ANCHORS } from '../buddy/buddyAnchors';
import { isMeshcomodCommandContact } from '../utils/meshcomodContact';
import { isPublicChannelKey } from '../utils/publicChannel';
import { stripRegionScopePrefix, floodScopeOverrideLabel } from '../utils/regionScope';
import { getContactDisplayName, isPrefixOnlyContact } from '../utils/pubkey';
import { buildNodeLookupUrl } from '../utils/analyzerLink';
import { isValidLocation } from '../utils/pathUtils';
import type { TeamLocationFormat } from '../utils/teamPayloads';
import { cn } from '../lib/utils';
import { useIsSidebarDrawer } from '../map/controls/breakpoints';
import { ContactAvatar } from './ContactAvatar';
import { ContactStatusInfo } from './ContactStatusInfo';
import type {
  AnalyzerSite,
  Channel,
  Contact,
  Conversation,
  PathDiscoveryResponse,
  RadioConfig,
} from '../types';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_ROOM } from '../types';

// The picker brings the map engine (maplibre); loaded on its first open, not with the app.
const LocationPickerModal = lazy(() =>
  import('./LocationPickerModal').then((m) => ({ default: m.LocationPickerModal }))
);

interface ChatHeaderProps {
  conversation: Conversation;
  contacts: Contact[];
  channels: Channel[];
  config: RadioConfig | null;
  /** External analyzers a contact can be looked up on (Settings > Handy Info). */
  analyzerSites?: AnalyzerSite[];
  notificationsSupported: boolean;
  notificationsEnabled: boolean;
  notificationsPermission: NotificationPermission | 'unsupported';
  onTrace: () => void;
  onPathDiscovery: (publicKey: string) => Promise<PathDiscoveryResponse>;
  onToggleNotifications: () => void;
  pushSupported?: boolean;
  pushSubscribed?: boolean;
  pushEnabledForConversation?: boolean;
  onTogglePush?: () => void;
  onOpenPushSettings?: () => void;
  onToggleFavorite: (type: 'channel' | 'contact', id: string) => void;
  onToggleMute?: (key: string) => void;
  soundMuted?: boolean;
  onToggleSoundMute?: () => void;
  /** Override setters resolve false when saving failed (the dialog then stays open). */
  onSetChannelFloodScopeOverride?: (
    key: string,
    floodScopeOverride: string
  ) => Promise<boolean> | void;
  onSetContactFloodScopeOverride?: (
    publicKey: string,
    floodScopeOverride: string
  ) => Promise<boolean> | void;
  onSetChannelPathHashModeOverride?: (
    key: string,
    pathHashModeOverride: number | null
  ) => Promise<boolean> | void;
  cadCapable?: boolean;
  cadSupported?: boolean;
  cadEnabled?: boolean | null;
  onToggleCad?: () => void;
  onDeleteChannel: (key: string) => void;
  onDeleteContact: (publicKey: string) => void;
  onOpenContactInfo?: (publicKey: string) => void;
  onOpenChannelInfo?: (channelKey: string) => void;
  onInsertLocation?: (
    lat: number,
    lon: number,
    label: string,
    options?: TeamLocationFormat
  ) => void;
  /** Open this channel's Channel Registry entry in edit mode. */
  onEditInRegistry?: (channelKey: string) => void;
  /** Show the companion command line toggle (chat contacts only). */
  cliConsoleAvailable?: boolean;
  cliConsoleOpen?: boolean;
  onToggleCliConsole?: () => void;
  /** Whether the companion is connected (temporary radio settings need it). */
  radioConnected?: boolean;
  /** Control before the avatar and name (the phone "Switch chat" button). */
  leading?: ReactNode;
}

export function ChatHeader({
  conversation,
  contacts,
  channels,
  config,
  analyzerSites = [],
  notificationsSupported,
  notificationsEnabled,
  notificationsPermission,
  onTrace,
  onPathDiscovery,
  onToggleNotifications,
  pushSupported,
  pushSubscribed,
  pushEnabledForConversation,
  onTogglePush,
  onOpenPushSettings,
  onToggleFavorite,
  onToggleMute,
  soundMuted,
  onToggleSoundMute,
  onSetChannelFloodScopeOverride,
  onSetContactFloodScopeOverride,
  onSetChannelPathHashModeOverride,
  cadCapable,
  cadSupported,
  cadEnabled,
  onToggleCad,
  onDeleteChannel,
  onDeleteContact,
  onOpenContactInfo,
  onOpenChannelInfo,
  onInsertLocation,
  onEditInRegistry,
  cliConsoleAvailable,
  cliConsoleOpen,
  onToggleCliConsole,
  radioConnected = false,
  leading,
}: ChatHeaderProps) {
  const t = useT();
  const tempRadio = useTempRadioState();
  const tempRadioSupported = useTempRadioSupported();
  const [tempRadioOpen, setTempRadioOpen] = useState(false);
  const contactRadioProfile = useContactProfile(
    conversation.type === 'contact' ? conversation.id : null
  );
  const [contactRadioBusy, setContactRadioBusy] = useState(false);
  const switchToContactRadio = async () => {
    if (!contactRadioProfile) return;
    setContactRadioBusy(true);
    try {
      setTempRadioState(await api.switchToContactRadioProfile(contactRadioProfile.public_key));
    } catch (err) {
      toast.error(
        t('temp_radio_failed', { error: err instanceof Error ? err.message : String(err) })
      );
    } finally {
      setContactRadioBusy(false);
    }
  };
  const toggleContactAutoSwitch = async () => {
    if (!contactRadioProfile) return;
    setContactRadioBusy(true);
    try {
      const saved = await api.putContactRadioProfile(contactRadioProfile.public_key, {
        radio: contactRadioProfile.radio,
        region: contactRadioProfile.region,
        duration_secs: contactRadioProfile.duration_secs,
        auto_switch: !contactRadioProfile.auto_switch,
      });
      setContactProfile(contactRadioProfile.public_key, saved);
    } catch (err) {
      toast.error(
        t('contact_radio_save_failed', { error: err instanceof Error ? err.message : String(err) })
      );
    } finally {
      setContactRadioBusy(false);
    }
  };
  const [showKey, setShowKey] = useState(false);
  const [pathDiscoveryOpen, setPathDiscoveryOpen] = useState(false);
  const [channelOverrideOpen, setChannelOverrideOpen] = useState(false);
  const [pathHashModeOverrideOpen, setPathHashModeOverrideOpen] = useState(false);
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const notifDropdownRef = useRef<HTMLDivElement>(null);
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const [gettingLocation, setGettingLocation] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Mounted from the first open on, so later opens and closes animate as before.
  const [pickerMounted, setPickerMounted] = useState(false);
  if (pickerOpen && !pickerMounted) setPickerMounted(true);
  const locationMenuRef = useRef<HTMLDivElement>(null);
  // Phone widths: only notifications and favorite stay in the row. The other
  // actions are portaled into the "More actions" menu, so each button is the
  // same element with the same handler in both layouts.
  const narrow = useIsSidebarDrawer();
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreMenu, setMoreMenu] = useState<HTMLDivElement | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const overflow = (node: ReactNode) =>
    !narrow ? node : moreMenu ? createPortal(node, moreMenu) : null;

  useEffect(() => {
    setShowKey(false);
    setPathDiscoveryOpen(false);
    setChannelOverrideOpen(false);
    setPathHashModeOverrideOpen(false);
    setNotifDropdownOpen(false);
    setLocationMenuOpen(false);
    setPickerOpen(false);
    setMoreOpen(false);
  }, [conversation.id]);

  // Close the overflow menu on outside click or Escape
  useEffect(() => {
    if (!moreOpen) return;
    const onPointer = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  // Close location menu on outside click
  useEffect(() => {
    if (!locationMenuOpen) return;
    const handler = (e: MouseEvent) => {
      if (locationMenuRef.current && !locationMenuRef.current.contains(e.target as Node)) {
        setLocationMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [locationMenuOpen]);

  // Close notification dropdown on outside click
  useEffect(() => {
    if (!notifDropdownOpen) return;
    const handler = (e: MouseEvent) => {
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target as Node)) {
        setNotifDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [notifDropdownOpen]);

  const activeChannel =
    conversation.type === 'channel'
      ? channels.find((channel) => channel.key === conversation.id)
      : undefined;
  const floodScopeContact =
    conversation.type === 'contact'
      ? contacts.find((contact) => contact.public_key === conversation.id)
      : undefined;
  const activeFloodScopeOverride =
    conversation.type === 'channel'
      ? (activeChannel?.flood_scope_override ?? null)
      : (floodScopeContact?.flood_scope_override ?? null);
  // One globe for both conversation types: a channel override scopes the whole
  // channel, a contact override scopes flood-routed DMs to that contact.
  const setFloodScopeOverride =
    conversation.type === 'channel'
      ? onSetChannelFloodScopeOverride
      : conversation.type === 'contact'
        ? onSetContactFloodScopeOverride
        : undefined;
  const activeFloodScopeLabel = activeFloodScopeOverride
    ? stripRegionScopePrefix(activeFloodScopeOverride)
    : null;
  // Badge text: maps the raw override ("*", "#Region", null) to a friendly label
  // so the unscoped marker renders as "unscoped" instead of a bare "*".
  const activeFloodScopeBadge = floodScopeOverrideLabel(activeFloodScopeOverride);
  const activePathHashModeOverride =
    conversation.type === 'channel' ? (activeChannel?.path_hash_mode_override ?? null) : null;
  const showPathHashModeOverride =
    conversation.type === 'channel' &&
    onSetChannelPathHashModeOverride &&
    config?.path_hash_mode_supported;
  const isPrivateChannel = conversation.type === 'channel' && !activeChannel?.is_hashtag;
  const activeContact =
    conversation.type === 'contact'
      ? contacts.find((contact) => contact.public_key === conversation.id)
      : null;
  // The live contact's name, so a rename (local nickname) or a new advertised
  // name shows here at once; the conversation keeps the name it was opened with.
  const headerTitle = activeContact
    ? getContactDisplayName(
        activeContact.name,
        activeContact.public_key,
        activeContact.last_advert,
        activeContact.nickname
      )
    : conversation.name;
  const activeContactIsRoomServer = activeContact?.type === CONTACT_TYPE_ROOM;
  // meshcomod's command contact runs on the radio: no route, trace, scope or location.
  const isMeshcomodChat = !!activeContact && isMeshcomodCommandContact(activeContact.public_key);
  const showCliToggle =
    !!cliConsoleAvailable && !!onToggleCliConsole && activeContact?.type === CONTACT_TYPE_CLIENT;
  const activeContactIsPrefixOnly = activeContact
    ? isPrefixOnlyContact(activeContact.public_key)
    : false;

  const titleClickable =
    (conversation.type === 'contact' && onOpenContactInfo) ||
    (conversation.type === 'channel' && onOpenChannelInfo);
  const isFav =
    conversation.type === 'contact'
      ? (activeContact?.favorite ?? false)
      : conversation.type === 'channel'
        ? (activeChannel?.favorite ?? false)
        : false;
  const favoriteTitle =
    conversation.type === 'contact'
      ? isFav
        ? t('chat_remove_favorite_contact_desc')
        : t('chat_add_favorite_contact_desc')
      : isFav
        ? t('common_remove_from_favorites')
        : t('common_add_to_favorites');

  const handleEditFloodScopeOverride = () => {
    if (!setFloodScopeOverride) return;
    setChannelOverrideOpen(true);
  };

  const handleEditPathHashModeOverride = () => {
    if (conversation.type !== 'channel' || !onSetChannelPathHashModeOverride) return;
    setPathHashModeOverrideOpen(true);
  };

  const handleOpenConversationInfo = () => {
    if (conversation.type === 'contact' && onOpenContactInfo) {
      onOpenContactInfo(conversation.id);
      return;
    }
    if (conversation.type === 'channel' && onOpenChannelInfo) {
      onOpenChannelInfo(conversation.id);
    }
  };

  const radioLocationAvailable = isValidLocation(config?.lat ?? null, config?.lon ?? null);
  const contactLocationAvailable =
    conversation.type === 'contact' &&
    isValidLocation(activeContact?.lat ?? null, activeContact?.lon ?? null);
  const radioLabel = config?.name ?? '';
  const contactLabel = activeContact?.name ?? conversation.name;
  // Initial center for the picker: this contact, else radio, else a neutral world view.
  const pickerCenter: [number, number] = contactLocationAvailable
    ? [activeContact!.lat!, activeContact!.lon!]
    : radioLocationAvailable
      ? [config!.lat, config!.lon]
      : [20, 0];

  // TEAM keeps waypoints and beacons off the Public channel and hashtag channels.
  const teamFormatsAllowed = isPrivateChannel && !isPublicChannelKey(conversation.id);

  const insertRadioLocation = (format?: TeamLocationFormat) => {
    if (!onInsertLocation || !config) return;
    if (format) onInsertLocation(config.lat, config.lon, radioLabel, format);
    else onInsertLocation(config.lat, config.lon, radioLabel);
    setLocationMenuOpen(false);
  };

  const insertContactLocation = () => {
    if (
      !onInsertLocation ||
      !activeContact ||
      activeContact.lat == null ||
      activeContact.lon == null
    )
      return;
    onInsertLocation(activeContact.lat, activeContact.lon, contactLabel);
    setLocationMenuOpen(false);
  };

  const insertGpsLocation = (format?: TeamLocationFormat) => {
    if (!onInsertLocation || !('geolocation' in navigator)) {
      toast.error(t('toast_geolocation_unavailable'));
      return;
    }
    setGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGettingLocation(false);
        setLocationMenuOpen(false);
        const { latitude, longitude } = position.coords;
        if (format) onInsertLocation(latitude, longitude, radioLabel, format);
        else onInsertLocation(latitude, longitude, radioLabel);
      },
      (err) => {
        setGettingLocation(false);
        toast.error(t('settings_radio_toast_failed_get_location'), { description: err.message });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <header
      data-buddy-anchor={BUDDY_ANCHORS.chatHeader}
      className={cn(
        // `relative` makes the header the positioning context for the mobile
        // dropdowns below, so they span the viewport instead of overflowing off
        // a button anchor. No z-index here, so it creates no stacking context.
        'conversation-header relative grid items-start gap-x-2 gap-y-0.5 border-b border-border px-4 py-2.5',
        'pointer-coarse:px-2 pointer-coarse:py-1',
        conversation.type === 'contact' && activeContact
          ? // The status gets its own column only with a mouse: 40px touch buttons need the width.
            'grid-cols-[minmax(0,1fr)_auto] pointer-fine:min-[1100px]:grid-cols-[minmax(0,1fr)_auto_auto]'
          : 'grid-cols-[minmax(0,1fr)_auto]'
      )}
    >
      <span className="flex min-w-0 items-start gap-2">
        {leading}
        {conversation.type === 'contact' && onOpenContactInfo && (
          <button
            type="button"
            className="avatar-action-button shrink-0 cursor-pointer rounded-full border-none bg-transparent p-0 pointer-coarse:flex pointer-coarse:size-10 pointer-coarse:items-center pointer-coarse:justify-center focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onOpenContactInfo(conversation.id)}
            title={t('a11y_view_contact_info_title')}
            aria-label={t('a11y_view_info_for', { name: headerTitle })}
          >
            <ContactAvatar
              name={headerTitle}
              publicKey={conversation.id}
              size={28}
              contactType={contacts.find((c) => c.public_key === conversation.id)?.type}
              clickable
            />
          </button>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="flex min-w-0 flex-1 items-baseline gap-2 whitespace-nowrap">
              <h2 className="min-w-0 shrink font-semibold text-base">
                {titleClickable ? (
                  <button
                    type="button"
                    className="flex max-w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-sm text-left pointer-coarse:min-h-10 transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('a11y_view_info_for', { name: headerTitle })}
                    onClick={handleOpenConversationInfo}
                  >
                    <span className="truncate">
                      {conversation.type === 'channel' &&
                      !conversation.name.startsWith('#') &&
                      activeChannel?.is_hashtag
                        ? '#'
                        : ''}
                      {headerTitle}
                    </span>
                    <Info
                      className="h-3.5 w-3.5 shrink-0 text-muted-foreground/80"
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <span className="truncate">
                    {conversation.type === 'channel' &&
                    !conversation.name.startsWith('#') &&
                    activeChannel?.is_hashtag
                      ? '#'
                      : ''}
                    {headerTitle}
                  </span>
                )}
              </h2>
            </span>
            {setFloodScopeOverride && activeFloodScopeBadge && (
              <button
                className="mt-0.5 flex basis-full items-center gap-1 text-left sm:hidden"
                onClick={handleEditFloodScopeOverride}
                title={t('a11y_set_regional_override')}
                aria-label={t('a11y_set_regional_override')}
              >
                <Globe2
                  className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--region-override))]"
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate text-[0.6875rem] font-medium text-[hsl(var(--region-override))]">
                  {activeFloodScopeBadge}
                </span>
              </button>
            )}
          </span>
          {/* Key on its own row, below the name (see darkdutch chevron in themes.css). */}
          {isPrivateChannel && !showKey ? (
            <button
              className="min-w-0 max-w-full self-start truncate text-left text-[0.6875rem] font-mono text-muted-foreground transition-colors hover:text-primary"
              onClick={(e) => {
                e.stopPropagation();
                setShowKey(true);
              }}
              title={t('a11y_reveal_channel_key')}
            >
              {t('chat_show_key')}
            </button>
          ) : (
            <span
              className="min-w-0 max-w-full self-start truncate font-mono text-[0.6875rem] text-muted-foreground transition-colors hover:text-primary"
              role="button"
              tabIndex={0}
              onKeyDown={handleKeyboardActivate}
              onClick={(e) => {
                e.stopPropagation();
                void copyText(conversation.id).then(
                  () => {
                    toast.success(
                      conversation.type === 'channel'
                        ? t('toast_channel_key_copied')
                        : t('toast_contact_key_copied')
                    );
                  },
                  () => {}
                );
              }}
              title={t('a11y_click_to_copy')}
              aria-label={
                conversation.type === 'channel'
                  ? t('a11y_copy_channel_key')
                  : t('a11y_copy_contact_key')
              }
            >
              {conversation.type === 'channel' ? conversation.id.toLowerCase() : conversation.id}
            </span>
          )}
        </span>
      </span>
      {conversation.type === 'contact' && activeContact && (
        <div className="col-span-2 row-start-2 min-w-0 text-[0.6875rem] text-muted-foreground pointer-fine:min-[1100px]:col-span-1 pointer-fine:min-[1100px]:col-start-2 pointer-fine:min-[1100px]:row-start-1">
          <ContactStatusInfo
            contact={activeContact}
            ourLat={config?.lat ?? null}
            ourLon={config?.lon ?? null}
          />
        </div>
      )}
      {/* Clicks inside the portaled menu bubble up to here (React tree, not DOM). */}
      <div
        className="chat-header-actions flex items-center justify-end gap-0.5"
        onClick={(e) => {
          const button = (e.target as HTMLElement).closest('button');
          // A button with its own submenu (share location) keeps the menu open.
          if (button && moreMenu?.contains(button) && !button.hasAttribute('aria-expanded')) {
            setMoreOpen(false);
          }
        }}
      >
        {overflow(
          (conversation.type === 'channel' || conversation.type === 'contact') &&
            !isMeshcomodChat && (
              <button
                className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setTempRadioOpen(true)}
                title={
                  !tempRadioSupported
                    ? t('temp_radio_button_openhop')
                    : radioConnected
                      ? t('temp_radio_button_title')
                      : t('temp_radio_button_unavailable')
                }
                aria-label={t('temp_radio_button_title')}
                aria-pressed={tempRadio.active}
                disabled={!radioConnected || !tempRadioSupported}
              >
                <Antenna
                  className={cn(
                    'h-4 w-4',
                    tempRadio.active ? 'text-primary' : 'text-muted-foreground'
                  )}
                  aria-hidden="true"
                />
              </button>
            )
        )}
        {overflow(
          conversation.type === 'contact' &&
            contactRadioProfile &&
            tempRadioSupported &&
            !isMeshcomodChat && (
              // Left out on phones, where the header has no room: the contact info
              // pane has the same switch and toggle.
              <span className="hidden sm:inline-flex items-center gap-0.5">
                <button
                  className="p-1 rounded hover:bg-accent text-[0.6875rem] font-medium leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring text-primary"
                  onClick={switchToContactRadio}
                  title={t('chat_contact_radio_switch', { name: conversation.name })}
                  aria-label={t('chat_contact_radio_switch', { name: conversation.name })}
                  disabled={!radioConnected || contactRadioBusy}
                >
                  SF{contactRadioProfile.radio.sf}
                </button>
                <button
                  className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={toggleContactAutoSwitch}
                  title={
                    contactRadioProfile.auto_switch
                      ? t('chat_contact_radio_auto_on', { name: conversation.name })
                      : t('chat_contact_radio_auto_off', { name: conversation.name })
                  }
                  aria-label={t('chat_contact_radio_auto_toggle')}
                  aria-pressed={contactRadioProfile.auto_switch}
                  disabled={contactRadioBusy}
                >
                  <Repeat
                    className={cn(
                      'h-4 w-4',
                      contactRadioProfile.auto_switch ? 'text-primary' : 'text-muted-foreground'
                    )}
                    aria-hidden="true"
                  />
                </button>
              </span>
            )
        )}
        {overflow(
          conversation.type === 'contact' && !activeContactIsRoomServer && !isMeshcomodChat && (
            <button
              className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setPathDiscoveryOpen(true)}
              title={
                activeContactIsPrefixOnly
                  ? t('a11y_path_discovery_unavailable')
                  : t('chat_path_discovery_description')
              }
              aria-label={t('a11y_path_discovery')}
              disabled={activeContactIsPrefixOnly}
            >
              <Route className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
          )
        )}
        {overflow(
          conversation.type === 'contact' && !activeContactIsRoomServer && !isMeshcomodChat && (
            <button
              className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={onTrace}
              title={
                activeContactIsPrefixOnly
                  ? t('a11y_direct_trace_unavailable')
                  : t('chat_direct_trace_description')
              }
              aria-label={t('a11y_direct_trace')}
              disabled={activeContactIsPrefixOnly}
            >
              <DirectTraceIcon className="h-4 w-4 text-muted-foreground" />
            </button>
          )
        )}
        {overflow(
          conversation.type === 'contact' &&
            activeContact &&
            !isMeshcomodChat &&
            analyzerSites.length > 0 && (
              <button
                className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => {
                  if (analyzerSites.length > 1) {
                    // Every site is listed in the contact info pane; choose there.
                    onOpenContactInfo?.(activeContact.public_key);
                    return;
                  }
                  const url = buildNodeLookupUrl(analyzerSites[0], activeContact.public_key);
                  if (url) window.open(url, '_blank', 'noopener,noreferrer');
                }}
                title={
                  activeContactIsPrefixOnly
                    ? t('a11y_analyzer_lookup_unavailable')
                    : analyzerSites.length === 1
                      ? t('contact_analyzer_lookup_title', { name: analyzerSites[0].name })
                      : t('chat_analyzer_lookup_choose_title')
                }
                aria-label={t('a11y_analyzer_lookup')}
                disabled={activeContactIsPrefixOnly}
              >
                <ExternalLink className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </button>
            )
        )}
        {(notificationsSupported ||
          pushSupported ||
          onToggleSoundMute ||
          (conversation.type === 'channel' && onToggleMute)) &&
          !activeContactIsRoomServer && (
            <div className="sm:relative" ref={notifDropdownRef}>
              <button
                className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => setNotifDropdownOpen((v) => !v)}
                title={t('a11y_notification_settings')}
                aria-label={t('a11y_notification_settings')}
                aria-expanded={notifDropdownOpen}
              >
                {activeChannel?.muted ? (
                  <BellOff className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <Bell
                    className={cn(
                      'h-4 w-4',
                      notificationsEnabled || pushEnabledForConversation
                        ? 'text-primary'
                        : 'text-muted-foreground'
                    )}
                    fill={
                      notificationsEnabled || pushEnabledForConversation ? 'currentColor' : 'none'
                    }
                    aria-hidden="true"
                  />
                )}
              </button>
              {notifDropdownOpen && (
                <div className="absolute left-2 right-2 top-full z-50 mt-1 sm:left-auto sm:right-0 sm:w-72 rounded-md border border-border bg-popover p-3 shadow-lg space-y-3">
                  {notificationsSupported && (
                    <label className="flex items-start gap-2.5 cursor-pointer group">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-primary h-4 w-4 shrink-0"
                        checked={notificationsEnabled}
                        disabled={notificationsPermission === 'denied'}
                        onChange={onToggleNotifications}
                      />
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-foreground block leading-tight">
                          {t('chat_desktop_notifications_legacy')}
                        </span>
                        <span className="text-xs text-muted-foreground leading-snug block mt-0.5">
                          {notificationsPermission === 'denied'
                            ? t('chat_notifications_blocked_by_browser')
                            : t('chat_notifications_alerts_tab_open')}
                        </span>
                      </div>
                    </label>
                  )}
                  {onToggleSoundMute && (
                    <label className="flex items-start gap-2.5 cursor-pointer group">
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-primary h-4 w-4 shrink-0"
                        checked={!!soundMuted}
                        onChange={onToggleSoundMute}
                      />
                      <div className="min-w-0">
                        <span className="text-sm font-medium text-foreground block leading-tight">
                          {soundMuted
                            ? t('conversation_sound_unmute')
                            : t('conversation_sound_mute')}
                        </span>
                      </div>
                    </label>
                  )}
                  {pushSupported && onTogglePush && (
                    <>
                      <label className="flex items-start gap-2.5 cursor-pointer group">
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-primary h-4 w-4 shrink-0"
                          checked={!!pushEnabledForConversation}
                          onChange={onTogglePush}
                        />
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-foreground block leading-tight">
                            {t('chat_web_push_beta')}
                          </span>
                          <span className="text-xs text-muted-foreground leading-snug block mt-0.5">
                            {pushSubscribed
                              ? t('chat_web_push_alerts_closed')
                              : t('chat_web_push_alerts_closed_https')}
                          </span>
                        </div>
                      </label>
                      <span className="text-xs text-muted-foreground leading-snug block mt-0.5">
                        {t('chat_notification_https_requirement')}
                      </span>
                      {onOpenPushSettings && (
                        <p className="text-xs text-muted-foreground leading-snug mt-1.5">
                          {t('chat_manage_web_push_devices_in')}{' '}
                          <button
                            type="button"
                            onClick={() => {
                              setNotifDropdownOpen(false);
                              onOpenPushSettings();
                            }}
                            className="text-primary hover:underline transition-colors focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                          >
                            {t('nav_settings_local_link')}
                          </button>
                          .
                        </p>
                      )}
                    </>
                  )}
                  {conversation.type === 'channel' && onToggleMute && (
                    <>
                      <hr className="border-border" />
                      <label className="flex items-start gap-2.5 cursor-pointer group">
                        <input
                          type="checkbox"
                          className="mt-0.5 accent-primary h-4 w-4 shrink-0"
                          checked={!!activeChannel?.muted}
                          onChange={() => onToggleMute(conversation.id)}
                        />
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-foreground block leading-tight">
                            {t('chat_mute_channel')}
                          </span>
                          <span className="text-xs text-muted-foreground leading-snug block mt-0.5">
                            {t('chat_mute_channel_description')}
                          </span>
                        </div>
                      </label>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        {overflow(
          setFloodScopeOverride && !isMeshcomodChat && (
            <button
              className="flex shrink-0 items-center gap-1 rounded px-1 py-1 text-lg leading-none transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={handleEditFloodScopeOverride}
              title={t('a11y_set_regional_override')}
              aria-label={t('a11y_set_regional_override')}
            >
              <Globe2
                className={`h-4 w-4 ${activeFloodScopeLabel ? 'text-[hsl(var(--region-override))]' : 'text-muted-foreground'}`}
                aria-hidden="true"
              />
              {activeFloodScopeBadge && (
                <span className="hidden text-[0.6875rem] font-medium text-[hsl(var(--region-override))] sm:inline">
                  {activeFloodScopeBadge}
                </span>
              )}
            </button>
          )
        )}
        {overflow(
          showPathHashModeOverride && (
            <button
              className="flex shrink-0 items-center gap-1 rounded px-1 py-1 text-lg leading-none transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={handleEditPathHashModeOverride}
              title={t('a11y_set_path_hop_width_override')}
              aria-label={t('a11y_set_path_hop_width_override')}
            >
              <ChevronsLeftRight
                className={`h-4 w-4 ${activePathHashModeOverride != null ? 'text-status-connected' : 'text-muted-foreground'}`}
                aria-hidden="true"
              />
            </button>
          )
        )}
        {overflow(
          (conversation.type === 'channel' || conversation.type === 'contact') &&
            cadCapable &&
            cadSupported &&
            onToggleCad && (
              <button
                type="button"
                data-buddy-anchor={BUDDY_ANCHORS.chatCad}
                onClick={() => onToggleCad()}
                aria-pressed={
                  cadEnabled === null || cadEnabled === undefined ? undefined : cadEnabled
                }
                aria-label={t('chat_cad_toggle_aria')}
                title={
                  cadEnabled === null || cadEnabled === undefined
                    ? t('chat_cad_title_unknown')
                    : cadEnabled
                      ? t('chat_cad_title_on')
                      : t('chat_cad_title_off')
                }
                className={cn(
                  'flex shrink-0 items-center rounded px-1.5 py-1 text-[0.6875rem] font-semibold tracking-wide transition-colors hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                  cadEnabled === true
                    ? 'text-status-connected'
                    : cadEnabled === false
                      ? 'text-muted-foreground hover:text-foreground'
                      : 'text-muted-foreground/50 hover:text-muted-foreground'
                )}
              >
                CAD
              </button>
            )
        )}
        {overflow(
          showCliToggle && (
            <button
              type="button"
              data-buddy-anchor={BUDDY_ANCHORS.chatCli}
              onClick={() => onToggleCliConsole?.()}
              aria-pressed={!!cliConsoleOpen}
              aria-label={
                cliConsoleOpen ? t('companion_cli_toggle_close') : t('companion_cli_toggle_open')
              }
              title={
                cliConsoleOpen ? t('companion_cli_toggle_close') : t('companion_cli_toggle_open')
              }
              className="p-1 rounded hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <TerminalSquare
                className={cn(
                  'h-4 w-4',
                  cliConsoleOpen ? 'text-status-connected' : 'text-muted-foreground'
                )}
                aria-hidden="true"
              />
            </button>
          )
        )}
        {overflow(
          (conversation.type === 'channel' || conversation.type === 'contact') &&
            onInsertLocation &&
            !isMeshcomodChat && (
              <div className="sm:relative" ref={locationMenuRef}>
                <button
                  className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setLocationMenuOpen((v) => !v)}
                  title={t('chat_share_location')}
                  aria-label={t('chat_share_location')}
                  aria-expanded={locationMenuOpen}
                >
                  <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                </button>
                {locationMenuOpen && (
                  <div
                    className={cn(
                      'rounded-md border border-border bg-popover p-1',
                      narrow
                        ? 'mx-1 mb-1'
                        : 'absolute left-2 right-2 top-full z-50 mt-1 sm:left-auto sm:right-0 sm:w-56 shadow-lg'
                    )}
                  >
                    {radioLocationAvailable && (
                      <button
                        type="button"
                        className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={() => insertRadioLocation()}
                      >
                        {t('chat_insert_my_radio_location')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      onClick={() => insertGpsLocation()}
                      disabled={gettingLocation}
                    >
                      {gettingLocation
                        ? t('wardrive_cov_locate_loading')
                        : t('chat_share_location_gps')}
                    </button>
                    {contactLocationAvailable && (
                      <button
                        type="button"
                        className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        onClick={insertContactLocation}
                      >
                        {t('chat_insert_this_nodes_location')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => {
                        // This item goes away with its menu; the picker gives
                        // focus back to the button that opened the menu.
                        locationMenuRef.current?.querySelector('button')?.focus();
                        setLocationMenuOpen(false);
                        setPickerOpen(true);
                      }}
                    >
                      {t('chat_pick_on_map')}
                    </button>
                    {teamFormatsAllowed && (
                      <>
                        <div className="my-1 border-t border-border" role="separator" />
                        <div className="px-2 py-1 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
                          {t('chat_team_beacon_heading')}
                        </div>
                        {radioLocationAvailable && (
                          <button
                            type="button"
                            className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => insertRadioLocation({ teamBeacon: true })}
                          >
                            {t('chat_team_beacon_radio')}
                          </button>
                        )}
                        <button
                          type="button"
                          className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          onClick={() => insertGpsLocation({ teamBeacon: true })}
                          disabled={gettingLocation}
                        >
                          {t('chat_team_beacon_gps')}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )
        )}
        {overflow(
          conversation.type === 'channel' && onEditInRegistry && (
            <button
              type="button"
              className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onEditInRegistry(conversation.id)}
              title={t('channel_edit_in_registry')}
              aria-label={t('channel_edit_in_registry')}
            >
              <Library className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
          )
        )}
        {(conversation.type === 'channel' || conversation.type === 'contact') && (
          <button
            className="p-1 rounded hover:bg-accent text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() =>
              onToggleFavorite(conversation.type as 'channel' | 'contact', conversation.id)
            }
            title={favoriteTitle}
            aria-label={isFav ? t('common_remove_from_favorites') : t('common_add_to_favorites')}
          >
            {isFav ? (
              <Star className="h-4 w-4 fill-current text-favorite" aria-hidden="true" />
            ) : (
              <Star className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            )}
          </button>
        )}
        {overflow(
          !(conversation.type === 'channel' && isPublicChannelKey(conversation.id)) && (
            <button
              data-menu-danger
              className="p-1 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                if (conversation.type === 'channel') {
                  onDeleteChannel(conversation.id);
                } else {
                  onDeleteContact(conversation.id);
                }
              }}
              title={t('common_delete')}
              aria-label={t('common_delete')}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )
        )}
        {narrow && (
          <div ref={moreRef}>
            <button
              type="button"
              className="p-1 rounded hover:bg-accent leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setNotifDropdownOpen(false);
                setLocationMenuOpen(false);
                setMoreOpen((v) => !v);
              }}
              title={t('dashboards_more_actions')}
              aria-label={t('dashboards_more_actions')}
              aria-expanded={moreOpen}
            >
              <EllipsisVertical className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </button>
            {moreOpen && (
              <div
                ref={setMoreMenu}
                data-testid="chat-header-menu"
                className="chat-header-menu absolute right-2 top-full z-50 mt-1 max-h-[70vh] w-72 max-w-[calc(100%-1rem)] overflow-y-auto rounded-md border border-border bg-popover p-1 shadow-lg"
              />
            )}
          </div>
        )}
      </div>
      {tempRadioOpen && (
        <TempRadioModal
          open={tempRadioOpen}
          onOpenChange={setTempRadioOpen}
          normal={config?.radio ?? null}
        />
      )}
      {conversation.type === 'contact' && activeContact && (
        <ContactPathDiscoveryModal
          open={pathDiscoveryOpen}
          onClose={() => setPathDiscoveryOpen(false)}
          contact={activeContact}
          contacts={contacts}
          radioName={config?.name ?? null}
          onDiscover={onPathDiscovery}
        />
      )}
      {setFloodScopeOverride && (
        <ChannelFloodScopeOverrideModal
          kind={conversation.type === 'channel' ? 'channel' : 'contact'}
          open={channelOverrideOpen}
          onClose={() => setChannelOverrideOpen(false)}
          roomName={conversation.name}
          currentOverride={activeFloodScopeOverride}
          onSetOverride={(value) => setFloodScopeOverride(conversation.id, value)}
        />
      )}
      {showPathHashModeOverride && (
        <ChannelPathHashModeOverrideModal
          open={pathHashModeOverrideOpen}
          onClose={() => setPathHashModeOverrideOpen(false)}
          channelName={conversation.name}
          currentOverride={activePathHashModeOverride}
          radioDefault={config?.path_hash_mode ?? 0}
          onSetOverride={(value) => onSetChannelPathHashModeOverride(conversation.id, value)}
        />
      )}
      {onInsertLocation && pickerMounted && (
        <Suspense fallback={null}>
          <LocationPickerModal
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            onConfirm={(lat, lon, label, options) => {
              setPickerOpen(false);
              onInsertLocation(lat, lon, label, options);
            }}
            teamFormatsAllowed={teamFormatsAllowed}
            contacts={contacts}
            initialCenter={pickerCenter}
            initialLabel={contactLocationAvailable ? contactLabel : ''}
          />
        </Suspense>
      )}
    </header>
  );
}
