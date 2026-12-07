import { ContactAvatar } from '../ContactAvatar';
import { cn } from '@/lib/utils';
import type { QuickConversation } from '../../utils/quickConversations';

// Two letters for a channel tile: the name without its leading '#'.
function channelInitials(name: string): string {
  const bare = name.replace(/^#+/, '').trim();
  return (bare.slice(0, 2) || '#').toUpperCase();
}

/**
 * Avatar of a conversation in the compact lists (sidebar rail, phone switcher):
 * a contact's own avatar, or a square tile with initials for a channel, with
 * the unread count as a corner badge when `badge` is set.
 */
export function QuickConversationAvatar({
  item,
  size = 28,
  badge = true,
}: {
  item: QuickConversation;
  size?: number;
  badge?: boolean;
}) {
  return (
    <span className="relative inline-flex shrink-0" aria-hidden="true">
      {item.type === 'contact' && item.contact ? (
        <ContactAvatar
          name={item.contact.name}
          publicKey={item.contact.public_key}
          size={size}
          contactType={item.contact.type}
        />
      ) : (
        <span
          className="flex items-center justify-center rounded-md bg-muted font-semibold text-muted-foreground select-none"
          style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
        >
          {channelInitials(item.name)}
        </span>
      )}
      {badge && item.unreadCount > 0 && (
        <span
          data-testid="quick-conversation-badge"
          className={cn(
            'absolute -right-1.5 -top-1.5 min-w-[16px] rounded-full px-1 text-center text-[0.5625rem] font-semibold leading-4 ring-2 ring-card',
            item.highlight
              ? 'bg-badge-mention text-badge-mention-foreground'
              : 'bg-badge-unread text-badge-unread-foreground'
          )}
        >
          {item.unreadCount > 99 ? '99+' : item.unreadCount}
        </span>
      )}
    </span>
  );
}
