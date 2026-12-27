import { CHART_AXIS_TICK, CHART_GRID_PROPS, CHART_TOOLTIP_STYLE } from '../charts/chartTheme';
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
import { isPublicChannelKey } from '../../utils/publicChannel';
import { chartColor } from '../../utils/dataPalette';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { handleKeyboardActivate } from '../../utils/a11y';
import { type TFn } from '../../i18n';
import { ZoomableChart } from '../charts/ZoomableChart';
import type {
  ContactActiveRoom,
  ContactAnalytics,
  ContactAnalyticsHourlyBucket,
  ContactAnalyticsWeeklyBucket,
} from '../../types';
import { InfoItem, SectionLabel } from './ContactInfoParts';
import { contactSubject } from '../../eventMarks/subject';
import type { ChartMarksInfo } from '../charts/ChartMarks';

export function ChannelAttributionWarning({
  t,
  includeAliasNote = false,
  nameOnly = false,
  className = 'mx-5 my-3 px-3 py-2 rounded-md bg-warning/10 border border-warning/20',
}: {
  t: TFn;
  includeAliasNote?: boolean;
  nameOnly?: boolean;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-xs text-warning">
        {nameOnly ? t('contact_attribution_warning_named') : t('contact_attribution_warning_keyed')}
        {includeAliasNote && t('contact_attribution_alias_note')}
      </p>
    </div>
  );
}

export function MessageStatsSection({
  t,
  dmMessageCount,
  channelMessageCount,
  showDirectMessages = true,
}: {
  t: TFn;
  dmMessageCount: number;
  channelMessageCount: number;
  showDirectMessages?: boolean;
}) {
  if ((showDirectMessages ? dmMessageCount : 0) <= 0 && channelMessageCount <= 0) {
    return null;
  }

  return (
    <div className="px-5 py-3 border-b border-border">
      <SectionLabel>{t('contact_messages')}</SectionLabel>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
        {showDirectMessages && dmMessageCount > 0 && (
          <InfoItem label={t('contact_direct_messages')} value={dmMessageCount.toLocaleString()} />
        )}
        {channelMessageCount > 0 && (
          <InfoItem
            label={t('contact_channel_messages')}
            value={channelMessageCount.toLocaleString()}
          />
        )}
      </div>
    </div>
  );
}

