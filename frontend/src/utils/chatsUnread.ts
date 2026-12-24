import type { TFn } from '../i18n';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM, type Channel, type Contact } from '../types';
import { getStateKey } from './conversationState';

/** What waits in the chats together. */
export interface ChatsUnread {
  count: number;
  /** One of them mentions you. */
  mention: boolean;
  /** Red like the rows: a mention, or any unread direct message. */
  highlight: boolean;
}

/** The unread total of all chats. Muted channels and blocked contacts do not count. */
export function summarizeChatsUnread({
  channels,
  contacts,
  unreadCounts,
  mentions,
  isContactBlocked,
}: {
  channels: Channel[];
  contacts: Contact[];
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  isContactBlocked: (contact: Contact) => boolean;
}): ChatsUnread {
  const shown = contacts.filter((c) => !isContactBlocked(c));
  const contactKey = (c: Contact) => getStateKey('contact', c.public_key);
  const keys = [
    ...channels.filter((c) => !c.muted).map((c) => getStateKey('channel', c.key)),
    ...shown.map(contactKey),
  ];
  const mention = keys.some((key) => mentions[key]);
  return {
    count: keys.reduce((total, key) => total + (unreadCounts[key] || 0), 0),
    mention,
    highlight:
      mention ||
      shown.some(
        (c) =>
          c.type !== CONTACT_TYPE_REPEATER &&
          c.type !== CONTACT_TYPE_ROOM &&
          unreadCounts[contactKey(c)] > 0
      ),
  };
}

/** "Chats", with the unread total and whether one of them mentions you. */
export function chatsUnreadLabel({ count, mention }: ChatsUnread, t: TFn): string {
  const name = t('nav_tab_chats');
  if (count <= 0) return name;
  return t(mention ? 'nav_quick_item_mention' : 'nav_quick_item_unread', {
    name,
    unread: t('a11y_unread_messages', { count }),
  });
}

/** Colours of the badge or dot that shows it. */
export function chatsUnreadBadgeClass({ highlight }: ChatsUnread): string {
  return highlight
    ? 'bg-badge-mention text-badge-mention-foreground'
    : 'bg-badge-unread/90 text-badge-unread-foreground';
}
