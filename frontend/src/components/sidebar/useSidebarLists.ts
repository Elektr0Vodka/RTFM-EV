import { useCallback, useMemo } from 'react';

import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  type Channel,
  type Contact,
  type ContactGroup,
  type SidebarFavoriteSortOrders,
} from '../../types';
import {
  getStateKey,
  type ConversationTimes,
  type SidebarSectionSortOrders,
  type SortOrder,
} from '../../utils/conversationState';
import { contactMatchesQuery, getContactDisplayName } from '../../utils/pubkey';
import { isPublicChannelKey } from '../../utils/publicChannel';
import {
  ALL_FAVORITE_CHAT_GROUP_KEYS,
  isChannelGrouped,
  isContactGrouped,
  type FavoriteChatGroupKey,
} from '../../utils/sidebarLayout';
import { contactSortName, favoriteGroupOf, nameCollator } from './sidebarSort';
import type { FavoriteItem } from './sidebarTypes';

interface UseSidebarListsArgs {
  channels: Channel[];
  contacts: Contact[];
  contactGroups: ContactGroup[];
  lastMessageTimes: ConversationTimes;
  unreadCounts: Record<string, number>;
  sectionSortOrders: SidebarSectionSortOrders;
  favoriteSortOrders: SidebarFavoriteSortOrders;
  isContactBlocked: (contact: Contact) => boolean;
  /** Search text, trimmed and lowercased; empty when not searching. */
  query: string;
}

/**
 * The channels and contacts of the sidebar: deduplicated, sorted, filtered on
 * blocking and the search text, and split into favorites and the other sections.
 */
export function useSidebarLists({
  channels,
  contacts,
  contactGroups,
  lastMessageTimes,
  unreadCounts,
  sectionSortOrders,
  favoriteSortOrders,
  isContactBlocked,
  query,
}: UseSidebarListsArgs) {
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
        // A blocked contact has no unread messages to show.
        const unreadOf = (c: Contact) =>
          isContactBlocked(c) ? 0 : unreadCounts[getStateKey('contact', c.public_key)] || 0;
        const unreadA = unreadOf(a);
        const unreadB = unreadOf(b);
        if (unreadA > 0 && unreadB === 0) return -1;
        if (unreadA === 0 && unreadB > 0) return 1;

        if (order === 'recent') {
          const timeA = getContactRecentTime(a);
          const timeB = getContactRecentTime(b);
          if (timeA && timeB) return timeB - timeA;
          if (timeA && !timeB) return -1;
          if (!timeA && timeB) return 1;
        }
        return nameCollator.compare(contactSortName(a), contactSortName(b));
      }),
    [getContactRecentTime, unreadCounts, isContactBlocked]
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
        return nameCollator.compare(contactSortName(a), contactSortName(b));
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
    return query ? visible.filter((c) => contactMatchesQuery(c, query)) : visible;
  }, [sortedNonRepeaterContacts, query, isContactBlocked]);

  const filteredRooms = useMemo(() => {
    const visible = sortedRooms.filter((c) => !isContactBlocked(c));
    return query ? visible.filter((c) => contactMatchesQuery(c, query)) : visible;
  }, [sortedRooms, query, isContactBlocked]);

  const filteredRepeaters = useMemo(() => {
    const visible = sortedRepeaters.filter((c) => !isContactBlocked(c));
    return query ? visible.filter((c) => contactMatchesQuery(c, query)) : visible;
  }, [sortedRepeaters, query, isContactBlocked]);

  // What blocking takes out of every other list, for the Blocked pill: each
  // type in the order it has in the Contacts section.
  const blockedContacts = useMemo(() => {
    const blocked = [...sortedNonRepeaterContacts, ...sortedRepeaters, ...sortedRooms].filter(
      isContactBlocked
    );
    return query ? blocked.filter((c) => contactMatchesQuery(c, query)) : blocked;
  }, [sortedNonRepeaterContacts, sortedRepeaters, sortedRooms, query, isContactBlocked]);

  // Combined, already search+block-filtered contact pool (every type) used to
  // resolve a custom group's contact members regardless of their pill/type.
  const allFilteredContactsPool = useMemo(
    () => [...filteredNonRepeaterContacts, ...filteredRooms, ...filteredRepeaters],
    [filteredNonRepeaterContacts, filteredRooms, filteredRepeaters]
  );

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

    const byGroup: Record<FavoriteChatGroupKey, FavoriteItem[]> = {
      channels: [],
      companions: [],
      repeaters: [],
      rooms: [],
      sensors: [],
    };
    for (const item of items) {
      byGroup[favoriteGroupOf(item)].push(item);
    }
    const sortedByGroup = {} as Record<FavoriteChatGroupKey, FavoriteItem[]>;
    for (const group of ALL_FAVORITE_CHAT_GROUP_KEYS) {
      sortedByGroup[group] = sortFavoriteItemsByOrder(byGroup[group], favoriteSortOrders[group]);
    }

    return {
      favoriteItems: ALL_FAVORITE_CHAT_GROUP_KEYS.flatMap((group) => sortedByGroup[group]),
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

  return {
    filteredChannels,
    allFilteredContactsPool,
    favoriteItems,
    favoriteItemsByGroup,
    nonFavoriteChannels,
    nonFavoriteContacts,
    nonFavoriteRooms,
    nonFavoriteRepeaters,
    blockedContacts,
    getLastMessageTime,
    getContactRecentTime,
  };
}

export type SidebarLists = ReturnType<typeof useSidebarLists>;
