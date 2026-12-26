import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Flag, Plus, Share2 } from 'lucide-react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { toast } from '../ui/sonner';
import { useT } from '../../i18n';
import { ShareCardDialog } from '../../share/ShareCardDialog';
import {
  captureChart,
  type ChartLegendItem,
  type ChartMarkSnapshot,
  type ChartSnapshot,
  type PlotFrac,
} from '../../share/cards/chartCapture';
import { ChartMarksOverlay, useChartMarks, type ChartMarksInfo } from './ChartMarks';
import { PlotStoreContext, type PlotPads } from './markPlot';
import { binScale, timeScale, type BinAlign, type MarkBins } from './markScale';
import { useChartShareBuild, type ChartTimeRange } from '../../share/cards/useChartShare';

// The "+" on every chart opens the same chart in a large panel, with the same
// zoom / pan / tooltip controls, and a Share button that makes an animated
// image of what the panel shows. The zoom wrappers (ZoomableChart,
// ZoomableBinChart) carry the button themselves; any other chart is wrapped in
// <ExpandableChart>. Inside the panel the wrappers report what they
// show (time range, plot area) so the share card can play it.

export interface ChartPanelReport {
  timeRange?: ChartTimeRange | null;
  plot?: PlotFrac;
  /** The event marks the chart shows now; null for none. */
  marks?: PanelMarks | null;
}

/** Event marks as fractions (0..1) of the plot, with colours still as CSS. */
export interface PanelMarks {
  flags: { x: number; colour: string; shape: string; label: string }[];
  bands: { x: number; width: number; colour: string }[];
}

interface PanelContextValue {
  report: (r: ChartPanelReport) => void;
  /** "Mark this moment" was asked for. */
  picking: boolean;
  setPicking: (on: boolean) => void;
  /** A chart in the panel can take event marks. */
  setCanMark: (can: boolean) => void;
}

const ChartPanelContext = createContext<PanelContextValue | null>(null);

/** Inside the panel: its "Mark this moment". Null elsewhere. */
export function useChartPanelPick(): Omit<PanelContextValue, 'report'> | null {
  return useContext(ChartPanelContext);
}

/** True inside the large panel: no "+" there, and charts may grow taller. */
export function useChartExpanded(): boolean {
  return useContext(ChartPanelContext) != null;
}

