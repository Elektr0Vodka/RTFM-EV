import { Bell, BellOff } from 'lucide-react';

import { conversationAnchor } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM, type Conversation } from '../../types';
import { handleKeyboardActivate } from '../../utils/a11y';
import { ContactAvatar } from '../ContactAvatar';
import { ContactSfPills } from '../RadioSfPill';
import { cn } from '@/lib/utils';
import { MentionAt } from '../MentionAt';
import type { ConversationRow } from './sidebarTypes';

interface SidebarConversationRowProps {
  row: ConversationRow;
  /** Its chat is the open conversation. */
  active: boolean;
  /** Found since the user last looked (green dot). */
  isNew: boolean;
  onSelect: (conversation: Conversation) => void;
}

/** One channel or contact in a chat section. */
export function SidebarConversationRow({
  row,
  active,
  isNew,
  onSelect,
}: SidebarConversationRowProps) {
  const t = useT();
  // A room is a group chat: like a channel, its unread posts only turn red
  // when they mention you. A DM is always red.
  const highlightUnread =
    row.isMention ||
    (row.type === 'contact' &&
      row.contact?.type !== CONTACT_TYPE_REPEATER &&
      row.contact?.type !== CONTACT_TYPE_ROOM &&
      row.unreadCount > 0);

  return (
    <div
      data-buddy-anchor={conversationAnchor(row.type, row.id)}
      className={cn(
        'px-3 py-2 cursor-pointer flex items-center gap-2 border-l-2 border-transparent hover:bg-accent transition-colors',
        active && 'bg-accent border-l-primary',
        row.unreadCount > 0 && '[&_.name]:font-semibold [&_.name]:text-foreground'
      )}
      role="button"
      tabIndex={0}
      aria-current={active ? 'page' : undefined}
      onKeyDown={handleKeyboardActivate}
      onClick={() =>
        onSelect({
          type: row.type,
          id: row.id,
          name: row.name,
        })
      }
    >
      {row.type === 'contact' && row.contact && (
        <ContactAvatar
          name={row.contact.name}
          publicKey={row.contact.public_key}
          size={24}
          contactType={row.contact.type}
        />
      )}
      <span className={cn('name flex-1 truncate text-compact', row.muted && 'opacity-40 italic')}>
        {row.name}
        {row.type === 'contact' && row.contact && (
          <ContactSfPills publicKey={row.contact.public_key} />
        )}
      </span>
      <span className="ml-auto flex items-center gap-1">
        {isNew && (
          <span
            className="h-2 w-2 rounded-full bg-badge-new"
            aria-label={t('a11y_new_item')}
            title={t('a11y_new_item')}
          />
        )}
        {row.muted ? (
          <span aria-label={t('a11y_channel_muted')} title={t('a11y_channel_muted')}>
            <BellOff className="h-3.5 w-3.5 text-muted-foreground" />
          </span>
        ) : (
          <>
            {row.notificationsEnabled && (
              <span
                aria-label={t('a11y_notifications_enabled')}
                title={t('a11y_notifications_enabled')}
              >
                <Bell className="h-3.5 w-3.5 text-muted-foreground" />
              </span>
            )}
            {row.unreadCount > 0 && (
              <span
                className={cn(
                  'text-micro font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
                  highlightUnread
                    ? 'bg-badge-mention text-badge-mention-foreground'
                    : 'bg-badge-unread/90 text-badge-unread-foreground'
                )}
                aria-label={t('a11y_unread_messages', { count: row.unreadCount })}
              >
                {highlightUnread && <MentionAt />}
                {row.unreadCount}
              </span>
            )}
          </>
        )}
      </span>
    </div>
  );
}
