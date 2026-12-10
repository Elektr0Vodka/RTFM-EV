import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Columns3, Plus } from 'lucide-react';

import { api } from '../../api';
import { useT } from '../../i18n';
import { useIsMobile } from '../../map/controls/breakpoints';
import type {
  AnalyzerSite,
  Channel,
  Contact,
  MeshDeckColumn,
  MeshDeckHide,
  Message,
} from '../../types';
import { isBotMessage, useBotLists } from '../../utils/botLists';
import {
  type DeckColumnOrder,
  MESHDECK_MAX_COLUMNS,
  moveDeckColumn,
  sortDeckColumns,
} from '../../utils/meshDeck';
import type { SearchNavigateTarget } from '../SearchView';
import { Button } from '../ui/button';
import { PageHeader, PageShell } from '../ui/page';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { MeshDeckAddColumnDialog } from './MeshDeckAddColumnDialog';
import { MeshDeckColumnView } from './MeshDeckColumnView';

/** Column edits are saved this long after the last change (typing in a filter). */
const SAVE_DELAY_MS = 600;

export interface MeshDeckViewProps {
  channels: Channel[];
  contacts: Contact[];
  radioName: string | null;
  parsePubkeys?: boolean;
  parseCoordinates?: boolean;
  linkifyUrls?: boolean;
  analyzerSites?: AnalyzerSite[];
  spamGuardEnabled?: boolean;
  /** The chat's hide filters; a new column starts with these. */
  hideSpam?: boolean;
  hideDuplicates?: boolean;
  hideMalformed?: boolean;
  hideNameFiltered?: boolean;
  hideBots?: boolean;
  onNavigateToMessage: (target: SearchNavigateTarget) => void;
}

/**
 * MeshDeck: side-by-side columns that each follow a channel, a DM or room, or
 * a keyword. The column set is stored on the server (`/api/meshdeck`); each
 * column loads its own history and follows new messages live. Read-only.
 */
