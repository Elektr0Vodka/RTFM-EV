import { MessagesSquare } from 'lucide-react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import type { Channel, Contact, Conversation } from '../../types';
import {
  chatsUnreadBadgeClass,
  chatsUnreadLabel,
  summarizeChatsUnread,
} from '../../utils/chatsUnread';
import { isOpenChat, useChatListHidden } from '../../utils/chatListPreference';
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
 * from a tool page; on an open chat it hides and shows the chat list. Muted
 * channels and blocked contacts do not count.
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
  const unread = summarizeChatsUnread({
    channels,
    contacts,
    unreadCounts,
    mentions,
    isContactBlocked,
  });
  const { count } = unread;
  const listHidden = useChatListHidden();
  const togglesList = isOpenChat(activeConversation);
  const name = t('nav_tab_chats');
  const badgeColor = chatsUnreadBadgeClass(unread);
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
      ariaLabel={chatsUnreadLabel(unread, t)}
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
      expanded={togglesList ? !listHidden : undefined}
      hint={togglesList ? t(listHidden ? 'nav_chats_show_list' : 'nav_chats_hide_list') : undefined}
      onClick={onOpen}
      iconOnly={iconOnly}
    />
  );
}
