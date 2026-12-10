import { useCallback, useEffect, useMemo, useState } from 'react';
import { Hash, MessageSquare, Star, User, Waypoints } from 'lucide-react';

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
import { resolveToolGroupOrder } from '../utils/sidebarLayout';
import {
  CHANNEL_FINDER_ENTRY,
  NAV_ENTRIES,
  NAV_GROUP_TITLE_KEYS,
  groupToolKeys,
  isToolAvailable,
  navEntryIcon,
  pageConversation,
  type NavFeatures,
  type NavGroupId,
  type PageType,
  type SidebarToolKey,
} from '../navigation/pageRegistry';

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
  /** Stored `sidebar_tool_order`; its group order is followed here too. */
  sidebarToolOrder?: string[];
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
  group: NavGroupId;
  name: string;
  icon: React.ComponentType<{ className?: string }>;
  /** The page to open; null for the Channel Finder toggle. */
  target: PageType | null;
}

interface SettingItem extends Searchable {
  section: SettingsSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

// Pages come from the page registry: the same names, icons and groups as the
// sidebar.
function buildToolItems(t: TFn, showCracker: boolean, features: NavFeatures): ToolItem[] {
  return NAV_ENTRIES.filter((entry) => isToolAvailable(entry.key, features)).map((entry) => {
    const name =
      entry.kind === 'page'
        ? t(entry.page.titleKey)
        : t(showCracker ? CHANNEL_FINDER_ENTRY.hideTitleKey : CHANNEL_FINDER_ENTRY.titleKey);
    return {
      key: entry.key,
      group: entry.group,
      name,
      icon: navEntryIcon(entry.key),
      target: entry.kind === 'page' ? entry.page.type : null,
      searchText: name.toLowerCase(),
    };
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
  sidebarToolOrder,
}: CommandPaletteProps) {
  const t = useT();
  const toolGroupOrder = useMemo(() => resolveToolGroupOrder(sidebarToolOrder), [sidebarToolOrder]);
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
      const displayName = getContactDisplayName(c.name, c.public_key, c.last_advert, c.nickname);
      const entry: SearchableContact = {
        contact: c,
        displayName,
        // The advertised name stays findable when a nickname is shown.
        searchText: (c.nickname && c.name ? `${displayName} ${c.name}` : displayName).toLowerCase(),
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

            {groupToolKeys(
              fTools.map((tool) => tool.key),
              toolGroupOrder
            ).map(({ group, keys }) => (
              <CommandGroup key={group} heading={t(NAV_GROUP_TITLE_KEYS[group])}>
                {fTools
                  .filter((tool) => keys.includes(tool.key))
                  .map((tool) => (
                    <CommandItem
                      key={tool.key}
                      onSelect={() =>
                        select(() =>
                          tool.target
                            ? onSelectConversation(pageConversation(tool.target, t))
                            : onToggleCracker()
                        )
                      }
                    >
                      <tool.icon className="text-muted-foreground" />
                      <span>{tool.name}</span>
                    </CommandItem>
                  ))}
              </CommandGroup>
            ))}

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
