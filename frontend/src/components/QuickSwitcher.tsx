import { useMemo } from 'react';
import { ArrowLeftRight, ChevronRight, PanelLeft } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from './ui/sheet';
import { QuickConversationAvatar } from './sidebar/QuickConversationAvatar';
import { quickConversationLabel } from './sidebar/RailConversations';
import { useT } from '../i18n';
import { cn } from '@/lib/utils';
import type { Conversation } from '../types';
import {
  buildQuickConversations,
  type QuickConversation,
  type QuickConversationInput,
} from '../utils/quickConversations';

const SWITCHER_MAX_FAVORITES = 20;
const SWITCHER_MAX_RECENT = 12;

/**
 * "Switch chat" button for the conversation header on phone widths (hidden
 * from Tailwind's `md` up, where the fixed sidebar is on screen). A dot shows
 * when another conversation has unread messages.
 */
export function QuickSwitchButton({
  onClick,
  otherUnread,
}: {
  onClick: () => void;
  otherUnread: boolean;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative md:hidden shrink-0 h-7 w-7 pointer-coarse:size-10 -ml-1 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t('nav_switch_chat')}
      aria-haspopup="dialog"
      title={t('nav_switch_chat')}
      data-testid="quick-switch-button"
    >
      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
      {otherUnread && (
        <span
          className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-badge-unread ring-2 ring-background"
          aria-hidden="true"
        />
      )}
    </button>
  );
}

type QuickSwitcherSheetProps = Omit<QuickConversationInput, 'maxFavorites' | 'maxRecent'> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
  /** Opens the full sidebar drawer. */
  onOpenAllChats: () => void;
};

/**
 * Bottom sheet with favourites and recent conversations, so switching chats
 * on a phone does not need the full drawer. "All chats" opens the drawer.
 */
export function QuickSwitcherSheet({
  open,
  onOpenChange,
  activeConversation,
  onSelect,
  onOpenAllChats,
  ...input
}: QuickSwitcherSheetProps) {
  const t = useT();
  const {
    contacts,
    channels,
    lastMessageTimes,
    unreadCounts,
    mentions,
    blockedKeys,
    blockedNames,
    sidebarHidden,
    sidebarFavoritesOrder,
    sidebarFavoriteSortOrders,
  } = input;
  const lists = useMemo(
    () =>
      open
        ? buildQuickConversations({
            contacts,
            channels,
            lastMessageTimes,
            unreadCounts,
            mentions,
            blockedKeys,
            blockedNames,
            sidebarHidden,
            sidebarFavoritesOrder,
            sidebarFavoriteSortOrders,
            maxFavorites: SWITCHER_MAX_FAVORITES,
            maxRecent: SWITCHER_MAX_RECENT,
          })
        : { favorites: [], recent: [] },
    [
      open,
      contacts,
      channels,
      lastMessageTimes,
      unreadCounts,
      mentions,
      blockedKeys,
      blockedNames,
      sidebarHidden,
      sidebarFavoritesOrder,
      sidebarFavoriteSortOrders,
    ]
  );

  const renderItem = (item: QuickConversation) => {
    const active = activeConversation?.type === item.type && activeConversation?.id === item.id;
    return (
      <li key={`${item.type}-${item.id}`}>
        <button
          type="button"
          data-testid="quick-switch-item"
          className={cn(
            'w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 border-transparent hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            active && 'bg-accent border-l-primary'
          )}
          aria-label={quickConversationLabel(item, t)}
          aria-current={active ? 'page' : undefined}
          onClick={() => {
            onOpenChange(false);
            onSelect({ type: item.type, id: item.id, name: item.name });
          }}
        >
          <QuickConversationAvatar item={item} size={32} badge={false} />
          <span
            className={cn(
              'flex-1 min-w-0 truncate text-sm',
              item.unreadCount > 0 && 'font-semibold text-foreground'
            )}
          >
            {item.name}
          </span>
          {item.unreadCount > 0 && (
            <span
              className={cn(
                'text-[0.625rem] font-semibold px-1.5 py-0.5 rounded-full min-w-[18px] text-center',
                item.highlight
                  ? 'bg-badge-mention text-badge-mention-foreground'
                  : 'bg-badge-unread/90 text-badge-unread-foreground'
              )}
              aria-hidden="true"
            >
              {item.unreadCount}
            </span>
          )}
        </button>
      </li>
    );
  };

  const empty = lists.favorites.length === 0 && lists.recent.length === 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="p-0 max-h-[75dvh] flex flex-col rounded-t-lg"
        data-testid="quick-switcher"
      >
        <SheetHeader className="px-4 pt-4 pb-2 text-left border-b border-border">
          <SheetTitle className="text-base">{t('nav_switch_chat')}</SheetTitle>
          <SheetDescription className="sr-only">
            {t('nav_switch_chat_description')}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 min-h-0 overflow-y-auto py-1">
          {lists.favorites.length > 0 && (
            <section aria-label={t('nav_favorites_heading')}>
              <h3 className="px-4 pt-2 pb-1 text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                {t('nav_favorites_heading')}
              </h3>
              <ul role="list">{lists.favorites.map(renderItem)}</ul>
            </section>
          )}
          {lists.recent.length > 0 && (
            <section aria-label={t('nav_rail_recent')}>
              <h3 className="px-4 pt-2 pb-1 text-[0.625rem] uppercase tracking-wider text-muted-foreground">
                {t('nav_rail_recent')}
              </h3>
              <ul role="list">{lists.recent.map(renderItem)}</ul>
            </section>
          )}
          {empty && (
            <p className="px-4 py-3 text-sm text-muted-foreground">{t('nav_quick_empty')}</p>
          )}
        </div>
        <div className="border-t border-border">
          <button
            type="button"
            className="w-full flex items-center gap-3 px-4 py-3 text-left text-sm hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => {
              onOpenChange(false);
              onOpenAllChats();
            }}
            data-testid="quick-switch-all-chats"
          >
            <PanelLeft className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span className="flex-1">{t('nav_all_chats')}</span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
