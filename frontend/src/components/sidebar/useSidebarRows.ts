import { useState } from 'react';

import type { Channel, Contact, ContactGroup } from '../../types';
import { useT } from '../../i18n';
import {
  contactPillFor,
  loadContactPill,
  saveContactPill,
  type ContactPill,
  type ContactTypePill,
} from '../../utils/contactPillPreference';
import { useOnBlockedFilterLeft } from '../../utils/blockedFilter';
import { getStateKey } from '../../utils/conversationState';
import { getContactDisplayName } from '../../utils/pubkey';
import { ALL_FAVORITE_CHAT_GROUP_KEYS, type FavoriteChatGroupKey } from '../../utils/sidebarLayout';
import { useAllContactSightings } from '../../utils/tempRadio';
import type { SegmentedOption, SegmentedUnread } from '../ui/segmented';
import { contactSortName, nameCollator } from './sidebarSort';
import { loadContactSfFilter, saveContactSfFilter } from './sidebarStorage';
import type { ContactPillBucket, ConversationRow, SidebarProps } from './sidebarTypes';
import type { SidebarLists } from './useSidebarLists';

// Favourites split by type for the collapsible sub-sections. Each group is
// already sorted by its own order (favoriteItemsByGroup), so building rows in
// order preserves the intra-group order. Row-key prefixes stay stable per group.
const FAV_ROW_PREFIX: Record<FavoriteChatGroupKey, string> = {
  channels: 'fav-chan',
  companions: 'fav-contact',
  repeaters: 'fav-repeater',
  rooms: 'fav-room',
  sensors: 'fav-sensor',
};

export const getSectionUnreadCount = (rows: ConversationRow[]): number =>
  rows.reduce((total, row) => total + row.unreadCount, 0);

export const sectionHasMention = (rows: ConversationRow[]): boolean =>
  rows.some((row) => row.isMention);

export const identitiesOf = (rows: ConversationRow[]): string[] =>
  rows.map((row) => getStateKey(row.type, row.id));

interface UseSidebarRowsArgs {
  lists: SidebarLists;
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  isConversationNotificationsEnabled: SidebarProps['isConversationNotificationsEnabled'];
  ownPublicKey: string | null;
  ownedKeys: string[] | undefined;
  /** Offer the Blocked pill: our own viewpoint, with the Contacts section shown. */
  listBlocked: boolean;
}

/**
 * The rows of every chat section, with unread and mention state, and the two
 * filters of the Contacts section (type or Blocked pill and "Heard on" SF).
 */
