import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { api, isAbortError } from '../../api';
import { categoryName, eventSubject, eventWhen } from '../../eventMarks/labels';
import { MarkShape, markStyle, useMarkColour } from '../../eventMarks/MarkShape';
import {
  layoutTimeline,
  MARK_ROOM,
  timelineRange,
  timelineTicks,
  timelineX,
  type TimelineItem,
  type TimelineRow,
  type TimelineTick,
} from '../../eventMarks/timeline';
import { useMinuteNow } from '../../hooks/useMinuteNow';
import { useT } from '../../i18n';
import { fromLocalInput, toLocalInput } from '../../lib/dashboards/timeRange';
import type { EventCategory, EventMark, TimelineEvent } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { subscribeEventMarksChanged } from '../../utils/eventMarkEvents';
import {
  loadStoredTimeRange,
  saveStoredTimeRange,
  type StoredTimeRange,
} from '../../utils/timeRangePreference';
import { ALL_TIME_RANGE, CUSTOM_RANGE_ID, type TimeRange } from '../../utils/timeRanges';
import { AnchoredPanel } from '../charts/AnchoredPanel';
import { MarkCardEntry } from '../charts/MarkCardEntry';
import { useEventCategories } from '../charts/useEventMarks';
import { useChartWidth } from '../charts/useChartSize';
import { DateTimeField } from '../DateTimeField';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Loading } from '../ui/loading';
import { SegmentedControl } from '../ui/segmented';
import { toast } from '../ui/sonner';

const DAY = 86400;
/** The last `seconds` up to now, everything (null), or with `from` and `to` that time. */
interface Period extends TimeRange {
  /** Unix seconds. */
  from?: number;
  to?: number;
}
const PERIODS: Period[] = [
  { id: '30d', labelKey: 'time_range_30d', seconds: 30 * DAY },
  { id: '90d', labelKey: 'time_range_90d', seconds: 90 * DAY },
  { id: '1y', labelKey: 'time_range_1y', seconds: 365 * DAY },
  ALL_TIME_RANGE,
];
/** The chosen period, per browser, and apart from it the custom one. */
const PERIOD_KEY = 'rtfm-ev-event-log-period';
const CUSTOM_KEY = 'rtfm-ev-event-log-custom-period';
/** Null for a custom period without a start before its end. */
function findPeriod({ id, customStart, customEnd }: StoredTimeRange): Period | null {
  if (id !== CUSTOM_RANGE_ID) return PERIODS.find((p) => p.id === id) ?? PERIODS[1];
  const from = fromLocalInput(customStart);
  const to = fromLocalInput(customEnd);
  if (from === null || to === null || from >= to) return null;
  return { id, labelKey: 'time_range_custom', seconds: to - from, from, to };
}
function readChoice(): StoredTimeRange {
  const custom = loadStoredTimeRange(CUSTOM_KEY, CUSTOM_RANGE_ID);
  let id: string | null = null;
  try {
    id = localStorage.getItem(PERIOD_KEY);
  } catch {
    // Storage off: the default.
  }
  const choice = { ...custom, id: id ?? '' };
  return { ...choice, id: findPeriod(choice)?.id ?? PERIODS[1].id };
}

/** Room a date under the axis needs. */
const TICK_ROOM = 64;
/** Half of a date and of a time, which stay on the chart at its ends. */
const DATE_HALF = 14;
const TIME_HALF = 26;
/** Room the word at the end of the axis needs. */
const NOW_ROOM = 48;
/** A title gets no less than this in a bar: about its first two words. */
const TITLE_ROOM = 72;
/** Events named in the card of a mark under the pointer, and in an opened one. */
const PEEK_EVENTS = 5;
const CARD_EVENTS = 20;
/** Time to move the pointer from one mark to the next without a flicker. */
const HOVER_OUT_MS = 80;
/** The name beside the row from md up; above it on a phone. */
const ROW_GRID = 'md:grid md:grid-cols-[11rem_minmax(0,1fr)] md:gap-x-3';

