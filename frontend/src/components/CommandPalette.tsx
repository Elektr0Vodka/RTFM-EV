import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AtSign,
  AudioLines,
  BookMarked,
  Bookmark,
  BookOpen,
  Cable,
  Car,
  ChartNetwork,
  ClipboardList,
  Columns3,
  Cpu,
  Gauge,
  Hash,
  History,
  LayoutDashboard,
  Library,
  LockOpen,
  Logs,
  Map,
  MessageSquare,
  Network,
  Radar,
  Router,
  ScanSearch,
  Search,
  ShieldCheck,
  Star,
  TrendingUp,
  User,
  Waypoints,
} from 'lucide-react';

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from './ui/command';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';
import { getContactDisplayName } from '../utils/pubkey';
import {
  SETTINGS_SECTION_ORDER,
  SETTINGS_SECTION_ICONS,
  settingsSectionLabel,
  type SettingsSection,
} from './settings/settingsConstants';
import type { Channel, Contact, Conversation } from '../types';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM } from '../types';
import { useT, type TFn } from '../i18n';
import { COMMAND_PALETTE_OPEN_EVENT } from '../utils/commandPalette';
import { ALL_TOOL_KEYS, isToolAvailable, type SidebarToolKey } from '../utils/sidebarLayout';

const MAX_PER_GROUP = 8;

interface CommandPaletteProps {
  contacts: Contact[];
  channels: Channel[];
  onSelectConversation: (conv: Conversation) => void;
  onOpenSettings: (section: SettingsSection) => void;
  /** Channel Finder is a panel, not a page: its entry toggles it. */
  showCracker: boolean;
  onToggleCracker: () => void;
  isOpenHop?: boolean;
  isWardrive?: boolean;
  spamGuardEnabled?: boolean;
}

interface Searchable {
  searchText: string;
  keyText?: string;
}

interface SearchableContact extends Searchable {
  contact: Contact;
  displayName: string;
}

interface SearchableChannel extends Searchable {
  channel: Channel;
}

interface ToolItem extends Searchable {
  key: SidebarToolKey;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  /** The page to open; null for the Channel Finder toggle. */
  target: Pick<Conversation, 'type' | 'id'> | null;
}

