import { Area, AreaChart, CartesianGrid, Tooltip as RechartsTooltip, XAxis, YAxis } from 'recharts';

import { contactSubject } from '../../eventMarks/subject';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { CHART_AXIS_TICK, CHART_GRID_PROPS, CHART_TOOLTIP_STYLE } from '../charts/chartTheme';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { ZoomableChart } from '../charts/ZoomableChart';

export interface LanTimePoint {
  time: number;
  value: number;
}

const timeText = (time: number) =>
  formatDateTime(time * 1000, {
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * One line over time of something an observer reported. Zooms like the other charts but
 * has no "+": the large panel can share its chart, and LAN data may not leave the app.
 * Events are drawn on it, but not made from it.
 */
export function LanTimeChart({
  publicKey,
  points,
  label,
  color,
  format,
}: {
  publicKey: string;
  points: LanTimePoint[];
  label: string;
  color: string;
  format: (value: number) => string;
}) {
  return (
    <ZoomableChart
      full={[points[0].time, points[points.length - 1].time]}
      minSpan={30}
      inset={{ left: 48, right: 4 }}
      ariaLabel={label}
      marks={{ graph: 'lan-observer', subject: contactSubject(publicKey), drawOnly: true }}
      panel={false}
    >
      {({ domain, isPanning }) => (
        <ResponsiveContainer width="100%" height={120}>
          <AreaChart data={points}>
            <CartesianGrid {...CHART_GRID_PROPS} />
            <XAxis
              dataKey="time"
              type="number"
              allowDataOverflow
              domain={domain}
              tickFormatter={timeText}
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
                labelFormatter={(time) => timeText(Number(time))}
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
      )}
    </ZoomableChart>
  );
}
