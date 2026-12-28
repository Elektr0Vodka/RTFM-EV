import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDownUp,
  CheckCheck,
  MessagesSquare,
  PanelLeftClose,
  PanelLeftOpen,
  SearchX,
  X,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useSeenItems } from '../../hooks/useSeenItems';
import { useLocale, useT } from '../../i18n';
import { useIsListRailScreen } from '../../map/controls/breakpoints';
import { retainConversationPreviews } from '../../stores/conversationPreviewStore';
import type { Channel, Contact, ContactGroup, Conversation } from '../../types';
import {
  getSavedChatListFilter,
  getSavedChatListSort,
  setSavedChatListCollapsed,
  setSavedChatListFilter,
  setSavedChatListSort,
  useChatListCollapsed,
  type ChatListSort,
} from '../../utils/chatListPreference';
import { useOnBlockedFilterLeft } from '../../utils/blockedFilter';
import { chatListMarks } from '../../utils/chatListMarks';
import { unmatchedBlocks } from '../../utils/contactsTable';
import { useListRailEnabled } from '../../utils/listRailPreference';
import { jumpToListRow } from '../../utils/railJump';
import { contactMarkText } from '../contacts/contactMarkText';
import { BlockedContactsEntry } from '../sidebar/BlockedContactsEntry';
import { useColumnWidth } from '../../utils/sidebarWidth';
import { SidebarResizeHandle } from '../sidebar/SidebarResizeHandle';
import {
  buildBlockedChatListEntries,
  buildChatListEntries,
  buildChatListPills,
  matchesChatListFilter,
  matchesChatListQuery,
  resolveChatListFilter,
  sortChatListEntries,
  type ChatListEntry,
} from '../../utils/chatListRows';
import type { ConversationTimes } from '../../utils/conversationState';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { EmptyState } from '../ui/empty-state';
import { Input } from '../ui/input';
import { ListRail } from '../ui/list-rail';
import { SegmentedPills } from '../ui/segmented';
import { ChatListRow, ChatListTile } from './ChatListRow';

const NO_STRINGS: string[] = [];
const NO_GROUPS: ContactGroup[] = [];
/** A row without messages; one with messages is half a pixel higher. */
const ROW_ESTIMATE = 54;
const TILE_ESTIMATE = 44;
const SORTS: ChatListSort[] = ['recent', 'name'];

export interface ChatListColumnProps {
  contacts: Contact[];
  channels: Channel[];
  activeConversation: Conversation | null;
  onSelectConversation: (conversation: Conversation) => void;
  lastMessageTimes: ConversationTimes;
  unreadCounts: Record<string, number>;
  mentions: Record<string, boolean>;
  onMarkAllRead: () => void;
  isConversationNotificationsEnabled?: (type: 'channel' | 'contact', id: string) => boolean;
  blockedKeys?: string[];
  blockedNames?: string[];
  contactGroups?: ContactGroup[];
  /** Opens the Contact Manager on its Blocked view; absent: no Blocked filter. */
  onOpenBlocked?: () => void;
}

function sameEntry(a: ChatListEntry, b: ChatListEntry): boolean {
  return (
    a.name === b.name &&
    a.contact === b.contact &&
    a.channel === b.channel &&
    a.favorite === b.favorite &&
    a.muted === b.muted &&
    a.unreadCount === b.unreadCount &&
    a.isMention === b.isMention &&
    a.highlight === b.highlight &&
    a.time === b.time &&
    a.blocked === b.blocked
  );
}

/**
 * The chat list as its own column between the sidebar and the conversation
 * (setting "Chat list": "Separate column", desktop from CHAT_LIST_COLUMN_QUERY
 * up). Every chat with a preview of its last message, filter pills, a search
 * and a sort; collapses to a strip of tiles. The list is virtualised, and an
 * entry keeps its object while nothing it shows changed, so the memoised rows
 * redraw only where a count, a time or a preview moved.
 */
