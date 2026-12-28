import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  type Channel,
  type Contact,
  type ContactGroup,
  type Conversation,
} from '../types';
import type { SegmentedUnread } from '../components/ui/segmented';
import type { ChatListSort } from './chatListPreference';
import { getStateKey, type ConversationTimes } from './conversationState';
import { contactMatchesQuery, getContactDisplayName } from './pubkey';
import { nameListed } from './meshNames';
import { blockedContactKeys } from './blockedContacts';

/** One conversation in the chat list column. */
export interface ChatListEntry {
  /** State key: `channel-<KEY>` or `contact-<key>`. */
  key: string;
  type: 'channel' | 'contact';
  id: string;
  /** Display name (a contact's nickname first). */
  name: string;
  contact?: Contact;
  channel?: Channel;
  favorite: boolean;
  muted: boolean;
  unreadCount: number;
  isMention: boolean;
  /** Red badge: a mention, or any unread DM (not a repeater or room). */
  highlight: boolean;
  /** Last message time (seconds), 0 when there is none. */
  time: number;
  /** Listed by the Blocked filter only: no preview, time, unread or new mark. */
  blocked?: boolean;
}

export interface ChatListInput {
  contacts: Contact[];
  channels: Channel[];
  lastMessageTimes: ConversationTimes;
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  blockedKeys: string[];
  blockedNames: string[];
}

export interface ChatListPill {
  value: string;
  label: string;
  count: number;
  unread: SegmentedUnread;
}

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' });

/** Every conversation the column can show (not the blocked ones), unsorted. */
export function buildChatListEntries(input: ChatListInput): ChatListEntry[] {
  const { contacts, channels, lastMessageTimes, unreadCounts, mentions } = input;
  const blockedKeys = new Set(input.blockedKeys);
  const entries: ChatListEntry[] = [];
  const seen = new Set<string>();

  for (const channel of channels) {
    const key = getStateKey('channel', channel.key);
    if (seen.has(key)) continue;
    seen.add(key);
    const muted = !!channel.muted;
    const isMention = !muted && !!mentions[key];
    entries.push({
      key,
      type: 'channel',
      id: channel.key,
      name: channel.name,
      channel,
      favorite: !!channel.favorite,
      muted,
      unreadCount: muted ? 0 : unreadCounts[key] || 0,
      isMention,
      highlight: isMention,
      time: lastMessageTimes[key] || 0,
    });
  }

  for (const contact of contacts) {
    if (!contact.public_key) continue;
    if (blockedKeys.has(contact.public_key.toLowerCase())) continue;
    if (nameListed(input.blockedNames, contact.name)) continue;
    const key = getStateKey('contact', contact.public_key);
    if (seen.has(key)) continue;
    seen.add(key);
    const unreadCount = unreadCounts[key] || 0;
    const isMention = !!mentions[key];
    const groupChat = contact.type === CONTACT_TYPE_REPEATER || contact.type === CONTACT_TYPE_ROOM;
    entries.push({
      key,
      type: 'contact',
      id: contact.public_key,
      name: getContactDisplayName(
        contact.name,
        contact.public_key,
        contact.last_advert,
        contact.nickname
      ),
      contact,
      favorite: !!contact.favorite,
      muted: false,
      unreadCount,
      isMention,
      highlight: isMention || (!groupChat && unreadCount > 0),
      time: lastMessageTimes[key] || 0,
    });
  }
  return entries;
}

/**
 * The blocked contacts (by key or by name), for the Blocked filter. Nothing
 * about their messages is carried: no count, mention or time.
 */
export function buildBlockedChatListEntries(
  input: Pick<ChatListInput, 'contacts' | 'blockedKeys' | 'blockedNames'>
): ChatListEntry[] {
  const blocked = blockedContactKeys(input.contacts, input.blockedKeys, input.blockedNames);
  const entries: ChatListEntry[] = [];
  for (const contact of input.contacts) {
    // Each key once; a stored contact without a key has no page to open.
    if (!contact.public_key || !blocked.delete(contact.public_key.toLowerCase())) continue;
    entries.push({
      key: getStateKey('contact', contact.public_key),
      type: 'contact',
      id: contact.public_key,
      name: getContactDisplayName(
        contact.name,
        contact.public_key,
        contact.last_advert,
        contact.nickname
      ),
      contact,
      favorite: !!contact.favorite,
      muted: false,
      unreadCount: 0,
      isMention: false,
      highlight: false,
      time: 0,
      blocked: true,
    });
  }
  return entries;
}