export function MeshDeckView({
  channels,
  contacts,
  radioName,
  parsePubkeys,
  parseCoordinates,
  linkifyUrls,
  analyzerSites,
  spamGuardEnabled = false,
  hideSpam = false,
  hideDuplicates = false,
  hideMalformed = false,
  hideNameFiltered = false,
  hideBots = false,
  onNavigateToMessage,
}: MeshDeckViewProps) {
  const t = useT();
  const isMobile = useIsMobile();
  const [columns, setColumns] = useState<MeshDeckColumn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  // Newest loaded message per column, reported by the columns, for "Sort columns".
  const latestRef = useRef(new Map<string, number>());
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unsavedRef = useRef<MeshDeckColumn[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getMeshDeck(controller.signal)
      .then((state) => {
        setColumns(state.columns);
        setLoaded(true);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : String(err));
        setLoaded(true);
      });
    return () => controller.abort();
  }, []);

  const flushSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
    const next = unsavedRef.current;
    unsavedRef.current = null;
    if (!next) return;
    api.saveMeshDeck({ columns: next }).catch((err) => {
      toast.error(t('meshdeck_save_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    });
  }, [t]);

  // Leaving the page saves what is still waiting.
  useEffect(() => flushSave, [flushSave]);

  const update = useCallback(
    (next: MeshDeckColumn[]) => {
      setColumns(next);
      unsavedRef.current = next;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(flushSave, SAVE_DELAY_MS);
    },
    [flushSave]
  );

  const botLists = useBotLists();
  const isBot = useCallback(
    (message: Message) => botLists !== null && isBotMessage(message),
    [botLists]
  );

  const defaultHide = useMemo<MeshDeckHide[]>(() => {
    const hide: MeshDeckHide[] = [];
    if (spamGuardEnabled && hideSpam) hide.push('spam');
    if (spamGuardEnabled && hideDuplicates) hide.push('duplicates');
    if (hideMalformed) hide.push('malformed');
    if (hideNameFiltered) hide.push('name_filtered');
    if (hideBots) hide.push('bots');
    return hide;
  }, [spamGuardEnabled, hideSpam, hideDuplicates, hideMalformed, hideNameFiltered, hideBots]);

  const onChange = useCallback(
    (column: MeshDeckColumn) => update(columns.map((c) => (c.id === column.id ? column : c))),
    [columns, update]
  );
  const onRemove = useCallback(
    (id: string) => update(columns.filter((c) => c.id !== id)),
    [columns, update]
  );
  const onMove = useCallback(
    (id: string, toIndex: number) => {
      const next = moveDeckColumn(columns, id, toIndex);
      if (next !== columns) update(next);
    },
    [columns, update]
  );
  const onAdd = (column: MeshDeckColumn) => {
    update([...columns, column]);
    setActiveId(column.id);
  };
  const onOpen = useCallback(
    (message: Message, conversationName: string) =>
      onNavigateToMessage({
        id: message.id,
        type: message.type,
        conversation_key: message.conversation_key,
        conversation_name: conversationName,
      }),
    [onNavigateToMessage]
  );

  const onLatest = useCallback((id: string, receivedAt: number | undefined) => {
    if (receivedAt === undefined) latestRef.current.delete(id);
    else latestRef.current.set(id, receivedAt);
  }, []);

  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [sortOpen]);

  const full = columns.length >= MESHDECK_MAX_COLUMNS;
  const active = columns.find((c) => c.id === activeId) ?? columns[0] ?? null;

  const columnTitle = (column: MeshDeckColumn): string => {
    if (column.kind === 'keyword') return `“${column.keyword ?? ''}”`;
    if (column.kind === 'channel') {
      return (
        channels.find((c) => c.key.toUpperCase() === column.key)?.name ??
        (column.key ?? '').slice(0, 8)
      );
    }
    return (
      contacts.find((c) => c.public_key.toLowerCase() === column.key)?.name ||
      (column.key ?? '').slice(0, 12)
    );
  };

  const sortColumns = (order: DeckColumnOrder) => {
    setSortOpen(false);
    const next = sortDeckColumns(
      columns,
      order,
      (column) => columnTitle(column).replace(/^“|”$/g, ''),
      (column) => latestRef.current.get(column.id)
    );
    if (next.some((column, i) => column !== columns[i])) update(next);
  };

  const columnOrders: { order: DeckColumnOrder; label: string }[] = [
    { order: 'name', label: t('meshdeck_sort_columns_name') },
    { order: 'kind', label: t('meshdeck_sort_columns_kind') },
    { order: 'latest', label: t('meshdeck_sort_columns_latest') },
  ];

  const renderColumn = (column: MeshDeckColumn, index: number, className: string) => (
    <MeshDeckColumnView
      key={column.id}
      column={column}
      index={index}
      count={columns.length}
      channels={channels}
      contacts={contacts}
      radioName={radioName ?? undefined}
      parsePubkeys={parsePubkeys}
      parseCoordinates={parseCoordinates}
      linkifyUrls={linkifyUrls}
      analyzerSites={analyzerSites}
      spamGuardEnabled={spamGuardEnabled}
      isBot={isBot}
      onChange={onChange}
      onRemove={onRemove}
      onMove={onMove}
      onOpen={onOpen}
      onLatest={onLatest}
      className={className}
    />
  );

  return (
    <PageShell className="meshdeck-page" data-testid="meshdeck-page">
      <PageHeader
        icon={Columns3}
        title={t('nav_meshdeck')}
        titleAddon={
          <span
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[0.6875rem] font-medium text-primary"
            title={t('meshdeck_live_title')}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
            {t('meshdeck_live')}
          </span>
        }
        actions={
          <>
            {isMobile && columns.length > 0 && (
              <Select
                fieldSize="xs"
                aria-label={t('meshdeck_switch_column')}
                className="max-w-[11rem] text-sm w-auto"
                value={active?.id ?? ''}
                onChange={(e) => setActiveId(e.target.value)}
              >
                {columns.map((column) => (
                  <option key={column.id} value={column.id}>
                    {columnTitle(column)}
                  </option>
                ))}
              </Select>
            )}
            {columns.length > 1 && (
              <div className="relative" ref={sortMenuRef}>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-haspopup="menu"
                  aria-expanded={sortOpen}
                  aria-label={t('meshdeck_sort_columns')}
                  title={t('meshdeck_sort_columns')}
                  onClick={() => setSortOpen((open) => !open)}
                >
                  <ArrowDownUp className="h-4 w-4" aria-hidden="true" />
                </Button>
                {sortOpen && (
                  <div
                    role="menu"
                    aria-label={t('meshdeck_sort_columns')}
                    className="absolute right-0 top-9 z-30 w-52 rounded-md border border-border bg-popover py-1 text-sm shadow-lg"
                  >
                    {columnOrders.map(({ order, label }) => (
                      <button
                        key={order}
                        type="button"
                        role="menuitem"
                        className="block w-full px-3 py-1.5 text-left hover:bg-accent"
                        onClick={() => sortColumns(order)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAddOpen(true)}
              disabled={!loaded || full}
              title={full ? t('meshdeck_full', { max: MESHDECK_MAX_COLUMNS }) : undefined}
            >
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              {isMobile ? t('meshdeck_add') : t('meshdeck_add_column')}
            </Button>
          </>
        }
      />

      {loadError && (
        <p className="p-4 text-sm text-destructive" role="alert">
          {t('meshdeck_load_failed', { error: loadError })}
        </p>
      )}

      {loaded && !loadError && columns.length === 0 && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <Columns3 className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
          <p className="max-w-md text-sm text-muted-foreground">{t('meshdeck_empty_deck')}</p>
          <Button type="button" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
            {t('meshdeck_add_column')}
          </Button>
        </div>
      )}

      {columns.length > 0 &&
        (isMobile ? (
          <div className="min-h-0 flex-1 p-2">
            {active && renderColumn(active, columns.indexOf(active), 'w-full')}
          </div>
        ) : (
          <div
            className="flex min-h-0 flex-1 gap-2 overflow-x-auto p-2"
            data-testid="meshdeck-columns"
          >
            {columns.map((column, index) => renderColumn(column, index, 'w-80 shrink-0'))}
          </div>
        ))}

      <MeshDeckAddColumnDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdd={onAdd}
        channels={channels}
        contacts={contacts}
        defaultHide={defaultHide}
      />
    </PageShell>
  );
}
