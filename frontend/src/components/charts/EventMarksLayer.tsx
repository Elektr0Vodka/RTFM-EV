import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { categoryName, eventSubject, eventWhen } from '../../eventMarks/labels';
import { MarkShape, markStyle, useMarkColour } from '../../eventMarks/MarkShape';
import type { MarkSubject } from '../../eventMarks/subject';
import { useT } from '../../i18n';
import type { EventCategory, EventMark } from '../../types';
import { AnchoredPanel } from './AnchoredPanel';
import { useChartExpanded, useChartPanelMarks } from './ChartExpand';
import { layoutMarks, type MarkFlag } from './markLayout';
import { usePlotBox, type PlotPads, type PlotStore } from './markPlot';
import type { MarkScale } from './markScale';
import { useEventMarks } from './useEventMarks';

/** Height of the strip above the plot that holds the flags. */
export const MARK_STRIP = 20;

/** Room a title needs beside its flag in the large panel. */
const MIN_TITLE = 40;
/** Time to move the pointer from one flag to the next without a flicker. */
const HOVER_OUT_MS = 80;

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

function MarkCardEntry({
  event,
  category,
  colour,
}: {
  event: EventMark;
  category: EventCategory | undefined;
  colour: string;
}) {
  const t = useT();
  return (
    <span className="flex min-w-0 items-start gap-2 text-left">
      <MarkShape shape={category?.shape ?? 'flag'} colour={colour} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{event.title}</span>
        <span className="block text-muted-foreground">
          {[category && categoryName(category, t), eventWhen(event, t)].filter(Boolean).join(' · ')}
        </span>
        {event.subject_type !== 'install' && (
          <span className="block truncate text-muted-foreground">{eventSubject(event, t)}</span>
        )}
        {event.note && (
          <span className="line-clamp-4 whitespace-pre-line break-words">{event.note}</span>
        )}
      </span>
    </span>
  );
}

interface EventMarksLayerProps {
  /** The `relative` box around the chart; the strip is its top padding. */
  container: HTMLElement | null;
  scale: MarkScale;
  subject: MarkSubject;
  /** Categories to draw. */
  shown: ReadonlySet<number>;
  categories: readonly EventCategory[];
  plot: PlotStore;
  /** For a chart that does not report its plot: see usePlotBox. */
  plotLeft?: number;
  pads?: PlotPads;
  onOpenEvent: (event: EventMark) => void;
}

/**
 * Event marks over a chart: a line and a flag for a moment, a band for a period.
 * HTML on top of the chart, so it cannot change the chart's data, scale or zoom.
 * The same marks follow as a list of buttons for the keyboard and screen readers.
 */
