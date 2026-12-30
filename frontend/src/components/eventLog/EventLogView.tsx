import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Eye, EyeOff, Flag, Pencil, Plus, Trash2 } from 'lucide-react';

import { api, isAbortError, type EventQuery } from '../../api';
import { categoryName, eventSubject, eventWhen } from '../../eventMarks/labels';
import { MarkShape, useMarkColour } from '../../eventMarks/MarkShape';
import { useEventDays } from '../../hooks/useEventDays';
import { useToday } from '../../hooks/useMinuteNow';
import { useLocale, useT } from '../../i18n';
import { fromLocalInput } from '../../lib/dashboards/timeRange';
import { useIsListRailScreen } from '../../map/controls/breakpoints';
import type { EventCategory, EventMark, EventSubjectType } from '../../types';
import { prefersReducedMotion } from '../../utils/a11y';
import { startOfLocalDay } from '../../utils/dayLabel';
import { eventDayMarks, eventListDays } from '../../utils/eventDayMarks';
import { eventMarksChanged, subscribeEventMarksChanged } from '../../utils/eventMarkEvents';
import { useListRailEnabled } from '../../utils/listRailPreference';
import { useEventCategories } from '../charts/useEventMarks';
import { contactMarkText } from '../contacts/contactMarkText';
import { DateTimeField } from '../DateTimeField';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useConfirm } from '../ui/confirm-dialog';
import { EmptyState } from '../ui/empty-state';
import { FilterChip } from '../ui/filter-chip';
import { ListRail } from '../ui/list-rail';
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
import { EventOverview, type ListPlace } from './EventOverview';
import { EventSources } from './EventSources';
import { EventTransfer } from './EventTransfer';

// With the charts it draws, so only fetched when asked for.
const ImpactDialog = lazy(() =>
  import('./ImpactDialog').then((m) => ({ default: m.ImpactDialog }))
);

const PAGE_SIZE = 50;
/** Rows loaded above the day a jump goes to, so it is certain where the day begins. */
const JUMP_LEAD = 10;
/** About the height of an event, to tell a long list from a short one. */
const ROW_HEIGHT = 80;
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

export type EventLogTab = 'event-log' | 'overview' | 'categories' | 'sources';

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

const dayOf = (event: EventMark) => startOfLocalDay(event.starts_at * 1000);

/** How far below the top of the page its scrolled part starts, for the rail. */
function useTopInset(body: HTMLElement | null) {
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    if (!body) return;
    const read = () => setTop(body.offsetTop);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(body);
    return () => observer.disconnect();
  }, [body]);
  return useMemo(() => ({ top, bottom: 0 }), [top]);
}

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
      data-event-id={event.id}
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

