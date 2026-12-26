// Short conversation lists for places with no room for the full sidebar: the
// collapsed sidebar rail and the phone "Switch chat" sheet. Both show the
// user's favourites first, then the most recent other conversations.
//
// The lists follow the sidebar's own settings where they apply: blocked
// contacts are left out, a hidden Favorites section or favourite group hides
// those favourites (the sidebar shows them nowhere else either), favourite
// groups keep their Favorites Order and per-group sort order, and a hidden
// Channels or Contacts section keeps its conversations out of the recent list.
import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  type Channel,
  type Contact,
  type SidebarFavoriteSortOrders,
} from '../types';
import { getStateKey, type ConversationTimes } from './conversationState';
import { contactPillFor } from './contactPillPreference';
import { getContactDisplayName } from './pubkey';
import {
  resolveFavoriteSortOrders,
  resolveFavoritesOrder,
  resolveHidden,
  type FavoriteChatGroupKey,
} from './sidebarLayout';
import { nameListed } from './meshNames';

export interface QuickConversation {
  type: 'channel' | 'contact';
  id: string;
  name: string;
  contact?: Contact;
  unreadCount: number;
  isMention: boolean;
  /** Red badge: a mention, or any unread direct message (not a repeater or room). */
  highlight: boolean;
}

export interface QuickConversationLists {
  favorites: QuickConversation[];
  recent: QuickConversation[];
}

export interface QuickConversationInput {
  contacts: Contact[];
  channels: Channel[];
  lastMessageTimes: ConversationTimes;
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  blockedKeys?: string[];
  blockedNames?: string[];
  /** Server-persisted Customize-sidebar values, as the Sidebar receives them. */
  sidebarHidden?: unknown;
  sidebarFavoritesOrder?: unknown;
  sidebarFavoriteSortOrders?: unknown;
  maxFavorites: number;
  maxRecent: number;
}

function contactRecentTime(contact: Contact, times: ConversationTimes): number {
  // Same rule as the sidebar's recency sort: repeaters by when they were last
  // heard, everything else by the last message, falling back to last heard.
  const heard = contact.last_seen || contact.last_advert || 0;
  if (contact.type === CONTACT_TYPE_REPEATER) return heard;
  return times[getStateKey('contact', contact.public_key)] || heard;
}

export function buildQuickConversations(input: QuickConversationInput): QuickConversationLists {
  const {
    contacts,
    channels,
    lastMessageTimes,
    unreadCounts,
    mentions,
    blockedKeys = [],
    blockedNames = [],
  } = input;
  const hidden = resolveHidden(input.sidebarHidden);
  const favoritesOrder = resolveFavoritesOrder(input.sidebarFavoritesOrder);
  const sortOrders: SidebarFavoriteSortOrders = resolveFavoriteSortOrders(
    input.sidebarFavoriteSortOrders
  );
  const hiddenSections = new Set<string>(hidden.sections);
  const hiddenFavoriteGroups = new Set<string>(hidden.favorites);

  const isBlocked = (c: Contact) =>
    blockedKeys.includes(c.public_key.toLowerCase()) || nameListed(blockedNames, c.name);

  const channelEntry = (channel: Channel): QuickConversation => {
    const key = getStateKey('channel', channel.key);
    const unreadCount = channel.muted ? 0 : unreadCounts[key] || 0;
    const isMention = channel.muted ? false : !!mentions[key];
    return {
      type: 'channel',
      id: channel.key,
      name: channel.name,
      unreadCount,
      isMention,
      highlight: isMention,
    };
  };
  const contactEntry = (contact: Contact): QuickConversation => {
    const key = getStateKey('contact', contact.public_key);
    const unreadCount = unreadCounts[key] || 0;
    const isMention = !!mentions[key];
    const groupChat = contact.type === CONTACT_TYPE_REPEATER || contact.type === CONTACT_TYPE_ROOM;
    return {
      type: 'contact',
      id: contact.public_key,
      name: getContactDisplayName(
        contact.name,
        contact.public_key,
        contact.last_advert,
        contact.nickname
      ),
      contact,
      unreadCount,
      isMention,
      highlight: isMention || (!groupChat && unreadCount > 0),
    };
  };

  // Deduplicate the same way the sidebar does: channels by key, contacts by
  // public key (skipping empty keys).
  const seenChannels = new Set<string>();
  const uniqueChannels = channels.filter((c) => {
    if (seenChannels.has(c.key)) return false;
    seenChannels.add(c.key);
    return true;
  });
  const seenContacts = new Set<string>();
  const uniqueContacts = contacts.filter((c) => {
    if (!c.public_key || seenContacts.has(c.public_key) || isBlocked(c)) return false;
    seenContacts.add(c.public_key);
    return true;
  });

  // Favourites, grouped and ordered like the sidebar's Favorites section.
  type Fav = { group: FavoriteChatGroupKey; time: number; entry: QuickConversation };
  const favs: Fav[] = [];
  for (const channel of uniqueChannels) {
    if (!channel.favorite) continue;
    favs.push({
      group: 'channels',
      time: lastMessageTimes[getStateKey('channel', channel.key)] || 0,
      entry: channelEntry(channel),
    });
  }
  for (const contact of uniqueContacts) {
    if (!contact.favorite) continue;
    favs.push({
      group: contactPillFor(contact),
      time: contactRecentTime(contact, lastMessageTimes),
      entry: contactEntry(contact),
    });
  }
  const favorites: QuickConversation[] = [];
  if (!hiddenSections.has('favorites')) {
    for (const group of favoritesOrder) {
      // Favorite menu entries are not conversations.
      if (group === 'tools' || hiddenFavoriteGroups.has(group)) continue;
      const items = favs.filter((f) => f.group === group);
      items.sort((a, b) => {
        if (sortOrders[group] !== 'alpha') {
          if (a.time && b.time && a.time !== b.time) return b.time - a.time;
          if (a.time && !b.time) return -1;
          if (!a.time && b.time) return 1;
        }
        return a.entry.name.localeCompare(b.entry.name);
      });
      favorites.push(...items.map((f) => f.entry));
    }
  }

  // Recent: other conversations with at least one message, newest first.
  // Muted channels stay out; they would crowd the short list with traffic the
  // user chose to ignore.
  type Recent = { time: number; entry: QuickConversation };
  const recents: Recent[] = [];
  if (!hiddenSections.has('channels')) {
    for (const channel of uniqueChannels) {
      if (channel.favorite || channel.muted) continue;
      const time = lastMessageTimes[getStateKey('channel', channel.key)] || 0;
      if (time > 0) recents.push({ time, entry: channelEntry(channel) });
    }
  }
  if (!hiddenSections.has('contacts')) {
    for (const contact of uniqueContacts) {
      if (contact.favorite) continue;
      const time = lastMessageTimes[getStateKey('contact', contact.public_key)] || 0;
      if (time > 0) recents.push({ time, entry: contactEntry(contact) });
    }
  }
  recents.sort((a, b) => b.time - a.time || a.entry.name.localeCompare(b.entry.name));

  return {
    favorites: favorites.slice(0, Math.max(0, input.maxFavorites)),
    recent: recents.slice(0, Math.max(0, input.maxRecent)).map((r) => r.entry),
  };
}
