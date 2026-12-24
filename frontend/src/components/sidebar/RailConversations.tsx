import { useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useT, type TFn } from '../../i18n';
import {
  NAV_ENTRY_BY_KEY,
  isPageActive,
  navEntryIcon,
  navEntryTitleKey,
  pageConversation,
  type SidebarToolKey,
} from '../../navigation/pageRegistry';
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

const NO_CHATS: QuickConversationLists = { favorites: [], recent: [] };

const railItemClass = (active: boolean) =>
  cn(
    'w-full py-1.5 flex items-center justify-center border-l-2 border-transparent hover:bg-accent transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
    active && 'bg-accent border-l-primary'
  );

/**
 * Favourites and recent conversations in the collapsed sidebar rail: favourite
 * menu entries as icons, then chats as avatars with unread badges. The name shows in a label beside the rail on
 * hover and keyboard focus; the list scrolls inside the rail.
 */
export function RailConversations({
  lists: listsProp,
  tools,
  finderOpen,
  finderRunning,
  onToggleFinder,
  activeConversation,
  onSelect,
}: {
  /** Null while the chat list column carries the chats. */
  lists: QuickConversationLists | null;
  tools: readonly SidebarToolKey[];
  finderOpen: boolean;
  finderRunning: boolean;
  onToggleFinder: () => void;
  activeConversation: Conversation | null;
  onSelect: (conversation: Conversation) => void;
}) {
  const t = useT();
  const [tip, setTip] = useState<Tip | null>(null);
  // The entry the label belongs to, so a scroll can move the label with it.
  const tipAnchor = useRef<{ el: HTMLElement; name: string } | null>(null);

  const lists = listsProp ?? NO_CHATS;
  const hasChats = lists.favorites.length > 0 || lists.recent.length > 0;
  if (!hasChats && tools.length === 0) return null;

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

  const tipHandlers = (name: string) => ({
    onMouseEnter: (e: MouseEvent<HTMLElement>) => showTip(e.currentTarget, name),
    onMouseLeave: hideTip,
    onFocus: (e: FocusEvent<HTMLElement>) => showTip(e.currentTarget, name),
    onBlur: hideTip,
  });

  const renderTool = (key: SidebarToolKey) => {
    const entry = NAV_ENTRY_BY_KEY[key];
    const Icon = navEntryIcon(key);
    const title = t(navEntryTitleKey(key));
    // The Channel Finder is a panel to switch on and off, not a page.
    const isFinder = entry.kind === 'channel-finder';
    const name = isFinder && finderRunning ? t('nav_rail_finder_running', { name: title }) : title;
    const active = entry.kind === 'page' && isPageActive(entry.page, activeConversation);
    return (
      <li key={key}>
        <button
          type="button"
          data-testid="rail-favorite-tool"
          className={railItemClass(active || (isFinder && finderOpen))}
          aria-label={name}
          aria-current={active ? 'page' : undefined}
          aria-pressed={isFinder ? finderOpen : undefined}
          {...tipHandlers(name)}
          onClick={() => {
            hideTip();
            if (entry.kind === 'page') onSelect(pageConversation(entry.page.type, t));
            else onToggleFinder();
          }}
        >
          {/* As tall as the avatars below it. */}
          <span className="inline-flex h-7 w-7 items-center justify-center" aria-hidden="true">
            <Icon className="h-4 w-4" />
          </span>
        </button>
      </li>
    );
  };

  const renderItem = (item: QuickConversation) => {
    const active = activeConversation?.type === item.type && activeConversation?.id === item.id;
    return (
      <li key={`${item.type}-${item.id}`}>
        <button
          type="button"
          data-testid="rail-conversation"
          className={railItemClass(active)}
          aria-label={quickConversationLabel(item, t)}
          aria-current={active ? 'page' : undefined}
          {...tipHandlers(item.name)}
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
      data-testid="rail-conversations"
      onScroll={handleScroll}
    >
      {tools.length > 0 && (
        <ul role="list" aria-label={t('nav_favorite_tools')}>
          {tools.map(renderTool)}
        </ul>
      )}
      {tools.length > 0 && hasChats && (
        <div className="mx-2 my-1 border-t border-border/60" aria-hidden="true" />
      )}
      {hasChats && (
        <div role="group" aria-label={t('nav_rail_chats')}>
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
        </div>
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