/** Inside the panel, tells it the time range / plot area the chart shows now. */
export function useChartPanelReport(r: ChartPanelReport | null): void {
  const report = useContext(ChartPanelContext)?.report;
  const from = r?.timeRange?.[0];
  const to = r?.timeRange?.[1];
  const plot = r?.plot;
  const hasRange = r?.timeRange !== undefined;
  useEffect(() => {
    if (!report || !r) return;
    const next: ChartPanelReport = {};
    if (hasRange) next.timeRange = from != null && to != null ? [from, to] : null;
    if (plot) next.plot = plot;
    report(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report, from, to, hasRange, plot?.left, plot?.top, plot?.width, plot?.height]);
}

/** Inside the panel, tells it the event marks on the chart, for a shared image. */
export function useChartPanelMarks(marks: PanelMarks): void {
  const report = useContext(ChartPanelContext)?.report;
  const key = report ? JSON.stringify(marks) : '';
  useEffect(() => {
    if (!report) return;
    report({ marks: JSON.parse(key) as PanelMarks });
    return () => report({ marks: null });
  }, [report, key]);
}

/** The marks of the panel as the canvas needs them: nothing left to look up. */
function resolveMarks(el: HTMLElement, marks: PanelMarks): ChartMarkSnapshot {
  const style = getComputedStyle(el);
  const read = (name: string) => style.getPropertyValue(name).trim();
  // Themes may tint every mark (--mark-theme-share), as index.css does on screen.
  const share = parseFloat(read('--mark-theme-share')) || 0;
  const colour = (css: string) =>
    resolveColor(
      el,
      share ? `color-mix(in oklab, var(--mark-theme-colour) var(--mark-theme-share), ${css})` : css
    );
  return {
    flags: marks.flags.map((f) => ({
      x: f.x,
      label: f.label,
      colour: colour(f.colour),
      clip: read(`--mark-shape-${f.shape}`),
    })),
    bands: marks.bands.map((b) => ({ x: b.x, width: b.width, colour: colour(b.colour) })),
    opacity: parseFloat(read('--mark-band-opacity')) || 0.16,
  };
}

/** Height a chart gets in the panel (a Recharts container keeps a taller one). */
export function expandedChartHeight(): number {
  const h = typeof window !== 'undefined' ? window.innerHeight : 800;
  return Math.round(Math.max(260, Math.min(520, h * 0.55)));
}

export function ChartExpandButton({
  onOpen,
  offsetTop = 0,
}: {
  onOpen: () => void;
  /** Pixels reserved above the chart (the flags of event marks). */
  offsetTop?: number;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t('chart_expand')}
      title={t('chart_expand')}
      style={offsetTop ? { top: offsetTop + 4 } : undefined}
      className="absolute right-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded border border-border bg-background/80 text-muted-foreground opacity-70 transition-opacity hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
      // The chart under it pans on mouse down and resets on double click.
      onMouseDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <Plus className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();

/** A CSS colour such as hsl(var(--info)) as the browser resolves it (a canvas cannot). */
function resolveColor(el: HTMLElement, color: string): string {
  const probe = document.createElement('span');
  probe.style.color = color;
  el.appendChild(probe);
  const out = getComputedStyle(probe).color;
  probe.remove();
  return out || color;
}

function ChartLegendRow({ items }: { items: ChartLegendItem[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
      {items.map((it) => (
        <span key={it.label} className="flex items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}

/**
 * The large panel. `children` is the chart again (a second instance, or the
 * same element for a chart whose zoom its parent owns). `initial` is what a
 * chart without its own report shows (time range, plot area).
 */
export function ChartPanelDialog({
  open,
  onClose,
  title,
  zoomable,
  initial,
  legend,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  zoomable: boolean;
  initial?: ChartPanelReport;
  /** A legend the chart draws outside itself; shown under the panel chart and on the image. */
  legend?: ChartLegendItem[];
  children: React.ReactNode;
}) {
  const t = useT();
  const contentRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef<ChartPanelReport>(initial ?? {});
  const [picking, setPicking] = useState(false);
  const [canMark, setCanMark] = useState(false);
  const report = useCallback((r: ChartPanelReport) => {
    reportRef.current = { ...reportRef.current, ...r };
  }, []);
  const ctx = useMemo<PanelContextValue>(
    () => ({ report, picking, setPicking, setCanMark }),
    [report, picking]
  );
  // A chart without its own report (ExpandableChart) passes what it shows now.
  const iFrom = initial?.timeRange?.[0];
  const iTo = initial?.timeRange?.[1];
  const iPlot = initial?.plot;
  useEffect(() => {
    if (iFrom != null && iTo != null) report({ timeRange: [iFrom, iTo] });
    if (iPlot) report({ plot: iPlot });
  }, [report, iFrom, iTo, iPlot]);
  const [share, setShare] = useState<{
    snap: ChartSnapshot;
    range: ChartTimeRange | null;
  } | null>(null);
  const build = useChartShareBuild(share?.snap ?? null, title, share?.range ?? null);

  const onShare = () => {
    const el = contentRef.current;
    const snap = el ? captureChart(el, reportRef.current.plot) : null;
    if (!snap) {
      toast.error(t('share_error'));
      return;
    }
    if (snap.legend.length === 0 && legend && el) {
      snap.legend = legend.map((it) => ({ ...it, color: resolveColor(el, it.color) }));
    }
    const marks = reportRef.current.marks;
    if (el && marks && (marks.flags.length > 0 || marks.bands.length > 0)) {
      snap.marks = resolveMarks(el, marks);
    }
    setShare({ snap, range: reportRef.current.timeRange ?? null });
  };

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        size="2xl"
        className="max-h-[90dvh] flex flex-col gap-3 overflow-y-auto p-4 sm:p-6"
        // Portalled, but React events still bubble to the inline chart (pan, reset).
        onMouseDown={stop}
        onPointerDown={stop}
        onClick={stop}
        onDoubleClick={stop}
        onEscapeKeyDown={(e) => {
          if (!picking) return;
          e.preventDefault();
          setPicking(false);
        }}
        {...(zoomable ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader className="flex-row items-center gap-3 space-y-0 pr-8">
          <DialogTitle className="min-w-0 flex-1 truncate">{title}</DialogTitle>
          {canMark && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-pressed={picking}
              aria-label={t('event_marks_pick')}
              title={t('event_marks_pick')}
              onClick={() => setPicking(!picking)}
            >
              <Flag className="h-4 w-4 sm:mr-1.5" aria-hidden />
              <span className="hidden sm:inline">{t('event_marks_pick')}</span>
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={onShare}>
            <Share2 className="mr-1.5 h-4 w-4" aria-hidden />
            {t('share_action')}
          </Button>
        </DialogHeader>
        {zoomable && (
          <DialogDescription className="text-xs">{t('chart_zoom_hint')}</DialogDescription>
        )}
        <div ref={contentRef} className="min-w-0">
          <ChartPanelContext.Provider value={ctx}>{children}</ChartPanelContext.Provider>
        </div>
        {legend && legend.length > 0 && <ChartLegendRow items={legend} />}
        {share && (
          <ShareCardDialog
            open
            onClose={() => setShare(null)}
            title={t('share_chart_title')}
            supportsHidePosition={false}
            build={build}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface ExpandableChartMarks extends ChartMarksInfo {
  bins?: () => MarkBins;
  /** The time the marks cover, for a chart that gives the shared image none. */
  timeRange?: ChartTimeRange;
  /** For a hand-drawn chart of bins: how they are placed. Needs `bins`. */
  align?: BinAlign;
  /** Room right of and under the plot, for a chart that gives no `plot`. */
  pads?: PlotPads;
}

/** A chart without a zoom wrapper, with its event marks. */
function MarksFrame({
  info,
  timeRange,
  plot,
  className,
  expand,
  children,
}: {
  info: ExpandableChartMarks | null;
  timeRange?: ChartTimeRange | null;
  plot?: PlotFrac;
  className?: string;
  /** Opens the large panel; absent inside it. */
  expand?: () => void;
  children: React.ReactNode;
}) {
  const marks = useChartMarks(info);
  const range = info?.timeRange ?? timeRange;
  const live = marks.offered || marks.picking;
  return (
    <div
      className={className ? `relative ${className}` : 'relative'}
      style={marks.strip ? { paddingTop: marks.strip } : undefined}
    >
      <PlotStoreContext.Provider value={live ? marks.plot : null}>
        {children}
      </PlotStoreContext.Provider>
      {expand && <ChartExpandButton onOpen={expand} offsetTop={marks.strip} />}
      {info && live && (
        <ChartMarksOverlay
          info={info}
          marks={marks}
          scale={
            (marks.on || marks.picking) && range
              ? info.align
                ? binScale(info.bins?.() ?? { starts: [] }, info.align)
                : timeScale(range, info.bins?.())
              : null
          }
          plotLeft={plot?.left}
          pads={
            info.pads ??
            (plot && {
              right: 1 - plot.left - plot.width,
              bottom: 1 - plot.top - plot.height,
              relative: true,
            })
          }
        />
      )}
    </div>
  );
}

/**
 * Adds the "+" and the panel to a chart that has no zoom wrapper. Inside the
 * panel it renders the chart as is.
 */
export function ExpandableChart({
  title,
  timeRange,
  plot,
  legend,
  className,
  marks: marksInfo,
  children,
}: {
  title: string;
  legend?: ChartLegendItem[];
  /** Unix seconds the chart covers, for the share animation's clock. */
  timeRange?: ChartTimeRange | null;
  /** Plot area of a custom SVG chart (Recharts charts carry their own). */
  plot?: PlotFrac;
  className?: string;
  /** Event marks, for a chart whose X axis runs over `timeRange`. Null: it shows no time. */
  marks: ExpandableChartMarks | null;
  children: React.ReactNode;
}) {
  const expanded = useChartExpanded();
  const [open, setOpen] = useState(false);
  if (expanded) return <>{children}</>;
  return (
    <>
      <MarksFrame
        info={marksInfo}
        timeRange={timeRange}
        plot={plot}
        className={className}
        expand={() => setOpen(true)}
      >
        {children}
      </MarksFrame>
      {open && (
        <ChartPanelDialog
          open
          onClose={() => setOpen(false)}
          title={title}
          zoomable={false}
          initial={{ timeRange: timeRange ?? null, plot }}
          legend={legend}
        >
          <MarksFrame info={marksInfo} timeRange={timeRange} plot={plot}>
            {children}
          </MarksFrame>
        </ChartPanelDialog>
      )}
    </>
  );
}