/** The log has no event at all. */
function EmptyLog({ onAdd }: { onAdd: () => void }) {
  const t = useT();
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

function EventList({
  body,
  place,
  onPlaced,
  onAdd,
  onEdit,
  onView,
}: {
  /** The page's scrolled part, which holds this list. */
  body: HTMLDivElement | null;
  /** What the overview asked to show: the filter this list starts with. */
  place: ListPlace | null;
  onPlaced: () => void;
  onAdd: () => void;
  onEdit: (event: EventMark) => void;
  onView: (view: ListView) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const categories = useEventCategories();
  const [filter, setFilter] = useState<Filter>({ ...NO_FILTER, ...place });
  // Once: the next visit to this tab starts without it.
  useEffect(onPlaced, [onPlaced]);
  const [comparing, setComparing] = useState<EventMark | null>(null);
  const [order, setOrder] = useState<Order>(readOrder);
  useEffect(() => {
    onView({ order, filtered: isFiltered(filter) ? filterQuery(filter) : null });
  }, [filter, order, onView]);
  /** The filter as text: what the days of the rail are for. */
  const query = useMemo(() => JSON.stringify(filterQuery(filter)), [filter]);
  const key = `${order} ${query}`;
  /** The loaded part of the list, and the filter and order it is of. */
  const [page, setPage] = useState<{ key: string; offset: number; items: EventMark[] } | null>(
    null
  );
  const events = page?.items ?? null;
  const offset = page?.offset ?? 0;
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  /** The day a jump is loading. */
  const jumpRef = useRef<number | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const bodyRef = useRef(body);
  bodyRef.current = body;
  /** The row to keep where it is while rows are added above it, and where it is. */
  const keepRef = useRef<{ id: number; top: number } | null>(null);

  /**
   * Holds the row at the top in place for the next page. The browser's own scroll
   * anchoring does not at scroll position 0, so it is off meanwhile: it would
   * correct a second time.
   */
  const keepTopRow = () => {
    const scroller = bodyRef.current;
    const rows = [...(listRef.current?.children ?? [])];
    if (!scroller || rows.length === 0) return;
    const viewTop = scroller.getBoundingClientRect().top;
    const row =
      rows.find((entry) => entry.getBoundingClientRect().bottom > viewTop + 1) ??
      rows[rows.length - 1];
    keepRef.current = {
      id: Number(row.getAttribute('data-event-id')),
      top: row.getBoundingClientRect().top,
    };
    scroller.style.overflowAnchor = 'none';
  };

  const start = () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    return controller;
  };
  const failed = (err: unknown) => {
    if (!isAbortError(err)) setError(err instanceof Error ? err.message : String(err));
  };
  const done = (controller: AbortController) => {
    if (request.current === controller) setLoading(false);
  };

  /**
   * `more` adds the next page and `earlier` the one above; `reload` reads again
   * what is shown, from the top when the filter or the order is another.
   */
  const load = useCallback(
    async (part: 'reload' | 'more' | 'earlier') => {
      jumpRef.current = null;
      const controller = start();
      const shown = pageRef.current?.key === key ? pageRef.current : null;
      const kind = shown ? part : 'reload';
      let from = shown?.offset ?? 0;
      let limit = Math.min(1000, Math.max(PAGE_SIZE, shown?.items.length ?? 0));
      if (kind === 'more') {
        from += shown!.items.length;
        limit = PAGE_SIZE;
      } else if (kind === 'earlier') {
        from = Math.max(0, shown!.offset - PAGE_SIZE);
        limit = shown!.offset - from;
      }
      const read = (at: number) =>
        api.getEventMarks({ ...filterQuery(filter), order, limit, offset: at }, controller.signal);
      try {
        let next = await read(from);
        // So much is gone that nothing is left this far down.
        if (kind === 'reload' && next.items.length === 0 && next.total > 0 && from > 0) {
          from = Math.max(0, next.total - PAGE_SIZE);
          next = await read(from);
        }
        if (controller.signal.aborted) return;
        const seen = new Set(kind === 'reload' ? [] : shown!.items.map((e) => e.id));
        const fresh = next.items.filter((e) => !seen.has(e.id));
        const items =
          kind === 'more'
            ? [...shown!.items, ...fresh]
            : kind === 'earlier'
              ? [...fresh, ...shown!.items]
              : fresh;
        if (kind === 'earlier') keepTopRow();
        setPage({ key, offset: kind === 'more' ? shown!.offset : from, items });
        setTotal(next.total);
        setError(null);
      } catch (err) {
        failed(err);
      } finally {
        done(controller);
      }
    },
    [filter, order, key]
  );

  const railWanted = useListRailEnabled();
  const railFits = useIsListRailScreen();
  const rail = railWanted && railFits;
  const days = useEventDays(rail ? query : null);
  const daysRef = useRef(days);
  daysRef.current = days;

  useLayoutEffect(() => {
    const keep = keepRef.current;
    const scroller = bodyRef.current;
    if (!keep || !scroller) return;
    keepRef.current = null;
    const row = listRef.current?.querySelector(`[data-event-id="${keep.id}"]`);
    if (row) scroller.scrollTop += row.getBoundingClientRect().top - keep.top;
    scroller.style.overflowAnchor = '';
  }, [page]);

  const scrollRef = useMemo(() => ({ current: body }), [body]);
  const scrollToEvent = useCallback(
    (id: number, smooth: boolean) => {
      const row = listRef.current?.querySelector(`[data-event-id="${id}"]`);
      if (!body || !row) return;
      body.scrollTo({
        top: body.scrollTop + row.getBoundingClientRect().top - body.getBoundingClientRect().top,
        behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto',
      });
    },
    [body]
  );
  /** The row to scroll to once a jump's page is on screen. */
  const [target, setTarget] = useState<{ id: number } | null>(null);
  useLayoutEffect(() => {
    if (target) scrollToEvent(target.id, false);
  }, [target, scrollToEvent]);

  /**
   * To the first event of a day. A day that is not loaded takes the place of the
   * loaded part with one page that starts just above it, however far it is.
   */
  const jumpToDay = useCallback(
    async (day: number) => {
      const shown = pageRef.current;
      if (!shown || shown.key !== key || !daysRef.current) return;
      const startOf = (all: NonNullable<typeof days>) =>
        eventListDays(all, order).find((entry) => entry.day === day)?.start;
      const loaded = shown.items.findIndex((event) => dayOf(event) === day);
      // Below another day, or at the top of the list: this is where it begins.
      if (loaded > 0 || (loaded === 0 && shown.offset === startOf(daysRef.current))) {
        // The jump being dropped may have replaced the reading of a change.
        if (jumpRef.current !== null) void load('reload');
        scrollToEvent(shown.items[loaded].id, true);
        return;
      }
      const controller = start();
      jumpRef.current = day;
      try {
        let known = daysRef.current;
        // A second time with a new count, when events came or went since the first.
        for (let attempt = 0; attempt < 2; attempt++) {
          const at = startOf(known);
          if (at === undefined) break;
          const from = Math.max(0, at - JUMP_LEAD);
          const next = await api.getEventMarks(
            { ...filterQuery(filter), order, limit: PAGE_SIZE, offset: from },
            controller.signal
          );
          if (controller.signal.aborted) return;
          const found = next.items.findIndex((event) => dayOf(event) === day);
          if (found < 0 || (found === 0 && from > 0)) {
            if (attempt === 0) {
              known = (await api.getEventDays(filterQuery(filter), controller.signal)).days;
              continue;
            }
            if (found < 0) break;
          }
          setPage({ key, offset: from, items: next.items });
          setTotal(next.total);
          setError(null);
          setTarget({ id: next.items[found].id });
          return;
        }
        // The day is gone: what took it away is still to be shown.
        void load('reload');
      } catch (err) {
        failed(err);
      } finally {
        if (request.current === controller) jumpRef.current = null;
        done(controller);
      }
    },
    [filter, order, key, load, scrollToEvent]
  );

  useEffect(() => {
    void load('reload');
    return () => {
      jumpRef.current = null;
      request.current?.abort();
    };
  }, [load]);
  useEffect(
    () =>
      // A jump that is loading is done again, so the change does not end it.
      subscribeEventMarksChanged(() => {
        if (jumpRef.current === null) void load('reload');
        else void jumpToDay(jumpRef.current);
      }),
    [load, jumpToDay]
  );

  const origins = useEventOrigins();
  const clearSource = useCallback(() => setFilter((f) => ({ ...f, source: null })), []);

  const byId = new Map(categories?.map((c) => [c.id, c]));
  const filtered = isFiltered(filter);
  const change = (patch: Partial<Filter>) => setFilter((f) => ({ ...f, ...patch }));

  // No marks for days or rows of another filter or order.
  const marked = page?.key === key ? days : null;
  const inDays = marked?.reduce((sum, day) => sum + day.count, 0) ?? 0;
  // The log without a filter, so the rail keeps its place while one leaves little.
  const wholeRef = useRef(0);
  if (marked && !filtered) wholeRef.current = inDays;
  const today = useToday();
  const buildMarks = useCallback(
    (max: number) =>
      // `today` names the newest ticks, so a new day builds them again.
      marked && today
        ? eventDayMarks(marked, order, max).map((mark) => ({
            id: mark.id,
            start: mark.start,
            count: mark.count,
            label: contactMarkText(mark.label, t, locale),
            countLabel: t('event_count', { count: mark.count }),
          }))
        : [],
    [marked, order, t, locale, today]
  );
  const position = useCallback(() => {
    const rows = listRef.current?.children;
    if (!body || !rows || rows.length === 0) return { row: 0, atEnd: false };
    const view = body.getBoundingClientRect();
    let low = 0;
    let high = rows.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (rows[middle].getBoundingClientRect().bottom > view.top + 1) high = middle;
      else low = middle + 1;
    }
    const last = rows[rows.length - 1].getBoundingClientRect();
    return {
      row: offset + low,
      atEnd: offset + (page?.items.length ?? 0) >= total && last.bottom <= view.bottom + 1,
    };
  }, [body, offset, page, total]);
  const jump = useCallback(
    (row: number) => {
      const day = marked && eventListDays(marked, order).find((entry) => entry.start === row);
      if (day) void jumpToDay(day.day);
    },
    [marked, order, jumpToDay]
  );
  const inset = useTopInset(body);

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
    return <EmptyLog onAdd={onAdd} />;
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
            {categories
              // A hidden category is only listed while it is the chosen one.
              ?.filter((c) => !c.hidden || c.id === filter.categoryId)
              .map((c) => (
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
          {offset > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void load('earlier')}
            >
              {t('event_log_earlier')}
            </Button>
          )}
          <ul ref={listRef} className="divide-y divide-border">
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
          {offset + events.length < total && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={() => void load('more')}
            >
              {t('event_log_more')}
            </Button>
          )}
        </>
      )}
      {/* Over the page's own padding, beside its scrollbar: it takes no width. */}
      {rail &&
        body?.parentElement &&
        createPortal(
          <ListRail
            slim
            label={t('chat_day_rail_nav')}
            scrollRef={scrollRef}
            totalRows={Math.max(wholeRef.current, inDays)}
            rowCount={inDays}
            rowHeight={ROW_HEIGHT}
            position={position}
            inset={inset}
            buildMarks={buildMarks}
            onJump={jump}
          />,
          body.parentElement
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
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<ListPlace | null>(null);
  const placed = useCallback(() => setPlace(null), []);
  const add = () => setDialog({ event: null });
  return (
    // The jump rail of the list lies over the right edge of the body.
    <PageShell className="relative">
      <PageHeader
        icon={Flag}
        title={t('nav_event_log')}
        subtitle={t('event_log_subtitle')}
        subtitleHiddenOnMobile
        actions={
          <Button type="button" size="sm" onClick={add}>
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
              { value: 'overview', label: t('event_log_tab_overview') },
              { value: 'sources', label: t('event_log_tab_sources') },
              { value: 'categories', label: t('event_log_tab_categories') },
            ]}
          />
        }
      />
      <PageBody ref={setBody}>
        {tab === 'overview' ? (
          <EventOverview
            empty={<EmptyLog onAdd={add} />}
            onOpen={(event) => setDialog({ event })}
            onShowList={(next) => {
              setPlace(next);
              onTabChange('event-log');
            }}
          />
        ) : tab === 'sources' ? (
          <EventSources />
        ) : tab === 'categories' ? (
          <div className="max-w-3xl">
            <EventMarksSettings />
          </div>
        ) : (
          <>
            <EventList
              body={body}
              place={place}
              onPlaced={placed}
              onAdd={add}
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
