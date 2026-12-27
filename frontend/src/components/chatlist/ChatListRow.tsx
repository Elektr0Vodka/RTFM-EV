import { memo } from 'react';
import { Bell, BellOff, Star } from 'lucide-react';

import { cn } from '@/lib/utils';
import { MentionAt } from '../MentionAt';
import { conversationAnchor } from '../../buddy/buddyAnchors';
import { useMinuteNow } from '../../hooks/useMinuteNow';
import { useT } from '../../i18n';
import { useConversationPreview } from '../../stores/conversationPreviewStore';
import type { ChatListEntry } from '../../utils/chatListRows';
import {
  buildChatPreviewLine,
  formatChatListTime,
  formatChatListTimeTitle,
} from '../../utils/chatPreviewText';
import { getAvatarColor } from '../../utils/contactAvatar';
import { ContactAvatar } from '../ContactAvatar';
import { ContactSfPills } from '../RadioSfPill';

/** Two letters for a channel tile: the name without its leading '#'. */
export function channelTileInitials(name: string): string {
  const bare = name.replace(/^#+/, '').trim();
  return (Array.from(bare).slice(0, 2).join('') || '#').toUpperCase();
}

/**
 * The tile in front of a row: a contact's own avatar, or for a channel a square
 * with its initials on a colour taken from the channel key. The tile carries
 * its own text colour (picked for contrast with that colour), so it reads the
 * same on every theme.
 */
export function ChatListTile({ entry, size }: { entry: ChatListEntry; size: number }) {
  if (entry.type === 'contact' && entry.contact) {
    return (
      <ContactAvatar
        name={entry.contact.name}
        publicKey={entry.contact.public_key}
        size={size}
        contactType={entry.contact.type}
      />
    );
  }
  const colour = getAvatarColor(entry.id);
  return (
    <span
      aria-hidden="true"
      data-testid="chat-list-channel-tile"
      className="flex shrink-0 select-none items-center justify-center rounded-md text-xs font-semibold"
      style={{ width: size, height: size, background: colour.background, color: colour.text }}
    >
      {channelTileInitials(entry.name)}
    </span>
  );
}

export interface ChatListRowProps {
  entry: ChatListEntry;
  active: boolean;
  isNew: boolean;
  notificationsEnabled: boolean;
  focusable: boolean;
  onSelect: (entry: ChatListEntry) => void;
}

/**
 * One conversation: tile, name, time of the last message, a one-line
 * "sender: text" preview and the unread badge. Memoised on its entry; the
 * preview comes from the preview store per conversation, so a new message
 * redraws only the row it belongs to.
 */
export const ChatListRow = memo(function ChatListRow({
  entry,
  active,
  isNew,
  notificationsEnabled,
  focusable,
  onSelect,
}: ChatListRowProps) {
  const t = useT();
  const preview = useConversationPreview(entry.key);
  const now = useMinuteNow();
  // Nothing a blocked contact sent is shown: no preview and no time.
  const shown = entry.blocked ? undefined : preview;
  const line = shown ? buildChatPreviewLine(shown, entry.type, entry.name, t) : null;
  const time = shown?.received_at || entry.time;
  const unread = entry.unreadCount > 0;

  return (
    <button
      type="button"
      data-testid="chat-list-row"
      data-buddy-anchor={conversationAnchor(entry.type, entry.id)}
      tabIndex={focusable ? 0 : -1}
      aria-current={active ? 'page' : undefined}
      onClick={() => onSelect(entry)}
      className={cn(
        'flex w-full items-start gap-2.5 border-l-2 border-transparent px-3 py-2 text-left transition-colors hover:bg-accent',
        active && 'border-l-primary bg-accent'
      )}
    >
      <span className="mt-0.5 shrink-0">
        <ChatListTile entry={entry} size={36} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'truncate text-compact',
              unread ? 'font-semibold text-foreground' : 'font-medium',
              entry.muted && 'italic opacity-60'
            )}
          >
            {entry.name}
          </span>
          {entry.type === 'contact' && entry.contact && (
            <ContactSfPills publicKey={entry.contact.public_key} />
          )}
          {entry.favorite && (
            <Star
              className="h-3 w-3 shrink-0 fill-current text-favorite"
              aria-label={t('chat_list_favorite')}
            />
          )}
          {time > 0 && (
            <time
              className="ml-auto shrink-0 pl-1 text-tiny tabular-nums text-muted-foreground"
              dateTime={new Date(time * 1000).toISOString()}
              title={formatChatListTimeTitle(time)}
            >
              {formatChatListTime(time, now, t)}
            </time>
          )}
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'min-w-0 flex-1 truncate text-xs',
              unread ? 'text-foreground/80' : 'text-muted-foreground'
            )}
            data-testid="chat-list-preview"
          >
            {line ? (
              <>
                {line.own ? (
                  <span className="text-muted-foreground">{t('chat_list_preview_you')} </span>
                ) : line.sender ? (
                  <span className="font-medium">{line.sender}: </span>
                ) : null}
                {line.text}
              </>
            ) : (
              <span className="italic opacity-70">
                {entry.blocked ? t('nav_contacts_pill_blocked') : t('chat_list_no_messages')}
              </span>
            )}
          </span>
          {isNew && (
            <span
              className="h-2 w-2 shrink-0 rounded-full bg-badge-new"
              aria-label={t('a11y_new_item')}
              title={t('a11y_new_item')}
            />
          )}
          {entry.muted ? (
            <span aria-label={t('a11y_channel_muted')} title={t('a11y_channel_muted')}>
              <BellOff className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            </span>
          ) : (
            notificationsEnabled && (
              <span
                aria-label={t('a11y_notifications_enabled')}
                title={t('a11y_notifications_enabled')}
              >
                <Bell className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              </span>
            )
          )}
          {unread && (
            <span
              data-testid="chat-list-unread"
              className={cn(
                'min-w-[18px] shrink-0 rounded-full px-1.5 py-0.5 text-center text-micro font-semibold',
                entry.highlight
                  ? 'bg-badge-mention text-badge-mention-foreground'
                  : 'bg-badge-unread/90 text-badge-unread-foreground'
              )}
              aria-label={t('a11y_unread_messages', { count: entry.unreadCount })}
            >
              {entry.highlight && <MentionAt />}
              {entry.unreadCount > 99 ? '99+' : entry.unreadCount}
            </span>
          )}
        </span>
      </span>
    </button>
  );
});
