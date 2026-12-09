import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Filter,
  Hash,
  MessageSquare,
  MoreHorizontal,
  Search,
  Trash2,
} from 'lucide-react';

import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type {
  AnalyzerSite,
  Channel,
  Contact,
  MeshDeckColumn,
  MeshDeckHide,
  MeshDeckSort,
  Message,
} from '../../types';
import { CONTACT_TYPE_ROOM } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import {
  deckColumnMatches,
  deckDayKey,
  deckHistoryParams,
  deckLiveEdge,
  deckSenderName,
  findDeckChannel,
  findDeckContact,
  mergeDeckMessages,
  MESHDECK_HIDE_OPTIONS,
  MESHDECK_PAGE_SIZE,
  MESHDECK_SENDER_MAX,
  MESHDECK_SORT_OPTIONS,
  passesDeckFilter,
  sortDeckMessages,
} from '../../utils/meshDeck';
import { subscribeLiveMessageEvents } from '../../utils/messageEvents';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { MeshDeckCard } from './MeshDeckCard';
import { cn } from '@/lib/utils';

/** Within this many pixels of its live edge (top, or bottom when oldest first) a column takes new messages in. */
const AT_TOP_PX = 24;
export const MESHDECK_DRAG_TYPE = 'application/x-rtfm-meshdeck-column';

const HIDE_LABEL_KEYS: Record<MeshDeckHide, string> = {
  spam: 'meshdeck_hide_spam',
  duplicates: 'meshdeck_hide_duplicates',
  malformed: 'meshdeck_hide_malformed',
  name_filtered: 'meshdeck_hide_name_filtered',
  bots: 'meshdeck_hide_bots',
  unscoped: 'meshdeck_hide_unscoped',
};

const SORT_LABEL_KEYS: Record<MeshDeckSort, string> = {
  newest: 'meshdeck_sort_newest',
  oldest: 'meshdeck_sort_oldest',
  heard: 'meshdeck_sort_heard',
  hops: 'meshdeck_sort_hops',
};

/** Closes a popover on a press outside `ref` or on Escape. */
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, ref]);
}

export interface MeshDeckColumnViewProps {
  column: MeshDeckColumn;
  index: number;
  count: number;
  channels: Channel[];
  contacts: Contact[];
  radioName?: string;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  analyzerSites?: AnalyzerSite[];
  /** Spam and duplicate flags only exist while Spam Guard is on. */
  spamGuardEnabled: boolean;
  isBot: (message: Message) => boolean;
  onChange: (column: MeshDeckColumn) => void;
  onRemove: (id: string) => void;
  onMove: (id: string, toIndex: number) => void;
  onOpen: (message: Message, conversationName: string) => void;
  /** Reports the received time of the newest loaded message (for "Sort columns"). */
  onLatest?: (id: string, receivedAt: number | undefined) => void;
  className?: string;
}

