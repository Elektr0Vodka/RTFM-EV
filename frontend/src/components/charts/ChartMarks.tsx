import { lazy, Suspense, useContext, useEffect, useId, useMemo, useState } from 'react';
import { Flag } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  categoriesOnGraph,
  marksOnGraph,
  setCategoryOnGraph,
  setGraphChoice,
  useMarksSettings,
} from '../../eventMarks/choices';
import { categoryName } from '../../eventMarks/labels';
import { MarkShape, useMarkColour } from '../../eventMarks/MarkShape';
import type { MarkSubject } from '../../eventMarks/subject';
import { useT } from '../../i18n';
import type { EventCategory, EventMark } from '../../types';
import { Checkbox } from '../ui/checkbox';
import { Switch } from '../ui/switch';
import { AnchoredPanel } from './AnchoredPanel';
import { useChartPanelPick } from './ChartExpand';
import { EventMarksLayer, MARK_STRIP } from './EventMarksLayer';
import { MarkPick } from './MarkPick';
import { usePlotStore, type PlotPads, type PlotStore } from './markPlot';
import { MarksOverrideContext } from './marksContext';
import type { MarkScale } from './markScale';
import type { EventDraft } from '../eventLog/EventDialog';
import { useEventCategories } from './useEventMarks';

const EventDialog = lazy(() =>
  import('../eventLog/EventDialog').then((m) => ({ default: m.EventDialog }))
);

/** What a chart says about itself so event marks can be drawn on it. */
export interface ChartMarksInfo {
  /**
   * The kind of graph; marks are switched on per kind. Lower case letters,
   * digits and hyphens. Two graphs that show the same thing share one.
   */
  graph: string;
  /** What the graph shows data of. */
  subject: MarkSubject;
  /** True: only draws events, without "Mark this moment". For LAN observer data: nothing of
   * it may be filled in in an event of our own. */
  drawOnly?: boolean;
}

export interface ChartMarks {
  /** There is something to switch on: an event exists and the master switch is on. */
  offered: boolean;
  /** Marks are drawn on this graph. */
  on: boolean;
  /** Pixels reserved above the chart. */
  strip: number;
  /** Categories to draw. */
  shown: ReadonlySet<number>;
  categories: readonly EventCategory[];
  plot: PlotStore;
  /** A dashboard card decides on or off; the switch of the graph has no say. */
  forced: boolean;
  /** "Mark this moment" waits for a press on the plot. */
  picking: boolean;
  setPicking: (on: boolean) => void;
}

const NO_CATEGORIES: EventCategory[] = [];
const NONE_SHOWN: ReadonlySet<number> = new Set();

/** The marks of one chart: whether they are offered, on, and which. */
export function useChartMarks(marks: ChartMarksInfo | null | undefined): ChartMarks {
  const override = useContext(MarksOverrideContext);
  const panel = useChartPanelPick();
  const [ownPicking, setOwnPicking] = useState(false);
  const settings = useMarksSettings();
  const wanted = marks != null && settings.enabled;
  const categories = useEventCategories(wanted);
  const plot = usePlotStore();
  const graph = marks?.graph ?? '';
  // Until the first event exists there is nothing to show and no button either.
  const offered =
    wanted && categories !== null && categories.some((c) => !c.hidden && c.event_count > 0);
  const on = offered && (override ?? marksOnGraph(settings, graph));
  // The panel shows "Mark this moment" once there is an event, or marks were
  // switched on for this graph: before that there is no extra button.
  const setCanMark = panel?.setCanMark;
  const canMark = wanted && (offered || (override ?? marksOnGraph(settings, graph)));
  useEffect(() => {
    if (!setCanMark || !canMark) return;
    setCanMark(true);
    return () => setCanMark(false);
  }, [setCanMark, canMark]);
  const shown = useMemo(
    () => (on && categories ? categoriesOnGraph(settings, graph, categories) : NONE_SHOWN),
    [on, settings, graph, categories]
  );
  return {
    offered,
    on,
    strip: on ? MARK_STRIP : 0,
    shown,
    categories: categories ?? NO_CATEGORIES,
    plot,
    forced: override !== null,
    picking: wanted && (panel ? panel.picking : ownPicking),
    setPicking: panel ? panel.setPicking : setOwnPicking,
  };
}