export const ChatListColumn = memo(function ChatListColumn({
  contacts,
  channels,
  activeConversation,
  onSelectConversation,
  lastMessageTimes,
  unreadCounts,
  mentions,
  onMarkAllRead,
  isConversationNotificationsEnabled,
  blockedKeys = NO_STRINGS,
  blockedNames = NO_STRINGS,
  contactGroups = NO_GROUPS,
  onOpenBlocked,
}: ChatListColumnProps) {
  const t = useT();
  const { locale } = useLocale();
  const collapsed = useChatListCollapsed();
  const width = useColumnWidth('chatlist');
  const [query, setQuery] = useState('');
  const [filterPref, setFilterPref] = useState(getSavedChatListFilter);
  const [sort, setSort] = useState<ChatListSort>(getSavedChatListSort);
  const [sortOpen, setSortOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => retainConversationPreviews(), []);
  useOnBlockedFilterLeft(() => setFilterPref((value) => (value === 'blocked' ? 'all' : value)));

  const listBlocked = !!onOpenBlocked;
  const normalizedQuery = query.toLowerCase().trim();

  // Entries keep their object while unchanged, so memoised rows can skip.
  const entryCache = useRef(new Map<string, ChatListEntry>());
  const built = useMemo(() => {
    const next = buildChatListEntries({
      contacts,
      channels,
      lastMessageTimes,
      unreadCounts,
      mentions,
      blockedKeys,
      blockedNames,
    });
    if (listBlocked) {
      next.push(...buildBlockedChatListEntries({ contacts, blockedKeys, blockedNames }));
    }
    const cache = entryCache.current;
    const nextCache = new Map<string, ChatListEntry>();
    const stable = next.map((entry) => {
      const prev = cache.get(entry.key);
      const kept = prev && sameEntry(prev, entry) ? prev : entry;
      nextCache.set(entry.key, kept);
      return kept;
    });
    entryCache.current = nextCache;
    return stable;
  }, [
    contacts,
    channels,
    lastMessageTimes,
    unreadCounts,
    mentions,
    blockedKeys,
    blockedNames,
    listBlocked,
  ]);
  // Blocked contacts are in the list of their own filter and nowhere else.
  const entries = useMemo(() => built.filter((e) => !e.blocked), [built]);
  const searchedBlocked = useMemo(
    () =>
      built.filter(
        (e) => e.blocked && (!normalizedQuery || matchesChatListQuery(e, normalizedQuery))
      ),
    [built, normalizedQuery]
  );

  const searched = useMemo(
    () =>
      normalizedQuery ? entries.filter((e) => matchesChatListQuery(e, normalizedQuery)) : entries,
    [entries, normalizedQuery]
  );
  const filter = resolveChatListFilter(filterPref, contactGroups, searchedBlocked.length > 0);
  const rows = useMemo(
    () =>
      sortChatListEntries(
        filter === 'blocked'
          ? searchedBlocked
          : searched.filter((e) => matchesChatListFilter(e, filter, contactGroups)),
        sort
      ),
    [searched, searchedBlocked, filter, contactGroups, sort]
  );
  const blockedCount = built.length - entries.length;
  const unmatchedBlockCount = useMemo(() => {
    const unmatched = unmatchedBlocks(contacts, blockedKeys, blockedNames);
    return unmatched.keys.length + unmatched.names.length;
  }, [contacts, blockedKeys, blockedNames]);

  const pills = useMemo(() => {
    const chatPills = buildChatListPills(searched, contactGroups, {
      all: t('chat_list_filter_all'),
      channels: t('chat_list_filter_channels'),
      contacts: t('chat_list_filter_contacts'),
      favorites: t('chat_list_filter_favorites'),
    });
    if (searchedBlocked.length > 0) {
      chatPills.push({
        value: 'blocked',
        label: t('nav_contacts_pill_blocked'),
        count: searchedBlocked.length,
        unread: 'none',
      });
    }
    return chatPills;
  }, [searched, searchedBlocked, contactGroups, t]);
  const anyUnread = useMemo(() => entries.some((e) => e.unreadCount > 0), [entries]);

  const allIdentities = useMemo(() => entries.map((e) => e.key), [entries]);
  const { isNew } = useSeenItems(allIdentities, activeConversation);

  const activeKey =
    activeConversation &&
    (activeConversation.type === 'channel' || activeConversation.type === 'contact')
      ? `${activeConversation.type}-${activeConversation.id}`
      : null;
  // The list is one tab stop (roving): the row last moved to with the keys,
  // else the open chat, else the first row.
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const tabStopKey = useMemo(() => {
    if (focusKey && rows.some((r) => r.key === focusKey)) return focusKey;
    if (activeKey && rows.some((r) => r.key === activeKey)) return activeKey;
    return rows[0]?.key ?? null;
  }, [rows, focusKey, activeKey]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (collapsed ? TILE_ESTIMATE : ROW_ESTIMATE),
    getItemKey: (index) => rows[index]?.key ?? `end-${index}`,
    overscan: 8,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [collapsed, virtualizer]);

  // The jump rail: its marks come from the rows as shown, so they follow the
  // sort, the filter and the search. The strip of tiles has no room for it.
  const railWanted = useListRailEnabled();
  const railFits = useIsListRailScreen();
  const buildRailMarks = useCallback(
    (max: number) =>
      chatListMarks(rows, sort, { max, now: new Date() }).map((mark) => ({
        id: mark.id,
        start: mark.start,
        count: mark.count,
        label: contactMarkText(mark.label, t, locale),
        countLabel: t('chat_rail_count', { count: mark.count }),
      })),
    [rows, sort, t, locale]
  );
  const rowTop = useCallback(
    (row: number) => virtualizer.measurementsCache[row]?.start ?? row * ROW_ESTIMATE,
    [virtualizer]
  );
  const jumpToRow = useCallback(
    (row: number) => jumpToListRow(virtualizer, scrollRef.current, row, rowTop(row)),
    [virtualizer, rowTop]
  );

  const handleSelect = useCallback(
    (entry: ChatListEntry) => {
      onSelectConversation({ type: entry.type, id: entry.id, name: entry.name });
    },
    [onSelectConversation]
  );

  const focusRow = useCallback(
    (index: number) => {
      if (rows.length === 0) return;
      const next = Math.max(0, Math.min(rows.length - 1, index));
      setFocusKey(rows[next].key);
      virtualizer.scrollToIndex(next, { align: 'auto' });
      const focus = () =>
        scrollRef.current?.querySelector<HTMLElement>(`[data-index="${next}"] button`)?.focus();
      focus();
      requestAnimationFrame(focus);
    },
    [rows, virtualizer]
  );

  const handleListKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const index = Number(target.closest('[data-index]')?.getAttribute('data-index') ?? -1);
    if (index < 0) return;
    let next: number | null = null;
    if (event.key === 'ArrowDown') next = index + 1;
    else if (event.key === 'ArrowUp') next = index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = rows.length - 1;
    else if (event.key === 'PageDown') next = index + 10;
    else if (event.key === 'PageUp') next = index - 10;
    if (next === null) return;
    event.preventDefault();
    focusRow(next);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusRow(0);
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      setQuery('');
    }
  };

  const changeFilter = (value: string) => {
    setFilterPref(value);
    setSavedChatListFilter(value);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };
  const changeSort = (value: ChatListSort) => {
    setSort(value);
    setSavedChatListSort(value);
  };
  const toggleCollapsed = () => setSavedChatListCollapsed(!collapsed);

  const sortLabel = (value: ChatListSort) =>
    value === 'recent' ? t('chat_list_sort_recent') : t('chat_list_sort_name');

  const items = virtualizer.getVirtualItems();
  const list = (
    <div
      ref={scrollRef}
      className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden contain-[layout_paint]"
      data-testid="chat-list"
      data-buddy-anchor={BUDDY_ANCHORS.chatList}
      role="list"
      aria-label={t('chat_list_title')}
      onKeyDown={handleListKeyDown}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {items.map((item) => {
          const entry = rows[item.index];
          if (!entry) return null;
          return (
            <div
              key={item.key}
              role="listitem"
              ref={virtualizer.measureElement}
              data-index={item.index}
              className="absolute left-0 top-0 w-full"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              {collapsed ? (
                <ChatListStripTile
                  entry={entry}
                  active={entry.key === activeKey}
                  focusable={entry.key === tabStopKey}
                  onSelect={handleSelect}
                />
              ) : (
                <ChatListRow
                  entry={entry}
                  active={entry.key === activeKey}
                  isNew={!entry.blocked && isNew(entry.key)}
                  notificationsEnabled={
                    !entry.blocked &&
                    (isConversationNotificationsEnabled?.(entry.type, entry.id) ?? false)
                  }
                  focusable={entry.key === tabStopKey}
                  onSelect={handleSelect}
                />
              )}
            </div>
          );
        })}
      </div>
      {rows.length === 0 && !collapsed && (
        <EmptyState
          icon={normalizedQuery ? SearchX : MessagesSquare}
          title={normalizedQuery ? t('common_no_matches_found') : t('common_no_conversations_yet')}
          className="px-4 py-8"
        />
      )}
    </div>
  );

  if (collapsed) {
    return (
      <aside
        className="chat-list-column flex h-full min-h-0 w-14 flex-col border-r border-border bg-card"
        aria-label={t('chat_list_title')}
        data-testid="chat-list-column"
        data-collapsed="true"
      >
        <div className="flex shrink-0 justify-center border-b border-border py-2">
          <Button
            variant="outline"
            size="icon-sm"
            className="h-8 w-8"
            onClick={toggleCollapsed}
            aria-label={t('chat_list_expand')}
            title={t('chat_list_expand')}
            aria-expanded={false}
            data-testid="chat-list-toggle"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        {/* No pills on the strip: the icon leads to the Contact Manager. */}
        {onOpenBlocked &&
          blockedCount > 0 &&
          (filter === 'all' || filter === 'contacts' || filter === 'blocked') &&
          !normalizedQuery && <BlockedContactsEntry count={blockedCount} onOpen={onOpenBlocked} />}
        {list}
      </aside>
    );
  }

  return (
    <>
      <aside
        className="chat-list-column flex h-full min-h-0 flex-col border-r border-border bg-card"
        style={{ width }}
        aria-label={t('chat_list_title')}
        data-testid="chat-list-column"
      >
        <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">
          <h2 className="flex-1 truncate text-sm font-semibold">{t('chat_list_title')}</h2>
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-8 w-8"
            onClick={onMarkAllRead}
            disabled={!anyUnread}
            aria-label={t('chat_mark_all_read')}
            title={t('chat_mark_all_read')}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
          </Button>
          <DropdownMenu open={sortOpen} onOpenChange={setSortOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-8 w-8"
                aria-label={t('chat_list_sort_label', { sort: sortLabel(sort) })}
                title={t('chat_list_sort_label', { sort: sortLabel(sort) })}
              >
                <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="right-0 top-9 w-44 py-1 text-sm">
              <DropdownMenuLabel>{t('chat_list_sort_heading')}</DropdownMenuLabel>
              {SORTS.map((value) => (
                <DropdownMenuItem
                  key={value}
                  role="menuitemradio"
                  aria-checked={sort === value}
                  onClick={() => changeSort(value)}
                >
                  {sortLabel(value)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-8 w-8"
            onClick={toggleCollapsed}
            aria-label={t('chat_list_collapse')}
            title={t('chat_list_collapse')}
            aria-expanded
            data-testid="chat-list-toggle"
          >
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
        <div className="shrink-0 px-3 pb-1 pt-2">
          <div className="relative">
            <Input
              type="text"
              fieldSize="xs"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder={t('common_search_channels_contacts')}
              aria-label={t('a11y_search_conversations')}
              className={cn('bg-background/50', query ? 'pr-8' : 'pr-2')}
            />
            {query && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute right-1 top-1/2 -translate-y-1/2"
                onClick={() => setQuery('')}
                aria-label={t('a11y_clear_search')}
                title={t('a11y_clear_search')}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
        <SegmentedPills
          ariaLabel={t('chat_list_filter_label')}
          options={pills}
          value={filter}
          onChange={changeFilter}
          className="shrink-0 flex-nowrap overflow-x-auto px-3 pb-2 pt-1 [scrollbar-width:thin]"
        />
        <div className="relative flex min-h-0 flex-1 flex-col">
          {list}
          {railWanted && railFits && (
            <ListRail
              slim
              label={t('chat_rail_nav')}
              scrollRef={scrollRef}
              totalRows={entries.length}
              rowCount={rows.length}
              rowHeight={ROW_ESTIMATE}
              rowTop={rowTop}
              buildMarks={buildRailMarks}
              onJump={jumpToRow}
            />
          )}
        </div>
        {filter === 'blocked' && (
          <Button
            type="button"
            variant="link"
            size="inline"
            data-testid="chat-list-blocked-manage"
            className="shrink-0 border-t border-border w-full justify-start whitespace-normal rounded-none px-3 py-1.5 text-left text-tiny text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
            onClick={onOpenBlocked}
          >
            {unmatchedBlockCount > 0
              ? t('nav_blocked_unmatched', { count: unmatchedBlockCount })
              : t('nav_blocked_manage')}
          </Button>
        )}
      </aside>
      <SidebarResizeHandle column="chatlist" width={width} />
    </>
  );
});

/** A tile in the collapsed strip: avatar or channel tile with an unread dot. */
const ChatListStripTile = memo(function ChatListStripTile({
  entry,
  active,
  focusable,
  onSelect,
}: {
  entry: ChatListEntry;
  active: boolean;
  focusable: boolean;
  onSelect: (entry: ChatListEntry) => void;
}) {
  const t = useT();
  const unread =
    entry.unreadCount > 0 ? t('a11y_unread_messages', { count: entry.unreadCount }) : null;
  const label = !unread
    ? entry.name
    : entry.isMention
      ? t('nav_quick_item_mention', { name: entry.name, unread })
      : t('nav_quick_item_unread', { name: entry.name, unread });
  return (
    <button
      type="button"
      data-testid="chat-list-tile"
      tabIndex={focusable ? 0 : -1}
      aria-current={active ? 'page' : undefined}
      aria-label={label}
      title={label}
      onClick={() => onSelect(entry)}
      className={cn(
        'flex w-full items-center justify-center border-l-2 border-transparent py-1.5 transition-colors hover:bg-accent',
        active && 'border-l-primary bg-accent'
      )}
    >
      <span className="relative inline-flex">
        <ChatListTile entry={entry} size={32} />
        {entry.unreadCount > 0 && (
          <span
            data-testid="chat-list-tile-dot"
            aria-hidden="true"
            className={cn(
              'absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-card',
              entry.highlight ? 'bg-badge-mention' : 'bg-badge-unread'
            )}
          />
        )}
      </span>
    </button>
  );
});
