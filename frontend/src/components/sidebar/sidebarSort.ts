/** Sort orders and name comparison of the sidebar sections. */
import type { TFn } from '../../i18n';
import type { Contact, FavoriteSortOrder } from '../../types';
import { contactPillFor } from '../../utils/contactPillPreference';
import {
  FAVORITES_SORT_CYCLE,
  type SidebarSortableSection,
  type SortOrder,
} from '../../utils/conversationState';
import type { FavoriteChatGroupKey } from '../../utils/sidebarLayout';
import type { FavoriteItem } from './sidebarTypes';

// Which favorite type group an item belongs to. Channels are their own group;
// contacts use the shared classifier so sensors are split out from companions,
// matching the merged Contacts section.
export function favoriteGroupOf(item: FavoriteItem): FavoriteChatGroupKey {
  if (item.type === 'channel') return 'channels';
  return contactPillFor(item.contact); // 'companions' | 'sensors' | 'repeaters' | 'rooms'
}

// The next order when the section's sort toggle is clicked. Favorites cycles
// through all four orders; every other (single-type) section flips recent<->alpha.
export function nextSortOrder(section: SidebarSortableSection, current: SortOrder): SortOrder {
  if (section === 'favorites') {
    const idx = FAVORITES_SORT_CYCLE.indexOf(current);
    return FAVORITES_SORT_CYCLE[(idx + 1) % FAVORITES_SORT_CYCLE.length];
  }
  return current === 'alpha' ? 'recent' : 'alpha';
}

// Compact glyph/text shown on the toggle for the current order.
export function sortOrderLabel(order: SortOrder, t: TFn): string {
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
export function sortOrderDescription(order: SortOrder, t: TFn): string {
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

/** The sort toggle in a section heading: what it sorts by now and after a click. */
export interface SectionSort {
  order: SortOrder;
  next: SortOrder;
  onToggle: () => void;
}

/** Sort toggle of a favorites sub-group or contact group (server-persisted recent<->alpha). */
export function groupSort(order: FavoriteSortOrder, onToggle: () => void): SectionSort {
  return { order, next: order === 'alpha' ? 'recent' : 'alpha', onToggle };
}

/** Name a contact sorts by: what the sidebar shows (nickname, else name, else key). */
export const contactSortName = (c: Contact) => c.nickname?.trim() || c.name || c.public_key;

// One collator for every name sort. Same ordering as localeCompare() with no
// arguments, without building a new collator per comparison.
export const nameCollator = new Intl.Collator();