/** The flag button beside the "+", with the switch and the categories of this graph. */
function ChartMarksButton({
  info,
  marks,
  anchor,
  setAnchor,
}: {
  info: ChartMarksInfo;
  marks: ChartMarks;
  anchor: HTMLElement | null;
  setAnchor: (el: HTMLElement | null) => void;
}) {
  const t = useT();
  const id = useId();
  const markColour = useMarkColour();
  const [open, setOpen] = useState(false);
  const label = t(marks.on ? 'event_marks_button_on' : 'event_marks_button_off');
  return (
    <>
      <button
        type="button"
        ref={setAnchor}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="event-marks-button"
        className={cn(
          'absolute right-7 z-10 flex h-5 w-5 items-center justify-center rounded border border-border bg-background/80 opacity-70 transition-opacity hover:opacity-100 hover:text-foreground focus-visible:opacity-100',
          marks.on ? 'text-primary' : 'text-muted-foreground'
        )}
        style={{ top: marks.strip + 4 }}
        // The chart under it pans on mouse down and resets on double click.
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        <Flag className={cn('h-3 w-3', marks.on && 'fill-current')} aria-hidden />
      </button>
      {open && anchor && (
        <AnchoredPanel
          anchor={anchor}
          label={t('event_marks_heading')}
          focus
          onDismiss={() => setOpen(false)}
          data-testid="event-marks-menu"
        >
          <label
            htmlFor={`${id}-on`}
            className="flex min-h-7 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-10"
          >
            <Switch
              id={`${id}-on`}
              checked={marks.on}
              disabled={marks.forced}
              onCheckedChange={(on) => setGraphChoice(info.graph, { on })}
            />
            {t('event_marks_show')}
          </label>
          {marks.forced && (
            <p className="text-xs text-muted-foreground">{t('event_marks_set_by_card')}</p>
          )}
          {marks.on && (
            <fieldset className="mt-1 border-t border-border pt-1">
              <legend className="sr-only">{t('event_categories')}</legend>
              <div className="max-h-56 overflow-y-auto">
                {marks.categories
                  .filter((c) => !c.hidden)
                  .map((c) => (
                    <label
                      key={c.id}
                      className="flex min-h-7 cursor-pointer items-center gap-2 pointer-coarse:min-h-10"
                    >
                      <Checkbox
                        size="sm"
                        checked={marks.shown.has(c.id)}
                        onCheckedChange={(checked) =>
                          setCategoryOnGraph(info.graph, c, checked === true)
                        }
                      />
                      <MarkShape shape={c.shape} colour={markColour(c)} />
                      <span className="min-w-0 truncate">{categoryName(c, t)}</span>
                    </label>
                  ))}
              </div>
            </fieldset>
          )}
          {!info.drawOnly && (
            <button
              type="button"
              className="mt-1 block w-full border-t border-border pt-1.5 text-left underline hover:text-foreground"
              onClick={() => {
                setOpen(false);
                marks.setPicking(true);
              }}
            >
              {t('event_marks_pick')}
            </button>
          )}
          <a
            href="#event-log"
            className="mt-1 block border-t border-border pt-1.5 text-muted-foreground underline hover:text-foreground"
          >
            {t('event_marks_open_log')}
          </a>
        </AnchoredPanel>
      )}
    </>
  );
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/**
 * Everything a wrapper adds to its chart for event marks. Goes inside the
 * `relative` box around the chart, after the chart, while `marks.offered`.
 */
export function ChartMarksOverlay({
  info,
  marks,
  scale,
  plotLeft,
  pads,
}: {
  info: ChartMarksInfo;
  marks: ChartMarks;
  /** Null when the chart shows no time (no data yet). */
  scale: MarkScale | null;
  plotLeft?: number;
  pads?: PlotPads;
}) {
  const [opened, setOpened] = useState<EventMark | null>(null);
  const [marked, setMarked] = useState<EventDraft | null>(null);
  const [button, setButton] = useState<HTMLElement | null>(null);
  const [probe, setProbe] = useState<HTMLElement | null>(null);
  const container = probe?.parentElement ?? null;
  const draft = (start: number, end: number | null): EventDraft => {
    const { subject } = info;
    const keys = 'keys' in subject ? subject.keys : undefined;
    // About the one thing the graph shows; a graph of several is left to the user.
    const key = keys?.length === 1 ? keys[0] : null;
    return {
      starts_at: start,
      ends_at: end,
      subject_type: key ? subject.type : 'install',
      subject_key: key,
    };
  };
  return (
    <>
      <span hidden ref={setProbe} />
      {marks.offered && (
        <ChartMarksButton info={info} marks={marks} anchor={button} setAnchor={setButton} />
      )}
      {marks.on && scale && (
        <EventMarksLayer
          container={container}
          scale={scale}
          subject={info.subject}
          shown={marks.shown}
          categories={marks.categories}
          plot={marks.plot}
          plotLeft={plotLeft}
          pads={pads}
          onOpenEvent={setOpened}
        />
      )}
      {marks.picking && scale && (
        <MarkPick
          container={container}
          scale={scale}
          plot={marks.plot}
          strip={marks.strip}
          plotLeft={plotLeft}
          pads={pads}
          onPick={(start, end) => {
            marks.setPicking(false);
            setMarked(draft(start, end));
          }}
          onCancel={() => marks.setPicking(false)}
        />
      )}
      {(opened || marked) && (
        // Portalled, but React events still bubble to the chart (pan, reset).
        <div
          className="contents"
          onMouseDown={stop}
          onPointerDown={stop}
          onClick={stop}
          onDoubleClick={stop}
          onKeyDown={stop}
        >
          <Suspense fallback={null}>
            <EventDialog
              event={opened}
              initial={marked ?? undefined}
              onClose={() => {
                setOpened(null);
                setMarked(null);
              }}
            />
          </Suspense>
        </div>
      )}
    </>
  );
}