export function useSidebarRows({
  lists,
  unreadCounts,
  mentions,
  isConversationNotificationsEnabled,
  ownPublicKey,
  ownedKeys,
  listBlocked,
}: UseSidebarRowsArgs) {
  const t = useT();
  const {
    filteredChannels,
    allFilteredContactsPool,
    favoriteItems,
    favoriteItemsByGroup,
    nonFavoriteChannels,
    nonFavoriteContacts,
    nonFavoriteRooms,
    nonFavoriteRepeaters,
    getLastMessageTime,
    getContactRecentTime,
  } = lists;

  // "Heard on" SF filter for the Contacts section (persisted): 'all', an SF,
  // or '0' for contacts with no recorded radio settings.
  const allSightings = useAllContactSightings();
  const [contactSf, setContactSf] = useState<string>(loadContactSfFilter);
  const handleContactSf = (value: string) => {
    setContactSf(value);
    saveContactSfFilter(value);
  };

  // Active filter pill of the merged Contacts section (persisted).
  const [contactPill, setContactPill] = useState<ContactPill>(loadContactPill);
  const handleContactPill = (pill: ContactPill) => {
    setContactPill(pill);
    saveContactPill(pill);
  };
  useOnBlockedFilterLeft(() => setContactPill((pill) => (pill === 'blocked' ? 'all' : pill)));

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
    name: getContactDisplayName(
      contact.name,
      contact.public_key,
      contact.last_advert,
      contact.nickname
    ),
    unreadCount: getUnreadCount('contact', contact.public_key),
    isMention: hasMention('contact', contact.public_key),
    notificationsEnabled:
      isConversationNotificationsEnabled?.('contact', contact.public_key) ?? false,
    contact,
  });

  const favoriteRows = favoriteItems.map((item) =>
    item.type === 'channel'
      ? buildChannelRow(item.channel, 'fav-chan')
      : buildContactRow(item.contact, 'fav-contact')
  );
  const favoriteRowsByGroup: Record<FavoriteChatGroupKey, ConversationRow[]> = {
    channels: [],
    companions: [],
    repeaters: [],
    rooms: [],
    sensors: [],
  };
  for (const group of ALL_FAVORITE_CHAT_GROUP_KEYS) {
    for (const item of favoriteItemsByGroup[group]) {
      favoriteRowsByGroup[group].push(
        item.type === 'channel'
          ? buildChannelRow(item.channel, FAV_ROW_PREFIX.channels)
          : buildContactRow(item.contact, FAV_ROW_PREFIX[group])
      );
    }
  }

  const channelRows = nonFavoriteChannels.map((channel) => buildChannelRow(channel, 'chan'));
  const contactRows = nonFavoriteContacts.map((contact) => buildContactRow(contact, 'contact'));
  const roomRows = nonFavoriteRooms.map((contact) => buildContactRow(contact, 'room'));
  const repeaterRows = nonFavoriteRepeaters.map((contact) => buildContactRow(contact, 'repeater'));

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
  const ownedRowsFor = (pill: ContactTypePill): ConversationRow[] =>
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

  // Blocked contacts, for their own pill only: nothing about them is unread,
  // new or notified here either.
  const blockedRows: ConversationRow[] = listBlocked
    ? lists.blockedContacts.map((contact) => ({
        ...buildContactRow(contact, 'blocked'),
        unreadCount: 0,
        isMention: false,
        notificationsEnabled: false,
        blocked: true,
      }))
    : [];
  const blockedRowsFor = (pill: ContactTypePill): ConversationRow[] =>
    blockedRows.filter((row) => row.contact && contactPillFor(row.contact) === pill);
  const blockedBuckets: ContactPillBucket[] = (
    [
      {
        pill: 'companions',
        label: t('nav_contacts_pill_companions'),
        rows: blockedRowsFor('companions'),
      },
      { pill: 'sensors', label: t('nav_contacts_pill_sensors'), rows: blockedRowsFor('sensors') },
      { pill: 'repeaters', label: t('nav_repeaters_heading'), rows: blockedRowsFor('repeaters') },
      { pill: 'rooms', label: t('nav_room_servers_heading'), rows: blockedRowsFor('rooms') },
    ] satisfies ContactPillBucket[]
  ).filter((bucket) => bucket.rows.length > 0);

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
    ...(blockedRows.length > 0
      ? [
          {
            value: 'blocked',
            label: t('nav_contacts_pill_blocked'),
            count: blockedRows.length,
            unread: 'none' as const,
          },
        ]
      : []),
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
  const pickedRows = effectiveContactPill === 'blocked' ? blockedRows : allContactRows;
  const contactSfOptions = [...new Set(pickedRows.flatMap(sfBucketsOf))].sort((a, b) =>
    a === 0 ? 1 : b === 0 ? -1 : a - b
  );
  const showContactSfFilter = contactSfOptions.length > 1;
  const effectiveContactSf =
    showContactSfFilter && contactSfOptions.includes(Number(contactSf)) ? contactSf : 'all';
  const sfVisible = (row: ConversationRow) =>
    effectiveContactSf === 'all' || sfBucketsOf(row).includes(Number(effectiveContactSf));

  const activeContactRows = (
    effectiveContactPill === 'all' || effectiveContactPill === 'blocked'
      ? pickedRows
      : (contactPillBuckets.find((bucket) => bucket.pill === effectiveContactPill)?.rows ?? [])
  ).filter(sfVisible);

  // Members of a custom group are resolved from the already search/block-filtered
  // pools, so a group section respects the same search and blocking as every
  // other section.
  const groupRowsOf = (group: ContactGroup): ConversationRow[] => {
    const groupChannels = filteredChannels
      .filter((c) => group.channel_keys.includes(c.key))
      .sort((a, b) => nameCollator.compare(a.name, b.name));
    const groupContacts = allFilteredContactsPool
      .filter((c) => group.contact_keys.includes(c.public_key.toLowerCase()))
      .sort((a, b) => nameCollator.compare(contactSortName(a), contactSortName(b)));
    if (group.sort_order === 'recent') {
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
      return members.sort((a, b) => (b.time || 0) - (a.time || 0)).map((m) => m.row);
    }
    return [
      ...groupChannels.map((c) => buildChannelRow(c, `grp-${group.id}-chan`)),
      ...groupContacts.map((c) => buildContactRow(c, `grp-${group.id}-contact`)),
    ];
  };

  return {
    favoriteRows,
    favoriteRowsByGroup,
    channelRows,
    allContactRows,
    contactPillBuckets,
    blockedRows,
    blockedBuckets,
    contactPillOptions,
    effectiveContactPill,
    handleContactPill,
    contactSfOptions,
    showContactSfFilter,
    effectiveContactSf,
    handleContactSf,
    sfVisible,
    activeContactRows,
    ownedRows,
    ownedBuckets,
    groupRowsOf,
  };
}

export type SidebarRows = ReturnType<typeof useSidebarRows>;
