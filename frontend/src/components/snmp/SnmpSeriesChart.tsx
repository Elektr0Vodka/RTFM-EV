import {
  CHART_AXIS_TICK,
  CHART_GRID_PROPS,
  CHART_SHADE_PROPS,
  CHART_TOOLTIP_STYLE,
} from '../charts/chartTheme';
import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { loneDot } from '../charts/loneDot';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { formatDateTime } from '../../utils/dateTimeFormat';
import type { ChartWindow } from '../../lib/chartZoom';
import { ZoomableChart } from '../charts/ZoomableChart';
import type { SnmpChartPoint } from './snmpSeries';
import type { ChartMarksInfo } from '../charts/ChartMarks';

const TIME_MIN_SPAN = 30; // smallest zoom window, in seconds
const DEFAULT_HEIGHT = 120;
const NONE: readonly never[] = [];

export interface SnmpChartSeries {
  key: string;
  label: string;
  color: string;
  /** Drawn dashed, to tell it from another series of the same colour. */
  dashed?: boolean;
  points: SnmpChartPoint[];
}

/** One row per timestamp with a column per series, as Recharts wants it. */
export function mergeSeries(series: SnmpChartSeries[]): Record<string, number>[] {
  const rows = new Map<number, Record<string, number>>();
  for (const s of series) {
    for (const point of s.points) {
      const row = rows.get(point.time) ?? { time: point.time };
      row[s.key] = point.value;
      rows.set(point.time, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.time - b.time);
}

/**
 * Time chart of one or more SNMP series with wheel zoom, drag pan and hover
 * values. A single series is drawn as a filled area, several as lines.
 * `full` sets the time extent; without it the chart spans its own data.
 * `shaded` marks stretches of time behind the lines, `breaks` are times where every line
 * has a gap.
 * `tickFormat` shortens the numbers on the value axis (durations, sizes).
 */
export function SnmpSeriesChart({
  series,
  marks,
  format,
  ariaLabel,
  full,
  tickFormat,
  shaded = NONE,
  breaks = NONE,
  height = DEFAULT_HEIGHT,
}: {
  series: SnmpChartSeries[];
  marks: ChartMarksInfo;
  format: (value: number) => string;
  ariaLabel: string;
  full?: ChartWindow;
  tickFormat?: (value: number) => string;
  shaded?: readonly (readonly [number, number])[];
  breaks?: readonly number[];
  height?: number;
}) {
  const rows = useMemo(
    () =>
      [...mergeSeries(series), ...breaks.map((time): Record<string, number> => ({ time }))].sort(
        (a, b) => a.time - b.time
      ),
    [series, breaks]
  );
  const extent: ChartWindow =
    full ?? (rows.length > 0 ? [rows[0].time, rows[rows.length - 1].time] : [0, 0]);
  const single = series.length === 1;
  const labels = new Map(series.map((s) => [s.key, s.label]));

  return (
    <div>
      <ZoomableChart
        full={extent}
        minSpan={TIME_MIN_SPAN}
        inset={{ left: 48, right: 4 }}
        title={ariaLabel}
        ariaLabel={ariaLabel}
        marks={marks}
      >
        {({ domain, isPanning }) => (
          <ResponsiveContainer width="100%" height={height}>
            <AreaChart data={rows}>
              <CartesianGrid {...CHART_GRID_PROPS} />
              <XAxis
                dataKey="time"
                type="number"
                allowDataOverflow
                domain={domain}
                tickFormatter={(timestamp: number) =>
                  formatDateTime(timestamp * 1000, {
                    month: 'numeric',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })
                }
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={48}
                domain={['auto', 'auto']}
                tickFormatter={tickFormat}
              />
              {shaded.map(([from, to]) => (
                <ReferenceArea key={from} x1={from} x2={to} {...CHART_SHADE_PROPS} />
              ))}
              {!isPanning && (
                <RechartsTooltip
                  {...CHART_TOOLTIP_STYLE}
                  labelFormatter={(timestamp) =>
                    formatDateTime(Number(timestamp) * 1000, {
                      year: 'numeric',
                      month: 'numeric',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  }
                  formatter={(value, name) => [
                    format(Number(value)),
                    labels.get(String(name)) ?? String(name),
                  ]}
                />
              )}
              {series.map((s) => (
                <Area
                  key={s.key}
                  type="monotone"
                  dataKey={s.key}
                  name={s.key}
                  stroke={s.color}
                  strokeDasharray={s.dashed ? '4 3' : undefined}
                  fill={s.color}
                  fillOpacity={single ? 0.15 : 0}
                  dot={
                    breaks.length > 0
                      ? loneDot(
                          rows.map((row) => row[s.key]),
                          s.color
                        )
                      : false
                  }
                  connectNulls={breaks.length === 0}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </ZoomableChart>
    </div>
  );
}
