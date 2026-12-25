import { Area, AreaChart, CartesianGrid, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';

import { useChartZoom } from '../../hooks/useChartZoom';
import { useT } from '../../i18n';
import type { ChartWindow } from '../../lib/chartZoom';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { CHART_AXIS_TICK, CHART_GRID_PROPS, CHART_TOOLTIP_STYLE } from '../charts/chartTheme';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';

export interface LanTimePoint {
  time: number;
  value: number;
}

/**
 * One line over time of something an observer reported. Zooms like the other charts but
 * has no "+": the large panel can share its chart, and LAN data may not leave the app.
 */
export function LanTimeChart({
  points,
  label,
  color,
  format,
}: {
  points: LanTimePoint[];
  label: string;
  color: string;
  format: (value: number) => string;
}) {
  const t = useT();
  const full: ChartWindow = [points[0].time, points[points.length - 1].time];
  const { domain, isPanning, containerProps } = useChartZoom(full, {
    minSpan: 30,
    inset: { left: 48, right: 4 },
  });
  return (
    <div {...containerProps} role="img" aria-label={label} title={t('chart_zoom_hint')}>
      <ResponsiveContainer width="100%" height={120}>
        <AreaChart data={points}>
          <CartesianGrid {...CHART_GRID_PROPS} />
          <XAxis
            dataKey="time"
            type="number"
            allowDataOverflow
            domain={domain}
            tickFormatter={(time: number) =>
              formatDateTime(time * 1000, {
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
          />
          {!isPanning && (
            <RechartsTooltip
              {...CHART_TOOLTIP_STYLE}
              labelFormatter={(time) =>
                formatDateTime(Number(time) * 1000, {
                  month: 'numeric',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit',
                })
              }
              formatter={(value) => [format(Number(value)), label]}
            />
          )}
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            fill={color}
            fillOpacity={0.15}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
