/** Sidebar choices kept in this browser (localStorage) that only the sidebar reads. */
import {
  buildSidebarSectionSortOrders,
  loadLegacyLocalStorageSortOrder,
  loadLocalStorageSidebarSectionSortOrders,
  saveLocalStorageSidebarSectionSortOrders,
  type SidebarSectionSortOrders,
} from '../../utils/conversationState';

const CONTACT_SF_FILTER_KEY = 'rtfm-sidebar-contact-sf';

export function loadContactSfFilter(): string {
  try {
    return localStorage.getItem(CONTACT_SF_FILTER_KEY) ?? 'all';
  } catch {
    return 'all';
  }
}

export function saveContactSfFilter(value: string): void {
  try {
    localStorage.setItem(CONTACT_SF_FILTER_KEY, value);
  } catch {
    // Storage unavailable: the choice lasts for this page only.
  }
}

export type CollapseState = {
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
  favTools: boolean;
};

const SIDEBAR_COLLAPSE_STATE_KEY = 'remoteterm-sidebar-collapse-state';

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
  favTools: false,
};

export function loadCollapsedState(): CollapseState {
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
      favTools: parsed.favTools ?? DEFAULT_COLLAPSE_STATE.favTools,
    };
  } catch {
    return DEFAULT_COLLAPSE_STATE;
  }
}

export function saveCollapsedState(state: CollapseState): void {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSE_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore localStorage write failures (e.g., disabled storage)
  }
}

export function loadInitialSectionSortOrders(): SidebarSectionSortOrders {
  const storedOrders = loadLocalStorageSidebarSectionSortOrders();
  if (storedOrders) return storedOrders;

  const legacyOrder = loadLegacyLocalStorageSortOrder();
  const orders = buildSidebarSectionSortOrders(legacyOrder ?? undefined);
  saveLocalStorageSidebarSectionSortOrders(orders);
  return orders;
}
