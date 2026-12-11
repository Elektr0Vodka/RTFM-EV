import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT, type TFn } from '../../i18n';
import { cn } from '@/lib/utils';
import type { Conversation } from '../../types';
import type { QuickConversation, QuickConversationLists } from '../../utils/quickConversations';
import { QuickConversationAvatar } from './QuickConversationAvatar';

/** Accessible name of a compact conversation entry: name, unread count, mention. */
export function quickConversationLabel(item: QuickConversation, t: TFn): string {
  if (item.unreadCount <= 0) return item.name;
  const unread = t('a11y_unread_messages', { count: item.unreadCount });
  return item.isMention
    ? t('nav_quick_item_mention', { name: item.name, unread })
    : t('nav_quick_item_unread', { name: item.name, unread });
}

type Tip = { name: string; top: number; left: number };

/**
 * Favourites and recent conversations in the collapsed sidebar rail, as
 * avatars with unread badges. The name shows in a label beside the rail on
 * hover and keyboard focus; the list scrolls inside the rail.
 */
export function RailConversations({
  lists,
  activeConversation,
  onSelect,
}: {
  lists: QuickConversationLists;
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
}) {
  const t = useT();
  const [tip, setTip] = useState<Tip | null>(null);
  // The entry the label belongs to, so a scroll can move the label with it.
  const tipAnchor = useRef<{ el: HTMLElement; name: string } | null>(null);

  if (lists.favorites.length === 0 && lists.recent.length === 0) return null;

  const showTip = (el: HTMLElement, name: string) => {
    tipAnchor.current = { el, name };
    const rect = el.getBoundingClientRect();
    setTip({ name, top: rect.top + rect.height / 2, left: rect.right + 8 });
  };
  const hideTip = () => {
    tipAnchor.current = null;
    setTip(null);
  };
  // Tabbing to an entry below the fold scrolls the list: keep the label next
  // to the focused entry. A scroll under a hovering pointer just hides it.
  const handleScroll = () => {
    const anchor = tipAnchor.current;
    if (anchor && anchor.el === document.activeElement) showTip(anchor.el, anchor.name);
    else hideTip();
  };

  const renderItem = (item: QuickConversation) => {
    const active = activeConversation?.type === item.type && activeConversation?.id === item.id;
    return (
      <li key={`${item.type}-${item.id}`}>
        <button
          type="button"
          data-testid="rail-conversation"
          className={cn(
            'w-full py-1.5 flex items-center justify-center border-l-2 border-transparent hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            active && 'bg-accent border-l-primary'
          )}
          aria-label={quickConversationLabel(item, t)}
          aria-current={active ? 'page' : undefined}
          onMouseEnter={(e) => showTip(e.currentTarget, item.name)}
          onMouseLeave={hideTip}
          onFocus={(e) => showTip(e.currentTarget, item.name)}
          onBlur={hideTip}
          onClick={() => {
            hideTip();
            onSelect({ type: item.type, id: item.id, name: item.name });
          }}
        >
          <QuickConversationAvatar item={item} size={28} />
        </button>
      </li>
    );
  };

  return (
    <div
      className="flex-[0_1_auto] min-h-20 overflow-y-auto overflow-x-hidden border-t border-border py-1"
      role="group"
      aria-label={t('nav_rail_chats')}
      data-testid="rail-conversations"
      onScroll={handleScroll}
    >
      {lists.favorites.length > 0 && (
        <ul role="list" aria-label={t('nav_favorites_heading')}>
          {lists.favorites.map(renderItem)}
        </ul>
      )}
      {lists.favorites.length > 0 && lists.recent.length > 0 && (
        <div className="mx-2 my-1 border-t border-border/60" aria-hidden="true" />
      )}
      {lists.recent.length > 0 && (
        <ul role="list" aria-label={t('nav_rail_recent')}>
          {lists.recent.map(renderItem)}
        </ul>
      )}
      {tip &&
        createPortal(
          <div
            aria-hidden="true"
            className="pointer-events-none fixed z-rail-tooltip max-w-60 -translate-y-1/2 truncate rounded-md border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md"
            style={{ top: tip.top, left: tip.left }}
          >
            {tip.name}
          </div>,
          document.body
        )}
    </div>
  );
}
