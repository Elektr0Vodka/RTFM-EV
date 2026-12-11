import { MessagesSquare } from 'lucide-react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  type Channel,
  type Contact,
  type Conversation,
} from '../../types';
import { getStateKey } from '../../utils/conversationState';
import { cn } from '@/lib/utils';
import { SidebarActionRow } from './SidebarActionRow';

interface ChatsEntryProps {
  channels: Channel[];
  contacts: Contact[];
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  isContactBlocked: (contact: Contact) => boolean;
  activeConversation: Conversation | null;
  onOpen: () => void;
  iconOnly: boolean;
}

/**
 * "Chats" (setting "Chat list": only with chats): the way back to the chats
 * from a tool page. Muted channels and blocked contacts do not count.
 */
export function ChatsEntry({
  channels,
  contacts,
  unreadCounts,
  mentions,
  isContactBlocked,
  activeConversation,
  onOpen,
  iconOnly,
}: ChatsEntryProps) {
  const t = useT();
  const keys = [
    ...channels.filter((c) => !c.muted).map((c) => getStateKey('channel', c.key)),
    ...contacts
      .filter((c) => !isContactBlocked(c))
      .map((c) => getStateKey('contact', c.public_key)),
  ];
  const count = keys.reduce((total, key) => total + (unreadCounts[key] || 0), 0);
  const isMention = keys.some((key) => mentions[key]);
  // Red like the rows: a mention, or any unread direct message.
  const highlight =
    isMention ||
    contacts.some(
      (c) =>
        c.type !== CONTACT_TYPE_REPEATER &&
        c.type !== CONTACT_TYPE_ROOM &&
        unreadCounts[getStateKey('contact', c.public_key)] > 0 &&
        !isContactBlocked(c)
    );
  const name = t('nav_tab_chats');
  const unread = t('a11y_unread_messages', { count });
  const label =
    count <= 0
      ? name
      : t(isMention ? 'nav_quick_item_mention' : 'nav_quick_item_unread', { name, unread });
  const badgeColor = highlight
    ? 'bg-badge-mention text-badge-mention-foreground'
    : 'bg-badge-unread/90 text-badge-unread-foreground';
  return (
    <SidebarActionRow
      rowKey={BUDDY_ANCHORS.chatsEntry}
      active={
        activeConversation?.type === 'channel' ||
        activeConversation?.type === 'contact' ||
        activeConversation?.type === 'contact-info'
      }
      icon={
        <span className="relative inline-flex">
          <MessagesSquare className="h-4 w-4" />
          {iconOnly && count > 0 && (
            <span
              className={cn('absolute -right-1 -top-1 h-2 w-2 rounded-full', badgeColor)}
              data-testid="chats-entry-dot"
            />
          )}
        </span>
      }
      label={name}
      ariaLabel={label}
      badge={
        count > 0 && (
          <span
            className={cn(
              'text-micro font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
              badgeColor
            )}
            aria-hidden="true"
          >
            {count}
          </span>
        )
      }
      onClick={onOpen}
      iconOnly={iconOnly}
    />
  );
}
