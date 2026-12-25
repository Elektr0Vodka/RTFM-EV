import {
  CHART_AXIS_TICK,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_CONTENT_STYLE,
} from '../charts/chartTheme';
import { useMemo } from 'react';
import { useSeriesColor } from '../../hooks/useCvdColors';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Legend,
} from 'recharts';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { useT } from '../../i18n';
import { formatShortDateTime } from '../../utils/dateTimeFormat';
import { ZoomableChart } from '../charts/ZoomableChart';
import type { ChartWindow } from '../../lib/chartZoom';
import { mergeSignalSeries, type SnrPoint } from './neighborSignalUtils';
import { contactSubject } from '../../eventMarks/subject';

const TIME_MIN_SPAN = 30; // seconds

interface Props {
  name: string;
  /** The repeater and the neighbour, as far as they are known. */
  publicKeys: string[];
  repeaterSamples: SnrPoint[];
  selfSamples: SnrPoint[];
}

export function NeighborSignalDetailChart({
  name,
  publicKeys,
  repeaterSamples,
  selfSamples,
}: Props) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const data = useMemo(
    () => mergeSignalSeries(repeaterSamples, selfSamples),
    [repeaterSamples, selfSamples]
  );

  const total = repeaterSamples.length + selfSamples.length;

  const full = useMemo<ChartWindow>(() => {
    if (data.length === 0) return [0, 0];
    let lo = data[0].observed_at;
    let hi = data[0].observed_at;
    for (const p of data) {
      if (p.observed_at < lo) lo = p.observed_at;
      if (p.observed_at > hi) hi = p.observed_at;
    }
    return [lo, hi];
  }, [data]);

  return (
    <div className="rounded border border-border/70 bg-muted/10 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs font-medium">{t('neighbor_signal_history_title', { name })}</span>
        <span className="text-micro text-muted-foreground">
          {t('neighbor_signal_samples_count', { count: total })}
        </span>
      </div>
      {data.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t('neighbor_signal_no_history')}</p>
      ) : (
        <ZoomableChart
          full={full}
          minSpan={TIME_MIN_SPAN}
          inset={{ left: 22, right: 8 }}
          title={t('neighbor_signal_history_title', { name })}
          marks={{ graph: 'neighbor-signal', subject: contactSubject(...publicKeys) }}
        >
          {({ domain, isPanning }) => (
            <ResponsiveContainer width="100%" height={160}>
              <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -12 }}>
                <CartesianGrid {...CHART_GRID_PROPS} />
                <XAxis
                  dataKey="observed_at"
                  type="number"
                  allowDataOverflow
                  domain={domain}
                  tick={CHART_AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={formatShortDateTime}
                />
                <YAxis
                  tick={CHART_AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={34}
                  tickFormatter={(v: number) => `${v}`}
                />
                {!isPanning && (
                  <RechartsTooltip
                    contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
                    labelFormatter={(l) => formatShortDateTime(Number(l))}
                  />
                )}
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Line
                  type="monotone"
                  dataKey="repeater_snr"
                  name={t('neighbor_signal_series_repeater')}
                  stroke={seriesColor(0, 'var(--cat-blue)')}
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="self_snr"
                  name={t('neighbor_signal_series_self')}
                  stroke={seriesColor(1, 'var(--cat-amber)')}
                  strokeWidth={1.5}
                  dot={false}
                  connectNulls
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </ZoomableChart>
      )}
    </div>
  );
}