/** The part of the list to show: a category, between two days (`YYYY-MM-DD`, or empty). */
export interface ListPlace {
  categoryId: number;
  from: string;
  to: string;
}
const dayText = (seconds: number) => toLocalInput(seconds).slice(0, 10);

function tickText({ at, unit }: TimelineTick, first: boolean): string {
  const date = new Date(at * 1000);
  if (unit === 'year') return String(date.getFullYear());
  if (unit === 'minute') return formatDateTime(date, { hour: '2-digit', minute: '2-digit' });
  if (unit === 'day') return formatDateTime(date, { day: 'numeric', month: 'short' });
  return first || date.getMonth() === 0
    ? formatDateTime(date, { month: 'short', year: 'numeric' })
    : formatDateTime(date, { month: 'short' });
}

/** The shape of a category; hollow for an event that is hidden on graphs. */
function Shape({ shape, colour, hollow }: { shape: string; colour: string; hollow: boolean }) {
  return (
    <span className="relative inline-flex">
      <MarkShape shape={shape} colour={colour} className="h-3.5 w-3.5" />
      {hollow && (
        <span
          aria-hidden="true"
          className="absolute inset-0 m-auto h-1.5 w-1.5 bg-background"
          style={{ clipPath: `var(--mark-shape-${shape})` }}
        />
      )}
    </span>
  );
}

const countText = (count: number) => (count > 99 ? '99+' : count);

/** What an item looks like, inside its button. */
function ItemFace({ item, shape, colour }: { item: TimelineItem; shape: string; colour: string }) {
  const { events } = item;
  const hidden = events.every((e) => e.hidden) || undefined;
  if (item.kind === 'mark') {
    return events.length > 1 ? (
      <span className="event-mark-count" data-hidden={hidden}>
        {countText(events.length)}
      </span>
    ) : (
      <Shape shape={shape} colour={colour} hollow={!!hidden} />
    );
  }
  return (
    <span
      className="event-timeline-bar flex h-4 w-full min-w-0 items-center gap-1 px-1 text-micro leading-none"
      data-testid="event-timeline-bar"
      data-hidden={hidden}
      data-ongoing={(!item.cutEnd && events.some((e) => e.ongoing)) || undefined}
      data-cut-start={item.cutStart || undefined}
      data-cut-end={item.cutEnd || undefined}
    >
      {events.length > 1 && (
        <span className="event-mark-count shrink-0">{countText(events.length)}</span>
      )}
      {events.length === 1 && item.width >= TITLE_ROOM && (
        <span className="min-w-0 truncate">{events[0].title}</span>
      )}
    </span>
  );
}

