import { useState } from 'react';
import { useT } from '../../i18n';
import { useChartZoom, type PlotInset } from '../../hooks/useChartZoom';
import type { ChartWindow } from '../../lib/chartZoom';
import { ChartMarksOverlay, useChartMarks, type ChartMarksInfo } from './ChartMarks';
import {
  ChartExpandButton,
  ChartPanelDialog,
  useChartExpanded,
  useChartPanelReport,
} from './ChartExpand';
import { PlotStoreContext } from './markPlot';
import { indexScale, timeScale, type MarkBins } from './markScale';

// ZoomableChart wraps a Recharts chart with the reference wheel-zoom / drag-pan /
// double-click-reset interaction. It owns the interaction; the child renders the
// ResponsiveContainer + chart and binds `domain` onto its numeric X axis:
//
//   <ZoomableChart full={[minTs, maxTs]} minSpan={30} title={t('...')}>
//     {({ domain, isPanning }) => (
//       <ResponsiveContainer ...>
//         <LineChart ...>
//           <XAxis type="number" allowDataOverflow domain={domain} ... />
//           {!isPanning && <Tooltip ... />}
//         </LineChart>
//       </ResponsiveContainer>
//     )}
//   </ZoomableChart>
//
// `full` is the numeric X extent of the data (unix seconds for time charts, or
// [0, n-1] for index charts). `minSpan` is the smallest zoom window (30 seconds
// for time, 2 for index). Disabled when there is nothing to zoom.
//
// The "+" in the corner opens the chart in a large panel (ChartExpand) as a
// second ZoomableChart that starts at the current zoom and then zooms on its own.
// `title` names the panel and the shared image. `timeRange` gives the share
// clock for an index chart; a time chart's domain is used as is.
//
// `marks` draws the events of the Event log over the chart (ChartMarks): which
// kind of graph this is and what it shows data of. A chart of bins gives their
// start times, so that an event sits on the bin that holds it.

export interface ZoomableChartMarks extends ChartMarksInfo {
  /** Start times of the bars or points, when each stands for a stretch of time. */
  bins?: () => MarkBins;
  /** The X axis counts `bins` (0, 1, 2, ...) instead of running over time. */
  index?: boolean;
}

export interface ZoomableChartRenderProps {
  domain: ChartWindow;
  isPanning: boolean;
  isZoomed: boolean;
  reset: () => void;
}

interface ZoomableChartProps {
  full: ChartWindow;
  minSpan: number;
  inset?: PlotInset;
  disabled?: boolean;
  className?: string;
  title?: string;
  /** The chart is one image to a screen reader, with this name. */
  ariaLabel?: string;
  /** Null for a chart without a time axis (test/chartMarksCoverage.test.ts lists them). */
  marks: ZoomableChartMarks | null;
  /** Unix seconds covered by the visible domain, for an index (non-time) X axis. */
  timeRange?: (domain: ChartWindow) => [number, number] | null;
  /** False: no "+", so nothing to share from. For data that may not leave the app. */
  panel?: boolean;
  /** Start zoomed here (the large panel opens at the inline chart's zoom). */
  initialView?: ChartWindow;
  children: (props: ZoomableChartRenderProps) => React.ReactNode;
}

/** A domain in unix seconds (or ms) as a time range; null for an index axis. */
export function timeRangeOfDomain(d: ChartWindow): [number, number] | null {
  if (d[0] >= 1e12 && d[1] < 1e14) return [d[0] / 1000, d[1] / 1000];
  if (d[0] >= 1e9 && d[1] < 1e11) return [d[0], d[1]];
  return null;
}

export function ZoomableChart({
  full,
  minSpan,
  inset,
  disabled,
  className,
  title,
  ariaLabel,
  marks: marksInfo,
  timeRange,
  panel = true,
  initialView,
  children,
}: ZoomableChartProps) {
  const t = useT();
  const expanded = useChartExpanded();
  const [open, setOpen] = useState(false);
  const off = disabled || full[1] <= full[0];
  const { domain, isPanning, isZoomed, reset, containerProps } = useChartZoom(full, {
    minSpan,
    inset,
    disabled: off,
    initial: initialView,
  });
  useChartPanelReport(
    expanded ? { timeRange: timeRange ? timeRange(domain) : timeRangeOfDomain(domain) } : null
  );

  const marks = useChartMarks(marksInfo);
  const markScale = () => {
    if (!marksInfo || !(marks.on || marks.picking)) return null;
    const bins = marksInfo.bins?.();
    if (marksInfo.index) return bins ? indexScale(domain, bins) : null;
    const range = timeRangeOfDomain(domain);
    return range && timeScale(range, bins);
  };

  const chart = (
    <PlotStoreContext.Provider value={marks.offered || marks.picking ? marks.plot : null}>
      {children({ domain, isPanning, isZoomed, reset })}
    </PlotStoreContext.Provider>
  );

  return (
    <>
      <div
        {...containerProps}
        style={{
          ...containerProps.style,
          position: 'relative',
          ...(marks.strip ? { paddingTop: marks.strip } : null),
        }}
        className={className}
        title={off ? undefined : t('chart_zoom_hint')}
      >
        {ariaLabel ? (
          <div role="img" aria-label={ariaLabel} className="h-full">
            {chart}
          </div>
        ) : (
          chart
        )}
        {panel && !expanded && (
          <ChartExpandButton onOpen={() => setOpen(true)} offsetTop={marks.strip} />
        )}
        {marksInfo && (marks.offered || marks.picking) && (
          <ChartMarksOverlay info={marksInfo} marks={marks} scale={markScale()} />
        )}
      </div>
      {open && (
        <ChartPanelDialog
          open
          onClose={() => setOpen(false)}
          title={title ?? t('chart_panel_untitled')}
          zoomable={!off}
        >
          <ZoomableChart
            full={full}
            minSpan={minSpan}
            inset={inset}
            disabled={disabled}
            ariaLabel={ariaLabel}
            marks={marksInfo}
            timeRange={timeRange}
            initialView={domain}
          >
            {children}
          </ZoomableChart>
        </ChartPanelDialog>
      )}
    </>
  );
}
