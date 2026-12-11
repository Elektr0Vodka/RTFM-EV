import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, BookmarkMinus, Download, NotebookPen, RefreshCw } from 'lucide-react';

import { api, isAbortError } from '../api';
import { useT } from '../i18n';
import { plainMessageText } from '../utils/chatMarkup';
import { useChatMarkup } from '../utils/chatMarkupPreference';
import type { BookmarkEntry, Channel, Contact, Message, MessageImage } from '../types';
import { subscribeBookmarkEvents } from '../utils/bookmarkEvents';
import { saveMessageBookmarkNote, toggleMessageBookmark } from '../utils/bookmarkActions';
import { formatTime } from '../utils/messageParser';
import { messageImageSrc } from '../utils/messageImage';
import { BOOKMARK_NOTE_MAX_LENGTH } from './MessageRowActions';
import { Button } from './ui/button';
import { PageBody, PageHeader, PageShell } from './ui/page';
import { ListSortControl } from './ListSortControl';
import { useListSortState, type ListOrderParam, type ListSort } from '../utils/listOrderPreference';

const BOOKMARK_SORTS: readonly ListSort[] = ['time', 'message', 'conversation', 'sender'];
interface BookmarkView {
  sort: ListSort;
  order: ListOrderParam;
}
import { toast } from './ui/sonner';
import { cn } from '@/lib/utils';
import { Textarea } from './ui/textarea';
import { Loading } from './ui/loading';
import { EmptyState } from './ui/empty-state';

const PAGE_SIZE = 50;

export interface BookmarksViewProps {
  contacts: Contact[];
  channels: Channel[];
  /** Only this conversation's bookmarks (the per-chat "Bookmarked only" view). */
  conversationKey?: string;
  /** Open a bookmarked message (jump to it in its conversation). */
  onSelect: (message: Message, conversationName: string) => void;
  /** Hide the heading bar (when embedded in a chat). */
  embedded?: boolean;
}

