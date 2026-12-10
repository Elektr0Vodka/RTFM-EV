import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bell,
  BellOff,
  ArrowDownUp,
  ArrowUp,
  Cable,
  ChartNetwork,
  Activity,
  BookOpen,
  BookMarked,
  CheckCheck,
  ClipboardList,
  ChevronDown,
  ChevronRight,
  Gauge,
  LayoutDashboard,
  Library,
  LockOpen,
  Logs,
  History,
  Map,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Radar,
  Router,
  Car,
  ScanSearch,
  ShieldCheck,
  Cpu,
  AudioLines,
  Search as SearchIcon,
  AtSign,
  Columns3,
  Bookmark,
  Settings2,
  SquarePen,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_REPEATER,
  type Contact,
  type Channel,
  type ContactGroup,
  type Conversation,
} from '../types';
import { SegmentedPills, type SegmentedOption, type SegmentedUnread } from './ui/segmented';
import { ContactSfPills } from './RadioSfPill';
import { useAllContactSightings } from '../utils/tempRadio';

const CONTACT_SF_FILTER_KEY = 'rtfm-sidebar-contact-sf';

function loadContactSfFilter(): string {
  try {
    return localStorage.getItem(CONTACT_SF_FILTER_KEY) ?? 'all';
  } catch {
    return 'all';
  }
}