export function MostActiveChannelsSection({
  t,
  channels,
  onNavigateToChannel,
}: {
  t: TFn;
  channels: ContactActiveRoom[];
  onNavigateToChannel?: (channelKey: string) => void;
}) {
  if (channels.length === 0) {
    return null;
  }

  return (
    <div className="px-5 py-3 border-b border-border">
      <SectionLabel>{t('contact_most_active_channels')}</SectionLabel>
      <div className="space-y-1">
        {channels.map((channel) => (
          <div key={channel.channel_key} className="flex justify-between items-center text-sm">
            <span
              className={
                onNavigateToChannel
                  ? 'cursor-pointer hover:text-primary transition-colors truncate'
                  : 'truncate'
              }
              role={onNavigateToChannel ? 'button' : undefined}
              tabIndex={onNavigateToChannel ? 0 : undefined}
              onKeyDown={onNavigateToChannel ? handleKeyboardActivate : undefined}
              onClick={() => onNavigateToChannel?.(channel.channel_key)}
            >
              {channel.channel_name.startsWith('#') || isPublicChannelKey(channel.channel_key)
                ? channel.channel_name
                : `#${channel.channel_name}`}
            </span>
            <span className="text-xs text-muted-foreground shrink-0 ml-2">
              {t('common_msg_count', {
                count: channel.message_count,
                n: channel.message_count.toLocaleString(),
              })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ActivityChartsSection({
  analytics,
  ready,
  t,
}: {
  analytics: ContactAnalytics | null;
  ready: boolean;
  t: TFn;
}) {
  if (!analytics) {
    return null;
  }

  const hasHourlyActivity = analytics.hourly_activity.some(
    (bucket) =>
      bucket.last_24h_count > 0 || bucket.last_week_average > 0 || bucket.all_time_average > 0
  );
  const hasWeeklyActivity = analytics.weekly_activity.some((bucket) => bucket.message_count > 0);
  if (!hasHourlyActivity && !hasWeeklyActivity) {
    return null;
  }

  // Without a key only the name is known: then only events about the install fit.
  const subject = contactSubject(analytics.contact?.public_key);

  return (
    <div className="px-5 py-3 border-b border-border space-y-4">
      {hasHourlyActivity && (
        <div>
          <SectionLabel>{t('contact_messages_per_hour')}</SectionLabel>
          <ActivityLineChart
            ready={ready}
            marks={{ graph: 'contact-messages-hour', subject }}
            ariaLabel={t('a11y_messages_per_hour')}
            points={analytics.hourly_activity}
            series={[
              {
                key: 'last_24h_count',
                color: chartColor(0, 'var(--cat-blue)'),
                label: t('common_last_24h'),
              },
              {
                key: 'last_week_average',
                color: chartColor(1, 'var(--cat-orange)'),
                label: t('contact_7_day_avg'),
              },
              {
                key: 'all_time_average',
                color: chartColor(2, 'var(--cat-slate)'),
                label: t('contact_all_time_avg'),
              },
            ]}
            legendItems={[
              { label: t('common_last_24h'), color: chartColor(0, 'var(--cat-blue)') },
              { label: t('contact_7_day_avg'), color: chartColor(1, 'var(--cat-orange)') },
              { label: t('contact_all_time_avg'), color: chartColor(2, 'var(--cat-slate)') },
            ]}
            valueFormatter={(value) => value.toFixed(value % 1 === 0 ? 0 : 1)}
            tickFormatter={(bucket) =>
              formatDateTime(new Date(bucket.bucket_start * 1000), {
                hour: '2-digit',
                minute: '2-digit',
              })
            }
          />
        </div>
      )}

      {hasWeeklyActivity && (
        <div>
          <SectionLabel>{t('contact_messages_per_week')}</SectionLabel>
          <ActivityLineChart
            ready={ready}
            marks={{ graph: 'contact-messages-week', subject }}
            ariaLabel={t('a11y_messages_per_week')}
            points={analytics.weekly_activity}
            series={[
              {
                key: 'message_count',
                color: chartColor(1, 'var(--cat-green)'),
                label: t('contact_messages'),
              },
            ]}
            valueFormatter={(value) => value.toFixed(0)}
            tickFormatter={(bucket) =>
              formatDateTime(new Date(bucket.bucket_start * 1000), {
                month: 'short',
                day: 'numeric',
              })
            }
          />
        </div>
      )}

      <p className="text-tiny text-muted-foreground">
        {t('contact_hourly_lines_help')}
        {!analytics.includes_direct_messages && t('contact_name_only_note')}
      </p>
    </div>
  );
}

const ACTIVITY_CHART_HEIGHT = 140;
const INDEX_MIN_SPAN = 2; // smallest zoom window, in buckets
export const TIME_MIN_SPAN = 30; // smallest zoom window, in seconds

function ActivityLineChart<T extends ContactAnalyticsHourlyBucket | ContactAnalyticsWeeklyBucket>({
  ready,
  marks,
  ariaLabel,
  points,
  series,
  legendItems,
  tickFormatter,
  valueFormatter,
}: {
  ready: boolean;
  marks: ChartMarksInfo;
  ariaLabel: string;
  points: T[];
  series: Array<{ key: keyof T; color: string; label?: string }>;
  legendItems?: Array<{ label: string; color: string }>;
  tickFormatter: (point: T) => string;
  valueFormatter: (value: number) => string;
}) {
  // Reserve the chart's height while the pane animates in (see #317).
  if (!ready) {
    return <div role="img" aria-label={ariaLabel} style={{ height: ACTIVITY_CHART_HEIGHT }} />;
  }

  const data = points.map((point, i) => {
    const entry: Record<string, string | number> = { idx: i, tick: tickFormatter(point) };
    for (const s of series) {
      const raw = point[s.key];
      entry[String(s.key)] = typeof raw === 'number' ? raw : 0;
    }
    return entry;
  });

  const tickCount = Math.min(5, points.length);
  const tickIndices: number[] = [];
  if (points.length > 1) {
    for (let i = 0; i < tickCount; i++) {
      tickIndices.push(Math.round((i / (tickCount - 1)) * (points.length - 1)));
    }
  }

  return (
    <div>
      <ZoomableChart
        full={[0, Math.max(1, points.length - 1)]}
        minSpan={INDEX_MIN_SPAN}
        disabled={points.length < 2}
        inset={{ left: 24, right: 4 }}
        title={ariaLabel}
        ariaLabel={ariaLabel}
        marks={{
          ...marks,
          index: true,
          bins: () => ({ starts: points.map((p) => p.bucket_start) }),
        }}
        timeRange={(d) => {
          const a = points[Math.max(0, Math.round(d[0]))];
          const b = points[Math.min(points.length - 1, Math.round(d[1]))];
          return a && b ? [a.bucket_start, b.bucket_start] : null;
        }}
      >
        {({ domain, isPanning }) => (
          <ResponsiveContainer width="100%" height={ACTIVITY_CHART_HEIGHT}>
            <LineChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
              <CartesianGrid {...CHART_GRID_PROPS} />
              <XAxis
                dataKey="idx"
                type="number"
                allowDataOverflow
                domain={domain}
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
                ticks={tickIndices}
                tickFormatter={(idx) => String(data[idx]?.tick ?? '')}
              />
              <YAxis
                tick={CHART_AXIS_TICK}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => valueFormatter(v)}
                width={40}
              />
              {!isPanning && (
                <RechartsTooltip
                  {...CHART_TOOLTIP_STYLE}
                  cursor={{
                    stroke: 'hsl(var(--muted-foreground))',
                    strokeWidth: 1,
                    strokeDasharray: '3 3',
                  }}
                  labelFormatter={(idx) => String(data[Number(idx)]?.tick ?? '')}
                  formatter={(value, name) => {
                    const match = series.find((s) => String(s.key) === name);
                    return [valueFormatter(Number(value)), match?.label ?? String(name)];
                  }}
                />
              )}
              {legendItems && (
                <Legend
                  content={() => (
                    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-1 text-tiny text-muted-foreground">
                      {legendItems.map((item) => (
                        <span key={item.label} className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: item.color }}
                          />
                          {item.label}
                        </span>
                      ))}
                    </div>
                  )}
                />
              )}
              {series.map((entry) => (
                <Line
                  key={String(entry.key)}
                  type="linear"
                  dataKey={String(entry.key)}
                  stroke={entry.color}
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: 'hsl(var(--popover))' }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </ZoomableChart>
    </div>
  );
}
