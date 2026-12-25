import {
  CHART_AXIS_TICK,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_STYLE,
  CHART_SERIES,
} from './charts/chartTheme';
import { useState, useEffect } from 'react';
import { useSeriesColor } from '../hooks/useCvdColors';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  AreaChart,
  Area,
  Cell,
} from 'recharts';
import { ResponsiveContainer } from './charts/ResponsiveContainer';
import { Separator } from './ui/separator';
import { ZoomableChart } from './charts/ZoomableChart';
import { ExpandableChart } from './charts/ChartExpand';
import { api } from '../api';
import { useT } from '../i18n';
import { NewNodesSection } from './NewNodesSection';
import { formatDateTime as formatDateTimePref } from '../utils/dateTimeFormat';
import type { RegionScopeStats, StatisticsResponse } from '../types';
import { Table, TableBody, TableHeader, TableRow, TableScroll } from './ui/table';
import { INSTALL } from '../eventMarks/subject';

const INDEX_MIN_SPAN = 2; // smallest zoom window, in buckets

function formatPercent(value: number): string {
  return `${value.toFixed(1)}%`;
}

/**
 * Regional flood-scope adoption. Deliberately shows fractions rather than bare
 * percentages: with adoption this sparse, "3 of 117" communicates the sample
 * size that "2.6%" hides.
 */
function RegionScopeStatsPanel({ stats }: { stats: RegionScopeStats }) {
  const t = useT();
  // Corrupt RF captures land in the packet table with random headers, some of
  // which claim to be region-scoped. At or below the measured floor there is
  // nothing to report but noise, so withhold the percentage and say so.
  const floor = stats.false_positive_floor;
  const withinNoise = stats.scoped_messages <= floor;
  // Real-world scoping is currently rare enough that the share rounds to "0.0%",
  // which reads as a broken widget. Below that resolution the fraction alone is
  // the honest presentation.
  const showTrafficPct = stats.total_messages > 0 && !withinNoise && stats.scoped_pct >= 0.05;

  return (
    <div>
      <h3 className="text-base font-semibold tracking-tight mb-2">
        {t('settings_statistics_region_scope_heading')}
      </h3>
      <p className="text-compact text-muted-foreground mb-3">
        {t('settings_statistics_region_scope_desc')}
      </p>
      <div className="space-y-2">
        <div className="flex justify-between items-center gap-4">
          <span className="text-sm text-muted-foreground">
            {t('settings_statistics_scoped_messages_label')}
          </span>
          <span className="font-medium text-right">
            {t('settings_statistics_count_of_total', {
              count: stats.scoped_messages.toLocaleString(),
              total: stats.total_messages.toLocaleString(),
            })}
            {showTrafficPct && (
              <span className="text-muted-foreground"> ({formatPercent(stats.scoped_pct)})</span>
            )}
          </span>
        </div>
        <div className="flex justify-between items-center gap-4">
          <span className="text-sm text-muted-foreground">
            {t('settings_statistics_senders_using_regions_label')}
          </span>
          <span className="font-medium text-right">
            {t('settings_statistics_count_of_total', {
              count: stats.scoped_senders.toLocaleString(),
              total: stats.total_senders.toLocaleString(),
            })}
            {stats.total_senders > 0 && (
              <span className="text-muted-foreground">
                {' '}
                ({formatPercent(stats.scoped_senders_pct)})
              </span>
            )}
          </span>
        </div>
      </div>
      {floor > 0 && stats.scoped_messages > 0 && (
        <p className="text-compact text-muted-foreground mt-2">
          {withinNoise
            ? t('settings_statistics_region_scope_at_floor', { floor: floor.toFixed(0) })
            : t('settings_statistics_region_scope_est_false_positives', {
                floor: floor.toFixed(0),
              })}{' '}
          {t('settings_statistics_region_scope_sender_unaffected')}
        </p>
      )}
      {stats.total_messages === 0 && (
        <p className="text-sm text-muted-foreground mt-2">
          {t('settings_statistics_region_scope_no_messages')}
        </p>
      )}
    </div>
  );
}

