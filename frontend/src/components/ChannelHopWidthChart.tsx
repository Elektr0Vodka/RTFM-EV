// The channel pane's hop-width pie chart, in its own module so recharts is
// loaded with the chart (ChannelInfoPane imports it lazily), not with the app.
import { CHART_TOOLTIP_CONTENT_STYLE } from './charts/chartTheme';
import { useMemo } from 'react';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip } from 'recharts';
import { useSeriesColor } from '../hooks/useCvdColors';
import type { TFn } from '../i18n';
import type { PathHashWidthStats } from '../types';
import { ResponsiveContainer } from './charts/ResponsiveContainer';
import { ExpandableChart } from './charts/ChartExpand';

function hopWidthSegments(t: TFn) {
  return [
    { key: 'single_byte', label: t('channel_hop_width_1byte'), color: 'var(--cat-green)' },
    { key: 'double_byte', label: t('channel_hop_width_2byte'), color: 'var(--cat-sky)' },
    { key: 'triple_byte', label: t('channel_hop_width_3byte'), color: 'var(--cat-violet)' },
  ] as const;
}

const TOOLTIP_STYLE = { contentStyle: CHART_TOOLTIP_CONTENT_STYLE } as const;

export function HopWidthChart({
  stats,
  ready,
  t,
}: {
  stats: PathHashWidthStats;
  ready: boolean;
  t: TFn;
}) {
  const seriesColor = useSeriesColor();
  const data = useMemo(
    () =>
      hopWidthSegments(t)
        .map(({ key, label, color }, i) => ({
          name: label,
          value: stats[key] as number,
          color: seriesColor(i, color),
        }))
        .filter((d) => d.value > 0),
    [stats, t, seriesColor]
  );

  return (
    <div className="flex items-center gap-3">
      <div className="shrink-0" style={{ width: 90, height: 90 }}>
        {/* Reserve the box while the pane animates in (see #317). */}
        {ready && (
          <ExpandableChart
            title={t('channel_hop_byte_widths_24h')}
            className="h-full w-full"
            marks={null}
            legend={data.map((d) => ({ label: d.name, color: d.color }))}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  cx="50%"
                  cy="50%"
                  // Percent of the 90 px box (22 / 40 px) so the pie grows in the chart panel.
                  innerRadius="49%"
                  outerRadius="89%"
                  strokeWidth={1.5}
                  stroke="hsl(var(--background))"
                >
                  {data.map((d) => (
                    <Cell key={d.name} fill={d.color} />
                  ))}
                </Pie>
                <RechartsTooltip
                  {...TOOLTIP_STYLE}
                  // eslint-disable-next-line @typescript-eslint/no-explicit-any
                  formatter={(value: any, name: any) => {
                    const v = typeof value === 'number' ? value : Number(value);
                    return [t('channel_pkt_count', { count: v, n: v.toLocaleString() }), name];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </ExpandableChart>
        )}
      </div>

      <div className="flex-1 space-y-1">
        {data.map((d) => (
          <div key={d.name} className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
            <span className="text-tiny text-muted-foreground flex-1">{d.name}</span>
            <span className="text-tiny font-medium tabular-nums">{d.value.toLocaleString()}</span>
          </div>
        ))}
        <p className="text-micro text-muted-foreground pt-0.5">
          {t('channel_total_count', { n: stats.total_packets.toLocaleString() })}
        </p>
      </div>
    </div>
  );
}