function saveContactSfFilter(value: string): void {
  try {
    localStorage.setItem(CONTACT_SF_FILTER_KEY, value);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
}
import {
  contactPillFor,
  loadContactPill,
  saveContactPill,
  type ContactPill,
} from '../utils/contactPillPreference';
import {
  buildSidebarSectionSortOrders,
  FAVORITES_SORT_CYCLE,
  getStateKey,
  loadLegacyLocalStorageSortOrder,
  loadLocalStorageSidebarSectionSortOrders,
  saveLocalStorageSidebarSectionSortOrders,
  type ConversationTimes,
  type SidebarSectionSortOrders,
  type SidebarSortableSection,
  type SortOrder,
} from '../utils/conversationState';
import { isPublicChannelKey } from '../utils/publicChannel';
import { getContactDisplayName } from '../utils/pubkey';
import { handleKeyboardActivate } from '../utils/a11y';
import { BUDDY_ANCHORS, conversationAnchor, toolAnchor } from '../buddy/buddyAnchors';
import {
  resolveSectionOrder,
  resolveToolOrder,
  resolveFavoritesOrder,
  resolveFavoriteSortOrders,
  resolveHidden,
  loadRailPreference,
  saveRailCollapsed,
  resetSidebarLayout,
  ALL_TOOL_KEYS,
  ALL_FAVORITE_GROUP_KEYS,
  groupSectionKey,
  isGroupSectionKey,
  groupIdFromSectionKey,
  createContactGroup,
  renameContactGroup,
  deleteContactGroup,
  isContactGrouped,
  isChannelGrouped,
  loadGroupCollapsed,
  saveGroupCollapsed,
  type SidebarSectionKey,
  type SidebarToolKey,
  type FavoriteGroupKey,
  type SidebarHidden,
  isToolAvailable,
} from '../utils/sidebarLayout';
import type { FavoriteSortOrder, SidebarFavoriteSortOrders } from '../types';
import { DragList } from './sidebar/DragList';
import { RailConversations } from './sidebar/RailConversations';
import { buildQuickConversations } from '../utils/quickConversations';
import { isSidebarToggleShortcut, SIDEBAR_TOGGLE_KEY } from '../utils/sidebarShortcut';
import { SIDEBAR_DRAWER_QUERY, useIsSidebarAutoRail } from '../map/controls/breakpoints';
import { useT, type TFn } from '../i18n';
import { useConfirm } from './ui/confirm-dialog';
import { useSeenItems } from '../hooks/useSeenItems';
import { useDashboardList } from '../lib/dashboards/useDashboardList';
import { ContactAvatar } from './ContactAvatar';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { Select } from './ui/select';

type FavoriteItem = { type: 'channel'; channel: Channel } | { type: 'contact'; contact: Contact };

// Which favorite type group an item belongs to. Channels are their own group;
// contacts use the shared classifier so sensors are split out from companions,
// matching the merged Contacts section.
function favoriteGroupOf(item: FavoriteItem): FavoriteGroupKey {
  if (item.type === 'channel') return 'channels';
  return contactPillFor(item.contact); // 'companions' | 'sensors' | 'repeaters' | 'rooms'
}

// The next order when the section's sort toggle is clicked. Favorites cycles
// through all four orders; every other (single-type) section flips recent<->alpha.
function nextSortOrder(section: SidebarSortableSection, current: SortOrder): SortOrder {
  if (section === 'favorites') {
    const idx = FAVORITES_SORT_CYCLE.indexOf(current);
    return FAVORITES_SORT_CYCLE[(idx + 1) % FAVORITES_SORT_CYCLE.length];
  }
  return current === 'alpha' ? 'recent' : 'alpha';
}

// Compact glyph/text shown on the toggle for the current order.
function sortOrderLabel(order: SortOrder, t: TFn): string {
  switch (order) {
    case 'alpha':
      return 'A-Z';
    case 'type-recent':
      return `${t('chat_sort_type_label')} ⏱`;
    case 'type-alpha':
      return `${t('chat_sort_type_label')} A-Z`;
    case 'recent':
    default:
      return '⏱';
  }
}

// Human phrase for aria/title, describing what the order sorts by.
function sortOrderDescription(order: SortOrder, t: TFn): string {
  switch (order) {
    case 'alpha':
      return t('chat_sort_alphabetically');
    case 'type-recent':
      return t('chat_sort_by_type_then_recent');
    case 'type-alpha':
      return t('chat_sort_by_type_then_alphabetically');
    case 'recent':
    default:
      return t('chat_sort_by_recent');
  }
}

type ConversationRow = {
  key: string;
  type: 'channel' | 'contact';
  id: string;
  name: string;
  unreadCount: number;
  isMention: boolean;
  notificationsEnabled: boolean;
  muted?: boolean;
  contact?: Contact;
};

type CollapseState = {
  tools: boolean;
  favorites: boolean;
  channels: boolean;
  contacts: boolean;
  rooms: boolean;
  owned: boolean;
  repeaters: boolean;
  favChannels: boolean;
  favContacts: boolean;
  favRooms: boolean;
  favRepeaters: boolean;
  favSensors: boolean;
};

const SIDEBAR_COLLAPSE_STATE_KEY = 'remoteterm-sidebar-collapse-state';

// Rail chats: at most this many favourites and recent conversations.
const RAIL_MAX_FAVORITES = 12;
const RAIL_MAX_RECENT = 8;

// Scroll distance (px) past the top before the back-to-top button appears.
const BACK_TO_TOP_THRESHOLD = 300;

// One collator for every name sort. Same ordering as localeCompare() with no
// arguments, without building a new collator per comparison.
const nameCollator = new Intl.Collator();

const DEFAULT_COLLAPSE_STATE: CollapseState = {
  tools: true,
  favorites: false,
  channels: false,
  contacts: false,
  rooms: false,
  owned: false,
  repeaters: false,
  favChannels: false,
  favContacts: false,
  favRooms: false,
  favRepeaters: false,
  favSensors: false,
};

function loadCollapsedState(): CollapseState {
  try {
    const raw = localStorage.getItem(SIDEBAR_COLLAPSE_STATE_KEY);
    if (!raw) return DEFAULT_COLLAPSE_STATE;
    const parsed = JSON.parse(raw) as Partial<CollapseState>;
    return {
      tools: parsed.tools ?? DEFAULT_COLLAPSE_STATE.tools,
      favorites: parsed.favorites ?? DEFAULT_COLLAPSE_STATE.favorites,
      channels: parsed.channels ?? DEFAULT_COLLAPSE_STATE.channels,
      contacts: parsed.contacts ?? DEFAULT_COLLAPSE_STATE.contacts,
      rooms: parsed.rooms ?? DEFAULT_COLLAPSE_STATE.rooms,
      owned: parsed.owned ?? DEFAULT_COLLAPSE_STATE.owned,
      repeaters: parsed.repeaters ?? DEFAULT_COLLAPSE_STATE.repeaters,
      favChannels: parsed.favChannels ?? DEFAULT_COLLAPSE_STATE.favChannels,
      favContacts: parsed.favContacts ?? DEFAULT_COLLAPSE_STATE.favContacts,
      favRooms: parsed.favRooms ?? DEFAULT_COLLAPSE_STATE.favRooms,
      favRepeaters: parsed.favRepeaters ?? DEFAULT_COLLAPSE_STATE.favRepeaters,
      favSensors: parsed.favSensors ?? DEFAULT_COLLAPSE_STATE.favSensors,
    };
  } catch {
    return DEFAULT_COLLAPSE_STATE;
  }
}

interface SidebarProps {
  /** Spam Guard master switch: its tool row only exists while it is on. */
  spamGuardEnabled?: boolean;
  /** Wardrive module (MESHCORE_WARDRIVE): the Wardrive map tool only exists while it is on. */
  wardriveEnabled?: boolean;
  contacts: Contact[];
  channels: Channel[];
  activeConversation: Conversation | null;
  onSelectConversation: (conversation: Conversation) => void;
  onNewMessage: (event?: React.MouseEvent<HTMLButtonElement>) => void;
  lastMessageTimes: ConversationTimes;
  unreadCounts: Record<string, number>;
  /** Tracks which conversations have unread messages that mention the user */
  mentions: Record<string, boolean>;
  showCracker: boolean;
  crackerRunning: boolean;
  onToggleCracker: () => void;
  onMarkAllRead: () => void;
  onMarkSectionRead?: (items: { type: 'channel' | 'contact'; id: string }[]) => void;
  onOpenChannelImportExport?: () => void;
  isConversationNotificationsEnabled?: (type: 'channel' | 'contact', id: string) => boolean;
  blockedKeys?: string[];
  blockedNames?: string[];
  /** Server-persisted sidebar drag orders (empty array = use canonical default). */
  sidebarSectionOrder?: string[];
  sidebarToolOrder?: string[];
  sidebarFavoritesOrder?: string[];
  /** Per-favorite-group sort orders (server-persisted). */
  sidebarFavoriteSortOrders?: Partial<SidebarFavoriteSortOrders>;
  /** Hidden Customize-sidebar entries (server-persisted). */
  sidebarHidden?: { sections: string[]; tools: string[]; favorites: string[] };
  /** User-defined contact/channel groups (server-persisted), each its own section. */
  contactGroups?: ContactGroup[];
  /** The connected radio's public key; drives the Owned section (owner_key match). */
  ownPublicKey?: string | null;
  /** Earlier radios whose owned nodes this radio inherits (plan 18 `owned_keys`, incl. itself). */
  ownedKeys?: string[];
  /** Persist a sidebar order/visibility change (or a contact-groups edit) to the backend. */
  onSaveSidebarOrder?: (update: {
    sidebar_section_order?: string[];
    sidebar_tool_order?: string[];
    sidebar_favorites_order?: string[];
    sidebar_favorite_sort_orders?: Partial<SidebarFavoriteSortOrders>;
    sidebar_hidden?: { sections: string[]; tools: string[]; favorites: string[] };
    contact_groups?: ContactGroup[];
  }) => void | Promise<void>;
  /** When true (mobile drawer mount), pin the rail open and hide the rail toggle. */
  forceExpanded?: boolean;
  /**
   * Atlas layout only: content above and below the list (brand and search,
   * app controls). Called with whether the sidebar is collapsed to the rail.
   */
  shellHead?: (rail: boolean) => ReactNode;
  shellFoot?: (rail: boolean) => ReactNode;
  /**
   * Atlas phone drawer only: show just the conversation sections ('chats') or
   * just the tools ('tools'). The two halves sit behind separate tabs there.
   */
  sectionFilter?: 'chats' | 'tools';
}

function loadInitialSectionSortOrders(): SidebarSectionSortOrders {
  const storedOrders = loadLocalStorageSidebarSectionSortOrders();
  if (storedOrders) return storedOrders;

  const legacyOrder = loadLegacyLocalStorageSortOrder();
  const orders = buildSidebarSectionSortOrders(legacyOrder ?? undefined);
  saveLocalStorageSidebarSectionSortOrders(orders);
  return orders;
}

export function Sidebar({
  spamGuardEnabled = false,
  wardriveEnabled = false,
  contacts,
  channels,
  activeConversation,
  onSelectConversation,
  onNewMessage,
  lastMessageTimes,
  unreadCounts,
  mentions,
  showCracker,
  crackerRunning,
  onToggleCracker,
  onMarkAllRead,
  onMarkSectionRead,
  onOpenChannelImportExport,
  isConversationNotificationsEnabled,
  blockedKeys = [],
  blockedNames = [],
  sidebarSectionOrder = [],
  sidebarToolOrder = [],
  sidebarFavoritesOrder = [],
  ownPublicKey = null,
  ownedKeys,
  sidebarFavoriteSortOrders,
  sidebarHidden,
  contactGroups = [],
  onSaveSidebarOrder,
  forceExpanded = false,
  shellHead,
  shellFoot,
  sectionFilter,
}: SidebarProps) {
  const t = useT();
  const confirm = useConfirm();
  const isContactBlocked = useCallback(
    (c: Contact) =>
      blockedKeys.includes(c.public_key.toLowerCase()) ||
      (c.name != null && blockedNames.includes(c.name)),
    [blockedKeys, blockedNames]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const dashboardList = useDashboardList();
  const initialSectionSortOrders = useMemo(loadInitialSectionSortOrders, []);
  const [sectionSortOrders, setSectionSortOrders] = useState(initialSectionSortOrders);
  const initialCollapsedState = useMemo(loadCollapsedState, []);
  const [toolsCollapsed, setToolsCollapsed] = useState(initialCollapsedState.tools);
  const [favoritesCollapsed, setFavoritesCollapsed] = useState(initialCollapsedState.favorites);
  const [channelsCollapsed, setChannelsCollapsed] = useState(initialCollapsedState.channels);
  const [contactsCollapsed, setContactsCollapsed] = useState(initialCollapsedState.contacts);
  const [roomsCollapsed, setRoomsCollapsed] = useState(initialCollapsedState.rooms);
  const [ownedCollapsed, setOwnedCollapsed] = useState(initialCollapsedState.owned);
  const [repeatersCollapsed, setRepeatersCollapsed] = useState(initialCollapsedState.repeaters);
  const [favChannelsCollapsed, setFavChannelsCollapsed] = useState(
    initialCollapsedState.favChannels
  );
  const [favContactsCollapsed, setFavContactsCollapsed] = useState(
    initialCollapsedState.favContacts
  );
  const [favRoomsCollapsed, setFavRoomsCollapsed] = useState(initialCollapsedState.favRooms);
  const [favRepeatersCollapsed, setFavRepeatersCollapsed] = useState(
    initialCollapsedState.favRepeaters
  );
  const [favSensorsCollapsed, setFavSensorsCollapsed] = useState(initialCollapsedState.favSensors);
  const collapseSnapshotRef = useRef<CollapseState | null>(null);

  // "Heard on" SF filter for the Contacts section (persisted): 'all', an SF,
  // or '0' for contacts with no recorded radio settings.
  const allSightings = useAllContactSightings();
  const [contactSf, setContactSf] = useState<string>(loadContactSfFilter);
  const handleContactSf = (value: string) => {
    setContactSf(value);
    saveContactSfFilter(value);
  };

  // Active type filter for the merged Contacts section (persisted).
  const [contactPill, setContactPill] = useState<ContactPill>(loadContactPill);
  const handleContactPill = (pill: ContactPill) => {
    setContactPill(pill);
    saveContactPill(pill);
  };

  // Layout customisation preferences. Section/tool/favorites orders are
  // server-persisted (see App -> appSettings); rail collapse stays client-local.
  const groupIds = useMemo(() => contactGroups.map((g) => g.id), [contactGroups]);
  const [toolOrder, setToolOrder] = useState<SidebarToolKey[]>(() =>
    resolveToolOrder(sidebarToolOrder)
  );
  const [sectionOrder, setSectionOrder] = useState<SidebarSectionKey[]>(() =>
    resolveSectionOrder(sidebarSectionOrder, groupIds)
  );
  const [favoritesOrder, setFavoritesOrder] = useState<FavoriteGroupKey[]>(() =>
    resolveFavoritesOrder(sidebarFavoritesOrder)
  );
  const [favoriteSortOrders, setFavoriteSortOrders] = useState<SidebarFavoriteSortOrders>(() =>
    resolveFavoriteSortOrders(sidebarFavoriteSortOrders)
  );
  const [hidden, setHidden] = useState<SidebarHidden>(() => resolveHidden(sidebarHidden));
  // Rail: the user's explicit choice (persisted) wins; without one, tablet
  // widths start as the rail and wider screens expanded.
  const [railPreference, setRailPreference] = useState<boolean | null>(loadRailPreference);
  const autoRail = useIsSidebarAutoRail();
  const railCollapsed = railPreference ?? autoRail;
  // Per-group collapse state (client-local, like every other section).
  const [groupCollapsed, setGroupCollapsed] = useState<Record<string, boolean>>(loadGroupCollapsed);
  // Inline rename/create UI state for the Customize panel's "Contact groups" list.
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [newGroupName, setNewGroupName] = useState('');

  // Re-sync local order state when the server value (or the set of groups)
  // changes, e.g. after fetch, a PATCH round-trip, or a group being created or
  // deleted. JSON compare avoids clobbering an identical value.
  useEffect(() => {
    setSectionOrder((prev) => {
      const next = resolveSectionOrder(sidebarSectionOrder, groupIds);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidebarSectionOrder, groupIds.join(',')]);
  useEffect(() => {
    setToolOrder((prev) => {
      const next = resolveToolOrder(sidebarToolOrder);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarToolOrder]);
  useEffect(() => {
    setFavoritesOrder((prev) => {
      const next = resolveFavoritesOrder(sidebarFavoritesOrder);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarFavoritesOrder]);
  useEffect(() => {
    setFavoriteSortOrders((prev) => {
      const next = resolveFavoriteSortOrders(sidebarFavoriteSortOrders);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarFavoriteSortOrders]);
  useEffect(() => {
    setHidden((prev) => {
      const next = resolveHidden(sidebarHidden);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [sidebarHidden]);
  const [showSettings, setShowSettings] = useState(false);
  const isRail = railCollapsed && !forceExpanded;

  // Back-to-top affordance for the expanded conversation list. Appears once the
  // list is scrolled past BACK_TO_TOP_THRESHOLD and jumps the list back to top.
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const handleListScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    setShowBackToTop(event.currentTarget.scrollTop > BACK_TO_TOP_THRESHOLD);
  }, []);
  const scrollListToTop = useCallback(() => {
    listScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const toggleRail = useCallback(() => {
    const next = !railCollapsed;
    setRailPreference(next);
    saveRailCollapsed(next);
  }, [railCollapsed]);

  // `[` toggles the rail (see sidebarShortcut). Only the fixed sidebar listens:
  // the phone drawer instance is forceExpanded, and the fixed one is hidden
  // below the drawer breakpoint.
  useEffect(() => {
    if (forceExpanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSidebarToggleShortcut(event)) return;
      if (window.matchMedia?.(SIDEBAR_DRAWER_QUERY).matches) return;
      event.preventDefault();
      toggleRail();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [forceExpanded, toggleRail]);

  const handleReorderSections = (next: SidebarSectionKey[]) => {
    setSectionOrder(next);
    void onSaveSidebarOrder?.({ sidebar_section_order: next });
  };
  const handleReorderTools = (next: SidebarToolKey[]) => {
    setToolOrder(next);
    void onSaveSidebarOrder?.({ sidebar_tool_order: next });
  };
  const handleReorderFavoriteGroups = (next: FavoriteGroupKey[]) => {
    setFavoritesOrder(next);
    void onSaveSidebarOrder?.({ sidebar_favorites_order: next });
  };
  const handleFavoriteGroupSortToggle = (group: FavoriteGroupKey) => {
    const nextOrder: FavoriteSortOrder = favoriteSortOrders[group] === 'alpha' ? 'recent' : 'alpha';
    const next = { ...favoriteSortOrders, [group]: nextOrder };
    setFavoriteSortOrders(next);
    void onSaveSidebarOrder?.({ sidebar_favorite_sort_orders: next });
  };
  const handleToggleHidden = (kind: keyof SidebarHidden, key: string) => {
    const list = hidden[kind] as string[];
    const nextList = list.includes(key) ? list.filter((k) => k !== key) : [...list, key];
    const next = { ...hidden, [kind]: nextList } as SidebarHidden;
    setHidden(next);
    void onSaveSidebarOrder?.({ sidebar_hidden: next });
  };
  const handleCreateGroup = () => {
    const name = newGroupName.trim();
    if (!name) return;
    const next = [...contactGroups, createContactGroup(name)];
    setNewGroupName('');
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleRenameGroup = (id: string, name: string) => {
    const next = renameContactGroup(contactGroups, id, name);
    setEditingGroupId(null);
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleGroupSortToggle = (id: string) => {
    const next = contactGroups.map((g) =>
      g.id === id
        ? {
            ...g,
            sort_order: (g.sort_order === 'recent' ? 'alpha' : 'recent') as FavoriteSortOrder,
          }
        : g
    );
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  // Read after the answer: the groups can change while the question is open.
  const contactGroupsRef = useRef(contactGroups);
  contactGroupsRef.current = contactGroups;
  const handleDeleteGroup = async (id: string, name: string) => {
    const ok = await confirm({
      description: t('nav_group_delete_confirm', { name }),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (!ok) return;
    const next = deleteContactGroup(contactGroupsRef.current, id);
    void onSaveSidebarOrder?.({ contact_groups: next });
  };
  const handleToggleGroupCollapse = (id: string) => {
    setGroupCollapsed((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveGroupCollapsed(next);
      return next;
    });
  };

  const handleResetLayout = () => {
    resetSidebarLayout();
    setSectionOrder(resolveSectionOrder([], groupIds));
    setToolOrder([...ALL_TOOL_KEYS]);
    setFavoritesOrder([...ALL_FAVORITE_GROUP_KEYS]);
    const clearedSortOrders = resolveFavoriteSortOrders({});
    setFavoriteSortOrders(clearedSortOrders);
    const clearedHidden: SidebarHidden = { sections: [], tools: [], favorites: [] };
    setHidden(clearedHidden);
    void onSaveSidebarOrder?.({
      sidebar_section_order: [],
      sidebar_tool_order: [],
      sidebar_favorites_order: [],
      sidebar_favorite_sort_orders: clearedSortOrders,
      sidebar_hidden: clearedHidden,
    });
    // Back to no explicit choice: the width decides again.
    setRailPreference(null);
  };

  // Track which sidebar items have been seen so newly discovered ones can be
  // surfaced. Identity is the canonical conversation key. Uses the full prop
  // arrays so the baseline covers every item regardless of section.
  const allIdentities = useMemo(
    () => [
      ...channels.map((channel) => getStateKey('channel', channel.key)),
      ...contacts.map((contact) => getStateKey('contact', contact.public_key)),
    ],
    [channels, contacts]
  );
  const { isNew, countNew, markSeen } = useSeenItems(allIdentities, activeConversation);

  const handleSortToggle = (section: SidebarSortableSection) => {
    setSectionSortOrders((prev) => {
      const nextOrder = nextSortOrder(section, prev[section]);
      const updated = { ...prev, [section]: nextOrder };
      saveLocalStorageSidebarSectionSortOrders(updated);
      return updated;
    });
  };

  const handleSelectConversation = (conversation: Conversation) => {
    setSearchQuery('');
    onSelectConversation(conversation);
  };

  const isActive = (
    type:
      | 'contact'
      | 'channel'
      | 'raw'
      | 'map'
      | 'visualizer'
      | 'search'
      | 'trace'
      | 'channel-registry'
      | 'node'
      | 'mesh-health'
      | 'mesh-trends'
      | 'mesh-discovery'
      | 'snmp'
      | 'lan-scan'
      | 'mentions'
      | 'bookmarks'
      | 'meshdeck'
      | 'dashboard'
      | 'fleet'
      | 'spam-guard'
      | 'wardrive'
      | 'performance'
      | 'soundscape'
      | 'analyze'
      | 'packet-history'
      | 'manual'
      | 'knowledge-base',
    id: string
  ) => activeConversation?.type === type && activeConversation?.id === id;

  // Get unread count for a conversation
  const getUnreadCount = (type: 'channel' | 'contact', id: string): number => {
    const key = getStateKey(type, id);
    return unreadCounts[key] || 0;
  };

  // Check if a conversation has a mention
  const hasMention = (type: 'channel' | 'contact', id: string): boolean => {
    const key = getStateKey(type, id);
    return mentions[key] || false;
  };

  const getLastMessageTime = useCallback(
    (type: 'channel' | 'contact', id: string) => {
      const key = getStateKey(type, id);
      return lastMessageTimes[key] || 0;
    },
    [lastMessageTimes]
  );

  const getContactHeardTime = useCallback((contact: Contact): number => {
    // Prefer last_seen (server receive wall clock - the value the UI shows as
    // "Last heard") so the recency sort matches the displayed date. Fall back to
    // last_advert only for repeaters known purely from radio sync, which have no
    // independent last_seen. Using Math.max here let a radio-reported (sender
    // clock, skew-prone) last_advert pin a repeater to the top even when its
    // displayed last_seen was older. See ContactStatusInfo "Last heard".
    return contact.last_seen || contact.last_advert || 0;
  }, []);

  const getContactRecentTime = useCallback(
    (contact: Contact): number => {
      if (contact.type === CONTACT_TYPE_REPEATER) {
        return getContactHeardTime(contact);
      }
      return getLastMessageTime('contact', contact.public_key) || getContactHeardTime(contact);
    },
    [getContactHeardTime, getLastMessageTime]
  );

  // Deduplicate channels by key only.
  // Channel names are not unique; distinct keys must remain visible.
  const uniqueChannels = useMemo(() => {
    const seen = new Set<string>();
    return channels.filter((channel) => {
      if (seen.has(channel.key)) return false;
      seen.add(channel.key);
      return true;
    });
  }, [channels]);

  // Deduplicate contacts by public key, preferring ones with names
  // Also filter out any contacts with empty public keys
  // First occurrence after the sort wins, as before; a Set keeps it O(n).
  const uniqueContacts = useMemo(() => {
    const seen = new Set<string>();
    return contacts
      .filter((c) => c.public_key && c.public_key.length > 0)
      .sort((a, b) => {
        // Sort contacts with names first
        if (a.name && !b.name) return -1;
        if (!a.name && b.name) return 1;
        return nameCollator.compare(a.name || '', b.name || '');
      })
      .filter((contact) => {
        if (seen.has(contact.public_key)) return false;
        seen.add(contact.public_key);
        return true;
      });
  }, [contacts]);

  // Sort channels based on sort order, with Public always first
  const sortedChannels = useMemo(
    () =>
      [...uniqueChannels].sort((a, b) => {
        // Public channel always sorts to the top
        if (isPublicChannelKey(a.key)) return -1;
        if (isPublicChannelKey(b.key)) return 1;

        // Muted channels always sort to the bottom
        if (a.muted && !b.muted) return 1;
        if (!a.muted && b.muted) return -1;

        if (sectionSortOrders.channels === 'recent') {
          const timeA = getLastMessageTime('channel', a.key);
          const timeB = getLastMessageTime('channel', b.key);
          if (timeA && timeB) return timeB - timeA;
          if (timeA && !timeB) return -1;
          if (!timeA && timeB) return 1;
        }
        return nameCollator.compare(a.name, b.name);
      }),
    [uniqueChannels, sectionSortOrders.channels, getLastMessageTime]
  );

  const sortContactsByOrder = useCallback(
    (items: Contact[], order: SortOrder) =>
      [...items].sort((a, b) => {
        // Unread DM contacts always float to the top
        const unreadA = unreadCounts[getStateKey('contact', a.public_key)] || 0;
        const unreadB = unreadCounts[getStateKey('contact', b.public_key)] || 0;
        if (unreadA > 0 && unreadB === 0) return -1;
        if (unreadA === 0 && unreadB > 0) return 1;

        if (order === 'recent') {
          const timeA = getContactRecentTime(a);
          const timeB = getContactRecentTime(b);
          if (timeA && timeB) return timeB - timeA;
          if (timeA && !timeB) return -1;
          if (!timeA && timeB) return 1;
        }
        return nameCollator.compare(a.name || a.public_key, b.name || b.public_key);
      }),
    [getContactRecentTime, unreadCounts]
  );

  const sortRepeatersByOrder = useCallback(
    (items: Contact[], order: SortOrder) =>
      [...items].sort((a, b) => {
        if (order === 'recent') {
          const timeA = getContactHeardTime(a);
          const timeB = getContactHeardTime(b);
          if (timeA && timeB) return timeB - timeA;
          if (timeA && !timeB) return -1;
          if (!timeA && timeB) return 1;
        }
        return nameCollator.compare(a.name || a.public_key, b.name || b.public_key);
      }),
    [getContactHeardTime]
  );

  const getFavoriteItemName = useCallback(
    (item: FavoriteItem) =>
      item.type === 'channel'
        ? item.channel.name
        : getContactDisplayName(
            item.contact.name,
            item.contact.public_key,
            item.contact.last_advert
          ),
    []
  );

  const sortFavoriteItemsByOrder = useCallback(
    (items: FavoriteItem[], order: SortOrder) => {
      // Favourites are always rendered split into type groups (the render buckets
      // by favoritesOrder), so this only decides the order WITHIN each group.
      const byRecent = order === 'recent' || order === 'type-recent';
      return [...items].sort((a, b) => {
        if (byRecent) {
          const timeA =
            a.type === 'channel'
              ? getLastMessageTime('channel', a.channel.key)
              : getContactRecentTime(a.contact);
          const timeB =
            b.type === 'channel'
              ? getLastMessageTime('channel', b.channel.key)
              : getContactRecentTime(b.contact);
          if (timeA && timeB) return timeB - timeA;
          if (timeA && !timeB) return -1;
          if (!timeA && timeB) return 1;
        }

        return nameCollator.compare(getFavoriteItemName(a), getFavoriteItemName(b));
      });
    },
    [getContactRecentTime, getFavoriteItemName, getLastMessageTime]
  );

  // Split non-repeater contacts and repeater contacts into separate sorted lists
  const sortedNonRepeaterContacts = useMemo(
    () =>
      sortContactsByOrder(
        uniqueContacts.filter(
          (c) => c.type !== CONTACT_TYPE_REPEATER && c.type !== CONTACT_TYPE_ROOM
        ),
        sectionSortOrders.contacts
      ),
    [uniqueContacts, sectionSortOrders.contacts, sortContactsByOrder]
  );

  const sortedRooms = useMemo(
    () =>
      sortContactsByOrder(
        uniqueContacts.filter((c) => c.type === CONTACT_TYPE_ROOM),
        sectionSortOrders.rooms
      ),
    [uniqueContacts, sectionSortOrders.rooms, sortContactsByOrder]
  );

  const sortedRepeaters = useMemo(
    () =>
      sortRepeatersByOrder(
        uniqueContacts.filter((c) => c.type === CONTACT_TYPE_REPEATER),
        sectionSortOrders.repeaters
      ),
    [uniqueContacts, sectionSortOrders.repeaters, sortRepeatersByOrder]
  );

  // Filter by search query
  const query = searchQuery.toLowerCase().trim();
  const isSearching = query.length > 0;

  const filteredChannels = useMemo(
    () =>
      query
        ? sortedChannels.filter(
            (c) => c.name.toLowerCase().includes(query) || c.key.toLowerCase().startsWith(query)
          )
        : sortedChannels,
    [sortedChannels, query]
  );

  const filteredNonRepeaterContacts = useMemo(() => {
    const visible = sortedNonRepeaterContacts.filter((c) => !isContactBlocked(c));
    return query
      ? visible.filter(
          (c) =>
            c.name?.toLowerCase().includes(query) || c.public_key.toLowerCase().startsWith(query)
        )
      : visible;
  }, [sortedNonRepeaterContacts, query, isContactBlocked]);

  const filteredRooms = useMemo(() => {
    const visible = sortedRooms.filter((c) => !isContactBlocked(c));
    return query
      ? visible.filter(
          (c) =>
            c.name?.toLowerCase().includes(query) || c.public_key.toLowerCase().startsWith(query)
        )
      : visible;
  }, [sortedRooms, query, isContactBlocked]);

  const filteredRepeaters = useMemo(() => {
    const visible = sortedRepeaters.filter((c) => !isContactBlocked(c));
    return query
      ? visible.filter(
          (c) =>
            c.name?.toLowerCase().includes(query) || c.public_key.toLowerCase().startsWith(query)
        )
      : visible;
  }, [sortedRepeaters, query, isContactBlocked]);

  // Combined, already search+block-filtered contact pool (every type) used to
  // resolve a custom group's contact members regardless of their pill/type.
  const allFilteredContactsPool = useMemo(
    () => [...filteredNonRepeaterContacts, ...filteredRooms, ...filteredRepeaters],
    [filteredNonRepeaterContacts, filteredRooms, filteredRepeaters]
  );

  // Expand sections while searching; restore prior collapse state when search ends.
  useEffect(() => {
    if (isSearching) {
      if (!collapseSnapshotRef.current) {
        collapseSnapshotRef.current = {
          tools: toolsCollapsed,
          favorites: favoritesCollapsed,
          channels: channelsCollapsed,
          contacts: contactsCollapsed,
          rooms: roomsCollapsed,
          owned: ownedCollapsed,
          repeaters: repeatersCollapsed,
          favChannels: favChannelsCollapsed,
          favContacts: favContactsCollapsed,
          favRooms: favRoomsCollapsed,
          favRepeaters: favRepeatersCollapsed,
          favSensors: favSensorsCollapsed,
        };
      }

      if (
        toolsCollapsed ||
        favoritesCollapsed ||
        channelsCollapsed ||
        contactsCollapsed ||
        roomsCollapsed ||
        ownedCollapsed ||
        repeatersCollapsed ||
        favChannelsCollapsed ||
        favContactsCollapsed ||
        favRoomsCollapsed ||
        favRepeatersCollapsed ||
        favSensorsCollapsed
      ) {
        setToolsCollapsed(false);
        setFavoritesCollapsed(false);
        setChannelsCollapsed(false);
        setContactsCollapsed(false);
        setRoomsCollapsed(false);
        setOwnedCollapsed(false);
        setRepeatersCollapsed(false);
        setFavChannelsCollapsed(false);
        setFavContactsCollapsed(false);
        setFavRoomsCollapsed(false);
        setFavRepeatersCollapsed(false);
        setFavSensorsCollapsed(false);
      }
      return;
    }

    if (collapseSnapshotRef.current) {
      const prev = collapseSnapshotRef.current;
      collapseSnapshotRef.current = null;
      setToolsCollapsed(prev.tools);
      setFavoritesCollapsed(prev.favorites);
      setChannelsCollapsed(prev.channels);
      setContactsCollapsed(prev.contacts);
      setRoomsCollapsed(prev.rooms);
      setOwnedCollapsed(prev.owned);
      setRepeatersCollapsed(prev.repeaters);
      setFavChannelsCollapsed(prev.favChannels);
      setFavContactsCollapsed(prev.favContacts);
      setFavRoomsCollapsed(prev.favRooms);
      setFavRepeatersCollapsed(prev.favRepeaters);
      setFavSensorsCollapsed(prev.favSensors);
    }
  }, [
    isSearching,
    toolsCollapsed,
    favoritesCollapsed,
    channelsCollapsed,
    contactsCollapsed,
    roomsCollapsed,
    ownedCollapsed,
    repeatersCollapsed,
    favChannelsCollapsed,
    favContactsCollapsed,
    favRoomsCollapsed,
    favRepeatersCollapsed,
    favSensorsCollapsed,
  ]);

  useEffect(() => {
    if (isSearching) return;

    const state: CollapseState = {
      tools: toolsCollapsed,
      favorites: favoritesCollapsed,
      channels: channelsCollapsed,
      contacts: contactsCollapsed,
      rooms: roomsCollapsed,
      owned: ownedCollapsed,
      repeaters: repeatersCollapsed,
      favChannels: favChannelsCollapsed,
      favContacts: favContactsCollapsed,
      favRooms: favRoomsCollapsed,
      favRepeaters: favRepeatersCollapsed,
      favSensors: favSensorsCollapsed,
    };

    try {
      localStorage.setItem(SIDEBAR_COLLAPSE_STATE_KEY, JSON.stringify(state));
    } catch {
      // Ignore localStorage write failures (e.g., disabled storage)
    }
  }, [
    isSearching,
    toolsCollapsed,
    favoritesCollapsed,
    channelsCollapsed,
    contactsCollapsed,
    roomsCollapsed,
    ownedCollapsed,
    repeatersCollapsed,
    favChannelsCollapsed,
    favContactsCollapsed,
    favRoomsCollapsed,
    favRepeatersCollapsed,
    favSensorsCollapsed,
  ]);

  // Separate favorites from regular items. Favorites are grouped by type and each
  // group is sorted independently by its own order (favoriteSortOrders[group]);
  // favoriteItems is the flat concatenation, used only for order-independent
  // aggregates (section unread/new counts, presence).
  const {
    favoriteItems,
    favoriteItemsByGroup,
    nonFavoriteChannels,
    nonFavoriteContacts,
    nonFavoriteRooms,
    nonFavoriteRepeaters,
  } = useMemo(() => {
    const favChannels = filteredChannels.filter((c) => c.favorite);
    const favContacts = [
      ...filteredNonRepeaterContacts,
      ...filteredRooms,
      ...filteredRepeaters,
    ].filter((c) => c.favorite);
    // A grouped item drops out of its normal section the same way a favorite
    // does (see ContactGroup docs) - the group section becomes its "leftover"
    // section unless it is also a favorite, in which case it keeps showing
    // there too. Favorites themselves are unaffected by grouping.
    const nonFavChannels = filteredChannels.filter(
      (c) => !c.favorite && !isChannelGrouped(contactGroups, c.key)
    );
    const nonFavContacts = filteredNonRepeaterContacts.filter(
      (c) => !c.favorite && !isContactGrouped(contactGroups, c.public_key)
    );
    const nonFavRooms = filteredRooms.filter(
      (c) => !c.favorite && !isContactGrouped(contactGroups, c.public_key)
    );
    const nonFavRepeaters = filteredRepeaters.filter(
      (c) => !c.favorite && !isContactGrouped(contactGroups, c.public_key)
    );

    const items: FavoriteItem[] = [
      ...favChannels.map((channel) => ({ type: 'channel' as const, channel })),
      ...favContacts.map((contact) => ({ type: 'contact' as const, contact })),
    ];

    const byGroup: Record<FavoriteGroupKey, FavoriteItem[]> = {
      channels: [],
      companions: [],
      repeaters: [],
      rooms: [],
      sensors: [],
    };
    for (const item of items) {
      byGroup[favoriteGroupOf(item)].push(item);
    }
    const sortedByGroup = {} as Record<FavoriteGroupKey, FavoriteItem[]>;
    for (const group of ALL_FAVORITE_GROUP_KEYS) {
      sortedByGroup[group] = sortFavoriteItemsByOrder(byGroup[group], favoriteSortOrders[group]);
    }

    return {
      favoriteItems: ALL_FAVORITE_GROUP_KEYS.flatMap((group) => sortedByGroup[group]),
      favoriteItemsByGroup: sortedByGroup,
      nonFavoriteChannels: nonFavChannels,
      nonFavoriteContacts: nonFavContacts,
      nonFavoriteRooms: nonFavRooms,
      nonFavoriteRepeaters: nonFavRepeaters,
    };
  }, [
    filteredChannels,
    filteredNonRepeaterContacts,
    filteredRooms,
    filteredRepeaters,
    favoriteSortOrders,
    sortFavoriteItemsByOrder,
    contactGroups,
  ]);

  const buildChannelRow = (channel: Channel, keyPrefix: string): ConversationRow => ({
    key: `${keyPrefix}-${channel.key}`,
    type: 'channel',
    id: channel.key,
    name: channel.name,
    unreadCount: channel.muted ? 0 : getUnreadCount('channel', channel.key),
    isMention: channel.muted ? false : hasMention('channel', channel.key),
    notificationsEnabled: isConversationNotificationsEnabled?.('channel', channel.key) ?? false,
    muted: channel.muted,
  });

  const buildContactRow = (contact: Contact, keyPrefix: string): ConversationRow => ({
    key: `${keyPrefix}-${contact.public_key}`,
    type: 'contact',
    id: contact.public_key,
    name: getContactDisplayName(contact.name, contact.public_key, contact.last_advert),
    unreadCount: getUnreadCount('contact', contact.public_key),
    isMention: hasMention('contact', contact.public_key),
    notificationsEnabled:
      isConversationNotificationsEnabled?.('contact', contact.public_key) ?? false,
    contact,
  });

  const renderConversationRow = (row: ConversationRow) => {
    // A room is a group chat: like a channel, its unread posts only turn red
    // when they mention you. A DM is always red.
    const highlightUnread =
      row.isMention ||
      (row.type === 'contact' &&
        row.contact?.type !== CONTACT_TYPE_REPEATER &&
        row.contact?.type !== CONTACT_TYPE_ROOM &&
        row.unreadCount > 0);
    const rowIsNew = isNew(getStateKey(row.type, row.id));

    return (
      <div
        key={row.key}
        data-buddy-anchor={conversationAnchor(row.type, row.id)}
        className={cn(
          'px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
          isActive(row.type, row.id) && 'bg-accent border-l-primary',
          row.unreadCount > 0 && '[&_.name]:font-semibold [&_.name]:text-foreground'
        )}
        role="button"
        tabIndex={0}
        aria-current={isActive(row.type, row.id) ? 'page' : undefined}
        onKeyDown={handleKeyboardActivate}
        onClick={() =>
          handleSelectConversation({
            type: row.type,
            id: row.id,
            name: row.name,
          })
        }
      >
        {row.type === 'contact' && row.contact && (
          <ContactAvatar
            name={row.contact.name}
            publicKey={row.contact.public_key}
            size={24}
            contactType={row.contact.type}
          />
        )}
        <span
          className={cn('name flex-1 truncate text-[0.8125rem]', row.muted && 'opacity-40 italic')}
        >
          {row.name}
          {row.type === 'contact' && row.contact && (
            <ContactSfPills publicKey={row.contact.public_key} />
          )}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {rowIsNew && (
            <span
              className="h-2 w-2 rounded-full bg-badge-new"
              aria-label={t('a11y_new_item')}
              title={t('a11y_new_item')}
            />
          )}
          {row.muted ? (
            <span aria-label={t('a11y_channel_muted')} title={t('a11y_channel_muted')}>
              <BellOff className="h-3.5 w-3.5 text-muted-foreground" />
            </span>
          ) : (
            <>
              {row.notificationsEnabled && (
                <span
                  aria-label={t('a11y_notifications_enabled')}
                  title={t('a11y_notifications_enabled')}
                >
                  <Bell className="h-3.5 w-3.5 text-muted-foreground" />
                </span>
              )}
              {row.unreadCount > 0 && (
                <span
                  className={cn(
                    'text-[0.625rem] font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
                    highlightUnread
                      ? 'bg-badge-mention text-badge-mention-foreground'
                      : 'bg-badge-unread/90 text-badge-unread-foreground'
                  )}
                  aria-label={t('a11y_unread_messages', { count: row.unreadCount })}
                >
                  {row.unreadCount}
                </span>
              )}
            </>
          )}
        </span>
      </div>
    );
  };

  const renderSidebarActionRow = ({
    key,
    active = false,
    icon,
    label,
    onClick,
    iconOnly = false,
    iconTitle,
  }: {
    key: string;
    active?: boolean;
    icon: React.ReactNode;
    label: React.ReactNode;
    onClick: () => void;
    iconOnly?: boolean;
    iconTitle?: string;
  }) => {
    if (iconOnly) {
      const labelText = iconTitle ?? (typeof label === 'string' ? label : key);
      return (
        <div
          key={key}
          data-active={active ? 'true' : undefined}
          className={cn(
            'w-full py-2 cursor-pointer flex items-center justify-center border-l-2 border-transparent hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            active && 'bg-accent border-l-primary'
          )}
          role="button"
          tabIndex={0}
          aria-current={active ? 'page' : undefined}
          aria-label={labelText}
          data-buddy-anchor={toolAnchor(key)}
          title={labelText}
          onKeyDown={handleKeyboardActivate}
          onClick={onClick}
        >
          <span aria-hidden="true">{icon}</span>
        </div>
      );
    }
    return (
      <div
        key={key}
        data-active={active ? 'true' : undefined}
        className={cn(
          'sidebar-action-row px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors text-[0.8125rem] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
          active && 'bg-accent border-l-primary'
        )}
        role="button"
        tabIndex={0}
        aria-current={active ? 'page' : undefined}
        data-buddy-anchor={toolAnchor(key)}
        onKeyDown={handleKeyboardActivate}
        onClick={onClick}
      >
        <span className="sidebar-tool-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="sidebar-tool-label flex-1 truncate">{label}</span>
      </div>
    );
  };

  const getSectionUnreadCount = (rows: ConversationRow[]): number =>
    rows.reduce((total, row) => total + row.unreadCount, 0);

  const sectionHasMention = (rows: ConversationRow[]): boolean => rows.some((row) => row.isMention);

  const favoriteRows = favoriteItems.map((item) =>
    item.type === 'channel'
      ? buildChannelRow(item.channel, 'fav-chan')
      : buildContactRow(item.contact, 'fav-contact')
  );
  // Favourites split by type for the collapsible sub-sections. Each group is
  // already sorted by its own order (favoriteItemsByGroup), so building rows in
  // order preserves the intra-group order. Row-key prefixes stay stable per group.
  const FAV_ROW_PREFIX: Record<FavoriteGroupKey, string> = {
    channels: 'fav-chan',
    companions: 'fav-contact',
    repeaters: 'fav-repeater',
    rooms: 'fav-room',
    sensors: 'fav-sensor',
  };
  const favoriteRowsByGroup: Record<FavoriteGroupKey, ConversationRow[]> = {
    channels: [],
    companions: [],
    repeaters: [],
    rooms: [],
    sensors: [],
  };
  for (const group of ALL_FAVORITE_GROUP_KEYS) {
    for (const item of favoriteItemsByGroup[group]) {
      favoriteRowsByGroup[group].push(
        item.type === 'channel'
          ? buildChannelRow(item.channel, FAV_ROW_PREFIX.channels)
          : buildContactRow(item.contact, FAV_ROW_PREFIX[group])
      );
    }
  }
  // Label + collapse handle for each favourite type group.
  const favoriteGroupMeta = (
    group: FavoriteGroupKey
  ): { label: string; collapsed: boolean; toggle: () => void } => {
    switch (group) {
      case 'channels':
        return {
          label: t('nav_favorite_channels'),
          collapsed: favChannelsCollapsed,
          toggle: () => setFavChannelsCollapsed((prev) => !prev),
        };
      case 'companions':
        return {
          label: t('nav_favorite_companions'),
          collapsed: favContactsCollapsed,
          toggle: () => setFavContactsCollapsed((prev) => !prev),
        };
      case 'repeaters':
        return {
          label: t('nav_favorite_repeaters'),
          collapsed: favRepeatersCollapsed,
          toggle: () => setFavRepeatersCollapsed((prev) => !prev),
        };
      case 'rooms':
        return {
          label: t('nav_favorite_room_servers'),
          collapsed: favRoomsCollapsed,
          toggle: () => setFavRoomsCollapsed((prev) => !prev),
        };
      case 'sensors':
        return {
          label: t('nav_favorite_sensors'),
          collapsed: favSensorsCollapsed,
          toggle: () => setFavSensorsCollapsed((prev) => !prev),
        };
    }
  };

  const channelRows = nonFavoriteChannels.map((channel) => buildChannelRow(channel, 'chan'));
  const contactRows = nonFavoriteContacts.map((contact) => buildContactRow(contact, 'contact'));
  const roomRows = nonFavoriteRooms.map((contact) => buildContactRow(contact, 'room'));
  const repeaterRows = nonFavoriteRepeaters.map((contact) => buildContactRow(contact, 'repeater'));

  const favoritesUnreadCount = getSectionUnreadCount(favoriteRows);
  const channelsUnreadCount = getSectionUnreadCount(channelRows);
  const favoritesHasMention = sectionHasMention(favoriteRows);
  const channelsHasMention = sectionHasMention(channelRows);
  const identitiesOf = (rows: ConversationRow[]): string[] =>
    rows.map((row) => getStateKey(row.type, row.id));
  const favoritesNewCount = countNew(identitiesOf(favoriteRows));
  const channelsNewCount = countNew(identitiesOf(channelRows));

  // Merged Contacts section: split the non-repeater/non-room contacts into the
  // Companions (catch-all) and Sensors buckets, then expose one pill per
  // non-empty type. Repeaters and Rooms keep their existing sorted lists.
  const companionRows = contactRows.filter(
    (row) => row.contact && contactPillFor(row.contact) === 'companions'
  );
  const sensorRows = contactRows.filter(
    (row) => row.contact && contactPillFor(row.contact) === 'sensors'
  );

  const unreadState = (rows: ConversationRow[]): SegmentedUnread =>
    sectionHasMention(rows) ? 'mention' : getSectionUnreadCount(rows) > 0 ? 'unread' : 'none';

  const allContactRows = [...companionRows, ...sensorRows, ...repeaterRows, ...roomRows];

  type ContactPillBucket = {
    pill: Exclude<ContactPill, 'all'>;
    label: string;
    rows: ConversationRow[];
  };
  const contactPillBuckets: ContactPillBucket[] = (
    [
      { pill: 'companions', label: t('nav_contacts_pill_companions'), rows: companionRows },
      { pill: 'sensors', label: t('nav_contacts_pill_sensors'), rows: sensorRows },
      { pill: 'repeaters', label: t('nav_repeaters_heading'), rows: repeaterRows },
      { pill: 'rooms', label: t('nav_room_servers_heading'), rows: roomRows },
    ] satisfies ContactPillBucket[]
  ).filter((bucket) => bucket.rows.length > 0);

  // Owned section (plan 17 phase 3): contacts whose owner key is this radio's
  // own public key, bucketed by type like the Contacts "All" view. Rows reuse
  // the pool order (each type already sorted by its Contacts sort order).
  // Plan 18: a replacement radio also owns what its predecessors owned when the
  // link carries "owned nodes" (health `owned_keys`).
  const ownKeysLower = new Set(
    [ownPublicKey, ...(ownedKeys ?? [])].filter((k): k is string => !!k).map((k) => k.toLowerCase())
  );
  const ownedContacts =
    ownKeysLower.size > 0
      ? allFilteredContactsPool.filter(
          (c) => !!c.owner_key && ownKeysLower.has(c.owner_key.toLowerCase())
        )
      : [];
  const ownedRowsFor = (pill: Exclude<ContactPill, 'all'>): ConversationRow[] =>
    ownedContacts.filter((c) => contactPillFor(c) === pill).map((c) => buildContactRow(c, 'owned'));
  const ownedBuckets: ContactPillBucket[] = (
    [
      {
        pill: 'companions',
        label: t('nav_contacts_pill_companions'),
        rows: ownedRowsFor('companions'),
      },
      { pill: 'sensors', label: t('nav_contacts_pill_sensors'), rows: ownedRowsFor('sensors') },
      { pill: 'repeaters', label: t('nav_repeaters_heading'), rows: ownedRowsFor('repeaters') },
      { pill: 'rooms', label: t('nav_room_servers_heading'), rows: ownedRowsFor('rooms') },
    ] satisfies ContactPillBucket[]
  ).filter((bucket) => bucket.rows.length > 0);
  const ownedRows = ownedBuckets.flatMap((bucket) => bucket.rows);
  const ownedUnread = getSectionUnreadCount(ownedRows);
  const ownedNew = countNew(identitiesOf(ownedRows));

  const contactPillOptions: SegmentedOption[] = [
    {
      value: 'all',
      label: t('nav_contacts_pill_all'),
      count: allContactRows.length,
      unread: unreadState(allContactRows),
    },
    ...contactPillBuckets.map((bucket) => ({
      value: bucket.pill,
      label: bucket.label,
      count: bucket.rows.length,
      unread: unreadState(bucket.rows),
    })),
  ];

  // Fall back to All when the persisted pill points at a now-empty bucket.
  const effectiveContactPill: ContactPill = contactPillOptions.some((o) => o.value === contactPill)
    ? contactPill
    : 'all';

  // SFs contacts were heard on (0 = none recorded); the filter only shows with 2+.
  const sfBucketsOf = (row: ConversationRow): number[] => {
    const seen = row.contact ? allSightings[row.contact.public_key.toLowerCase()] : undefined;
    return seen && seen.length > 0 ? [...new Set(seen.map((s) => s.sf))] : [0];
  };
  const contactSfOptions = [...new Set(allContactRows.flatMap(sfBucketsOf))].sort((a, b) =>
    a === 0 ? 1 : b === 0 ? -1 : a - b
  );
  const showContactSfFilter = contactSfOptions.length > 1;
  const effectiveContactSf =
    showContactSfFilter && contactSfOptions.includes(Number(contactSf)) ? contactSf : 'all';
  const sfVisible = (row: ConversationRow) =>
    effectiveContactSf === 'all' || sfBucketsOf(row).includes(Number(effectiveContactSf));

  const activeContactRows = (
    effectiveContactPill === 'all'
      ? allContactRows
      : (contactPillBuckets.find((bucket) => bucket.pill === effectiveContactPill)?.rows ?? [])
  ).filter(sfVisible);
  const contactsSectionUnread = getSectionUnreadCount(activeContactRows);
  const contactsSectionNew = countNew(identitiesOf(activeContactRows));

  // Clear a section: mark its unread conversations read and all its items seen.
  const clearSection = (rows: ConversationRow[]) => {
    const readItems = rows
      .filter((row) => row.unreadCount > 0)
      .map((row) => ({ type: row.type, id: row.id }));
    onMarkSectionRead?.(readItems);
    markSeen(identitiesOf(rows));
  };

  // Single source of truth for a tool row, used for both the full list and the
  // icon-only rail. Order is data-driven via `toolOrder` (utils/sidebarLayout).
  const buildToolRow = (toolKey: SidebarToolKey, iconOnly: boolean): React.ReactNode => {
    switch (toolKey) {
      case 'my-node':
        return renderSidebarActionRow({
          key: 'tool-my-node',
          active: isActive('node', 'node'),
          icon: <Gauge className="h-4 w-4" />,
          label: t('nav_my_node'),
          onClick: () =>
            handleSelectConversation({ type: 'node', id: 'node', name: t('nav_my_node') }),
          iconOnly,
        });
      case 'dashboards': {
        const listRow = renderSidebarActionRow({
          key: 'tool-dashboards',
          active: isActive('dashboard', 'dashboards'),
          icon: <LayoutDashboard className="h-4 w-4" />,
          label: t('nav_dashboards'),
          onClick: () =>
            handleSelectConversation({
              type: 'dashboard',
              id: 'dashboards',
              name: t('nav_dashboards'),
            }),
          iconOnly,
        });
        if (iconOnly) return listRow;
        // One indented row per user dashboard (the built-in one is not listed yet).
        return (
          <Fragment key="tool-dashboards-group">
            {listRow}
            {dashboardList
              .filter((d) => d.builtin === null)
              .map((d) => {
                const active = isActive('dashboard', d.id);
                return (
                  <div
                    key={`tool-dashboard-${d.id}`}
                    data-active={active ? 'true' : undefined}
                    className={cn(
                      'sidebar-action-row cursor-pointer truncate border-l-2 border-transparent py-1.5 pl-9 pr-3 text-[0.8125rem] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                      active && 'bg-accent border-l-primary text-foreground'
                    )}
                    role="button"
                    tabIndex={0}
                    aria-current={active ? 'page' : undefined}
                    title={d.name}
                    onKeyDown={handleKeyboardActivate}
                    onClick={() =>
                      handleSelectConversation({ type: 'dashboard', id: d.id, name: d.name })
                    }
                  >
                    {d.name}
                  </div>
                );
              })}
          </Fragment>
        );
      }
      case 'mesh-health':
        return renderSidebarActionRow({
          key: 'tool-mesh-health',
          active: isActive('mesh-health', 'mesh-health'),
          icon: <Activity className="h-4 w-4" />,
          label: t('nav_mesh_health'),
          onClick: () =>
            handleSelectConversation({
              type: 'mesh-health',
              id: 'mesh-health',
              name: t('nav_mesh_health'),
            }),
          iconOnly,
        });
      case 'mesh-trends':
        return renderSidebarActionRow({
          key: 'tool-mesh-trends',
          active: isActive('mesh-trends', 'mesh-trends'),
          icon: <TrendingUp className="h-4 w-4" />,
          label: t('nav_mesh_trends'),
          onClick: () =>
            handleSelectConversation({
              type: 'mesh-trends',
              id: 'mesh-trends',
              name: t('nav_mesh_trends'),
            }),
          iconOnly,
        });
      case 'mesh-discovery':
        return renderSidebarActionRow({
          key: 'tool-mesh-discovery',
          active: isActive('mesh-discovery', 'mesh-discovery'),
          icon: <Radar className="h-4 w-4" />,
          label: t('nav_mesh_discovery'),
          onClick: () =>
            handleSelectConversation({
              type: 'mesh-discovery',
              id: 'mesh-discovery',
              name: t('nav_mesh_discovery'),
            }),
          iconOnly,
        });
      case 'snmp':
        return renderSidebarActionRow({
          key: 'tool-snmp',
          // Also current on the page of one node (#snmp/<public key>).
          active: activeConversation?.type === 'snmp',
          icon: <Network className="h-4 w-4" />,
          label: t('nav_snmp'),
          onClick: () =>
            handleSelectConversation({ type: 'snmp', id: 'snmp', name: t('nav_snmp') }),
          iconOnly,
        });
      case 'lan-scan':
        return renderSidebarActionRow({
          key: 'tool-lan-scan',
          active: isActive('lan-scan', 'lan-scan'),
          icon: <Router className="h-4 w-4" />,
          label: t('nav_lan_scan'),
          onClick: () =>
            handleSelectConversation({
              type: 'lan-scan',
              id: 'lan-scan',
              name: t('nav_lan_scan'),
            }),
          iconOnly,
        });
      case 'wardrive':
        return renderSidebarActionRow({
          key: 'tool-wardrive',
          // Current on both tabs (#wardrive and #wardrive/reports).
          active: activeConversation?.type === 'wardrive',
          icon: <Car className="h-4 w-4" />,
          label: t('nav_wardrive'),
          onClick: () =>
            handleSelectConversation({ type: 'wardrive', id: 'map', name: t('nav_wardrive') }),
          iconOnly,
        });
      case 'fleet':
        return renderSidebarActionRow({
          key: 'tool-fleet',
          // Also current on the page of one asset (#fleet/<id>).
          active: activeConversation?.type === 'fleet',
          icon: <ClipboardList className="h-4 w-4" />,
          label: t('nav_fleet'),
          onClick: () =>
            handleSelectConversation({ type: 'fleet', id: 'fleet', name: t('nav_fleet') }),
          iconOnly,
        });
      case 'spam-guard':
        return renderSidebarActionRow({
          key: 'tool-spam-guard',
          active: isActive('spam-guard', 'spam-guard'),
          icon: <ShieldCheck className="h-4 w-4" />,
          label: t('nav_spam_guard'),
          onClick: () =>
            handleSelectConversation({
              type: 'spam-guard',
              id: 'spam-guard',
              name: t('nav_spam_guard'),
            }),
          iconOnly,
        });
      case 'performance':
        return renderSidebarActionRow({
          key: 'tool-performance',
          active: isActive('performance', 'performance'),
          icon: <Cpu className="h-4 w-4" />,
          label: t('nav_performance'),
          onClick: () =>
            handleSelectConversation({
              type: 'performance',
              id: 'performance',
              name: t('nav_performance'),
            }),
          iconOnly,
        });
      case 'soundscape':
        return renderSidebarActionRow({
          key: 'tool-soundscape',
          active: isActive('soundscape', 'soundscape'),
          icon: <AudioLines className="h-4 w-4" />,
          label: t('nav_soundscape'),
          onClick: () =>
            handleSelectConversation({
              type: 'soundscape',
              id: 'soundscape',
              name: t('nav_soundscape'),
            }),
          iconOnly,
        });
      case 'raw':
        return renderSidebarActionRow({
          key: 'tool-raw',
          active: isActive('raw', 'raw'),
          icon: <Logs className="h-4 w-4" />,
          label: t('nav_packet_feed'),
          onClick: () =>
            handleSelectConversation({
              type: 'raw',
              id: 'raw',
              name: t('nav_packet_feed'),
            }),
          iconOnly,
        });
      case 'packet-history':
        return renderSidebarActionRow({
          key: 'tool-packet-history',
          active: isActive('packet-history', 'packet-history'),
          icon: <History className="h-4 w-4" />,
          label: t('nav_packet_history'),
          onClick: () =>
            handleSelectConversation({
              type: 'packet-history',
              id: 'packet-history',
              name: t('nav_packet_history'),
            }),
          iconOnly,
        });
      case 'analyze':
        return renderSidebarActionRow({
          key: 'tool-analyze',
          active: isActive('analyze', 'analyze'),
          icon: <ScanSearch className="h-4 w-4" />,
          label: t('nav_analyze_packet'),
          onClick: () =>
            handleSelectConversation({
              type: 'analyze',
              id: 'analyze',
              name: t('nav_analyze_packet'),
            }),
          iconOnly,
        });
      case 'map':
        return renderSidebarActionRow({
          key: 'tool-map',
          active: isActive('map', 'map'),
          icon: <Map className="h-4 w-4" />,
          label: t('nav_node_map'),
          onClick: () =>
            handleSelectConversation({ type: 'map', id: 'map', name: t('nav_node_map') }),
          iconOnly,
        });
      case 'visualizer':
        return renderSidebarActionRow({
          key: 'tool-visualizer',
          active: isActive('visualizer', 'visualizer'),
          icon: <ChartNetwork className="h-4 w-4" />,
          label: t('nav_mesh_visualizer'),
          onClick: () =>
            handleSelectConversation({
              type: 'visualizer',
              id: 'visualizer',
              name: t('nav_mesh_visualizer'),
            }),
          iconOnly,
        });
      case 'trace':
        return renderSidebarActionRow({
          key: 'tool-trace',
          active: isActive('trace', 'trace'),
          icon: <Cable className="h-4 w-4" />,
          label: t('nav_trace'),
          onClick: () =>
            handleSelectConversation({ type: 'trace', id: 'trace', name: t('nav_trace') }),
          iconOnly,
        });
      case 'search':
        return renderSidebarActionRow({
          key: 'tool-search',
          active: isActive('search', 'search'),
          icon: <SearchIcon className="h-4 w-4" />,
          label: t('nav_message_search'),
          onClick: () =>
            handleSelectConversation({
              type: 'search',
              id: 'search',
              name: t('nav_message_search'),
            }),
          iconOnly,
        });
      case 'mentions':
        return renderSidebarActionRow({
          key: 'tool-mentions',
          active: isActive('mentions', 'mentions'),
          icon: <AtSign className="h-4 w-4" />,
          label: t('nav_mentions'),
          onClick: () =>
            handleSelectConversation({
              type: 'mentions',
              id: 'mentions',
              name: t('nav_mentions'),
            }),
          iconOnly,
        });
      case 'bookmarks':
        return renderSidebarActionRow({
          key: 'tool-bookmarks',
          active: isActive('bookmarks', 'bookmarks'),
          icon: <Bookmark className="h-4 w-4" />,
          label: t('nav_bookmarks'),
          onClick: () =>
            handleSelectConversation({
              type: 'bookmarks',
              id: 'bookmarks',
              name: t('nav_bookmarks'),
            }),
          iconOnly,
        });
      case 'meshdeck':
        return renderSidebarActionRow({
          key: 'tool-meshdeck',
          active: isActive('meshdeck', 'meshdeck'),
          icon: <Columns3 className="h-4 w-4" />,
          label: t('nav_meshdeck'),
          onClick: () =>
            handleSelectConversation({
              type: 'meshdeck',
              id: 'meshdeck',
              name: t('nav_meshdeck'),
            }),
          iconOnly,
        });
      case 'channel-registry':
        return renderSidebarActionRow({
          key: 'tool-channel-registry',
          active: isActive('channel-registry', 'channel-registry'),
          icon: <Library className="h-4 w-4" />,
          label: t('channel_registry_title'),
          onClick: () =>
            handleSelectConversation({
              type: 'channel-registry',
              id: 'channel-registry',
              name: t('channel_registry_title'),
            }),
          iconOnly,
        });
      case 'knowledge-base':
        return renderSidebarActionRow({
          key: 'tool-knowledge-base',
          active: isActive('knowledge-base', 'knowledge-base'),
          icon: <BookMarked className="h-4 w-4" />,
          label: t('nav_knowledge_base'),
          onClick: () =>
            handleSelectConversation({
              type: 'knowledge-base',
              id: 'knowledge-base',
              name: t('nav_knowledge_base'),
            }),
          iconOnly,
        });
      case 'manual':
        return renderSidebarActionRow({
          key: 'tool-manual',
          active: isActive('manual', 'manual'),
          icon: <BookOpen className="h-4 w-4" />,
          label: t('nav_user_guide'),
          onClick: () =>
            handleSelectConversation({
              type: 'manual',
              id: 'manual',
              name: t('nav_user_guide'),
            }),
          iconOnly,
        });
      case 'cracker':
        return renderSidebarActionRow({
          key: 'tool-cracker',
          active: showCracker,
          icon: <LockOpen className="h-4 w-4" />,
          iconTitle: t('nav_show_channel_finder'),
          label: (
            <>
              {t(showCracker ? 'nav_hide_channel_finder' : 'nav_show_channel_finder')}
              <span
                className={cn(
                  'ml-1 text-[0.6875rem]',
                  crackerRunning ? 'text-primary' : 'text-muted-foreground'
                )}
              >
                {t(crackerRunning ? 'chat_cracker_status_running' : 'chat_cracker_status_idle')}
              </span>
            </>
          ),
          onClick: onToggleCracker,
          iconOnly,
        });
      default:
        return null;
    }
  };

  // Hidden-entry lookups (Customize panel visibility toggles).
  const hiddenSectionSet = new Set<string>(hidden.sections);
  const hiddenToolSet = new Set<string>(hidden.tools);
  const hiddenFavoriteSet = new Set<string>(hidden.favorites);

  const availableToolOrder = toolOrder.filter((k) =>
    isToolAvailable(k, { spamGuardEnabled, wardriveEnabled })
  );
  const visibleToolOrder = availableToolOrder.filter((k) => !hiddenToolSet.has(k));
  const toolRows = !query ? visibleToolOrder.map((k) => buildToolRow(k, false)) : [];
  const toolIconRows = visibleToolOrder.map((k) => buildToolRow(k, true));

  // Rail chats: favourites, then recent conversations, capped so the rail
  // never holds more than a short list (it also scrolls on its own).
  const railLists = useMemo(
    () =>
      isRail
        ? buildQuickConversations({
            contacts,
            channels,
            lastMessageTimes,
            unreadCounts,
            mentions,
            blockedKeys,
            blockedNames,
            sidebarHidden: hidden,
            sidebarFavoritesOrder: favoritesOrder,
            sidebarFavoriteSortOrders: favoriteSortOrders,
            maxFavorites: RAIL_MAX_FAVORITES,
            maxRecent: RAIL_MAX_RECENT,
          })
        : null,
    [
      isRail,
      contacts,
      channels,
      lastMessageTimes,
      unreadCounts,
      mentions,
      blockedKeys,
      blockedNames,
      hidden,
      favoritesOrder,
      favoriteSortOrders,
    ]
  );

  // Collapse/expand control, at the top of the sidebar in both states.
  const railToggle = !forceExpanded ? (
    <button
      type="button"
      className="h-8 w-8 shrink-0 flex items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      onClick={toggleRail}
      aria-label={isRail ? t('nav_expand_sidebar') : t('nav_collapse_sidebar')}
      aria-keyshortcuts={SIDEBAR_TOGGLE_KEY}
      title={isRail ? t('nav_expand_sidebar_shortcut') : t('nav_collapse_sidebar_shortcut')}
      data-testid="sidebar-rail-toggle"
    >
      {isRail ? (
        <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
      ) : (
        <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  ) : null;

  const renderSectionHeader = (
    title: string,
    collapsed: boolean,
    onToggle: () => void,
    sortSection: SidebarSortableSection | null = null,
    unreadCount = 0,
    highlightUnread = false,
    action: React.ReactNode = null,
    totalCount = 0,
    newCount = 0,
    onClearSection: (() => void) | null = null,
    favoriteGroupSort: { order: FavoriteSortOrder; onToggle: () => void } | null = null
  ) => {
    const effectiveCollapsed = isSearching ? false : collapsed;
    const sectionSortOrder = sortSection ? sectionSortOrders[sortSection] : null;
    // Unified sort control: either a top-level section (localStorage recent/alpha
    // cycle) or a favorite sub-group (server-persisted recent<->alpha).
    const sortControl: { order: SortOrder; next: SortOrder; onToggle: () => void } | null =
      sortSection && sectionSortOrder
        ? {
            order: sectionSortOrder,
            next: nextSortOrder(sortSection, sectionSortOrder),
            onToggle: () => handleSortToggle(sortSection),
          }
        : favoriteGroupSort
          ? {
              order: favoriteGroupSort.order,
              next: favoriteGroupSort.order === 'alpha' ? 'recent' : 'alpha',
              onToggle: favoriteGroupSort.onToggle,
            }
          : null;

    return (
      <div className="flex justify-between items-center px-3 py-2 pt-3.5">
        <button
          className={cn(
            'dd-section-label flex items-center gap-1.5 text-[0.625rem] uppercase tracking-wider text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded',
            isSearching && 'cursor-default'
          )}
          aria-expanded={!effectiveCollapsed}
          onClick={() => {
            if (!isSearching) onToggle();
          }}
          title={t(effectiveCollapsed ? 'nav_expand_section' : 'nav_collapse_section', {
            section: title,
          })}
        >
          {effectiveCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{title}</span>
        </button>
        {totalCount > 0 && (
          <span
            className="ml-1.5 text-[0.625rem] font-semibold tabular-nums text-muted-foreground/70"
            aria-label={t('a11y_total_count', { count: totalCount })}
          >
            {totalCount}
          </span>
        )}
        {(sortControl || unreadCount > 0 || newCount > 0 || action || onClearSection) && (
          <div className="ml-auto flex items-center gap-1.5">
            {action}
            {sortControl && (
              <button
                className="bg-transparent text-muted-foreground/60 px-1 py-0.5 text-[0.625rem] rounded hover:text-foreground transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring whitespace-nowrap"
                onClick={sortControl.onToggle}
                aria-label={t('chat_sort_aria', {
                  section: title,
                  description: sortOrderDescription(sortControl.next, t),
                })}
                title={t('chat_sort_title', {
                  current: sortOrderDescription(sortControl.order, t),
                  next: sortOrderDescription(sortControl.next, t),
                })}
              >
                {sortOrderLabel(sortControl.order, t)}
              </button>
            )}
            {onClearSection && (
              <button
                className="bg-transparent text-muted-foreground/60 p-0.5 rounded hover:text-foreground transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearSection();
                }}
                aria-label={t('nav_section_mark_read_seen')}
                title={t('nav_section_mark_read_seen')}
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {newCount > 0 && (
              <span
                className="text-[0.625rem] font-medium px-1.5 py-0.5 rounded-full bg-badge-new/15 text-badge-new"
                aria-label={t('a11y_new_count', { count: newCount })}
              >
                {newCount}
              </span>
            )}
            {unreadCount > 0 && (
              <span
                className={cn(
                  'text-[0.625rem] font-medium px-1.5 py-0.5 rounded-full',
                  highlightUnread
                    ? 'bg-badge-mention text-badge-mention-foreground'
                    : 'bg-secondary text-muted-foreground'
                )}
                aria-label={t('a11y_unread_count', { count: unreadCount })}
              >
                {unreadCount}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  // Renders one user-defined contact group as its own collapsible section.
  // Members are resolved from the already search/block-filtered pools so a
  // group section respects the same search and blocking as every other
  // section; a group with no visible members (all filtered out, or the
  // group's members were removed) simply doesn't render.
  const renderGroupSection = (group: ContactGroup): React.ReactNode => {
    const groupChannels = filteredChannels
      .filter((c) => group.channel_keys.includes(c.key))
      .sort((a, b) => nameCollator.compare(a.name, b.name));
    const groupContacts = allFilteredContactsPool
      .filter((c) => group.contact_keys.includes(c.public_key.toLowerCase()))
      .sort((a, b) => nameCollator.compare(a.name || a.public_key, b.name || b.public_key));
    const sortOrder: FavoriteSortOrder = group.sort_order === 'recent' ? 'recent' : 'alpha';
    let rows: ConversationRow[];
    if (sortOrder === 'recent') {
      // Channels and contacts interleaved, most recent activity first; members
      // with no activity keep the A-Z order above (stable sort).
      const members = [
        ...groupChannels.map((c) => ({
          time: getLastMessageTime('channel', c.key),
          row: buildChannelRow(c, `grp-${group.id}-chan`),
        })),
        ...groupContacts.map((c) => ({
          time: getContactRecentTime(c),
          row: buildContactRow(c, `grp-${group.id}-contact`),
        })),
      ];
      rows = members.sort((a, b) => (b.time || 0) - (a.time || 0)).map((m) => m.row);
    } else {
      rows = [
        ...groupChannels.map((c) => buildChannelRow(c, `grp-${group.id}-chan`)),
        ...groupContacts.map((c) => buildContactRow(c, `grp-${group.id}-contact`)),
      ];
    }
    if (rows.length === 0) return null;

    const collapsed = groupCollapsed[group.id] ?? false;
    const unread = getSectionUnreadCount(rows);
    const mention = sectionHasMention(rows);
    const newCount = countNew(identitiesOf(rows));

    return (
      <div key={`sec-${groupSectionKey(group.id)}`}>
        {renderSectionHeader(
          group.name,
          collapsed,
          () => handleToggleGroupCollapse(group.id),
          null,
          unread,
          mention,
          null,
          rows.length,
          newCount,
          unread > 0 || newCount > 0 ? () => clearSection(rows) : null,
          { order: sortOrder, onToggle: () => handleGroupSortToggle(group.id) }
        )}
        {(isSearching || !collapsed) && rows.map((row) => renderConversationRow(row))}
      </div>
    );
  };

  const renderSection = (key: SidebarSectionKey): React.ReactNode => {
    if (hiddenSectionSet.has(key)) return null;
    if (sectionFilter && (sectionFilter === 'tools') !== (key === 'tools')) return null;
    if (isGroupSectionKey(key)) {
      const group = contactGroups.find((g) => g.id === groupIdFromSectionKey(key));
      return group ? renderGroupSection(group) : null;
    }
    switch (key) {
      case 'tools':
        return toolRows.length > 0 ? (
          <div key="sec-tools" data-buddy-anchor={BUDDY_ANCHORS.sidebarTools}>
            {renderSectionHeader(
              t('nav_tools_heading'),
              sectionFilter !== 'tools' && toolsCollapsed,
              () => setToolsCollapsed((prev) => !prev)
            )}
            {/* The tools-only view (phone "More" tab) has nothing else to show. */}
            {(isSearching || sectionFilter === 'tools' || !toolsCollapsed) && toolRows}
          </div>
        ) : null;
      case 'favorites':
        return favoriteItems.length > 0 ? (
          <div key="sec-favorites">
            {renderSectionHeader(
              t('nav_favorites_heading'),
              favoritesCollapsed,
              () => setFavoritesCollapsed((prev) => !prev),
              null,
              favoritesUnreadCount,
              favoritesHasMention,
              null,
              favoriteRows.length,
              favoritesNewCount,
              favoritesUnreadCount > 0 || favoritesNewCount > 0
                ? () => clearSection(favoriteRows)
                : null
            )}
            {(isSearching || !favoritesCollapsed) && (
              <>
                {favoritesOrder.map((group) => {
                  if (hiddenFavoriteSet.has(group)) return null;
                  const rows = favoriteRowsByGroup[group];
                  if (rows.length === 0) return null;
                  const meta = favoriteGroupMeta(group);
                  return (
                    <Fragment key={`fav-grp-${group}`}>
                      {renderSectionHeader(
                        meta.label,
                        meta.collapsed,
                        meta.toggle,
                        null,
                        0,
                        false,
                        null,
                        0,
                        0,
                        null,
                        {
                          order: favoriteSortOrders[group],
                          onToggle: () => handleFavoriteGroupSortToggle(group),
                        }
                      )}
                      {(isSearching || !meta.collapsed) &&
                        rows.map((row) => renderConversationRow(row))}
                    </Fragment>
                  );
                })}
              </>
            )}
          </div>
        ) : null;
      case 'channels':
        return nonFavoriteChannels.length > 0 ? (
          <div key="sec-channels">
            {renderSectionHeader(
              t('nav_channels_heading'),
              channelsCollapsed,
              () => setChannelsCollapsed((prev) => !prev),
              'channels',
              channelsUnreadCount,
              channelsHasMention,
              onOpenChannelImportExport ? (
                <button
                  className="bg-transparent text-muted-foreground/60 p-0.5 rounded hover:text-foreground transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenChannelImportExport();
                  }}
                  aria-label={t('nav_channel_io_aria')}
                  title={t('nav_channel_io_title')}
                >
                  <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null,
              channelRows.length,
              channelsNewCount,
              channelsUnreadCount > 0 || channelsNewCount > 0
                ? () => clearSection(channelRows)
                : null
            )}
            {(isSearching || !channelsCollapsed) &&
              channelRows.map((row) => renderConversationRow(row))}
          </div>
        ) : null;
      case 'contacts':
        return allContactRows.length > 0 ? (
          <div key="sec-contacts">
            {renderSectionHeader(
              t('nav_contacts_heading'),
              contactsCollapsed,
              () => setContactsCollapsed((prev) => !prev),
              'contacts',
              contactsSectionUnread,
              sectionHasMention(activeContactRows),
              null,
              activeContactRows.length,
              contactsSectionNew,
              contactsSectionUnread > 0 || contactsSectionNew > 0
                ? () => clearSection(activeContactRows)
                : null
            )}
            {(isSearching || !contactsCollapsed) && (
              <>
                {contactPillBuckets.length > 1 && (
                  <SegmentedPills
                    ariaLabel={t('a11y_contacts_filter')}
                    options={contactPillOptions}
                    value={effectiveContactPill}
                    onChange={(v) => handleContactPill(v as ContactPill)}
                  />
                )}
                {showContactSfFilter && (
                  <div className="flex items-center gap-2 px-3 pt-1.5 text-[0.6875rem] text-muted-foreground">
                    <label htmlFor="sidebar-contact-sf">{t('nav_contacts_sf_filter')}</label>
                    <Select
                      fieldSize="xs"
                      id="sidebar-contact-sf"
                      className="h-6 px-1 text-[0.6875rem] w-auto"
                      value={effectiveContactSf}
                      onChange={(e) => handleContactSf(e.target.value)}
                    >
                      <option value="all">{t('nav_contacts_sf_all')}</option>
                      {contactSfOptions.map((sf) => (
                        <option key={sf} value={String(sf)}>
                          {sf === 0 ? t('nav_contacts_sf_unknown') : `SF${sf}`}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}
                {effectiveContactPill === 'all'
                  ? contactPillBuckets.map((bucket) => {
                      const rows = bucket.rows.filter(sfVisible);
                      if (rows.length === 0) return null;
                      return (
                        <div key={`grp-${bucket.pill}`}>
                          {contactPillBuckets.length > 1 && (
                            <div className="px-3 pt-2 pb-0.5 text-[0.625rem] uppercase tracking-wider text-muted-foreground/70">
                              {bucket.label}
                            </div>
                          )}
                          {rows.map((row) => renderConversationRow(row))}
                        </div>
                      );
                    })
                  : activeContactRows.map((row) => renderConversationRow(row))}
              </>
            )}
          </div>
        ) : null;
      case 'owned':
        return ownedRows.length > 0 ? (
          <div key="sec-owned">
            {renderSectionHeader(
              t('nav_owned_heading'),
              ownedCollapsed,
              () => setOwnedCollapsed((prev) => !prev),
              null,
              ownedUnread,
              sectionHasMention(ownedRows),
              null,
              ownedRows.length,
              ownedNew,
              ownedUnread > 0 || ownedNew > 0 ? () => clearSection(ownedRows) : null
            )}
            {(isSearching || !ownedCollapsed) &&
              ownedBuckets.map((bucket) => (
                <div key={`owned-${bucket.pill}`}>
                  {ownedBuckets.length > 1 && (
                    <div className="px-3 pt-2 pb-0.5 text-[0.625rem] uppercase tracking-wider text-muted-foreground/70">
                      {bucket.label}
                    </div>
                  )}
                  {bucket.rows.map((row) => renderConversationRow(row))}
                </div>
              ))}
          </div>
        ) : null;
      default:
        return null;
    }
  };

  const sectionLabels: Record<string, string> = {
    tools: t('nav_tools_heading'),
    favorites: t('nav_favorites_heading'),
    owned: t('nav_owned_heading'),
    channels: t('nav_channels_heading'),
    contacts: t('nav_contacts_heading'),
    ...Object.fromEntries(contactGroups.map((g) => [groupSectionKey(g.id), g.name])),
  };
  const toolLabels: Record<SidebarToolKey, string> = {
    'my-node': t('nav_my_node'),
    dashboards: t('nav_dashboards'),
    'mesh-health': t('nav_mesh_health'),
    'mesh-trends': t('nav_mesh_trends'),
    'mesh-discovery': t('nav_mesh_discovery'),
    snmp: t('nav_snmp'),
    'lan-scan': t('nav_lan_scan'),
    fleet: t('nav_fleet'),
    'spam-guard': t('nav_spam_guard'),
    wardrive: t('nav_wardrive'),
    performance: t('nav_performance'),
    soundscape: t('nav_soundscape'),
    raw: t('nav_packet_feed'),
    'packet-history': t('nav_packet_history'),
    analyze: t('nav_analyze_packet'),
    map: t('nav_node_map'),
    visualizer: t('nav_mesh_visualizer'),
    trace: t('nav_trace'),
    search: t('nav_message_search'),
    mentions: t('nav_mentions'),
    bookmarks: t('nav_bookmarks'),
    meshdeck: t('nav_meshdeck'),
    'channel-registry': t('channel_registry_title'),
    cracker: t('nav_show_channel_finder'),
    'knowledge-base': t('nav_knowledge_base'),
    manual: t('nav_user_guide'),
  };
  const favoriteGroupLabels: Record<FavoriteGroupKey, string> = {
    channels: t('nav_favorite_channels'),
    companions: t('nav_favorite_companions'),
    repeaters: t('nav_favorite_repeaters'),
    rooms: t('nav_favorite_room_servers'),
    sensors: t('nav_favorite_sensors'),
  };

  return (
    <nav
      className={cn(
        'sidebar h-full min-h-0 overflow-hidden bg-card border-r border-border flex flex-col transition-[width] duration-200',
        isRail ? 'w-12' : 'w-60'
      )}
      aria-label={t('a11y_conversations_nav')}
    >
      {shellHead?.(isRail)}
      {isRail ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="shrink-0 border-b border-border py-2 flex justify-center">
            {railToggle}
          </div>
          {/* Tools and chats share the height: each scrolls on its own and
              neither shrinks below a few rows. */}
          <div
            className="flex-[0_1_auto] min-h-20 overflow-y-auto overflow-x-hidden flex flex-col items-stretch py-1"
            data-buddy-anchor={BUDDY_ANCHORS.sidebarTools}
          >
            {toolIconRows}
          </div>
          {railLists && (
            <RailConversations
              lists={railLists}
              activeConversation={activeConversation}
              onSelect={handleSelectConversation}
            />
          )}
        </div>
      ) : (
        <>
          {/* Header */}
          <div
            className="px-3 py-2 border-b border-border flex items-center gap-2"
            data-buddy-anchor={BUDDY_ANCHORS.sidebarHead}
          >
            {railToggle}
            <Button
              variant="outline"
              size="sm"
              onClick={onNewMessage}
              title={t('a11y_add_channel_or_contact')}
              aria-label={t('a11y_add_channel_or_contact')}
              className="h-8 min-w-0 flex-1 justify-start gap-2 border-primary/20 bg-primary/5 px-3 text-[0.8125rem] text-primary hover:bg-primary/10 hover:text-primary"
            >
              <SquarePen className="h-4 w-4 shrink-0" />
              <span className="truncate">{t('nav_add_channel_contact')}</span>
            </Button>
            <button
              type="button"
              className="h-8 w-8 flex items-center justify-center rounded border border-border text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setShowSettings((p) => !p)}
              aria-label={t('nav_customize_sidebar')}
              aria-expanded={showSettings}
              title={t('nav_customize_sidebar')}
            >
              <Settings2 className="h-4 w-4" />
            </button>
          </div>

          {/* List */}
          <div className="relative flex-1 min-h-0" data-buddy-anchor={BUDDY_ANCHORS.sidebarList}>
            <div
              ref={listScrollRef}
              data-testid="sidebar-list"
              onScroll={handleListScroll}
              className="h-full overflow-y-auto contain-[layout_paint]"
            >
              <div className="px-3 py-2 border-b border-border/60">
                <div className="relative min-w-0">
                  <Input
                    type="text"
                    placeholder={t('common_search_channels_contacts')}
                    aria-label={t('a11y_search_conversations')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className={cn(
                      'h-7 text-[0.8125rem] bg-background/50',
                      searchQuery ? 'pr-8' : 'pr-3'
                    )}
                  />
                  {searchQuery && (
                    <button
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-lg leading-none transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded"
                      onClick={() => setSearchQuery('')}
                      title={t('a11y_clear_search')}
                      aria-label={t('a11y_clear_search')}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Customize sidebar panel */}
              {showSettings && (
                <div
                  role="group"
                  aria-label={t('nav_customize_sidebar')}
                  className="px-3 py-3 border-b border-border space-y-4"
                >
                  <div>
                    <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground mb-1.5">
                      {t('nav_section_order')}
                    </div>
                    <DragList
                      items={sectionOrder}
                      labels={sectionLabels}
                      onReorder={handleReorderSections}
                      moveUpLabel={t('nav_move_up')}
                      moveDownLabel={t('nav_move_down')}
                      hiddenKeys={hiddenSectionSet}
                      onToggleHidden={(k) => handleToggleHidden('sections', k)}
                      showLabel={t('nav_show_entry')}
                      hideLabel={t('nav_hide_entry')}
                    />
                  </div>
                  <div>
                    <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground mb-1.5">
                      {t('nav_tool_order')}
                    </div>
                    <DragList
                      items={availableToolOrder}
                      labels={toolLabels}
                      onReorder={handleReorderTools}
                      moveUpLabel={t('nav_move_up')}
                      moveDownLabel={t('nav_move_down')}
                      hiddenKeys={hiddenToolSet}
                      onToggleHidden={(k) => handleToggleHidden('tools', k)}
                      showLabel={t('nav_show_entry')}
                      hideLabel={t('nav_hide_entry')}
                    />
                  </div>
                  <div>
                    <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground mb-1.5">
                      {t('nav_favorites_order')}
                    </div>
                    <DragList
                      items={favoritesOrder}
                      labels={favoriteGroupLabels}
                      onReorder={handleReorderFavoriteGroups}
                      moveUpLabel={t('nav_move_up')}
                      moveDownLabel={t('nav_move_down')}
                      hiddenKeys={hiddenFavoriteSet}
                      onToggleHidden={(k) => handleToggleHidden('favorites', k)}
                      showLabel={t('nav_show_entry')}
                      hideLabel={t('nav_hide_entry')}
                    />
                  </div>
                  <div>
                    <div className="text-[0.625rem] uppercase tracking-wider text-muted-foreground mb-1.5">
                      {t('nav_contact_groups_heading')}
                    </div>
                    {contactGroups.length === 0 && (
                      <p className="text-xs text-muted-foreground mb-1.5">
                        {t('nav_contact_groups_empty')}
                      </p>
                    )}
                    <ul className="space-y-1 mb-1.5" role="list">
                      {contactGroups.map((group) => (
                        <li
                          key={group.id}
                          className="flex items-center gap-2 rounded px-2 py-1.5 bg-background border border-border"
                        >
                          {editingGroupId === group.id ? (
                            <Input
                              autoFocus
                              value={groupNameDraft}
                              onChange={(e) => setGroupNameDraft(e.target.value)}
                              onBlur={() => handleRenameGroup(group.id, groupNameDraft)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleRenameGroup(group.id, groupNameDraft);
                                if (e.key === 'Escape') setEditingGroupId(null);
                              }}
                              className="h-7 text-[13px] flex-1"
                              aria-label={t('nav_group_rename_label', { name: group.name })}
                            />
                          ) : (
                            <span className="text-[13px] flex-1 truncate">{group.name}</span>
                          )}
                          <button
                            type="button"
                            className="p-0.5 rounded text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => {
                              setEditingGroupId(group.id);
                              setGroupNameDraft(group.name);
                            }}
                            aria-label={t('nav_group_rename_label', { name: group.name })}
                            title={t('nav_group_rename_label', { name: group.name })}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            className="p-0.5 rounded text-muted-foreground hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => handleDeleteGroup(group.id, group.name)}
                            aria-label={t('nav_group_delete_label', { name: group.name })}
                            title={t('nav_group_delete_label', { name: group.name })}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCreateGroup();
                        }}
                        placeholder={t('nav_group_name_placeholder')}
                        aria-label={t('nav_group_name_placeholder')}
                        className="h-7 text-[13px] flex-1"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2"
                        onClick={handleCreateGroup}
                        disabled={!newGroupName.trim()}
                        aria-label={t('nav_group_create')}
                        title={t('nav_group_create')}
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={handleResetLayout}
                  >
                    {t('nav_reset_to_defaults')}
                  </Button>
                </div>
              )}

              {/* Mark All Read */}
              {sectionFilter !== 'tools' &&
                !query &&
                Object.values(unreadCounts).some((c) => c > 0) && (
                  <div
                    className="px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors text-[0.8125rem] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    role="button"
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                    onClick={onMarkAllRead}
                  >
                    <CheckCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    <span className="flex-1 truncate text-muted-foreground">
                      {t('chat_mark_all_read')}
                    </span>
                  </div>
                )}

              {/* Sections in user order */}
              {sectionOrder.map((sectionKey) => renderSection(sectionKey))}

              {/* Empty state */}
              {sectionFilter !== 'tools' &&
                nonFavoriteContacts.length === 0 &&
                nonFavoriteRooms.length === 0 &&
                nonFavoriteChannels.length === 0 &&
                nonFavoriteRepeaters.length === 0 &&
                favoriteItems.length === 0 && (
                  <div className="p-5 text-center text-muted-foreground">
                    {query ? t('common_no_matches_found') : t('common_no_conversations_yet')}
                  </div>
                )}
            </div>
            {showBackToTop && (
              <button
                type="button"
                onClick={scrollListToTop}
                aria-label={t('nav_back_to_top')}
                title={t('nav_back_to_top')}
                className="absolute bottom-4 right-4 h-8 w-8 flex items-center justify-center rounded-full border border-border bg-card/90 text-muted-foreground shadow-md backdrop-blur-sm transition-colors hover:text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </>
      )}

      {shellFoot?.(isRail)}
    </nav>
  );
}
