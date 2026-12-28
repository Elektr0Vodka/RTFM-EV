import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Eye, EyeOff, Flag, Pencil, Plus, Trash2 } from 'lucide-react';

import { api, isAbortError, type EventQuery } from '../../api';
import { categoryName, eventSubject, eventWhen } from '../../eventMarks/labels';
import { MarkShape, useMarkColour } from '../../eventMarks/MarkShape';
import { useT } from '../../i18n';
import { fromLocalInput } from '../../lib/dashboards/timeRange';
import type { EventCategory, EventMark, EventSubjectType } from '../../types';
import { eventMarksChanged, subscribeEventMarksChanged } from '../../utils/eventMarkEvents';
import { useEventCategories } from '../charts/useEventMarks';
import { DateTimeField } from '../DateTimeField';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { EmptyState } from '../ui/empty-state';
import { FilterChip } from '../ui/filter-chip';
import { Loading } from '../ui/loading';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { Select } from '../ui/select';
import { toast } from '../ui/sonner';
import { PageTabs } from '../ui/tabs';
import { filesNote, uploadedFiles } from './attachments';
import { AttachmentList } from './EventAttachments';
import { EVENT_SUBJECT_TYPES, EventDialog } from './EventDialog';
import { EventMarksSettings } from './EventMarksSettings';
import { OriginBadge, OriginFilter, RemoveOrigin, useEventOrigins } from './EventOrigin';
import { EventSources } from './EventSources';
import { EventTransfer } from './EventTransfer';

// With the charts it draws, so only fetched when asked for.
const ImpactDialog = lazy(() =>
  import('./ImpactDialog').then((m) => ({ default: m.ImpactDialog }))
);

const PAGE_SIZE = 50;
type Order = 'desc' | 'asc';
/** The chosen order of the list, per browser. */
const ORDER_KEY = 'rtfm-ev-event-log-order';
function readOrder(): Order {
  try {
    return localStorage.getItem(ORDER_KEY) === 'asc' ? 'asc' : 'desc';
  } catch {
    return 'desc';
  }
}
function saveOrder(order: Order) {
  try {
    localStorage.setItem(ORDER_KEY, order);
  } catch {
    // Storage off: the choice holds until the page is left.
  }
}

/** A note past this is folded: more lines, or enough text to wrap past them on a phone. */
const NOTE_LINES = 6;
const NOTE_CHARS = 200;

