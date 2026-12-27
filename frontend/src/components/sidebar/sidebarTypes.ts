import type { ReactNode } from 'react';

import type {
  Channel,
  Contact,
  ContactGroup,
  Conversation,
  SidebarFavoriteSortOrders,
} from '../../types';
import type { ContactTypePill } from '../../utils/contactPillPreference';
import type { ConversationTimes } from '../../utils/conversationState';

export interface SidebarProps {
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
  shellHead?: (rail: boolean, railToggle: ReactNode) => ReactNode;
  shellFoot?: (rail: boolean) => ReactNode;
  /** Show just the tools: the chats are in the chat list column. */
  sectionFilter?: 'tools';
  /**
   * Atlas phone drawer: the chat sections first, in the user's order, then the
   * tools, wherever the user put them among the sections.
   */
  toolsLast?: boolean;
  /**
   * The chats are in the chat list column (setting "Chat list"): Customize
   * leaves out the options that only order the sidebar's chat sections.
   */
  chatsInColumn?: boolean;
  /**
   * The chat list column hides on tool pages ("only with chats"): a "Chats"
   * entry with the unread total leads back. Absent in every other mode.
   */
  onOpenChats?: () => void;
}

export type FavoriteItem =
  { type: 'channel'; channel: Channel } | { type: 'contact'; contact: Contact };

/** One chat row as the sidebar shows it, with its unread state resolved. */
export type ConversationRow = {
  key: string;
  type: 'channel' | 'contact';
  id: string;
  name: string;
  unreadCount: number;
  isMention: boolean;
  notificationsEnabled: boolean;
  muted?: boolean;
  contact?: Contact;
  /** Blocked: listed under the Blocked pill only, with no unread or new mark. */
  blocked?: boolean;
};

/** One contact type with its rows (Companions, Sensors, Repeaters, Rooms). */
export type ContactPillBucket = {
  pill: ContactTypePill;
  label: string;
  rows: ConversationRow[];
};