/** Remembered: the page around it renders far more often than its events change. */
const OverviewRow = memo(function OverviewRow({
  row,
  category,
  colour,
  gridLines,
  nowLine,
  onOpen,
  onShowList,
}: {
  row: TimelineRow;
  category: EventCategory;
  colour: string;
  /** Pixels from the left. */
  gridLines: number[];
  /** Null when the chart ends now, or now is not on it. */
  nowLine: number | null;
  onOpen: (event: TimelineEvent) => void;
  /** The whole row, or the time of some of its events. */
  onShowList: (category: EventCategory, events?: TimelineEvent[]) => void;
}) {
  const t = useT();
  const name = categoryName(category, t);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const keyOf = (item: TimelineItem) => `${item.kind}-${item.events[0].id}`;
  /** The one mark of the row the Tab key stops at. */
  const [current, setCurrent] = useState<string | null>(null);
  // The pinned card stays until it is dismissed; the other only while the
  // pointer or the focus is on its mark.
  const [pinned, setPinned] = useState<{ key: string; focus: boolean } | null>(null);
  const [peeked, setPeeked] = useState<string | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLeave = () => {
    if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  };
  useEffect(() => cancelLeave, []);
  const peek = (key: string) => {
    cancelLeave();
    setPeeked(key);
  };
  const unpeek = () => {
    cancelLeave();
    leaveTimer.current = setTimeout(() => setPeeked(null), HOVER_OUT_MS);
  };

  const press = (item: TimelineItem, how: 'mouse' | 'touch' | 'keyboard') => {
    setPeeked(null);
    // A finger cannot hover, so its first tap shows what this is.
    if (item.events.length === 1 && how !== 'touch') onOpen(item.events[0]);
    else setPinned({ key: keyOf(item), focus: how === 'keyboard' });
  };

  const label = (item: TimelineItem) => {
    const [first] = item.events;
    if (item.events.length > 1) {
      return t('event_marks_group', {
        count: item.events.length,
        start: eventWhen({ starts_at: first.starts_at, ends_at: null, ongoing: false }, t),
        end: eventWhen(
          { ...item.events[item.events.length - 1], ends_at: null, ongoing: false },
          t
        ),
      });
    }
    return [
      first.title,
      name,
      eventWhen(first, t),
      first.subject_type !== 'install' && eventSubject(first, t),
      first.hidden && t('event_hidden_badge'),
    ]
      .filter(Boolean)
      .join(', ');
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = row.items.findIndex((item) => buttons.current.get(keyOf(item)) === e.target);
    if (at < 0) return;
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: row.items.length - 1 }[
      e.key
    ];
    if (next === undefined) return;
    e.preventDefault();
    if (row.items[next]) buttons.current.get(keyOf(row.items[next]))?.focus();
  };

  const openKey = pinned?.key ?? peeked;
  const openItem = row.items.find((item) => keyOf(item) === openKey);
  const openAnchor = openItem && buttons.current.get(openKey!);
  const stop = row.items.some((item) => keyOf(item) === current) ? current : keyOf(row.items[0]);
  const marksHeight = row.hasMarks ? MARK_ROOM : 0;
  const card = (event: TimelineEvent) => (
    <>
      <MarkCardEntry event={event} category={category} colour={colour} />
      {event.hidden && (
        <span className="block pl-5 text-left text-muted-foreground">
          {t('event_hidden_badge')}
        </span>
      )}
    </>
  );
  const named = openItem?.events.slice(0, pinned ? CARD_EVENTS : PEEK_EVENTS) ?? [];
  const unnamed = (openItem?.events.length ?? 0) - named.length;

  return (
    <li className={cn('border-t border-border py-1', ROW_GRID)} data-testid="event-timeline-row">
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 self-start md:min-h-6">
        <Shape shape={category.shape} colour={colour} hollow={false} />
        <Button
          type="button"
          variant="link"
          size="inline"
          className="min-w-0 max-w-[80%] justify-start text-xs font-medium text-foreground md:max-w-none md:flex-1 md:leading-6"
          title={t('event_overview_show_list', { name })}
          aria-label={t('event_overview_show_list', { name })}
          onClick={() => onShowList(category)}
        >
          <span className="truncate">{name}</span>
        </Button>
        <span
          className="shrink-0 text-xs tabular-nums text-muted-foreground"
          data-testid="event-timeline-count"
        >
          {row.count}
        </span>
        {category.hidden && (
          <>
            {/* On a line of its own beside the row, so the name keeps its room. */}
            <span className="hidden basis-full md:block" />
            <Badge className="bg-muted text-muted-foreground md:ml-5">
              {t('event_hidden_badge')}
            </Badge>
          </>
        )}
      </div>
      <div
        role="group"
        aria-label={t('event_overview_row', {
          name,
          events: t('event_count', { count: row.count }),
        })}
        className="relative"
        style={{ minHeight: marksHeight + row.lines * MARK_ROOM }}
        onKeyDown={onKeyDown}
      >
        {gridLines.map((x) => (
          <span
            key={x}
            aria-hidden="true"
            className="absolute -bottom-1 -top-1 w-px bg-border/60"
            style={{ left: x }}
          />
        ))}
        {nowLine !== null && (
          <span
            aria-hidden="true"
            className="absolute -bottom-1 -top-1 w-px bg-foreground/50"
            style={{ left: nowLine }}
          />
        )}
        {row.items.map((item) => {
          const key = keyOf(item);
          return (
            <button
              key={key}
              type="button"
              ref={(el) => {
                if (el) buttons.current.set(key, el);
                else buttons.current.delete(key);
              }}
              tabIndex={key === stop ? 0 : -1}
              aria-label={label(item)}
              aria-haspopup={item.events.length > 1 ? 'dialog' : undefined}
              data-slot="timeline-item"
              data-testid="event-timeline-item"
              className={cn(
                'absolute flex cursor-pointer items-center justify-center rounded hover:z-[1] focus-visible:z-[1] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                key === openKey && 'ring-2 ring-ring'
              )}
              style={
                item.kind === 'mark'
                  ? {
                      ...markStyle(colour),
                      left: item.x - MARK_ROOM / 2,
                      width: MARK_ROOM,
                      top: 0,
                      height: MARK_ROOM,
                    }
                  : {
                      ...markStyle(colour),
                      left: item.x,
                      width: item.width,
                      top: marksHeight + (item.line - 1) * MARK_ROOM,
                      height: MARK_ROOM,
                    }
              }
              onPointerEnter={(e) => e.pointerType !== 'touch' && peek(key)}
              onPointerLeave={unpeek}
              onFocus={(e) => {
                setCurrent(key);
                // Not after a press: the card would come back when the dialog closes.
                if (e.target.matches(':focus-visible')) peek(key);
              }}
              onBlur={unpeek}
              onClick={(e) => {
                const { pointerType } = e.nativeEvent as PointerEvent;
                press(
                  item,
                  pointerType === 'touch' ? 'touch' : e.detail === 0 ? 'keyboard' : 'mouse'
                );
              }}
            >
              <ItemFace item={item} shape={category.shape} colour={colour} />
            </button>
          );
        })}
      </div>
      {openItem && openAnchor && (
        <AnchoredPanel
          key={pinned ? 'pinned' : 'peek'}
          anchor={openAnchor}
          label={label(openItem)}
          interactive={pinned !== null}
          focus={pinned?.focus}
          onDismiss={() => (pinned ? setPinned(null) : setPeeked(null))}
          data-testid="event-timeline-card"
        >
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {named.map((event) => (
              <li key={event.id}>
                {pinned ? (
                  <button
                    type="button"
                    className="w-full rounded p-1 hover:bg-accent focus-visible:bg-accent"
                    onClick={() => {
                      // This card goes away; the dialog gives the focus back here.
                      openAnchor.focus({ preventScroll: true });
                      setPinned(null);
                      setPeeked(null);
                      onOpen(event);
                    }}
                  >
                    {card(event)}
                  </button>
                ) : (
                  <span className="block p-1">{card(event)}</span>
                )}
              </li>
            ))}
          </ul>
          {unnamed > 0 && (
            <p className="p-1 text-muted-foreground">
              {t('event_overview_more', { count: unnamed })}
            </p>
          )}
          {pinned && openItem.events.length > 1 && (
            <Button
              type="button"
              variant="link"
              size="inline"
              className="p-1 text-xs"
              onClick={() => onShowList(category, openItem.events)}
            >
              {t('event_overview_show_group')}
            </Button>
          )}
        </AnchoredPanel>
      )}
    </li>
  );
});