/** The note as typed: plain text, with its line breaks and runs of spaces. */
function EventNote({ note }: { note: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = note.length > NOTE_CHARS || note.split('\n').length > NOTE_LINES;
  return (
    <div className="col-span-2 mt-1 min-w-0">
      <p
        className={`whitespace-pre-wrap break-words font-mono text-xs ${
          long && !open ? 'line-clamp-6' : ''
        }`}
        data-testid="event-note"
      >
        {note}
      </p>
      {long && (
        <Button
          type="button"
          variant="link"
          size="inline"
          className="text-xs"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {t(open ? 'event_note_less' : 'event_note_more')}
        </Button>
      )}
    </div>
  );
}

/** Start of the day after `date` (YYYY-MM-DD) here; not every day has 24 hours. */
function nextDayStart(date: string): number | null {
  const start = fromLocalInput(`${date}T00:00`);
  if (start === null) return null;
  const day = new Date(start * 1000);
  day.setDate(day.getDate() + 1);
  return Math.floor(day.getTime() / 1000);
}

export type EventLogTab = 'event-log' | 'categories' | 'sources';

interface Filter {
  categoryId: number | null;
  subjectType: EventSubjectType | null;
  /** Set by pressing the subject of an event. */
  subject: { key: string; name: string } | null;
  /** Who or what added it, as the server's `source`. */
  source: string | null;
  /** `YYYY-MM-DD`, or empty. */
  from: string;
  to: string;
}

const NO_FILTER: Filter = {
  categoryId: null,
  subjectType: null,
  subject: null,
  source: null,
  from: '',
  to: '',
};

const isFiltered = (f: Filter) =>
  f.categoryId !== null ||
  f.subjectType !== null ||
  f.source !== null ||
  f.from !== '' ||
  f.to !== '';

function EventRow({
  event,
  category,
  onEdit,
  onCompare,
  onSubject,
}: {
  event: EventMark;
  category: EventCategory | undefined;
  onEdit: () => void;
  onCompare: () => void;
  onSubject: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const markColour = useMarkColour();

  const act = async (action: () => Promise<unknown>) => {
    try {
      await action();
      eventMarksChanged();
    } catch (err) {
      toast.error(t('event_change_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };
  const remove = async () => {
    const ok = await confirm({
      title: t('event_delete_title'),
      description:
        t('event_delete_confirm', { title: event.title }) +
        (await filesNote(t, uploadedFiles(event.attachments))),
      confirmLabel: t('common_delete'),
      destructive: true,
    });
    if (ok) await act(() => api.deleteEventMark(event.id));
  };
  const hideLabel = t(event.hidden ? 'event_action_show' : 'event_action_hide', {
    title: event.title,
  });
  const editLabel = t('event_action_edit', { title: event.title });
  const deleteLabel = t('event_action_delete', { title: event.title });
  const compareLabel = t('event_impact_action', { title: event.title });

  return (
    <li
      className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 py-2.5"
      data-testid="event-row"
    >
      <div className="min-w-0" data-testid="event-lines">
        <div className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <MarkShape
            shape={category?.shape ?? 'flag'}
            colour={category ? markColour(category) : 'var(--cat-slate)'}
            className="mt-0.5 h-3 w-3"
          />
          <div className="flex min-w-0 flex-wrap gap-x-2">
            <span>{category ? categoryName(category, t) : ''}</span>
            <span>{eventWhen(event, t)}</span>
          </div>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-sm font-medium">{event.title}</span>
          <OriginBadge source={event.source} />
          {event.hidden && (
            <Badge className="bg-muted text-muted-foreground">{t('event_hidden_badge')}</Badge>
          )}
        </div>
        <div className="flex min-w-0 gap-x-1 text-xs text-muted-foreground">
          <span className="shrink-0">{t('event_subject')}: </span>
          {event.subject_type === 'install' ? (
            <span>{eventSubject(event, t)}</span>
          ) : (
            <Button
              type="button"
              variant="link"
              size="inline"
              className="min-w-0 truncate text-xs"
              title={t('event_filter_subject', { name: eventSubject(event, t) })}
              onClick={onSubject}
            >
              {eventSubject(event, t)}
            </Button>
          )}
        </div>
      </div>
      <div className="flex shrink-0">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={compareLabel}
          title={compareLabel}
          onClick={onCompare}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={editLabel}
          title={editLabel}
          onClick={onEdit}
        >
          <Pencil className="h-3.5 w-3.5" aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={hideLabel}
          title={hideLabel}
          onClick={() => void act(() => api.updateEventMark(event.id, { hidden: !event.hidden }))}
        >
          {event.hidden ? (
            <Eye className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <EyeOff className="h-3.5 w-3.5" aria-hidden />
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={deleteLabel}
          title={deleteLabel}
          onClick={() => void remove()}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </div>
      {event.note && <EventNote note={event.note} />}
      <AttachmentList eventId={event.id} attachments={event.attachments} />
    </li>
  );
}

/** The filter as the server takes it. */
function filterQuery(filter: Filter): EventQuery {
  const until = nextDayStart(filter.to);
  return {
    startTs: (filter.from && fromLocalInput(`${filter.from}T00:00`)) || undefined,
    endTs: until === null ? undefined : until - 1,
    categoryId: filter.categoryId ?? undefined,
    subjectType: filter.subjectType ?? undefined,
    subjectKey: filter.subject?.key,
    source: filter.source ?? undefined,
  };
}

/** What the list shows now, for its export. */
interface ListView {
  order: Order;
  /** Null while nothing is filtered. */
  filtered: EventQuery | null;
}

function EventList({
  onAdd,
  onEdit,
  onView,
}: {
  onAdd: () => void;
  onEdit: (event: EventMark) => void;
  onView: (view: ListView) => void;
}) {
  const t = useT();
  const categories = useEventCategories();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [comparing, setComparing] = useState<EventMark | null>(null);
  const [order, setOrder] = useState<Order>(readOrder);
  useEffect(() => {
    onView({ order, filtered: isFiltered(filter) ? filterQuery(filter) : null });
  }, [filter, order, onView]);
  const [events, setEvents] = useState<EventMark[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const shownRef = useRef(0);
  shownRef.current = events?.length ?? 0;

  /** `more`: the next page; otherwise as many as are shown now, from the top. */
  const load = useCallback(
    async (more: boolean, limit = PAGE_SIZE) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      try {
        const page = await api.getEventMarks(
          {
            ...filterQuery(filter),
            order,
            limit,
            offset: more ? shownRef.current : 0,
          },
          controller.signal
        );
        setEvents((prev) => {
          if (!more || !prev) return page.items;
          const seen = new Set(prev.map((e) => e.id));
          return [...prev, ...page.items.filter((e) => !seen.has(e.id))];
        });
        setTotal(page.total);
        setError(null);
      } catch (err) {
        if (!isAbortError(err)) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (request.current === controller) setLoading(false);
      }
    },
    [filter, order]
  );
  useEffect(() => {
    void load(false);
    const stop = subscribeEventMarksChanged(
      () => void load(false, Math.min(1000, Math.max(PAGE_SIZE, shownRef.current)))
    );
    return () => {
      stop();
      request.current?.abort();
    };
  }, [load]);

  const origins = useEventOrigins();
  const clearSource = useCallback(() => setFilter((f) => ({ ...f, source: null })), []);

  const byId = new Map(categories?.map((c) => [c.id, c]));
  const filtered = isFiltered(filter);
  const change = (patch: Partial<Filter>) => setFilter((f) => ({ ...f, ...patch }));

  if (events === null) {
    return error ? (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    ) : (
      <Loading />
    );
  }
  if (events.length === 0 && !filtered) {
    return (
      <EmptyState
        icon={Flag}
        title={t('event_log_empty')}
        description={t('event_log_empty_hint')}
        textClassName="max-w-md"
        action={
          <Button type="button" size="sm" onClick={onAdd}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('event_add')}
          </Button>
        }
      />
    );
  }
  return (
    <div className="max-w-3xl space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="space-y-1 text-xs">
          <span className="block text-muted-foreground">{t('event_category')}</span>
          <Select
            fieldSize="xs"
            className="w-40"
            value={filter.categoryId ?? ''}
            onChange={(e) => change({ categoryId: e.target.value ? Number(e.target.value) : null })}
          >
            <option value="">{t('event_filter_all')}</option>
            {categories?.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryName(c, t)}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1 text-xs">
          <span className="block text-muted-foreground">{t('event_subject')}</span>
          <Select
            fieldSize="xs"
            className="w-40"
            value={filter.subjectType ?? ''}
            onChange={(e) =>
              change({
                subjectType: (e.target.value || null) as EventSubjectType | null,
                subject: null,
              })
            }
          >
            <option value="">{t('event_filter_all')}</option>
            {EVENT_SUBJECT_TYPES.map((type) => (
              <option key={type} value={type}>
                {t(`event_subject_${type}`)}
              </option>
            ))}
          </Select>
        </label>
        <OriginFilter
          origins={origins}
          value={filter.source}
          onChange={(source) => change({ source })}
        />
        <div className="space-y-1 text-xs">
          <span className="block text-muted-foreground">{t('event_filter_from')}</span>
          <DateTimeField
            aria-label={t('event_filter_from')}
            value={filter.from}
            onChange={(from) => change({ from })}
            className="h-8 px-2 text-xs"
          />
        </div>
        <div className="space-y-1 text-xs">
          <span className="block text-muted-foreground">{t('event_filter_to')}</span>
          <DateTimeField
            aria-label={t('event_filter_to')}
            value={filter.to}
            onChange={(to) => change({ to })}
            className="h-8 px-2 text-xs"
          />
        </div>
        <label className="space-y-1 text-xs">
          <span className="block text-muted-foreground">{t('event_order')}</span>
          <Select
            fieldSize="xs"
            className="w-40"
            value={order}
            onChange={(e) => {
              const next = e.target.value as Order;
              saveOrder(next);
              setOrder(next);
            }}
          >
            <option value="desc">{t('event_order_newest')}</option>
            <option value="asc">{t('event_order_oldest')}</option>
          </Select>
        </label>
        {filter.subject && (
          <FilterChip label={filter.subject.name} onRemove={() => change({ subject: null })} />
        )}
        {filtered && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setFilter(NO_FILTER)}>
            {t('event_filter_clear')}
          </Button>
        )}
        <RemoveOrigin origins={origins} value={filter.source} onRemoved={clearSource} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {events.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">{t('event_log_no_match')}</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {t('event_count', { count: total })}
          </p>
          <ul className="divide-y divide-border">
            {events.map((event) => (
              <EventRow
                key={event.id}
                event={event}
                category={byId.get(event.category_id)}
                onEdit={() => onEdit(event)}
                onCompare={() => setComparing(event)}
                onSubject={() =>
                  event.subject_key &&
                  change({
                    subjectType: event.subject_type,
                    subject: { key: event.subject_key, name: eventSubject(event, t) },
                  })
                }
              />
            ))}
          </ul>
          {events.length < total && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void load(true)}
            >
              {t('event_log_more')}
            </Button>
          )}
        </>
      )}
      {comparing && (
        <Suspense fallback={null}>
          <ImpactDialog event={comparing} onClose={() => setComparing(null)} />
        </Suspense>
      )}
    </div>
  );
}

/**
 * Monitor > Event log: what the user wrote down (an update, a new antenna, an
 * outage), shown as marks on the graphs. The app records events itself only for
 * the automatic sources the user switched on.
 */
export function EventLogView({
  tab,
  onTabChange,
}: {
  tab: EventLogTab;
  onTabChange: (tab: EventLogTab) => void;
}) {
  const t = useT();
  const [dialog, setDialog] = useState<{ event: EventMark | null } | null>(null);
  const [view, setView] = useState<ListView>(() => ({ order: readOrder(), filtered: null }));
  return (
    <PageShell>
      <PageHeader
        icon={Flag}
        title={t('nav_event_log')}
        subtitle={t('event_log_subtitle')}
        subtitleHiddenOnMobile
        actions={
          <Button type="button" size="sm" onClick={() => setDialog({ event: null })}>
            <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('event_add')}
          </Button>
        }
        tabs={
          <PageTabs
            value={tab}
            onValueChange={onTabChange}
            aria-label={t('nav_event_log')}
            items={[
              { value: 'event-log', label: t('event_log_tab_events') },
              { value: 'sources', label: t('event_log_tab_sources') },
              { value: 'categories', label: t('event_log_tab_categories') },
            ]}
          />
        }
      />
      <PageBody>
        {tab === 'sources' ? (
          <EventSources />
        ) : tab === 'categories' ? (
          <div className="max-w-3xl">
            <EventMarksSettings />
          </div>
        ) : (
          <>
            <EventList
              onAdd={() => setDialog({ event: null })}
              onEdit={(event) => setDialog({ event })}
              onView={setView}
            />
            <EventTransfer {...view} />
          </>
        )}
      </PageBody>
      {dialog && <EventDialog event={dialog.event} onClose={() => setDialog(null)} />}
    </PageShell>
  );
}