export function MeshDeckColumnView({
  column,
  index,
  count,
  channels,
  contacts,
  radioName,
  parsePubkeys,
  parseCoordinates,
  linkifyUrls,
  analyzerSites,
  spamGuardEnabled,
  isBot,
  onChange,
  onRemove,
  onMove,
  onOpen,
  onLatest,
  className,
}: MeshDeckColumnViewProps) {
  const t = useT();
  const [messages, setMessages] = useState<Message[]>([]);
  // Live messages that arrived while the column was scrolled away from its live edge.
  const [pending, setPending] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atEdgeRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const liveEdge = deckLiveEdge(column.sort);
  const liveEdgeRef = useRef(liveEdge);
  liveEdgeRef.current = liveEdge;
  const abortRef = useRef<AbortController | null>(null);
  const refillAbortRef = useRef<AbortController | null>(null);
  const filterRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeFilter = useCallback(() => setFilterOpen(false), []);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useDismiss(filterOpen, closeFilter, filterRef);
  useDismiss(menuOpen, closeMenu, menuRef);

  // What the column follows; the filter is applied when rendering, so editing
  // it never reloads.
  const target = useMemo(
    () => ({ id: column.id, kind: column.kind, key: column.key, keyword: column.keyword }),
    [column.id, column.kind, column.key, column.keyword]
  );
  const matches = useCallback((message: Message) => deckColumnMatches(target, message), [target]);
  // Oldest row of the last history page: the cursor for "Load older".
  const cursorRef = useRef<Message | null>(null);

  const load = useCallback(
    async (older: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const page = await api.getMessages(
          {
            ...deckHistoryParams(target),
            limit: MESHDECK_PAGE_SIZE,
            ...(older && cursorRef.current
              ? { before: cursorRef.current.received_at, before_id: cursorRef.current.id }
              : {}),
          },
          controller.signal
        );
        if (abortRef.current !== controller) return;
        // The server's search can read a keyword as an operator (`user:`); the
        // live match is plain text, so history keeps only what that would match.
        const matched = page.filter(matches);
        setMessages((prev) => (older ? mergeDeckMessages(prev, matched) : matched));
        if (!older) setPending([]);
        if (page.length > 0) cursorRef.current = page[page.length - 1];
        setHasOlder(page.length >= MESHDECK_PAGE_SIZE);
      } catch (err) {
        if (!isAbortError(err)) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [target, matches]
  );

  useEffect(() => {
    setMessages([]);
    cursorRef.current = null;
    void load(false);
    return () => {
      abortRef.current?.abort();
      refillAbortRef.current?.abort();
    };
  }, [load]);

  // After a WebSocket reconnect: the newest page again, for messages that were
  // sent while the socket was down. Merged like live messages, so older pages
  // stay loaded and a column scrolled away holds them behind the pill.
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const refill = useCallback(async () => {
    refillAbortRef.current?.abort();
    const controller = new AbortController();
    refillAbortRef.current = controller;
    try {
      const page = await api.getMessages(
        { ...deckHistoryParams(target), limit: MESHDECK_PAGE_SIZE },
        controller.signal
      );
      if (refillAbortRef.current !== controller) return;
      const matched = page.filter(matches);
      if (liveEdgeRef.current === null || atEdgeRef.current) {
        setMessages((prev) => mergeDeckMessages(prev, matched));
        return;
      }
      const shown = new Set(messagesRef.current.map((m) => m.id));
      setMessages((prev) =>
        mergeDeckMessages(
          prev,
          matched.filter((m) => shown.has(m.id))
        )
      );
      setPending((prev) =>
        mergeDeckMessages(
          prev,
          matched.filter((m) => !shown.has(m.id))
        )
      );
    } catch (err) {
      if (!isAbortError(err)) console.error(err);
    } finally {
      if (refillAbortRef.current === controller) refillAbortRef.current = null;
    }
  }, [target, matches]);

  useEffect(
    () =>
      subscribeLiveMessageEvents((event) => {
        switch (event.kind) {
          case 'message': {
            if (!matches(event.message)) return;
            // Heard / hops order has no edge: a new card takes its place at once.
            if (liveEdgeRef.current === null || atEdgeRef.current) {
              setMessages((prev) => mergeDeckMessages(prev, [event.message]));
            } else {
              setPending((prev) => mergeDeckMessages(prev, [event.message]));
            }
            return;
          }
          case 'acked': {
            const patch = (list: Message[]) =>
              list.some((m) => m.id === event.messageId)
                ? list.map((m) =>
                    m.id === event.messageId
                      ? {
                          ...m,
                          acked: event.ackCount,
                          ...(event.paths !== undefined ? { paths: event.paths } : {}),
                        }
                      : m
                  )
                : list;
            setMessages(patch);
            setPending(patch);
            return;
          }
          case 'deleted': {
            const drop = (list: Message[]) =>
              list.some((m) => m.id === event.messageId)
                ? list.filter((m) => m.id !== event.messageId)
                : list;
            setMessages(drop);
            setPending(drop);
            return;
          }
          case 'reconnected':
            void refill();
            return;
          case 'spam': {
            const ids = new Set(event.messageIds);
            const flag = (list: Message[]) =>
              list.some((m) => ids.has(m.id))
                ? list.map((m) =>
                    ids.has(m.id)
                      ? {
                          ...m,
                          spam: event.spam,
                          ...(event.duplicate !== undefined ? { duplicate: event.duplicate } : {}),
                        }
                      : m
                  )
                : list;
            setMessages(flag);
            setPending(flag);
          }
        }
      }),
    [matches, refill]
  );

  const showPending = () => {
    if (pending.length === 0) return;
    setMessages((prev) => mergeDeckMessages(prev, pending));
    setPending([]);
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    lastScrollTopRef.current = el.scrollTop;
    atEdgeRef.current =
      liveEdge === 'bottom'
        ? el.scrollHeight - el.scrollTop - el.clientHeight <= AT_TOP_PX
        : el.scrollTop <= AT_TOP_PX;
    if (atEdgeRef.current && pending.length > 0) showPending();
  };

  const scrollToEdge = useCallback((edge: 'top' | 'bottom' | null, smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const top = edge === 'bottom' ? el.scrollHeight : 0;
    if (smooth && typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
    else el.scrollTop = top;
  }, []);

  const jumpToEdge = () => {
    showPending();
    atEdgeRef.current = true;
    scrollToEdge(liveEdge, true);
  };

  // A new order starts at its live edge, with nothing held back.
  useEffect(() => {
    atEdgeRef.current = true;
    scrollToEdge(deckLiveEdge(column.sort), false);
  }, [column.sort, scrollToEdge]);

  const newestAt = messages[0]?.received_at;
  useEffect(() => {
    onLatest?.(column.id, newestAt);
  }, [onLatest, column.id, newestAt]);

  const channel = column.kind === 'contact' ? undefined : findDeckChannel(channels, column.key);
  const contact = column.kind === 'contact' ? findDeckContact(contacts, column.key) : undefined;
  const title =
    column.kind === 'channel'
      ? (channel?.name ?? (column.key ?? '').slice(0, 8))
      : column.kind === 'contact'
        ? contact?.name || (column.key ?? '').slice(0, 12)
        : `“${column.keyword ?? ''}”`;
  const subtitle =
    column.kind === 'channel'
      ? channel?.flood_scope_override || t('meshdeck_subtitle_channel')
      : column.kind === 'contact'
        ? contact?.type === CONTACT_TYPE_ROOM
          ? t('common_room')
          : t('meshdeck_subtitle_dm')
        : channel
          ? channel.name
          : column.key
            ? column.key.slice(0, 8)
            : t('meshdeck_whole_mesh');
  const KindIcon =
    column.kind === 'channel' ? Hash : column.kind === 'contact' ? MessageSquare : Search;

  const conversationNameOf = useCallback(
    (message: Message): string => {
      if (message.type === 'CHAN') {
        return (
          findDeckChannel(channels, message.conversation_key.toUpperCase())?.name ??
          message.conversation_key.slice(0, 8)
        );
      }
      const c = findDeckContact(contacts, message.conversation_key.toLowerCase());
      return c?.name || message.conversation_key.slice(0, 12);
    },
    [channels, contacts]
  );

  const passes = useCallback(
    (message: Message) =>
      passesDeckFilter(
        column.filter,
        message,
        deckSenderName(message, contacts, radioName ?? null),
        isBot
      ),
    [column.filter, contacts, radioName, isBot]
  );
  const visible = useMemo(
    () => sortDeckMessages(messages.filter(passes), column.sort),
    [messages, passes, column.sort]
  );
  // Oldest first keeps a column that is at the bottom pinned there as cards arrive.
  useLayoutEffect(() => {
    if (liveEdge === 'bottom' && atEdgeRef.current) scrollToEdge('bottom', false);
  }, [visible, liveEdge, scrollToEdge]);
  // Moving a column moves its DOM node, and the browser resets its scroll
  // position: put it back (or back on the bottom edge when oldest first).
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (liveEdgeRef.current === 'bottom' && atEdgeRef.current) scrollToEdge('bottom', false);
    else el.scrollTop = lastScrollTopRef.current;
  }, [index, scrollToEdge]);
  const timeOrder = liveEdge !== null;
  const newCount = useMemo(() => pending.filter(passes).length, [pending, passes]);
  const filterActive = column.filter.sender.trim() !== '' || column.filter.hide.length > 0;
  const hideOptions = MESHDECK_HIDE_OPTIONS.filter(
    (kind) => spamGuardEnabled || (kind !== 'spam' && kind !== 'duplicates')
  );
  const spansConversations = column.kind === 'keyword' && column.key === null;

  const loadOlderButton = hasOlder && !loading && (
    <div className="p-2 text-center">
      <Button type="button" variant="outline" size="sm" onClick={() => void load(true)}>
        {t('meshdeck_load_older')}
      </Button>
    </div>
  );

  const toggleHide = (kind: MeshDeckHide) => {
    const hide = column.filter.hide.includes(kind)
      ? column.filter.hide.filter((k) => k !== kind)
      : [...column.filter.hide, kind];
    onChange({ ...column, filter: { ...column.filter, hide } });
  };

  return (
    <section
      aria-label={t('meshdeck_column_aria', { title })}
      data-testid="meshdeck-column"
      className={cn(
        'meshdeck-column relative flex h-full min-h-0 flex-col rounded-lg border border-border bg-background',
        dropTarget && 'ring-2 ring-primary',
        className
      )}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(MESHDECK_DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(e) => {
        setDropTarget(false);
        const id = e.dataTransfer.getData(MESHDECK_DRAG_TYPE);
        if (!id) return;
        e.preventDefault();
        onMove(id, index);
      }}
    >
      <header
        className="flex items-center gap-2 border-b border-border px-2.5 py-2"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(MESHDECK_DRAG_TYPE, column.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        title={t('meshdeck_drag_hint')}
      >
        <KindIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold leading-tight">{title}</h3>
          <p className="truncate text-[0.6875rem] text-muted-foreground">{subtitle}</p>
        </div>
        {newCount > 0 && (
          <button
            type="button"
            onClick={jumpToEdge}
            className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[0.6875rem] font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            data-testid="meshdeck-new-pill"
          >
            {t('meshdeck_new_count', { count: newCount })}
          </button>
        )}
        <div className="relative" ref={filterRef}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn('h-7 w-7 p-0', filterActive && 'text-primary')}
            aria-label={t('meshdeck_filter')}
            title={t('meshdeck_filter')}
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((open) => !open)}
          >
            <Filter className="h-4 w-4" aria-hidden="true" />
          </Button>
          {filterOpen && (
            <div
              role="dialog"
              aria-label={t('meshdeck_filter')}
              className="absolute right-0 top-8 z-20 w-64 space-y-2 rounded-md border border-border bg-popover p-3 text-sm shadow-lg"
            >
              <label className="block space-y-1">
                <span className="text-xs font-medium">{t('meshdeck_filter_sender')}</span>
                <Input
                  value={column.filter.sender}
                  maxLength={MESHDECK_SENDER_MAX}
                  placeholder={t('meshdeck_filter_sender_placeholder')}
                  onChange={(e) =>
                    onChange({ ...column, filter: { ...column.filter, sender: e.target.value } })
                  }
                  className="h-8"
                />
              </label>
              <fieldset className="space-y-1">
                <legend className="text-xs font-medium">{t('meshdeck_filter_hide')}</legend>
                {hideOptions.map((kind) => (
                  <label key={kind} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={column.filter.hide.includes(kind)}
                      onChange={() => toggleHide(kind)}
                    />
                    {t(HIDE_LABEL_KEYS[kind])}
                  </label>
                ))}
              </fieldset>
            </div>
          )}
        </div>
        <div className="relative" ref={menuRef}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0"
            aria-label={t('meshdeck_column_menu')}
            title={t('meshdeck_column_menu')}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-8 z-20 w-48 rounded-md border border-border bg-popover py-1 text-sm shadow-lg"
            >
              <div className="px-3 pb-0.5 pt-1 text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
                {t('meshdeck_sort_label')}
              </div>
              {MESHDECK_SORT_OPTIONS.map((sort) => (
                <button
                  key={sort}
                  type="button"
                  role="menuitemradio"
                  aria-checked={column.sort === sort}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent"
                  onClick={() => {
                    setMenuOpen(false);
                    if (column.sort !== sort) onChange({ ...column, sort });
                  }}
                >
                  <Check
                    className={cn('h-4 w-4', column.sort !== sort && 'invisible')}
                    aria-hidden="true"
                  />
                  {t(SORT_LABEL_KEYS[sort])}
                </button>
              ))}
              <div className="my-1 border-t border-border" role="separator" />
              <button
                type="button"
                role="menuitem"
                disabled={index === 0}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  setMenuOpen(false);
                  onMove(column.id, index - 1);
                }}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t('meshdeck_move_left')}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={index >= count - 1}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent disabled:opacity-40"
                onClick={() => {
                  setMenuOpen(false);
                  onMove(column.id, index + 1);
                }}
              >
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
                {t('meshdeck_move_right')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-destructive hover:bg-accent"
                onClick={() => {
                  setMenuOpen(false);
                  onRemove(column.id);
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {t('meshdeck_remove_column')}
              </button>
            </div>
          )}
        </div>
      </header>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2"
        data-testid="meshdeck-column-scroll"
      >
        {error && (
          <p className="p-2 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
        {!loading && !error && visible.length === 0 && (
          <p className="p-4 text-center text-sm text-muted-foreground">
            {column.kind === 'keyword' ? t('meshdeck_empty_keyword') : t('meshdeck_empty')}
          </p>
        )}
        {liveEdge === 'bottom' && loadOlderButton}
        {visible.map((message, i) => {
          const day = deckDayKey(message.received_at);
          const showDay = timeOrder && (i === 0 || deckDayKey(visible[i - 1].received_at) !== day);
          return (
            <Fragment key={message.id}>
              {showDay && (
                <div className="py-1 text-center text-[0.6875rem] font-medium text-muted-foreground">
                  {formatDateTime(message.received_at * 1000, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'short',
                  })}
                </div>
              )}
              <MeshDeckCard
                message={message}
                senderName={deckSenderName(message, contacts, radioName ?? null)}
                conversationName={spansConversations ? conversationNameOf(message) : null}
                channels={channels}
                contacts={contacts}
                radioName={radioName}
                parsePubkeys={parsePubkeys}
                parseCoordinates={parseCoordinates}
                linkifyUrls={linkifyUrls}
                analyzerSites={analyzerSites}
                onOpen={(m) => onOpen(m, conversationNameOf(m))}
              />
            </Fragment>
          );
        })}
        {loading && (
          <p className="p-3 text-center text-sm text-muted-foreground" role="status">
            {t('common_loading')}
          </p>
        )}
        {liveEdge !== 'bottom' && loadOlderButton}
      </div>
    </section>
  );
}
