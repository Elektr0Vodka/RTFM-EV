import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import {
  Activity,
  Antenna,
  AtSign,
  AudioLines,
  BookMarked,
  Bookmark,
  BookOpen,
  BookUser,
  Cable,
  Car,
  ChartNetwork,
  ChartNoAxesColumn,
  ClipboardList,
  Columns3,
  Cpu,
  Eye,
  Flag,
  Gauge,
  LayoutDashboard,
  Library,
  LibraryBig,
  Link2,
  LockOpen,
  Logs,
  Map,
  MapPinned,
  MessageSquareText,
  Network,
  Package,
  Radar,
  Rocket,
  Router,
  Search,
  Server,
  Shield,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';

import type { Conversation } from '../types';
import { meshHealthRoute } from './pageTabs';

// The page registry: every full-page view of the app, declared once.
//
// Sidebar (tool rows, groups, rail icons, Customize), command palette, URL
// hash parsing and building (utils/urlHash), the router (useConversationRouter),
// and the buddy's page tips all read from here. Adding a page
// is one entry below plus its render branch in ConversationPane (the props each
// view needs differ too much to share one call).
//
// Chats (channel, contact, contact-info) are not pages: they are resolved from
// data and keep their own routes in utils/urlHash.

/** Conversation types that are pages (everything but the chat types). */
export type PageType = Exclude<Conversation['type'], 'channel' | 'contact' | 'contact-info'>;

/**
 * Sidebar groups, in display order. The sidebar's Tools section, its rail and
 * the command palette all show pages under these groups.
 */
export const NAV_GROUPS = [
  'chat-tools',
  'map',
  'monitor',
  'packets',
  'network',
  'protect',
  'library',
] as const;
export type NavGroupId = (typeof NAV_GROUPS)[number];

/** i18n key of each group heading. */
export const NAV_GROUP_TITLE_KEYS: Record<NavGroupId, string> = {
  'chat-tools': 'nav_group_chat_tools',
  map: 'nav_group_map',
  monitor: 'nav_group_monitor',
  packets: 'nav_group_packets',
  network: 'nav_group_network',
  protect: 'nav_group_protect',
  library: 'nav_group_library',
};

/** Icon of each group in the collapsed sidebar; none is also a page's icon. */
export const NAV_GROUP_ICONS: Record<NavGroupId, LucideIcon> = {
  'chat-tools': MessageSquareText,
  map: MapPinned,
  monitor: ChartNoAxesColumn,
  packets: Package,
  network: Server,
  protect: Shield,
  library: LibraryBig,
};

/** A feature switch a page depends on; the page is only offered while it is on. */
export type FeatureGate = 'spamGuard' | 'wardrive';
export interface NavFeatures {
  spamGuardEnabled: boolean;
  wardriveEnabled: boolean;
}

/** What a hash resolves to: the conversation id plus map focus extras. */
export interface ParsedPageRoute {
  /** Conversation id (for most pages the same as the page type). */
  name: string;
  mapFocusKey?: string;
  mapFocusLatLon?: [number, number];
  mapWalkKey?: string;
}

interface PageSubRoute {
  /** Hash prefix without `#`, e.g. `snmp/`. */
  prefix: string;
  /** Parse the part after the prefix. Null means the hash names no page. */
  parse: (rest: string) => ParsedPageRoute | null;
}

/**
 * Sidebar and palette key of a page. Usually the page type; kept separate
 * because stored sidebar orders (`sidebar_tool_order`, `sidebar_hidden`) use
 * these keys. `cracker` is the Channel Finder panel toggle, not a page.
 */
export type SidebarToolKey =
  | 'my-node'
  | 'mesh-health'
  | 'watches'
  | 'event-log'
  | 'mesh-discovery'
  | 'snmp'
  | 'lan-scan'
  | 'lan-observers'
  | 'fleet'
  | 'spam-guard'
  | 'wardrive'
  | 'performance'
  | 'soundscape'
  | 'cockpit'
  | 'raw'
  | 'map'
  | 'visualizer'
  | 'trace'
  | 'search'
  | 'mentions'
  | 'bookmarks'
  | 'meshdeck'
  | 'dashboards'
  | 'contacts'
  | 'channel-registry'
  | 'cracker'
  | 'knowledge-base'
  | 'manual';

export interface PageDef {
  type: PageType;
  /** Sidebar/palette key; null for a page with no menu entry (link detail). */
  navKey: Exclude<SidebarToolKey, 'cracker'> | null;
  /** Conversation id opened from the menu. */
  defaultId: string;
  /** Primary hash (without `#`) of `defaultId`; null when the page has no bare hash. */
  hash: string | null;
  /** Older or extra exact hashes, mapped to the conversation id they open. */
  aliases?: Record<string, string>;
  /** Hashes with a parameter (`snmp/<key>`, `map/focus/<key>`, ...). */
  subRoutes?: PageSubRoute[];
  /** Hash for a conversation of this page; default `#<hash>`. */
  toHash?: (conv: Conversation) => string;
  /** The one name of the page: sidebar, palette, page header. */
  titleKey: string;
  icon: LucideIcon;
  group: NavGroupId | null;
  gate?: FeatureGate;
  /** The menu entry stays current on every id of the page (sub-pages). */
  activeOnAnyId?: boolean;
  /** "Reopen last conversation" may land on this page after a reload. */
  restoreOnReload?: boolean;
  /** i18n key of the buddy tip said the first time the page opens. */
  tipKey?: string;
  /** User Guide section id behind the buddy's "Help for this page". */
  helpSection?: string;
  /**
   * The page may show while the viewpoint is an observer or Merged: it takes the
   * viewpoint into account itself (its own tabs may still wrap themselves in
   * OwnRadioOnly), or it has nothing of our own radio to show. Without it a notice
   * takes the place of the page then.
   */
  viewpoints?: true;
  /**
   * The page's main view, lazy-loaded. ConversationPane renders it (and any
   * sub-views it has). Packets and Trace are left out: they load with the app.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component?: LazyExoticComponent<ComponentType<any>>;
}

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** Id route: `<prefix><id>`, falling back to the list id when empty. */
const idRoute = (prefix: string, fallback: string, accept?: (id: string) => boolean) => ({
  prefix,
  parse: (rest: string): ParsedPageRoute => {
    const id = decode(rest);
    return { name: id && (!accept || accept(id)) ? id : fallback };
  },
});

// Lazy views. A named export needs the `.then` wrap; `lazy` wants a default.
const MapView = lazy(() => import('../components/MapView').then((m) => ({ default: m.MapView })));
const VisualizerView = lazy(() =>
  import('../components/VisualizerView').then((m) => ({ default: m.VisualizerView }))
);
const ChannelRegistryView = lazy(() => import('../components/ChannelRegistryView'));
const MeshHealthView = lazy(() =>
  import('../components/MeshHealthView').then((m) => ({ default: m.MeshHealthView }))
);
const WatchesView = lazy(() =>
  import('../components/WatchesView').then((m) => ({ default: m.WatchesView }))
);
const EventLogView = lazy(() =>
  import('../components/eventLog/EventLogView').then((m) => ({ default: m.EventLogView }))
);
const SpamGuardView = lazy(() =>
  import('../components/SpamGuardView').then((m) => ({ default: m.SpamGuardView }))
);
const MeshDeckView = lazy(() =>
  import('../components/meshdeck/MeshDeckView').then((m) => ({ default: m.MeshDeckView }))
);
const DashboardsListView = lazy(() =>
  import('../components/dashboards/DashboardsListView').then((m) => ({
    default: m.DashboardsListView,
  }))
);
const DashboardView = lazy(() =>
  import('../components/dashboards/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const MentionsView = lazy(() =>
  import('../components/MentionsView').then((m) => ({ default: m.MentionsView }))
);
const BookmarksView = lazy(() =>
  import('../components/BookmarksView').then((m) => ({ default: m.BookmarksView }))
);
const LanScanView = lazy(() =>
  import('../components/LanScanView').then((m) => ({ default: m.LanScanView }))
);
const LanObserversView = lazy(() =>
  import('../components/lanObservers/LanObserversView').then((m) => ({
    default: m.LanObserversView,
  }))
);
const WardrivePage = lazy(() =>
  import('../components/WardrivePage').then((m) => ({ default: m.WardrivePage }))
);
const PerformanceView = lazy(() =>
  import('../components/PerformanceView').then((m) => ({ default: m.PerformanceView }))
);
const SoundscapeView = lazy(() =>
  import('../components/SoundscapeView').then((m) => ({ default: m.SoundscapeView }))
);
const CockpitPage = lazy(() => import('../cockpit/CockpitPage'));
const MeshDiscoveryView = lazy(() =>
  import('../components/MeshDiscoveryView').then((m) => ({ default: m.MeshDiscoveryView }))
);
const SnmpView = lazy(() =>
  import('../components/SnmpView').then((m) => ({ default: m.SnmpView }))
);
const FleetView = lazy(() =>
  import('../components/FleetView').then((m) => ({ default: m.FleetView }))
);
const ManualView = lazy(() =>
  import('../components/ManualView').then((m) => ({ default: m.ManualView }))
);
const KnowledgeBaseView = lazy(() =>
  import('../components/KnowledgeBaseView').then((m) => ({ default: m.KnowledgeBaseView }))
);
const ContactsView = lazy(() => import('../components/contacts/ContactsView'));
const LinkDetailView = lazy(() =>
  import('../components/LinkDetailView').then((m) => ({ default: m.LinkDetailView }))
);

/** The lazy views ConversationPane renders, by name. */
export const PAGE_VIEWS = {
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
};

/** Fleet ids that open a page of their own besides one asset. */
const FLEET_PAGES = new Set(['new', 'templates', 'onboard']);

/**
 * Every page, in default menu order (grouped). The order is also the default
 * tool order of the sidebar; a stored custom order wins within each group.
 */
export const PAGE_LIST: readonly PageDef[] = [
  // Chat tools
  {
    type: 'search',
    navKey: 'search',
    defaultId: 'search',
    hash: 'search',
    titleKey: 'nav_message_search',
    icon: Search,
    group: 'chat-tools',
    viewpoints: true,
    tipKey: 'buddy_tip_search',
    helpSection: 'tools',
  },
  {
    type: 'mentions',
    navKey: 'mentions',
    defaultId: 'mentions',
    hash: 'mentions',
    titleKey: 'nav_mentions',
    icon: AtSign,
    group: 'chat-tools',
    tipKey: 'buddy_tip_mentions',
    helpSection: 'messaging',
    component: MentionsView,
  },
  {
    type: 'bookmarks',
    navKey: 'bookmarks',
    defaultId: 'bookmarks',
    hash: 'bookmarks',
    titleKey: 'nav_bookmarks',
    icon: Bookmark,
    group: 'chat-tools',
    tipKey: 'buddy_tip_bookmarks',
    helpSection: 'messaging',
    component: BookmarksView,
  },
  {
    type: 'meshdeck',
    navKey: 'meshdeck',
    defaultId: 'meshdeck',
    hash: 'meshdeck',
    titleKey: 'nav_meshdeck',
    icon: Columns3,
    group: 'chat-tools',
    tipKey: 'buddy_tip_meshdeck',
    helpSection: 'messaging',
    component: MeshDeckView,
  },
  // Map
  {
    type: 'map',
    navKey: 'map',
    defaultId: 'map',
    hash: 'map',
    subRoutes: [
      {
        // An arbitrary point: #map/at/<lat>,<lon>
        prefix: 'map/at/',
        parse: (rest) => {
          const [latRaw, lonRaw] = rest.split(',');
          const lat = Number.parseFloat(latRaw);
          const lon = Number.parseFloat(lonRaw);
          return Number.isFinite(lat) && Number.isFinite(lon)
            ? { name: 'map', mapFocusLatLon: [lat, lon] }
            : { name: 'map' };
        },
      },
      {
        // A node: #map/focus/<public key prefix>
        prefix: 'map/focus/',
        parse: (rest) => (rest ? { name: 'map', mapFocusKey: decode(rest) } : { name: 'map' }),
      },
      {
        // Link walk over the map: #map/walk/<public key>
        prefix: 'map/walk/',
        parse: (rest) =>
          /^[0-9a-f]{64}$/i.test(rest)
            ? { name: 'map', mapWalkKey: rest.toLowerCase() }
            : { name: 'map' },
      },
    ],
    toHash: (conv) => {
      if (conv.mapWalkKey) return `#map/walk/${conv.mapWalkKey}`;
      return conv.mapFocusLatLon
        ? `#map/at/${conv.mapFocusLatLon[0]},${conv.mapFocusLatLon[1]}`
        : '#map';
    },
    titleKey: 'nav_node_map',
    icon: Map,
    group: 'map',
    restoreOnReload: true,
    tipKey: 'buddy_tip_map',
    helpSection: 'map',
    component: MapView,
    viewpoints: true,
  },
  {
    type: 'visualizer',
    navKey: 'visualizer',
    defaultId: 'visualizer',
    hash: 'visualizer',
    titleKey: 'nav_mesh_visualizer',
    icon: ChartNetwork,
    group: 'map',
    restoreOnReload: true,
    tipKey: 'buddy_tip_visualizer',
    helpSection: 'tools',
    component: VisualizerView,
  },
  {
    type: 'wardrive',
    navKey: 'wardrive',
    // Tabs: map (#wardrive), reports, drivers. The two pages it replaced
    // (#wardrive-map, #wardrive-reports) keep working as links to their tab.
    defaultId: 'map',
    hash: 'wardrive',
    aliases: {
      'wardrive-map': 'map',
      'wardrive/reports': 'reports',
      'wardrive-reports': 'reports',
      'wardrive/drivers': 'drivers',
    },
    toHash: (conv) =>
      conv.id === 'reports' || conv.id === 'drivers' ? `#wardrive/${conv.id}` : '#wardrive',
    titleKey: 'nav_wardrive',
    icon: Car,
    group: 'map',
    gate: 'wardrive',
    activeOnAnyId: true,
    helpSection: 'tools',
    component: WardrivePage,
  },
  // Monitor
  {
    type: 'node',
    navKey: 'my-node',
    defaultId: 'node',
    hash: 'node',
    titleKey: 'nav_my_node',
    icon: Gauge,
    group: 'monitor',
    tipKey: 'buddy_tip_node',
    helpSection: 'tools',
    // The built-in My Node dashboard.
    component: DashboardView,
  },
  {
    type: 'dashboard',
    navKey: 'dashboards',
    // #dashboards is the list, #dashboard/<id> one dashboard.
    defaultId: 'dashboards',
    hash: 'dashboards',
    subRoutes: [idRoute('dashboard/', 'dashboards')],
    toHash: (conv) =>
      conv.id === 'dashboards' ? '#dashboards' : `#dashboard/${encodeURIComponent(conv.id)}`,
    titleKey: 'nav_dashboards',
    icon: LayoutDashboard,
    group: 'monitor',
    component: DashboardsListView,
  },
  {
    type: 'mesh-health',
    navKey: 'mesh-health',
    // The tab is the id: #mesh-health/<tab>, for Link walk with an optional
    // node (#mesh-health/link-walk/<public key>). Bare #mesh-health opens the tab
    // used last. Mesh Trends became the Trends tab; #mesh-trends opens it.
    defaultId: 'mesh-health',
    hash: 'mesh-health',
    aliases: { 'mesh-trends': 'trends' },
    subRoutes: [idRoute('mesh-health/', 'mesh-health', (id) => meshHealthRoute(id) !== null)],
    toHash: (conv) => (meshHealthRoute(conv.id) ? `#mesh-health/${conv.id}` : '#mesh-health'),
    titleKey: 'nav_mesh_health',
    icon: Activity,
    group: 'monitor',
    activeOnAnyId: true,
    tipKey: 'buddy_tip_mesh_health',
    helpSection: 'tools',
    component: MeshHealthView,
    viewpoints: true,
  },
  {
    type: 'watches',
    navKey: 'watches',
    defaultId: 'watches',
    hash: 'watches',
    titleKey: 'nav_watches',
    icon: Eye,
    group: 'monitor',
    tipKey: 'buddy_tip_watches',
    helpSection: 'tools',
    component: WatchesView,
  },
  {
    type: 'performance',
    navKey: 'performance',
    defaultId: 'performance',
    hash: 'performance',
    titleKey: 'nav_performance',
    icon: Cpu,
    group: 'monitor',
    tipKey: 'buddy_tip_performance',
    helpSection: 'tools',
    component: PerformanceView,
  },
  {
    type: 'soundscape',
    navKey: 'soundscape',
    defaultId: 'soundscape',
    hash: 'soundscape',
    titleKey: 'nav_soundscape',
    icon: AudioLines,
    group: 'monitor',
    component: SoundscapeView,
  },
  {
    type: 'cockpit',
    navKey: 'cockpit',
    defaultId: 'cockpit',
    hash: 'cockpit',
    titleKey: 'nav_cockpit',
    icon: Rocket,
    group: 'monitor',
    helpSection: 'tools',
    component: CockpitPage,
  },
  // Packets
  {
    type: 'raw',
    navKey: 'raw',
    // Packets: the live feed, the stored history and the analyzer as tabs; the
    // tab is the id (#packets, #packets/history, #packets/analyze). The three
    // pages it replaced keep their hashes as links to their tab. The page loads
    // with the app (the live feed); the other tabs load on first open.
    defaultId: 'feed',
    hash: 'packets',
    aliases: {
      raw: 'feed',
      'packets/feed': 'feed',
      'packets/history': 'history',
      'packet-history': 'history',
      'packets/analyze': 'analyze',
      analyze: 'analyze',
    },
    toHash: (conv) =>
      conv.id === 'history' || conv.id === 'analyze' ? `#packets/${conv.id}` : '#packets',
    titleKey: 'nav_packets',
    icon: Logs,
    group: 'packets',
    activeOnAnyId: true,
    restoreOnReload: true,
    tipKey: 'buddy_tip_raw',
    helpSection: 'tools',
    viewpoints: true,
  },
  {
    type: 'trace',
    navKey: 'trace',
    defaultId: 'trace',
    hash: 'trace',
    titleKey: 'nav_trace',
    icon: Cable,
    group: 'packets',
    restoreOnReload: true,
    tipKey: 'buddy_tip_trace',
    helpSection: 'tools',
  },
  {
    type: 'mesh-discovery',
    navKey: 'mesh-discovery',
    defaultId: 'mesh-discovery',
    hash: 'mesh-discovery',
    titleKey: 'nav_mesh_discovery',
    icon: Radar,
    group: 'packets',
    tipKey: 'buddy_tip_mesh_discovery',
    helpSection: 'tools',
    component: MeshDiscoveryView,
  },
  // Network and assets
  {
    type: 'fleet',
    navKey: 'fleet',
    // #fleet is the list; #fleet/<asset id>, #fleet/new, #fleet/templates
    // and #fleet/onboard its sub-pages.
    defaultId: 'fleet',
    hash: 'fleet',
    subRoutes: [idRoute('fleet/', 'fleet', (id) => FLEET_PAGES.has(id) || /^[1-9]\d*$/.test(id))],
    toHash: (conv) => (conv.id === 'fleet' ? '#fleet' : `#fleet/${encodeURIComponent(conv.id)}`),
    titleKey: 'nav_fleet',
    icon: ClipboardList,
    group: 'network',
    activeOnAnyId: true,
    helpSection: 'tools',
    component: FleetView,
  },
  {
    type: 'snmp',
    navKey: 'snmp',
    // #snmp is the overview, #snmp/<public key> the page of one node.
    defaultId: 'snmp',
    hash: 'snmp',
    subRoutes: [idRoute('snmp/', 'snmp')],
    toHash: (conv) => (conv.id === 'snmp' ? '#snmp' : `#snmp/${encodeURIComponent(conv.id)}`),
    titleKey: 'nav_snmp',
    icon: Network,
    group: 'network',
    activeOnAnyId: true,
    tipKey: 'buddy_tip_snmp',
    helpSection: 'tools',
    component: SnmpView,
  },
  {
    type: 'lan-scan',
    navKey: 'lan-scan',
    defaultId: 'lan-scan',
    hash: 'lan-scan',
    titleKey: 'nav_lan_scan',
    icon: Router,
    group: 'network',
    tipKey: 'buddy_tip_lan_scan',
    helpSection: 'tools',
    component: LanScanView,
  },
  {
    type: 'lan-observers',
    navKey: 'lan-observers',
    // #lan-observers is the list; #lan-observers/<public key> is one observer.
    defaultId: 'lan-observers',
    hash: 'lan-observers',
    subRoutes: [idRoute('lan-observers/', 'lan-observers', (id) => /^[0-9a-f]{64}$/.test(id))],
    toHash: (conv) =>
      conv.id === 'lan-observers' ? '#lan-observers' : `#lan-observers/${conv.id}`,
    activeOnAnyId: true,
    titleKey: 'nav_lan_observers',
    icon: Antenna,
    group: 'network',
    tipKey: 'buddy_tip_lan_observers',
    helpSection: 'tools',
    component: LanObserversView,
    viewpoints: true,
  },
  // Protect
  {
    type: 'spam-guard',
    navKey: 'spam-guard',
    defaultId: 'spam-guard',
    hash: 'spam-guard',
    titleKey: 'nav_spam_guard',
    icon: ShieldCheck,
    group: 'protect',
    gate: 'spamGuard',
    component: SpamGuardView,
  },
  // Library
  {
    type: 'contacts',
    navKey: 'contacts',
    defaultId: 'contacts',
    hash: 'contacts',
    titleKey: 'nav_contact_manager',
    icon: BookUser,
    group: 'library',
    tipKey: 'buddy_tip_contacts',
    helpSection: 'contacts-nodes',
    component: ContactsView,
    viewpoints: true,
  },
  {
    type: 'channel-registry',
    navKey: 'channel-registry',
    defaultId: 'channel-registry',
    hash: 'channel-registry',
    titleKey: 'channel_registry_title',
    icon: Library,
    group: 'library',
    tipKey: 'buddy_tip_channel_registry',
    helpSection: 'tools',
    component: ChannelRegistryView,
  },
  {
    type: 'knowledge-base',
    navKey: 'knowledge-base',
    defaultId: 'knowledge-base',
    hash: 'knowledge-base',
    titleKey: 'nav_knowledge_base',
    icon: BookMarked,
    group: 'library',
    tipKey: 'buddy_tip_knowledge_base',
    helpSection: 'tools',
    component: KnowledgeBaseView,
    viewpoints: true,
  },
  {
    type: 'event-log',
    navKey: 'event-log',
    // Tabs: the events (#event-log), the overview chart, the automatic sources and the categories; the tab is the id.
    defaultId: 'event-log',
    hash: 'event-log',
    aliases: {
      'event-log/overview': 'overview',
      'event-log/categories': 'categories',
      'event-log/sources': 'sources',
    },
    toHash: (conv) =>
      ['overview', 'categories', 'sources'].includes(conv.id)
        ? `#event-log/${conv.id}`
        : '#event-log',
    titleKey: 'nav_event_log',
    icon: Flag,
    group: 'library',
    activeOnAnyId: true,
    tipKey: 'buddy_tip_event_log',
    helpSection: 'tools',
    component: EventLogView,
  },
  {
    type: 'manual',
    navKey: 'manual',
    defaultId: 'manual',
    hash: 'manual',
    titleKey: 'nav_user_guide',
    icon: BookOpen,
    group: 'library',
    tipKey: 'buddy_tip_manual',
    component: ManualView,
    viewpoints: true,
  },
  // No menu entry: reached from links inside other pages.
  {
    type: 'link',
    navKey: null,
    // #link/<public key A>/<public key B>; the conversation id is `a~b`.
    defaultId: '',
    hash: null,
    subRoutes: [
      {
        prefix: 'link/',
        parse: (rest) => {
          const [a, b] = rest.split('/');
          return a && b ? { name: `${decode(a)}~${decode(b)}` } : null;
        },
      },
    ],
    toHash: (conv) => {
      const [a, b] = conv.id.split('~');
      return `#link/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
    },
    titleKey: 'nav_link',
    icon: Link2,
    group: null,
    component: LinkDetailView,
    viewpoints: true,
  },
];

/** Pages by type. */
export const PAGES = Object.fromEntries(PAGE_LIST.map((p) => [p.type, p])) as Record<
  PageType,
  PageDef
>;

export function isPageType(type: string): type is PageType {
  return Object.prototype.hasOwnProperty.call(PAGES, type);
}

/** The Channel Finder: a panel toggle that sits in the menu like a page. */
export const CHANNEL_FINDER_ENTRY = {
  key: 'cracker' as const,
  icon: LockOpen,
  group: 'library' as NavGroupId,
  /** Shown in the Customize list and on the rail. */
  titleKey: 'nav_show_channel_finder',
  /** Label while the panel is open. */
  hideTitleKey: 'nav_hide_channel_finder',
};

/** One menu entry: a page, or the Channel Finder toggle. */
export type NavEntry =
  | { kind: 'page'; key: SidebarToolKey; group: NavGroupId; page: PageDef }
  | { kind: 'channel-finder'; key: 'cracker'; group: NavGroupId };

/** Menu entries in default order. The Channel Finder sits after Channel Registry. */
export const NAV_ENTRIES: readonly NavEntry[] = PAGE_LIST.flatMap((page): NavEntry[] => {
  if (!page.navKey || !page.group) return [];
  const entry: NavEntry = { kind: 'page', key: page.navKey, group: page.group, page };
  return page.type === 'channel-registry'
    ? [entry, { kind: 'channel-finder', key: 'cracker', group: CHANNEL_FINDER_ENTRY.group }]
    : [entry];
});

export const NAV_ENTRY_BY_KEY = Object.fromEntries(
  NAV_ENTRIES.map((entry) => [entry.key, entry])
) as Record<SidebarToolKey, NavEntry>;

/** Default tool order (the stored `sidebar_tool_order` is reconciled against it). */
export const ALL_TOOL_KEYS: SidebarToolKey[] = NAV_ENTRIES.map((entry) => entry.key);

/** i18n key of a menu entry's name. */
export function navEntryTitleKey(key: SidebarToolKey): string {
  const entry = NAV_ENTRY_BY_KEY[key];
  return entry.kind === 'page' ? entry.page.titleKey : CHANNEL_FINDER_ENTRY.titleKey;
}

export function navEntryIcon(key: SidebarToolKey): LucideIcon {
  const entry = NAV_ENTRY_BY_KEY[key];
  return entry.kind === 'page' ? entry.page.icon : CHANNEL_FINDER_ENTRY.icon;
}

/** A tool that belongs to a switched-off feature is not offered at all. */
export function isToolAvailable(key: SidebarToolKey, features: NavFeatures): boolean {
  const entry = NAV_ENTRY_BY_KEY[key];
  if (entry?.kind !== 'page' || !entry.page.gate) return true;
  return entry.page.gate === 'spamGuard' ? features.spamGuardEnabled : features.wardriveEnabled;
}

/**
 * Split an ordered list of tool keys into groups (`groupOrder`, NAV_GROUPS by
 * default), keeping the list's order inside each group. Empty groups are left out.
 */
export function groupToolKeys(
  keys: readonly SidebarToolKey[],
  groupOrder: readonly NavGroupId[] = NAV_GROUPS
): { group: NavGroupId; keys: SidebarToolKey[] }[] {
  return groupOrder
    .map((group) => ({
      group,
      keys: keys.filter((key) => NAV_ENTRY_BY_KEY[key]?.group === group),
    }))
    .filter((g) => g.keys.length > 0);
}

/**
 * Put a reordered group back into the full tool order: the group's keys take
 * the slots its keys had, so other groups keep their places.
 */
export function replaceGroupOrder(
  order: readonly SidebarToolKey[],
  group: NavGroupId,
  groupOrder: readonly SidebarToolKey[]
): SidebarToolKey[] {
  const queue = [...groupOrder];
  return order.map((key) =>
    NAV_ENTRY_BY_KEY[key]?.group === group ? (queue.shift() ?? key) : key
  );
}

/**
 * The conversation a page opens with. `t` gives the page its name; the id
 * defaults to the page's menu id.
 */
export function pageConversation(
  type: PageType,
  t: (key: string) => string,
  id: string = PAGES[type].defaultId
): Conversation {
  return { type, id, name: t(PAGES[type].titleKey) };
}

/**
 * The page may show while the viewpoint is not our own radio; see PageDef.viewpoints. Of
 * the chats only channels: observers' direct messages are not read.
 */
export function supportsViewpoints(type: string | null | undefined, snmpOnly = false): boolean {
  if (snmpOnly) return type != null && SNMP_ONLY_PAGES.has(type);
  if (type === 'channel') return true;
  return type != null && isPageType(type) && PAGES[type].viewpoints === true;
}

/**
 * What a viewpoint of an SNMP-only node can show: Mesh Health (its Trends tab has the
 * node's values), the User Guide and Knowledge base, and the LAN Observers page, which
 * shows the observers' data whatever the viewpoint is.
 */
const SNMP_ONLY_PAGES: ReadonlySet<string> = new Set([
  'mesh-health',
  'lan-observers',
  'knowledge-base',
  'manual',
]);

/** True when `conv` is the page (or a sub-page of it) a menu entry opens. */
export function isPageActive(page: PageDef, conv: Conversation | null | undefined): boolean {
  if (!conv || conv.type !== page.type) return false;
  return page.activeOnAnyId === true || conv.id === page.defaultId;
}

/** Resolve a hash (without `#`) to a page route, or null when it names no page. */
export function parsePageHash(hash: string): (ParsedPageRoute & { type: PageType }) | null {
  for (const page of PAGE_LIST) {
    if (page.hash !== null && hash === page.hash) return { type: page.type, name: page.defaultId };
    const aliasId = page.aliases?.[hash];
    if (aliasId !== undefined) return { type: page.type, name: aliasId };
  }
  for (const page of PAGE_LIST) {
    for (const sub of page.subRoutes ?? []) {
      if (hash.startsWith(sub.prefix)) {
        const route = sub.parse(hash.slice(sub.prefix.length));
        return route ? { type: page.type, ...route } : null;
      }
    }
  }
  return null;
}

/** Hash (with `#`) of a page conversation. */
export function pageHash(conv: Conversation & { type: PageType }): string {
  const page = PAGES[conv.type];
  return page.toHash ? page.toHash(conv) : `#${page.hash ?? page.type}`;
}