function inGroup(entry: ChatListEntry, group: ContactGroup): boolean {
  if (entry.type === 'channel') return group.channel_keys.includes(entry.id);
  return group.contact_keys.includes(entry.id);
}

/** True when `filter` names a pill that exists ('all' for an unknown group). */
export function resolveChatListFilter(
  filter: string,
  groups: ContactGroup[],
  hasBlocked = false
): string {
  if (filter === 'blocked' && hasBlocked) return filter;
  if (filter === 'all' || filter === 'channels' || filter === 'contacts') return filter;
  if (filter === 'favorites') return filter;
  if (filter.startsWith('group:') && groups.some((g) => `group:${g.id}` === filter)) return filter;
  return 'all';
}

export function matchesChatListFilter(
  entry: ChatListEntry,
  filter: string,
  groups: ContactGroup[]
): boolean {
  switch (filter) {
    case 'channels':
      return entry.type === 'channel';
    case 'contacts':
      return entry.type === 'contact';
    case 'favorites':
      return entry.favorite;
    case 'all':
      return true;
    default: {
      const group = groups.find((g) => `group:${g.id}` === filter);
      return group ? inGroup(entry, group) : true;
    }
  }
}

/** Name, nickname or the start of the key, like the sidebar search. */
export function matchesChatListQuery(entry: ChatListEntry, query: string): boolean {
  if (!query) return true;
  if (entry.type === 'channel') {
    return entry.name.toLowerCase().includes(query) || entry.id.toLowerCase().startsWith(query);
  }
  return entry.contact ? contactMatchesQuery(entry.contact, query) : false;
}

/** When a contact without messages was last heard, for the tail of the recent sort. */
export function chatListHeardTime(entry: ChatListEntry): number {
  return entry.contact ? entry.contact.last_seen || entry.contact.last_advert || 0 : 0;
}

/**
 * Favourites first (a stable partition), then by `sort`: 'recent' puts the
 * newest message first and conversations without messages after them (contacts
 * by when they were last heard); 'name' sorts by display name.
 */
export function sortChatListEntries(entries: ChatListEntry[], sort: ChatListSort): ChatListEntry[] {
  return [...entries].sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    if (sort === 'recent') {
      if (a.time !== b.time) {
        if (!a.time || !b.time) return a.time ? -1 : 1;
        return b.time - a.time;
      }
      if (!a.time) {
        const heard = chatListHeardTime(b) - chatListHeardTime(a);
        if (heard !== 0) return heard;
      }
    }
    return nameCollator.compare(a.name, b.name) || a.key.localeCompare(b.key);
  });
}

function pillUnread(entries: ChatListEntry[]): SegmentedUnread {
  let unread: SegmentedUnread = 'none';
  for (const entry of entries) {
    if (entry.unreadCount <= 0) continue;
    if (entry.highlight) return 'mention';
    unread = 'unread';
  }
  return unread;
}

/** The filter pills with their counts and unread dots (counts follow the search). */
export function buildChatListPills(
  entries: ChatListEntry[],
  groups: ContactGroup[],
  labels: { all: string; channels: string; contacts: string; favorites: string }
): ChatListPill[] {
  const pill = (value: string, label: string): ChatListPill => {
    const members = entries.filter((e) => matchesChatListFilter(e, value, groups));
    return { value, label, count: members.length, unread: pillUnread(members) };
  };
  return [
    pill('all', labels.all),
    pill('channels', labels.channels),
    pill('contacts', labels.contacts),
    pill('favorites', labels.favorites),
    ...groups.map((g) => pill(`group:${g.id}`, g.name)),
  ];
}

/**
 * What the sidebar's "Chats" entry opens: the chat that was open last while it
 * still exists, else the first one in the chat list.
 */
export function resolveChatToOpen(
  input: Parameters<typeof buildChatListEntries>[0],
  last: { type: 'channel' | 'contact'; id: string } | null,
  sort: Parameters<typeof sortChatListEntries>[1]
): Conversation | null {
  const entries = buildChatListEntries(input);
  const entry =
    entries.find((e) => e.type === last?.type && e.id === last.id) ??
    sortChatListEntries(entries, sort)[0];
  return entry ? { type: entry.type, id: entry.id, name: entry.name } : null;
}