const CHANNEL_BAR_COLORS = CHART_SERIES;

function formatTime(ts: number): string {
  return formatDateTimePref(new Date(ts * 1000), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDateTime(ts: number): string {
  const d = new Date(ts * 1000);
  return (
    formatDateTimePref(d, { month: 'short', day: 'numeric' }) +
    ' ' +
    formatDateTimePref(d, { hour: '2-digit', minute: '2-digit' })
  );
}

/** Unix seconds of the first and last item an index domain shows (share clock). */
function indexRange(items: { timestamp: number }[], d: [number, number]): [number, number] | null {
  const a = items[Math.max(0, Math.round(d[0]))];
  const b = items[Math.min(items.length - 1, Math.round(d[1]))];
  return a && b ? [a.timestamp, b.timestamp] : null;
}

function PacketsPerHourChart({ buckets }: { buckets: { timestamp: number; count: number }[] }) {
  const t = useT();
  // Fill gaps so hours with zero packets still appear on the chart
  const filled: { timestamp: number; count: number }[] = [];
  if (buckets.length > 0) {
    const first = buckets[0].timestamp;
    const last = buckets[buckets.length - 1].timestamp;
    const byTs = new Map(buckets.map((b) => [b.timestamp, b.count]));
    for (let ts = first; ts <= last; ts += 3600) {
      filled.push({ timestamp: ts, count: byTs.get(ts) ?? 0 });
    }
  }

  const data = filled.map((b, i) => ({
    idx: i,
    label: formatDateTime(b.timestamp),
    count: b.count,
  }));

  // Show ~6 evenly-spaced tick labels
  const tickCount = Math.min(6, data.length);
  const tickIndices: number[] = [];
  if (data.length > 1) {
    for (let i = 0; i < tickCount; i++) {
      tickIndices.push(Math.round((i / (tickCount - 1)) * (data.length - 1)));
    }
  }

  return (
    <ZoomableChart
      full={[0, Math.max(0, data.length - 1)]}
      minSpan={INDEX_MIN_SPAN}
      disabled={data.length < 2}
      inset={{ left: 22, right: 4 }}
      title={t('settings_statistics_packets_per_hour_heading')}
      timeRange={(d) => indexRange(filled, d)}
      marks={{
        graph: 'trends-packets',
        subject: INSTALL,
        index: true,
        bins: () => ({ starts: filled.map((p) => p.timestamp) }),
      }}
    >
      {({ domain, isPanning }) => (
        <ResponsiveContainer width="100%" height={140}>
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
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
              tickFormatter={(idx) => data[idx]?.label ?? ''}
            />
            <YAxis tick={CHART_AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} />
            {!isPanning && (
              <RechartsTooltip
                {...CHART_TOOLTIP_STYLE}
                cursor={{
                  stroke: 'hsl(var(--muted-foreground))',
                  strokeWidth: 1,
                  strokeDasharray: '3 3',
                }}
                labelFormatter={(idx) => data[Number(idx)]?.label ?? ''}
                formatter={(value) => [
                  t('settings_statistics_packets_tooltip_value', {
                    count: Number(value).toLocaleString(),
                  }),
                  t('settings_statistics_count_label'),
                ]}
              />
            )}
            <Area
              type="monotone"
              dataKey="count"
              stroke="var(--cat-sky)"
              fill="var(--cat-sky)"
              fillOpacity={0.15}
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
              activeDot={{
                r: 4,
                fill: 'var(--cat-sky)',
                strokeWidth: 2,
                stroke: 'hsl(var(--popover))',
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </ZoomableChart>
  );
}

function NoiseFloorChart({
  samples,
}: {
  samples: { timestamp: number; noise_floor_dbm: number }[];
}) {
  const t = useT();
  const data = samples.map((s, i) => ({
    idx: i,
    time: formatTime(s.timestamp),
    noise_floor: s.noise_floor_dbm,
  }));

  const tickCount = Math.min(6, samples.length);
  const tickIndices: number[] = [];
  if (samples.length > 1) {
    for (let i = 0; i < tickCount; i++) {
      tickIndices.push(Math.round((i / (tickCount - 1)) * (samples.length - 1)));
    }
  }

  return (
    <ZoomableChart
      full={[0, Math.max(0, samples.length - 1)]}
      minSpan={INDEX_MIN_SPAN}
      disabled={samples.length < 2}
      inset={{ left: 22, right: 4 }}
      title={t('settings_statistics_noise_floor_heading')}
      timeRange={(d) => indexRange(samples, d)}
      marks={{
        graph: 'trends-noise-floor',
        subject: INSTALL,
        index: true,
        bins: () => ({ starts: samples.map((p) => p.timestamp) }),
      }}
    >
      {({ domain, isPanning }) => (
        <ResponsiveContainer width="100%" height={120}>
          <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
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
              tickFormatter={(idx) => data[idx]?.time ?? ''}
            />
            <YAxis
              tick={CHART_AXIS_TICK}
              tickLine={false}
              axisLine={false}
              domain={['dataMin - 5', 'dataMax + 5']}
              tickFormatter={(v) => `${v}`}
            />
            {!isPanning && (
              <RechartsTooltip
                {...CHART_TOOLTIP_STYLE}
                cursor={{
                  stroke: 'hsl(var(--muted-foreground))',
                  strokeWidth: 1,
                  strokeDasharray: '3 3',
                }}
                labelFormatter={(idx) => data[Number(idx)]?.time ?? ''}
                formatter={(value) => [`${value} dBm`, t('settings_statistics_noise_floor_label')]}
              />
            )}
            <Area
              type="linear"
              dataKey="noise_floor"
              stroke="var(--cat-violet)"
              fill="var(--cat-violet)"
              fillOpacity={0.15}
              strokeWidth={1.5}
              dot={false}
              isAnimationActive={false}
              activeDot={{
                r: 4,
                fill: 'var(--cat-violet)',
                strokeWidth: 2,
                stroke: 'hsl(var(--popover))',
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </ZoomableChart>
  );
}

export function MeshTrendsHistoricalPanel({
  className,
  onOpenNode,
}: {
  className?: string;
  onOpenNode?: (publicKey: string, name: string | null) => void;
}) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const [stats, setStats] = useState<StatisticsResponse | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatsLoading(true);
    setStatsError(false);
    api.getStatistics().then(
      (data) => {
        if (!cancelled) {
          setStats(data);
          setStatsLoading(false);
        }
      },
      () => {
        if (!cancelled) {
          setStatsError(true);
          setStatsLoading(false);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className={className}>
      {statsLoading && !stats ? (
        <div className="py-8 text-center text-muted-foreground">
          {t('settings_statistics_loading')}
        </div>
      ) : stats ? (
        <div className="space-y-6">
          {/* Network */}
          <div>
            <h3 className="text-base font-semibold tracking-tight mb-2">
              {t('settings_statistics_network_heading')}
            </h3>
            <div data-slot="stat-strip" className="grid grid-cols-3 gap-3">
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.contact_count}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_contacts_label')}
                </div>
              </div>
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.repeater_count}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_repeaters_label')}
                </div>
              </div>
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.channel_count}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_channels_label')}
                </div>
              </div>
            </div>
          </div>

          <Separator />

          {/* Messages */}
          <div>
            <h3 className="text-base font-semibold tracking-tight mb-2">
              {t('settings_statistics_messages_heading')}
            </h3>
            <div data-slot="stat-strip" className="grid grid-cols-3 gap-3">
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.total_dms}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_direct_messages_label')}
                </div>
              </div>
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.total_channel_messages}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_channel_messages_label')}
                </div>
              </div>
              <div className="text-center p-3 bg-muted/50 rounded-md">
                <div className="text-2xl font-bold">{stats.total_outgoing}</div>
                <div className="text-xs text-muted-foreground">
                  {t('settings_statistics_sent_outgoing_label')}
                </div>
              </div>
            </div>
          </div>

          <Separator />

          {/* Activity */}
          <div>
            <h3 className="text-base font-semibold tracking-tight mb-2">
              {t('settings_statistics_activity_heading')}
            </h3>
            <Table className="w-full text-sm">
              <TableHeader>
                <TableRow className="text-muted-foreground">
                  <th className="text-left font-normal pb-1"></th>
                  <th className="text-right font-normal pb-1">{t('settings_statistics_col_1h')}</th>
                  <th className="text-right font-normal pb-1">
                    {t('settings_statistics_col_24h')}
                  </th>
                  <th className="text-right font-normal pb-1">{t('settings_statistics_col_7d')}</th>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow>
                  <td className="py-1">{t('settings_statistics_contacts_heard_label')}</td>
                  <td className="text-right py-1">{stats.contacts_heard.last_hour}</td>
                  <td className="text-right py-1">{stats.contacts_heard.last_24_hours}</td>
                  <td className="text-right py-1">{stats.contacts_heard.last_week}</td>
                </TableRow>
                <TableRow>
                  <td className="py-1">{t('settings_statistics_repeaters_heard_label')}</td>
                  <td className="text-right py-1">{stats.repeaters_heard.last_hour}</td>
                  <td className="text-right py-1">{stats.repeaters_heard.last_24_hours}</td>
                  <td className="text-right py-1">{stats.repeaters_heard.last_week}</td>
                </TableRow>
                <TableRow>
                  <td className="py-1">{t('settings_statistics_known_channels_active_label')}</td>
                  <td className="text-right py-1">{stats.known_channels_active.last_hour}</td>
                  <td className="text-right py-1">{stats.known_channels_active.last_24_hours}</td>
                  <td className="text-right py-1">{stats.known_channels_active.last_week}</td>
                </TableRow>
              </TableBody>
            </Table>
          </div>

          <Separator />

          <NewNodesSection onOpenNode={onOpenNode} />

          <Separator />

          {/* Packets */}
          <div>
            <h3 className="text-base font-semibold tracking-tight mb-2">
              {t('settings_statistics_packets_label')}
            </h3>
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-sm text-muted-foreground">
                  {t('settings_statistics_total_stored_label')}
                </span>
                <span className="font-medium">{stats.total_packets}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-success">
                  {t('settings_statistics_decrypted_label')}
                </span>
                <span className="font-medium text-success">{stats.decrypted_packets}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm text-warning">
                  {t('settings_statistics_undecrypted_label')}
                </span>
                <span className="font-medium text-warning">{stats.undecrypted_packets}</span>
              </div>
            </div>
          </div>

          {/* MQTT Brokers */}
          {stats.mqtt_brokers?.length > 0 && (
            <>
              <Separator />
              <div>
                <h3 className="text-base font-semibold tracking-tight mb-2">
                  {t('settings_statistics_mqtt_title')}
                </h3>
                <TableScroll>
                  <Table className="w-full text-sm">
                    <TableHeader>
                      <TableRow className="text-muted-foreground">
                        <th className="text-left font-normal pb-1">
                          {t('settings_statistics_mqtt_broker')}
                        </th>
                        <th className="text-left font-normal pb-1">
                          {t('settings_statistics_mqtt_status')}
                        </th>
                        <th className="text-right font-normal pb-1">
                          {t('settings_statistics_mqtt_published')}
                        </th>
                        <th className="text-right font-normal pb-1">
                          {t('settings_statistics_mqtt_failures')}
                        </th>
                        <th className="text-right font-normal pb-1">
                          {t('settings_statistics_mqtt_reconnects')}
                        </th>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stats.mqtt_brokers.map((b) => {
                        const dot =
                          b.status === 'connected'
                            ? 'bg-success'
                            : b.status === 'error'
                              ? 'bg-destructive'
                              : 'bg-muted-foreground';
                        const statusLabel =
                          b.status === 'connected'
                            ? t('settings_statistics_mqtt_status_connected')
                            : b.status === 'error'
                              ? t('settings_statistics_mqtt_status_error')
                              : t('settings_statistics_mqtt_status_disconnected');
                        return (
                          <TableRow key={b.config_id} className="align-top">
                            <td className="py-1 pr-2">
                              <div>{b.name}</div>
                              <div className="text-xs text-muted-foreground">{b.type}</div>
                            </td>
                            <td className="py-1 pr-2">
                              <span className="inline-flex items-center gap-1.5">
                                <span className={`inline-block h-2 w-2 rounded-full ${dot}`} />
                                {statusLabel}
                              </span>
                              {b.last_error && (
                                <div
                                  className="text-xs text-destructive truncate max-w-[16rem]"
                                  title={b.last_error}
                                >
                                  {t('settings_statistics_mqtt_last_error')}: {b.last_error}
                                </div>
                              )}
                              {((b.queued ?? 0) > 0 || (b.queue_dropped ?? 0) > 0) && (
                                <div className="text-xs text-muted-foreground">
                                  {t('settings_statistics_mqtt_queue', {
                                    queued: b.queued ?? 0,
                                    dropped: b.queue_dropped ?? 0,
                                  })}
                                </div>
                              )}
                            </td>
                            <td className="text-right py-1">{b.messages_published}</td>
                            <td className="text-right py-1">{b.publish_failures}</td>
                            <td className="text-right py-1">{b.reconnects}</td>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableScroll>
              </div>
            </>
          )}

          {/* Packets per Hour (72h) */}
          {stats.packets_per_hour_72h?.length > 0 && (
            <>
              <Separator />
              <div>
                <h3 className="text-base font-semibold tracking-tight mb-2">
                  {t('settings_statistics_packets_per_hour_heading')}
                </h3>
                <PacketsPerHourChart buckets={stats.packets_per_hour_72h} />
              </div>
            </>
          )}

          <Separator />

          {/* Path Hash Width */}
          <div>
            <h3 className="text-base font-semibold tracking-tight mb-2">
              {t('settings_statistics_path_hash_width_heading')}
            </h3>
            <div className="mb-2 text-xs text-muted-foreground">
              {t('settings_statistics_path_hash_parsed', {
                count: stats.path_hash_width_24h.total_packets,
              })}
            </div>
            {stats.path_hash_width_24h.total_packets > 0 ? (
              <ExpandableChart
                title={t('settings_statistics_path_hash_width_heading')}
                marks={null}
              >
                <ResponsiveContainer width="100%" height={120}>
                  <BarChart
                    data={[
                      {
                        name: t('settings_statistics_path_hash_1byte'),
                        count: stats.path_hash_width_24h.single_byte,
                        pct: stats.path_hash_width_24h.single_byte_pct,
                      },
                      {
                        name: t('settings_statistics_path_hash_2byte'),
                        count: stats.path_hash_width_24h.double_byte,
                        pct: stats.path_hash_width_24h.double_byte_pct,
                      },
                      {
                        name: t('settings_statistics_path_hash_3byte'),
                        count: stats.path_hash_width_24h.triple_byte,
                        pct: stats.path_hash_width_24h.triple_byte_pct,
                      },
                    ]}
                    margin={{ top: 4, right: 4, bottom: 0, left: -16 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="hsl(var(--border))"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={CHART_AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <RechartsTooltip
                      {...CHART_TOOLTIP_STYLE}
                      cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }}
                      // eslint-disable-next-line @typescript-eslint/no-explicit-any
                      formatter={(value: any, _: any, props: any) => [
                        `${Number(value).toLocaleString()} (${formatPercent(props.payload.pct)})`,
                        t('settings_statistics_packets_label'),
                      ]}
                    />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={40}>
                      <Cell fill={seriesColor(0, 'var(--cat-sky)')} />
                      <Cell fill={seriesColor(1, 'var(--cat-emerald)')} />
                      <Cell fill={seriesColor(2, 'var(--cat-amber)')} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ExpandableChart>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('settings_statistics_path_hash_no_data')}
              </p>
            )}
          </div>

          <Separator />

          {/* Region Scope */}
          <RegionScopeStatsPanel stats={stats.region_scope_24h} />

          {/* Busiest Channels */}
          {stats.busiest_channels_24h.length > 0 && (
            <>
              <Separator />
              <div>
                <h3 className="text-base font-semibold tracking-tight mb-2">
                  {t('settings_statistics_busiest_channels_heading')}
                </h3>
                <ExpandableChart
                  title={t('settings_statistics_busiest_channels_heading')}
                  marks={null}
                >
                  <ResponsiveContainer
                    width="100%"
                    height={stats.busiest_channels_24h.length * 28 + 8}
                  >
                    <BarChart
                      data={stats.busiest_channels_24h.map((ch) => ({
                        name: ch.channel_name,
                        messages: ch.message_count,
                      }))}
                      layout="vertical"
                      margin={{ top: 0, right: 4, bottom: 0, left: 0 }}
                      barCategoryGap="20%"
                    >
                      <XAxis type="number" hide />
                      <YAxis
                        type="category"
                        dataKey="name"
                        tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                        tickLine={false}
                        axisLine={false}
                        width={100}
                      />
                      <RechartsTooltip
                        {...CHART_TOOLTIP_STYLE}
                        cursor={{ fill: 'hsl(var(--muted))', opacity: 0.5 }}
                        formatter={(value) => [
                          t('settings_statistics_messages_tooltip_value', {
                            count: Number(value).toLocaleString(),
                          }),
                          null,
                        ]}
                      />
                      <Bar dataKey="messages" radius={[0, 4, 4, 0]} maxBarSize={16}>
                        {stats.busiest_channels_24h.map((_, i) => (
                          <Cell
                            key={i}
                            fill={seriesColor(i, CHANNEL_BAR_COLORS[i % CHANNEL_BAR_COLORS.length])}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </ExpandableChart>
              </div>
            </>
          )}

          {/* Noise Floor */}
          {stats.noise_floor_24h && (
            <>
              <Separator />
              <div>
                <h3 className="text-base font-semibold tracking-tight mb-2">
                  {t('settings_statistics_noise_floor_heading')}
                </h3>
                {stats.noise_floor_24h.latest_noise_floor_dbm != null && (
                  <div className="mb-2 text-xs text-muted-foreground">
                    {t('settings_statistics_noise_floor_latest_reading', {
                      value: stats.noise_floor_24h.latest_noise_floor_dbm,
                    })}
                    {stats.noise_floor_24h.latest_timestamp != null && (
                      <>
                        {' '}
                        {t('settings_statistics_noise_floor_at_time', {
                          time: formatDateTimePref(
                            new Date(stats.noise_floor_24h.latest_timestamp * 1000),
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                            }
                          ),
                        })}
                      </>
                    )}
                  </div>
                )}
                {stats.noise_floor_24h.samples.length > 1 ? (
                  <NoiseFloorChart samples={stats.noise_floor_24h.samples} />
                ) : stats.noise_floor_24h.samples.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t('settings_statistics_noise_floor_no_samples', {
                      note: t('settings_statistics_noise_floor_samples_note'),
                    })}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t('settings_statistics_noise_floor_one_sample', {
                      dbm: stats.noise_floor_24h.samples[0].noise_floor_dbm,
                      note: t('settings_statistics_noise_floor_samples_note'),
                    })}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      ) : statsError ? (
        <div className="py-8 text-center text-muted-foreground">
          {t('settings_statistics_failed_to_load')}
        </div>
      ) : null}
    </div>
  );
}