/** Bookmarked messages, newest bookmark first by default, with notes, remove and export. */
export function BookmarksView({
  contacts,
  channels,
  conversationKey,
  onSelect,
  embedded = false,
}: BookmarksViewProps) {
  const t = useT();
  const renderChatMarkup = useChatMarkup();
  const [entries, setEntries] = useState<BookmarkEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const sortState = useListSortState(
    conversationKey ? 'bookmarks-chat' : 'bookmarks',
    BOOKMARK_SORTS
  );
  const { sort, order } = sortState;
  const view = useMemo<BookmarkView>(() => ({ sort, order }), [sort, order]);
  const entriesRef = useRef<BookmarkEntry[]>([]);
  // Layout effect: the ref must match the rows on screen before a bookmark
  // event can arrive, or a note change reloads the list instead of updating.
  useLayoutEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  const load = useCallback(
    async (after: BookmarkEntry | null, listView: BookmarkView, loaded: number) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const page = await api.getBookmarks(
          {
            limit: PAGE_SIZE,
            order: listView.order,
            ...(listView.sort !== 'time' && { sort: listView.sort }),
            // Time sort: the cursor is the last row shown (older than it when newest first,
            // newer when oldest first). Every other sort pages by how many rows are shown.
            ...(after &&
              (listView.sort !== 'time'
                ? { offset: loaded }
                : listView.order === 'oldest'
                  ? { after: after.created_at, after_id: after.message.id }
                  : { before: after.created_at, before_id: after.message.id })),
            ...(conversationKey && { conversation_key: conversationKey }),
          },
          controller.signal
        );
        if (abortRef.current !== controller) return;
        setEntries((prev) => {
          if (!after) return page;
          const seen = new Set(prev.map((e) => e.message.id));
          return [...prev, ...page.filter((e) => !seen.has(e.message.id))];
        });
        setHasMore(page.length >= PAGE_SIZE);
      } catch (err) {
        if (!isAbortError(err)) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
        }
      }
    },
    [conversationKey]
  );

  useEffect(() => {
    void load(null, view, 0);
    return () => abortRef.current?.abort();
  }, [load, view]);

  // Another tab (or a chat row) changed a bookmark: drop removed ones, update
  // notes in place, and reload the first page for new ones.
  useEffect(
    () =>
      subscribeBookmarkEvents((payload) => {
        if (conversationKey && payload.conversation_key !== conversationKey) return;
        if (!payload.bookmarked) {
          setEntries((prev) => prev.filter((e) => e.message.id !== payload.message_id));
          return;
        }
        if (!entriesRef.current.some((e) => e.message.id === payload.message_id)) {
          void load(null, view, 0);
          return;
        }
        setEntries((prev) =>
          prev.map((e) => (e.message.id === payload.message_id ? { ...e, note: payload.note } : e))
        );
      }),
    [conversationKey, load, view]
  );

  const conversationName = useCallback(
    (entry: BookmarkEntry): string => {
      if (entry.conversation_name) return entry.conversation_name;
      const message = entry.message;
      if (message.type === 'CHAN') {
        const key = message.conversation_key.toUpperCase();
        return (
          channels.find((c) => c.key.toUpperCase() === key)?.name ??
          message.conversation_key.slice(0, 8)
        );
      }
      const key = message.conversation_key.toLowerCase();
      return (
        contacts.find((c) => c.public_key.toLowerCase() === key)?.name ??
        message.conversation_key.slice(0, 12)
      );
    },
    [channels, contacts]
  );

  const remove = async (entry: BookmarkEntry) => {
    try {
      await toggleMessageBookmark({ ...entry.message, bookmarked: true });
    } catch (err) {
      toast.error(t('common_action_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const saveNote = async (entry: BookmarkEntry) => {
    setEditingId(null);
    try {
      await saveMessageBookmarkNote(entry.message, noteDraft.trim() || null);
    } catch (err) {
      toast.error(t('common_action_failed'), {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const actionClass = 'rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground';

  return (
    <PageShell>
      {!embedded && (
        <PageHeader
          icon={Bookmark}
          title={t('nav_bookmarks')}
          actions={
            <>
              <Button type="button" variant="ghost" size="sm" asChild>
                <a href={api.bookmarkExportUrl('md')} download title={t('bookmarks_export_md')}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span className="text-xs">{t('bookmarks_export_md_short')}</span>
                </a>
              </Button>
              <Button type="button" variant="ghost" size="sm" asChild>
                <a href={api.bookmarkExportUrl('csv')} download title={t('bookmarks_export_csv')}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span className="text-xs">{t('bookmarks_export_csv_short')}</span>
                </a>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void load(null, view, 0)}
                disabled={loading}
                aria-label={t('bookmarks_refresh')}
                title={t('bookmarks_refresh')}
              >
                <RefreshCw
                  className={cn('h-4 w-4', loading && 'animate-spin')}
                  aria-hidden="true"
                />
              </Button>
            </>
          }
        />
      )}

      <PageBody padded={false}>
        <div className={cn('border-b border-border/50 px-4 py-2', embedded && 'flex justify-end')}>
          <ListSortControl state={sortState} sorts={BOOKMARK_SORTS} />
        </div>
        {!loading && !error && entries.length === 0 && (
          <EmptyState title={t(conversationKey ? 'bookmarks_empty_chat' : 'bookmarks_empty')} />
        )}

        {error && (
          <div className="p-4 text-sm text-destructive" role="alert">
            {error}
          </div>
        )}

        {entries.map((entry) => {
          const message = entry.message;
          const name = conversationName(entry);
          const prefix = message.sender_name ? `${message.sender_name}: ` : null;
          const rawBody =
            prefix && message.text.startsWith(prefix)
              ? message.text.slice(prefix.length)
              : message.text;
          const body = renderChatMarkup ? plainMessageText(rawBody) : rawBody;
          const sender = message.outgoing ? t('bookmarks_sender_you') : message.sender_name;
          return (
            <div
              key={message.id}
              className="flex items-start gap-1 border-b border-border/50 px-4 py-3"
              data-testid="bookmark-row"
            >
              <button
                type="button"
                className="min-w-0 flex-1 text-left rounded hover:bg-accent/50 transition-colors focus-visible:outline-hidden focus-visible:bg-accent/50"
                onClick={() => onSelect(message, name)}
              >
                <div className="flex items-center gap-2 mb-1">
                  {!conversationKey && (
                    <>
                      <span
                        className={cn(
                          'text-micro font-medium px-1.5 py-0.5 rounded',
                          message.type === 'CHAN'
                            ? 'bg-primary/20 text-primary'
                            : 'bg-secondary text-secondary-foreground'
                        )}
                      >
                        {message.type === 'CHAN'
                          ? t('packet_context_title_channel')
                          : t('map_packet_legend_dm')}
                      </span>
                      <span className="text-xs font-medium text-foreground truncate">{name}</span>
                    </>
                  )}
                  <span className="text-tiny text-muted-foreground ml-auto shrink-0">
                    {formatTime(message.received_at)}
                  </span>
                </div>
                <div className="text-compact text-foreground/80 line-clamp-3 wrap-break-word">
                  {sender && <span className="text-muted-foreground">{sender}: </span>}
                  {message.mcoimg ? <BookmarkPicture image={message.mcoimg} /> : body}
                </div>
                {entry.note && editingId !== message.id && (
                  <div className="mt-1 text-xs italic text-muted-foreground wrap-break-word">
                    {entry.note}
                  </div>
                )}
              </button>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  className={actionClass}
                  aria-label={t('chat_bookmark_note_action')}
                  title={t('chat_bookmark_note_action')}
                  onClick={() => {
                    setNoteDraft(entry.note ?? '');
                    setEditingId(editingId === message.id ? null : message.id);
                  }}
                >
                  <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={actionClass}
                  aria-label={t('chat_remove_bookmark_action')}
                  title={t('chat_remove_bookmark_action')}
                  onClick={() => void remove(entry)}
                >
                  <BookmarkMinus className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}

        {editingId !== null && (
          <NoteEditor
            value={noteDraft}
            onChange={setNoteDraft}
            onCancel={() => setEditingId(null)}
            onSave={() => {
              const entry = entries.find((e) => e.message.id === editingId);
              if (entry) void saveNote(entry);
            }}
          />
        )}

        {loading && <Loading className="p-4 text-center" />}

        {!loading && hasMore && entries.length > 0 && (
          <div className="p-3 text-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void load(entries[entries.length - 1], view, entries.length)}
            >
              {t('search_load_more')}
            </Button>
          </div>
        )}
      </PageBody>
    </PageShell>
  );
}

/** An MCOimg picture as a small thumbnail; the raw `im3:`/`im4:` text is never shown. */
function BookmarkPicture({ image }: { image: MessageImage }) {
  const t = useT();
  const src = messageImageSrc(image);
  if (!src || !image.width || !image.height) {
    return <span className="italic text-muted-foreground">{t('chat_mcoimg_undecodable')}</span>;
  }
  const size = { width: image.width, height: image.height };
  return (
    <img
      src={src}
      alt={t('chat_mcoimg_alt', size)}
      data-testid="bookmark-picture"
      className="mt-1 block h-16 w-auto rounded-sm"
      style={image.format === 'mcoimg_v4' ? undefined : { imageRendering: 'pixelated' }}
      draggable={false}
    />
  );
}

function NoteEditor({
  value,
  onChange,
  onCancel,
  onSave,
}: {
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useT();
  return (
    <form
      className="sticky bottom-0 flex flex-col gap-1.5 border-t border-border bg-popover p-3"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <Textarea
        fieldSize="xs"
        className="min-h-16 resize-y text-compact"
        aria-label={t('chat_bookmark_note_label')}
        placeholder={t('chat_bookmark_note_placeholder')}
        maxLength={BOOKMARK_NOTE_MAX_LENGTH}
        value={value}
        autoFocus
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
        }}
      />
      <div className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('common_cancel')}
        </Button>
        <Button type="submit" size="sm">
          {t('common_save')}
        </Button>
      </div>
    </form>
  );
}
