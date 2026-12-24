import { Menu, MessagesSquare } from 'lucide-react';

import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { chatsUnreadBadgeClass, chatsUnreadLabel, type ChatsUnread } from '../../utils/chatsUnread';
import { Button } from '../ui/button';

// The two buttons of the Atlas phone bar (StatusBar `variant="phonebar"`) that
// show the unread chats: a dot on the menu, the total on the chats.

interface PhoneBarButtonProps {
  onClick: () => void;
  unread?: ChatsUnread;
}

const BUTTON_CLASS = 'relative size-11 shrink-0 text-muted-foreground hover:text-foreground';

/** Opens the drawer. */
export function PhoneMenuButton({ onClick, unread }: PhoneBarButtonProps) {
  const t = useT();
  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      onClick={onClick}
      aria-label={t('a11y_open_menu')}
      title={t('a11y_open_menu')}
      data-buddy-anchor={BUDDY_ANCHORS.menu}
      className={BUTTON_CLASS}
    >
      <Menu className="h-5 w-5" aria-hidden="true" />
      {/* No text of its own: the chats button names the total. */}
      {unread && unread.count > 0 && (
        <span
          className={cn(
            'absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-card',
            chatsUnreadBadgeClass(unread)
          )}
          data-testid="phone-menu-dot"
          aria-hidden="true"
        />
      )}
    </Button>
  );
}

/** Opens the favorites and recent chats ("Switch chat"). */
export function PhoneChatsButton({ onClick, unread }: PhoneBarButtonProps) {
  const t = useT();
  const label = unread ? chatsUnreadLabel(unread, t) : t('nav_tab_chats');
  return (
    <Button
      variant="ghost"
      size="icon"
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-haspopup="dialog"
      title={label}
      data-buddy-anchor={BUDDY_ANCHORS.chats}
      className={BUTTON_CLASS}
    >
      <MessagesSquare className="h-5 w-5" aria-hidden="true" />
      {unread && unread.count > 0 && (
        <span
          className={cn(
            'absolute right-0 top-0.5 h-[18px] min-w-[18px] rounded-full px-1 text-center text-micro font-semibold leading-[18px]',
            chatsUnreadBadgeClass(unread)
          )}
          data-testid="phone-chats-count"
          aria-hidden="true"
        >
          {unread.count > 99 ? '99+' : unread.count}
        </span>
      )}
    </Button>
  );
}