export function EventMarksLayer({
  container,
  scale,
  subject,
  shown,
  categories,
  plot,
  plotLeft = 0,
  pads,
  onOpenEvent,
}: EventMarksLayerProps) {
  const t = useT();
  const expanded = useChartExpanded();
  const events = useEventMarks({ from: scale.from, to: scale.to, subject, categories: shown });
  const box = usePlotBox(container, plot, MARK_STRIP, plotLeft, pads);
  const { flags, bands } = useMemo(
    () => layoutMarks(events, scale, box.width),
    [events, scale, box.width]
  );
  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const markColour = useMarkColour();
  const colourOf = (event: EventMark) => {
    const category = byId.get(event.category_id);
    return category ? markColour(category) : 'var(--cat-slate)';
  };

  // The share image of the large panel draws the same marks.
  useChartPanelMarks({
    flags: flags.map((flag) => ({
      x: flag.x / box.width,
      colour: colourOf(flag.events[0]),
      shape: byId.get(flag.events[0].category_id)?.shape ?? 'flag',
      label:
        flag.events.length === 1
          ? flag.events[0].title
          : `${flag.events[0].title} (+${flag.events.length - 1})`,
    })),
    bands: bands.map((band) => ({
      x: band.x / box.width,
      width: band.width / box.width,
      colour: colourOf(band.event),
    })),
  });

  const flagRefs = useRef(new Map<number, HTMLElement>());
  const listRefs = useRef(new Map<number, HTMLElement>());
  // The pinned card stays until it is dismissed; the other only while the
  // pointer or the focus is on its mark.
  const [pinned, setPinned] = useState<{ key: number; focus: boolean } | null>(null);
  const [peeked, setPeeked] = useState<number | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLeave = () => {
    if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  };
  useEffect(() => cancelLeave, []);
  const peek = (key: number) => {
    cancelLeave();
    setPeeked(key);
  };
  const unpeek = () => {
    cancelLeave();
    leaveTimer.current = setTimeout(() => setPeeked(null), HOVER_OUT_MS);
  };

  const press = (flag: MarkFlag, how: 'mouse' | 'touch' | 'keyboard') => {
    setPeeked(null);
    // A finger cannot hover, so its first tap shows what this is.
    if (flag.events.length === 1 && how !== 'touch') onOpenEvent(flag.events[0]);
    else setPinned({ key: flag.key, focus: how === 'keyboard' });
  };

  const flagName = (flag: MarkFlag) => {
    if (flag.events.length > 1) {
      const last = flag.events[flag.events.length - 1];
      return t('event_marks_group', {
        count: flag.events.length,
        start: eventWhen({ starts_at: flag.events[0].starts_at, ends_at: null }, t),
        end: eventWhen({ starts_at: last.starts_at, ends_at: null }, t),
      });
    }
    const [event] = flag.events;
    const category = byId.get(event.category_id);
    return [
      event.title,
      category && categoryName(category, t),
      eventWhen(event, t),
      event.subject_type !== 'install' && eventSubject(event, t),
      event.note,
    ]
      .filter(Boolean)
      .join(', ');
  };

  const openKey = pinned?.key ?? peeked;
  const openFlag = flags.find((f) => f.key === openKey);
  const openAnchor = openFlag && flagRefs.current.get(openFlag.key);
  const cardEntry = (event: EventMark) => (
    <MarkCardEntry event={event} category={byId.get(event.category_id)} colour={colourOf(event)} />
  );

  return (
    <>
      <div
        aria-hidden="true"
        data-testid="event-marks-layer"
        className="pointer-events-none absolute top-0 z-[5]"
        style={{ left: box.left, width: box.width, height: box.bottom }}
      >
        {bands.map((band) => (
          <span
            key={band.event.id}
            data-testid="event-mark-band"
            className="event-mark-band absolute bottom-0"
            style={{
              ...markStyle(colourOf(band.event)),
              left: band.x,
              width: band.width,
              top: MARK_STRIP,
            }}
          />
        ))}
        {flags.map((flag, index) => {
          const [first] = flag.events;
          // Room up to the next flag, or the right edge of the plot.
          const room = (flags[index + 1]?.x ?? box.width) - flag.x - 20;
          const count = flag.events.length;
          const colour = colourOf(first);
          const oneKind = flag.events.every((e) => e.category_id === first.category_id);
          return (
            <span
              key={flag.key}
              className="absolute bottom-0 top-0"
              style={{
                ...markStyle(oneKind ? colour : 'hsl(var(--muted-foreground))'),
                left: flag.x,
              }}
            >
              <span
                className="event-mark-line absolute bottom-0 left-0 -translate-x-1/2"
                style={{ top: MARK_STRIP - 4 }}
              />
              <button
                type="button"
                tabIndex={-1}
                // An empty title keeps the chart's own hint away from the flag.
                title=""
                data-testid="event-mark"
                ref={(el) => {
                  if (el) flagRefs.current.set(flag.key, el);
                  else flagRefs.current.delete(flag.key);
                }}
                className={cn(
                  'pointer-events-auto absolute left-0 top-0 flex -translate-x-1/2 cursor-pointer items-center justify-center rounded',
                  openKey === flag.key && 'ring-2 ring-ring'
                )}
                style={{ width: 18, height: MARK_STRIP - 2 }}
                onPointerEnter={(e) => e.pointerType !== 'touch' && peek(flag.key)}
                onPointerLeave={unpeek}
                onMouseDown={stop}
                onDoubleClick={stop}
                onClick={(e) => {
                  e.stopPropagation();
                  const { pointerType } = e.nativeEvent as PointerEvent;
                  press(flag, pointerType === 'touch' ? 'touch' : 'mouse');
                }}
              >
                {count > 1 ? (
                  <span className="event-mark-count">{count > 99 ? '99+' : count}</span>
                ) : (
                  <MarkShape shape={byId.get(first.category_id)?.shape ?? 'flag'} colour={colour} />
                )}
              </button>
              {expanded && count === 1 && room >= MIN_TITLE && (
                <span
                  data-testid="event-mark-title"
                  className="absolute top-0.5 truncate rounded bg-background/80 text-[10px] leading-4 text-foreground"
                  style={{ left: 10, maxWidth: room }}
                >
                  {first.title}
                </span>
              )}
            </span>
          );
        })}
      </div>
      {flags.length > 0 && (
        <ul className="sr-only" aria-label={t('event_marks_list')} onMouseDown={stop}>
          {flags.map((flag) => (
            <li key={flag.key}>
              <button
                type="button"
                aria-haspopup="dialog"
                ref={(el) => {
                  if (el) listRefs.current.set(flag.key, el);
                  else listRefs.current.delete(flag.key);
                }}
                onFocus={() => peek(flag.key)}
                onBlur={unpeek}
                onClick={() => press(flag, 'keyboard')}
              >
                {flagName(flag)}
              </button>
            </li>
          ))}
        </ul>
      )}
      {openFlag && openAnchor && (
        <AnchoredPanel
          key={pinned ? 'pinned' : 'peek'}
          anchor={openAnchor}
          label={flagName(openFlag)}
          interactive={pinned !== null}
          focus={pinned?.focus}
          onDismiss={() => (pinned ? setPinned(null) : setPeeked(null))}
          data-testid="event-mark-card"
        >
          <ul className="max-h-64 space-y-1 overflow-y-auto">
            {openFlag.events.map((event) => (
              <li key={event.id}>
                {pinned ? (
                  <button
                    type="button"
                    className="w-full rounded p-1 hover:bg-accent focus-visible:bg-accent"
                    onClick={() => {
                      // This card goes away; the dialog gives the focus back here.
                      listRefs.current.get(openFlag.key)?.focus({ preventScroll: true });
                      setPinned(null);
                      onOpenEvent(event);
                    }}
                  >
                    {cardEntry(event)}
                  </button>
                ) : (
                  <span className="block p-1">{cardEntry(event)}</span>
                )}
              </li>
            ))}
          </ul>
        </AnchoredPanel>
      )}
    </>
  );
}