interface SettingItem extends Searchable {
  section: SettingsSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

// One entry per sidebar tool. The Record type makes a new tool key a type error
// here until the palette lists it too. Names match the sidebar rows.
const TOOL_DEFS: Record<
  SidebarToolKey,
  { labelKey: string; icon: ToolItem['icon']; target: ToolItem['target'] }
> = {
  'my-node': { labelKey: 'nav_my_node', icon: Gauge, target: { type: 'node', id: 'node' } },
  dashboards: {
    labelKey: 'nav_dashboards',
    icon: LayoutDashboard,
    target: { type: 'dashboard', id: 'dashboards' },
  },
  'mesh-health': {
    labelKey: 'nav_mesh_health',
    icon: Activity,
    target: { type: 'mesh-health', id: 'mesh-health' },
  },
  'mesh-trends': {
    labelKey: 'nav_mesh_trends',
    icon: TrendingUp,
    target: { type: 'mesh-trends', id: 'mesh-trends' },
  },
  'mesh-discovery': {
    labelKey: 'nav_mesh_discovery',
    icon: Radar,
    target: { type: 'mesh-discovery', id: 'mesh-discovery' },
  },
  snmp: { labelKey: 'nav_snmp', icon: Network, target: { type: 'snmp', id: 'snmp' } },
  'lan-scan': {
    labelKey: 'nav_lan_scan',
    icon: Router,
    target: { type: 'lan-scan', id: 'lan-scan' },
  },
  fleet: { labelKey: 'nav_fleet', icon: ClipboardList, target: { type: 'fleet', id: 'fleet' } },
  'spam-guard': {
    labelKey: 'nav_spam_guard',
    icon: ShieldCheck,
    target: { type: 'spam-guard', id: 'spam-guard' },
  },
  wardrive: { labelKey: 'nav_wardrive', icon: Car, target: { type: 'wardrive', id: 'map' } },
  performance: {
    labelKey: 'nav_performance',
    icon: Cpu,
    target: { type: 'performance', id: 'performance' },
  },
  soundscape: {
    labelKey: 'nav_soundscape',
    icon: AudioLines,
    target: { type: 'soundscape', id: 'soundscape' },
  },
  raw: { labelKey: 'nav_packet_feed', icon: Logs, target: { type: 'raw', id: 'raw' } },
  'packet-history': {
    labelKey: 'nav_packet_history',
    icon: History,
    target: { type: 'packet-history', id: 'packet-history' },
  },
  analyze: {
    labelKey: 'nav_analyze_packet',
    icon: ScanSearch,
    target: { type: 'analyze', id: 'analyze' },
  },
  map: { labelKey: 'nav_node_map', icon: Map, target: { type: 'map', id: 'map' } },
  visualizer: {
    labelKey: 'nav_mesh_visualizer',
    icon: ChartNetwork,
    target: { type: 'visualizer', id: 'visualizer' },
  },
  trace: { labelKey: 'nav_trace', icon: Cable, target: { type: 'trace', id: 'trace' } },
  search: {
    labelKey: 'nav_message_search',
    icon: Search,
    target: { type: 'search', id: 'search' },
  },
  mentions: {
    labelKey: 'nav_mentions',
    icon: AtSign,
    target: { type: 'mentions', id: 'mentions' },
  },
  bookmarks: {
    labelKey: 'nav_bookmarks',
    icon: Bookmark,
    target: { type: 'bookmarks', id: 'bookmarks' },
  },
  meshdeck: {
    labelKey: 'nav_meshdeck',
    icon: Columns3,
    target: { type: 'meshdeck', id: 'meshdeck' },
  },
  'channel-registry': {
    labelKey: 'channel_registry_title',
    icon: Library,
    target: { type: 'channel-registry', id: 'channel-registry' },
  },
  cracker: { labelKey: 'nav_show_channel_finder', icon: LockOpen, target: null },
  'knowledge-base': {
    labelKey: 'nav_knowledge_base',
    icon: BookMarked,
    target: { type: 'knowledge-base', id: 'knowledge-base' },
  },
  manual: { labelKey: 'nav_user_guide', icon: BookOpen, target: { type: 'manual', id: 'manual' } },
};

function buildToolItems(
  t: TFn,
  showCracker: boolean,
  features: { spamGuardEnabled: boolean; wardriveEnabled: boolean }
): ToolItem[] {
  return ALL_TOOL_KEYS.filter((key) => isToolAvailable(key, features)).map((key) => {
    const { labelKey, icon, target } = TOOL_DEFS[key];
    const name = t(key === 'cracker' && showCracker ? 'nav_hide_channel_finder' : labelKey);
    return { key, name, icon, target, searchText: name.toLowerCase() };
  });
}

function buildSettingItems(t: TFn, isOpenHop: boolean, isWardrive: boolean): SettingItem[] {
  return SETTINGS_SECTION_ORDER.filter(
    (section) => (section !== 'openhop' || isOpenHop) && (section !== 'wardrive' || isWardrive)
  ).map((section) => {
    const label = settingsSectionLabel(section, t);
    return {
      section,
      label,
      icon: SETTINGS_SECTION_ICONS[section],
      searchText: `settings ${label}`.toLowerCase(),
    };
  });
}

function fuzzyMatch(text: string, query: string): boolean {
  let qi = 0;
  for (let ti = 0; ti < text.length && qi < query.length; ti++) {
    if (text[ti] === query[qi]) qi++;
  }
  return qi === query.length;
}

function filterList<T extends Searchable>(items: T[], query: string, limit = MAX_PER_GROUP): T[] {
  if (!query) return items.slice(0, limit);
  const results: T[] = [];
  for (const item of items) {
    const nameMatch = fuzzyMatch(item.searchText, query);
    const keyMatch = item.keyText ? item.keyText.startsWith(query) : false;
    if (nameMatch || keyMatch) {
      results.push(item);
      if (results.length >= limit) break;
    }
  }
  return results;
}

export function CommandPalette({
  contacts,
  channels,
  onSelectConversation,
  onOpenSettings,
  showCracker,
  onToggleCracker,
  isOpenHop = false,
  isWardrive = false,
  spamGuardEnabled = false,
}: CommandPaletteProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const toolItems = useMemo(
    () => buildToolItems(t, showCracker, { spamGuardEnabled, wardriveEnabled: isWardrive }),
    [t, showCracker, spamGuardEnabled, isWardrive]
  );
  const settingItems = useMemo(
    () => buildSettingItems(t, isOpenHop, isWardrive),
    [t, isOpenHop, isWardrive]
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    const onOpenRequest = () => setOpen(true);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpenRequest);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpenRequest);
    };
  }, []);

  const select = useCallback((action: () => void) => {
    setOpen(false);
    action();
  }, []);

  const {
    favContacts,
    favRepeaters,
    favRooms,
    regularContacts,
    repeaters,
    rooms,
    favChannels,
    regularChannels,
  } = useMemo(() => {
    const fc: SearchableContact[] = [];
    const fr: SearchableContact[] = [];
    const frm: SearchableContact[] = [];
    const rc: SearchableContact[] = [];
    const rp: SearchableContact[] = [];
    const rm: SearchableContact[] = [];
    for (const c of contacts) {
      const displayName = getContactDisplayName(c.name, c.public_key, c.last_advert);
      const entry: SearchableContact = {
        contact: c,
        displayName,
        searchText: displayName.toLowerCase(),
        keyText: c.public_key.toLowerCase(),
      };
      if (c.type === CONTACT_TYPE_REPEATER) {
        (c.favorite ? fr : rp).push(entry);
      } else if (c.type === CONTACT_TYPE_ROOM) {
        (c.favorite ? frm : rm).push(entry);
      } else {
        (c.favorite ? fc : rc).push(entry);
      }
    }
    const fch: SearchableChannel[] = [];
    const rch: SearchableChannel[] = [];
    for (const ch of channels) {
      const entry: SearchableChannel = {
        channel: ch,
        searchText: ch.name.toLowerCase(),
        keyText: ch.key.toLowerCase(),
      };
      (ch.favorite ? fch : rch).push(entry);
    }
    return {
      favContacts: fc,
      favRepeaters: fr,
      favRooms: frm,
      regularContacts: rc,
      repeaters: rp,
      rooms: rm,
      favChannels: fch,
      regularChannels: rch,
    };
  }, [contacts, channels]);

  const lq = query.toLowerCase();
  // Tools and settings sections are short, fixed lists: never cut them off.
  const fTools = filterList(toolItems, lq, Infinity);
  const fSettings = filterList(settingItems, lq, Infinity);
  const fFavContacts = filterList(favContacts, lq);
  const fFavRepeaters = filterList(favRepeaters, lq);
  const fFavRooms = filterList(favRooms, lq);
  const fFavChannels = filterList(favChannels, lq);
  const fContacts = filterList(regularContacts, lq);
  const fRepeaters = filterList(repeaters, lq);
  const fRooms = filterList(rooms, lq);
  const fChannels = filterList(regularChannels, lq);

  const totalResults =
    fTools.length +
    fSettings.length +
    fFavContacts.length +
    fFavRepeaters.length +
    fFavRooms.length +
    fFavChannels.length +
    fContacts.length +
    fRepeaters.length +
    fRooms.length +
    fChannels.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setQuery('');
      }}
    >
      <DialogContent className="overflow-hidden p-0 shadow-lg" hideCloseButton>
        <DialogTitle className="sr-only">{t('command_palette_title')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('command_palette_description')}
        </DialogDescription>
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t('command_jump_to_placeholder')}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {totalResults === 0 && <CommandEmpty>{t('command_no_results')}</CommandEmpty>}

            {fTools.length > 0 && (
              <CommandGroup heading={t('nav_tools_heading')}>
                {fTools.map((tool) => (
                  <CommandItem
                    key={tool.key}
                    onSelect={() =>
                      select(() =>
                        tool.target
                          ? onSelectConversation({ ...tool.target, name: tool.name })
                          : onToggleCracker()
                      )
                    }
                  >
                    <tool.icon className="text-muted-foreground" />
                    <span>{tool.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {fSettings.length > 0 && (
              <CommandGroup heading={t('nav_settings_heading')}>
                {fSettings.map((item) => (
                  <CommandItem
                    key={item.section}
                    onSelect={() => select(() => onOpenSettings(item.section))}
                  >
                    <item.icon className="text-muted-foreground" />
                    <span>{item.label}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {fFavContacts.length > 0 && (
              <ContactGroup
                heading={t('command_group_favorite_contacts')}
                items={fFavContacts}
                icon={User}
                onSelect={select}
                onSelectConversation={onSelectConversation}
                showStar
              />
            )}

            {fFavRepeaters.length > 0 && (
              <ContactGroup
                heading={t('command_group_favorite_repeaters')}
                items={fFavRepeaters}
                icon={Waypoints}
                onSelect={select}
                onSelectConversation={onSelectConversation}
                showStar
              />
            )}

            {fFavRooms.length > 0 && (
              <ContactGroup
                heading={t('nav_favorite_room_servers')}
                items={fFavRooms}
                icon={MessageSquare}
                onSelect={select}
                onSelectConversation={onSelectConversation}
                showStar
              />
            )}

            {fFavChannels.length > 0 && (
              <CommandGroup heading={t('command_group_favorite_channels')}>
                {fFavChannels.map(({ channel: ch }) => (
                  <CommandItem
                    key={ch.key}
                    onSelect={() =>
                      select(() =>
                        onSelectConversation({ type: 'channel', id: ch.key, name: ch.name })
                      )
                    }
                  >
                    <Hash className="text-muted-foreground" />
                    <span>{ch.name}</span>
                    <Star className="ml-auto h-3 w-3 text-favorite" />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}

            {fContacts.length > 0 && (
              <ContactGroup
                heading={t('nav_contacts_heading')}
                items={fContacts}
                icon={User}
                onSelect={select}
                onSelectConversation={onSelectConversation}
              />
            )}

            {fRepeaters.length > 0 && (
              <ContactGroup
                heading={t('nav_repeaters_heading')}
                items={fRepeaters}
                icon={Waypoints}
                onSelect={select}
                onSelectConversation={onSelectConversation}
              />
            )}

            {fRooms.length > 0 && (
              <ContactGroup
                heading={t('command_group_rooms')}
                items={fRooms}
                icon={MessageSquare}
                onSelect={select}
                onSelectConversation={onSelectConversation}
              />
            )}

            {fChannels.length > 0 && (
              <CommandGroup heading={t('nav_channels_heading')}>
                {fChannels.map(({ channel: ch }) => (
                  <CommandItem
                    key={ch.key}
                    onSelect={() =>
                      select(() =>
                        onSelectConversation({ type: 'channel', id: ch.key, name: ch.name })
                      )
                    }
                  >
                    <Hash className="text-muted-foreground" />
                    <span>{ch.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function ContactGroup({
  heading,
  items,
  icon: Icon,
  showStar,
  onSelect,
  onSelectConversation,
}: {
  heading: string;
  items: SearchableContact[];
  icon: React.ComponentType<{ className?: string }>;
  showStar?: boolean;
  onSelect: (action: () => void) => void;
  onSelectConversation: (conv: Conversation) => void;
}) {
  return (
    <CommandGroup heading={heading}>
      {items.map(({ contact: c, displayName }) => (
        <CommandItem
          key={c.public_key}
          onSelect={() =>
            onSelect(() =>
              onSelectConversation({ type: 'contact', id: c.public_key, name: displayName })
            )
          }
        >
          <Icon className="text-muted-foreground" />
          <span>{displayName}</span>
          {showStar && <Star className="ml-auto h-3 w-3 text-favorite" />}
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