/** What the marks mean, in a neutral colour. */
function Legend() {
  const t = useT();
  const colour = 'hsl(var(--muted-foreground))';
  const bar = (ongoing?: true) => (
    <span
      aria-hidden="true"
      className="event-timeline-bar inline-block h-3 w-6"
      style={markStyle(colour)}
      data-ongoing={ongoing}
    />
  );
  const items = [
    [<Shape key="s" shape="circle" colour={colour} hollow={false} />, 'event_overview_key_moment'],
    [bar(), 'event_overview_key_period'],
    [bar(true), 'event_overview_key_ongoing'],
    [
      <span key="s" aria-hidden="true" className="event-mark-count" style={markStyle(colour)}>
        3
      </span>,
      'event_overview_key_several',
    ],
    [<Shape key="s" shape="circle" colour={colour} hollow />, 'event_hidden_badge'],
  ] as const;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(([face, key]) => (
        <li key={key} className="flex items-center gap-1.5">
          {face}
          {t(key)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Event log > Overview: every event over time, one row per category. It is about
 * the log and not about a graph, so it also draws the categories and the events
 * that are hidden on graphs.
 */
export function EventOverview({
  empty,
  onOpen,
  onShowList,
}: {
  /** What to show while the log has no event at all. */
  empty: React.ReactNode;
  onOpen: (event: EventMark) => void;
  onShowList: (place: ListPlace) => void;
}) {
  const t = useT();
  const categories = useEventCategories();
  const markColour = useMarkColour();
  const minuteNow = useMinuteNow();
  const [plotRef, width] = useChartWidth();
  const [choice, setChoice] = useState<StoredTimeRange>(readChoice);
  /** Null while the custom fields make no period; the chart then stays as it was. */
  const period = useMemo(() => findPeriod(choice), [choice]);
  /** The events, the period they are of and when they were read. */
  const [shown, setShown] = useState<{
    period: Period;
    events: TimelineEvent[];
    at: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!period) return;
    let controller = new AbortController();
    const read = async () => {
      controller.abort();
      controller = new AbortController();
      const { signal } = controller;
      try {
        const { events } = await api.getEventTimeline(
          period.seconds === null
            ? {}
            : {
                startTs: period.from ?? Math.floor(Date.now() / 1000) - period.seconds,
                endTs: period.to,
              },
          signal
        );
        if (signal.aborted) return;
        setShown({ period, events, at: Date.now() });
        setError(null);
      } catch (err) {
        if (!signal.aborted && !isAbortError(err)) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    };
    void read();
    const stop = subscribeEventMarksChanged(() => void read());
    return () => {
      stop();
      controller.abort();
    };
  }, [period]);

  const choose = (patch: Partial<StoredTimeRange>) => {
    const next = { ...choice, ...patch };
    if (next.id === CUSTOM_RANGE_ID && !next.customStart && !next.customEnd && chart) {
      // The first time it starts as what is on screen, to change from there.
      next.customStart = toLocalInput(chart.range.from);
      next.customEnd = toLocalInput(chart.range.to + 59);
    }
    setChoice(next);
    if (!findPeriod(next)) return;
    if (next.id === CUSTOM_RANGE_ID) saveStoredTimeRange(CUSTOM_KEY, next);
    try {
      localStorage.setItem(PERIOD_KEY, next.id);
    } catch {
      // Storage off: the choice holds until the page is left.
    }
  };

  // The clock ticks once a minute; an event of this minute is not in the future.
  const now = Math.max(minuteNow, shown?.at ?? 0) / 1000;
  const chart = useMemo(() => {
    if (!shown) return null;
    const { from, to, seconds } = shown.period;
    const range =
      from !== undefined && to !== undefined
        ? { from, to, now }
        : timelineRange(shown.events, seconds, now);
    const nowX = now < range.from || now > range.to ? null : timelineX(now, range, width);
    const ticks = timelineTicks(range, Math.max(2, Math.floor(width / TICK_ROOM)))
      .map((tick) => ({ ...tick, x: timelineX(tick.at, range, width) }))
      // No date under the word "now".
      .filter((tick) => nowX === null || Math.abs(tick.x - nowX) >= NOW_ROOM);
    return {
      range,
      nowX,
      ticks,
      gridLines: ticks.map((tick) => tick.x),
      rows: layoutTimeline(shown.events, range, width),
    };
  }, [shown, now, width]);

  const open = async ({ id }: TimelineEvent) => {
    try {
      onOpen(await api.getEventMark(id));
    } catch (err) {
      toast.error(t('event_overview_open_failed'), {
        description: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const showList = (category: EventCategory, events?: TimelineEvent[]) =>
    onShowList({
      categoryId: category.id,
      from: events
        ? dayText(events[0].starts_at)
        : !chart || shown?.period.seconds === null
          ? ''
          : dayText(chart.range.from),
      to: events
        ? dayText(events[events.length - 1].starts_at)
        : shown?.period.to === undefined
          ? ''
          : dayText(shown.period.to),
    });
  // The rows get the same two functions every time.
  const actions = useRef({ open, showList });
  actions.current = { open, showList };
  const openRef = useCallback((event: TimelineEvent) => void actions.current.open(event), []);
  const showListRef = useCallback(
    (category: EventCategory, events?: TimelineEvent[]) =>
      actions.current.showList(category, events),
    []
  );

  const problem = error && (
    <p role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
  if (!chart || !categories) return problem || <Loading />;
  if (categories.every((c) => c.event_count === 0) && shown?.events.length === 0) return empty;

  const drawn = categories.flatMap((category) => {
    const row = chart.rows.get(category.id);
    return row ? [{ category, row }] : [];
  });
  const quiet = categories.filter((c) => !chart.rows.has(c.id));
  const { range, nowX, ticks, gridLines } = chart;
  const loading = period !== null && shown?.period !== period;

  return (
    <div className="space-y-3" data-testid="event-overview">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <SegmentedControl
          aria-label={t('event_overview_period')}
          value={choice.id}
          onValueChange={(id) => choose({ id })}
          options={[
            ...PERIODS.map((p) => ({ value: p.id, label: t(p.labelKey) })),
            { value: CUSTOM_RANGE_ID, label: t('time_range_custom') },
          ]}
        />
        {choice.id === CUSTOM_RANGE_ID && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
            {(
              [
                ['customStart', 'time_range_from'],
                ['customEnd', 'time_range_to'],
              ] as const
            ).map(([field, label]) => (
              <span key={field} className="flex items-center gap-1.5">
                <span aria-hidden="true" className="max-sm:min-w-8">
                  {t(label)}
                </span>
                <DateTimeField
                  mode="datetime"
                  value={choice[field]}
                  onChange={(value) => choose({ [field]: value })}
                  aria-label={t(label)}
                  className="h-8 w-44 px-2 pr-7 text-xs pointer-coarse:h-11"
                />
              </span>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {t('event_count', { count: drawn.reduce((sum, { row }) => sum + row.count, 0) })}
        </p>
      </div>
      {!period && (
        <p role="alert" className="text-sm text-destructive">
          {t('event_overview_bad_range')}
        </p>
      )}
      <p className="max-w-3xl text-xs text-muted-foreground">{t('event_overview_hint')}</p>
      {problem}
      {drawn.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 py-4 text-sm text-muted-foreground">
          {t('event_overview_empty')}
          {shown?.period.seconds !== null && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => choose({ id: ALL_TIME_RANGE.id })}
            >
              {t('event_overview_all')}
            </Button>
          )}
        </div>
      ) : (
        <>
          <Legend />
          <div className={cn(loading && 'opacity-60')} aria-busy={loading}>
            {/* Stays in view over a long list of categories. */}
            <div
              aria-hidden="true"
              className={cn('sticky top-0 z-[2] bg-background pt-1', ROW_GRID)}
            >
              <span className="hidden md:block" />
              <div
                ref={plotRef}
                className="relative h-5 text-micro text-muted-foreground"
                data-testid="event-timeline-axis"
              >
                {ticks.map((tick, i) => (
                  <span
                    key={tick.at}
                    className="absolute -translate-x-1/2 whitespace-nowrap"
                    style={{
                      left:
                        tick.unit === 'minute'
                          ? Math.max(TIME_HALF, Math.min(tick.x, width - TIME_HALF))
                          : Math.max(tick.x, DATE_HALF),
                    }}
                  >
                    {tickText(tick, i === 0)}
                  </span>
                ))}
                {nowX !== null && (
                  <span
                    className="absolute -translate-x-1/2 whitespace-nowrap font-medium text-foreground"
                    style={{ left: nowX }}
                  >
                    {t('event_overview_now')}
                  </span>
                )}
              </div>
            </div>
            <ul className="border-b border-border">
              {drawn.map(({ category, row }) => (
                <OverviewRow
                  key={category.id}
                  row={row}
                  category={category}
                  colour={markColour(category)}
                  gridLines={gridLines}
                  nowLine={range.to > range.now ? nowX : null}
                  onOpen={openRef}
                  onShowList={showListRef}
                />
              ))}
            </ul>
          </div>
          {quiet.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('event_overview_none_in', {
                names: quiet.map((c) => categoryName(c, t)).join(', '),
              })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
