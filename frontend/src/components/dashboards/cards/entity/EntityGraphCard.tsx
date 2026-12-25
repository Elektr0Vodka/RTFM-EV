import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { useT } from '../../../../i18n';
import { formatDateTime } from '../../../../utils/dateTimeFormat';
import { ResponsiveContainer } from '../../../charts/ResponsiveContainer';
import { ZoomableChart } from '../../../charts/ZoomableChart';
import type { CardRenderProps } from '../../cardTypes';
import { EntityCardBody } from './EntityCardBody';
import { parseEntityConfig, type EntityGraphConfig } from './entityConfig';
import { formatMetricValue, metricLabel } from './metrics';
import { entityWindow, useNowSec } from './useEntityData';
import { contactSubject } from '../../../../eventMarks/subject';

const MIN_SPAN_SECONDS = 60;
const TWO_DAYS = 2 * 86400;
const TICK = { fontSize: 10, fill: 'hsl(var(--muted-foreground))' };

/** One metric over the card's time range (or the dashboard's). Read-only. */
export function EntityGraphCard({ card, timeRange }: CardRenderProps<Record<string, unknown>>) {
  const t = useT();
  useNowSec(); // moves a sliding window along
  const config = parseEntityConfig(card.config, 'graph') as unknown as EntityGraphConfig;
  const win = entityWindow(config.time_range, timeRange);
  const [startTs, endTs] = win === 'latest' ? [0, 0] : [win.startTs, win.endTs];
  const longSpan = endTs - startTs > TWO_DAYS;
  const tick = (ts: number) =>
    formatDateTime(
      ts * 1000,
      longSpan ? { day: 'numeric', month: 'numeric' } : { hour: '2-digit', minute: '2-digit' }
    );

  return (
    <EntityCardBody config={config} win={win}>
      {({ points }) => {
        const metric = config.metric!;
        const title = config.label || metricLabel(metric, t);
        if (points.length === 0) {
          return (
            <p className="text-sm text-muted-foreground">{t('dashboards_entity_no_points')}</p>
          );
        }
        return (
          <div className="h-full min-h-0" data-testid="entity-graph" data-points={points.length}>
            <ZoomableChart
              full={[startTs, endTs]}
              minSpan={MIN_SPAN_SECONDS}
              disabled={points.length < 2}
              inset={{ left: 40, right: 4 }}
              title={title}
              marks={{
                graph: 'dashboard-metric',
                subject: config.node ? contactSubject(config.node.public_key) : { type: 'radio' },
              }}
              className="h-full"
            >
              {({ domain, isPanning }) => (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={points} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="hsl(var(--border))"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="ts"
                      type="number"
                      allowDataOverflow
                      domain={domain}
                      tick={TICK}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={tick}
                    />
                    <YAxis
                      width={40}
                      tick={TICK}
                      tickLine={false}
                      axisLine={false}
                      domain={['auto', 'auto']}
                    />
                    {!isPanning && (
                      <Tooltip
                        labelFormatter={(ts) =>
                          formatDateTime(Number(ts) * 1000, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })
                        }
                        formatter={(value) => [formatMetricValue(metric, Number(value)), title]}
                        contentStyle={{
                          background: 'hsl(var(--popover))',
                          border: '1px solid hsl(var(--border))',
                          fontSize: 12,
                        }}
                      />
                    )}
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="hsl(var(--primary))"
                      strokeWidth={1.5}
                      dot={points.length < 40}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </ZoomableChart>
          </div>
        );
      }}
    </EntityCardBody>
  );
}
