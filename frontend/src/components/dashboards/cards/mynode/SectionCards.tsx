/**
 * The My Node sections above the radio details: identity, activity summary,
 * stats, session breakdowns, live signal, radar and the two neighbour lists.
 * Each reads the shared My Node data; nothing here talks to the radio.
 */
import { useState } from 'react';
import { Share2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '../../../../i18n';
import { rangeLabel } from '../../../../lib/dashboards/timeRange';
import { ShareCardDialog } from '../../../../share/ShareCardDialog';
import { useNodeReachBuild } from '../../../../share/cards/useNodeReachShare';
import { useRawPackets } from '../../../../stores/rawPacketStore';
import { handleKeyboardActivate } from '../../../../utils/a11y';
import { formatCoordinates, useCoordinateFormat } from '../../../../utils/coordinateFormat';
import { LiveSignalCard } from '../../../mynode/LiveSignalCard';
import { packetColor } from '../../../../utils/dataPalette';
import {
  HBarSection,
  SectionTitle,
  Skeleton,
  StatTile,
  fmtBytes,
  fmtPct,
  fmtRssi,
  nodeTypeLabel,
  relTime,
} from '../../../mynode/parts';
import { DirectRadar } from '../../../mynode/radar/DirectRadar';
import { toRadarData } from '../../../mynode/radar/radarData';
import type { CardRenderProps } from '../../cardTypes';
import { useDashboardContext } from '../../data/dashboardContext';
import { refetchAllSharedQueries } from '../../data/sharedQuery';
import { Section } from './common';
import {
  useBins,
  useDirectNeighbors,
  useHistoricalStats,
  useMyNodeBase,
  useResolvedRange,
  useSessionSnapshot,
} from './data/queries';
import { Button } from '../../../ui/button';

type Props = CardRenderProps<Record<string, never>>;

const WIFI_PATH =
  'M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0';

// ── Identity ────────────────────────────────────────────────────────────────

export function IdentityCard(_props: Props) {
  const t = useT();
  const coordinateFormat = useCoordinateFormat();
  const { onCoordinateClick } = useDashboardContext();
  const { config, health, loading, error } = useMyNodeBase();

  if (error && !config) {
    const disc = error === 'radio-disconnected';
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card px-6 py-6 text-center">
        <svg
          className="h-10 w-10 text-muted-foreground"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={WIFI_PATH} />
        </svg>
        <div>
          <p className="font-medium text-foreground">
            {disc ? t('settings_radio_not_connected') : error}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {disc ? t('node_error_connect_radio') : t('node_error_could_not_load')}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          type="button"
          onClick={() => refetchAllSharedQueries()}
          className="border-border bg-card px-4 font-medium text-foreground"
        >
          {t('node_retry')}
        </Button>
      </div>
    );
  }

  if (loading || !config) {
    return (
      <div className="flex items-start gap-4 rounded-lg border border-border bg-card p-3">
        <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-3 w-64" />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-background">
          <svg
            className="h-6 w-6 text-primary"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d={WIFI_PATH} />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-base font-semibold text-foreground">
              {config.name || t('node_unnamed_node')}
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs font-medium text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {t('settings_radio_status_connected')}
            </span>
            <span className="inline-block rounded border border-border bg-secondary px-1.5 py-0.5 text-micro text-muted-foreground">
              {t('node_this_device')}
            </span>
          </div>
          <p className="mt-0.5 select-all break-all font-mono text-micro text-muted-foreground">
            {config.public_key}
          </p>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-tiny text-muted-foreground">
            <span className="font-mono">
              {t('node_radio_summary', {
                freq: config.radio.freq,
                sf: config.radio.sf,
                bw: config.radio.bw,
                cr: config.radio.cr,
              })}
            </span>
            {health?.radio_device_info?.firmware_version && (
              <span>
                {t('node_firmware_prefix', { version: health.radio_device_info.firmware_version })}
              </span>
            )}
            {config.lat != null && config.lon != null && onCoordinateClick && (
              <span
                role="button"
                tabIndex={0}
                className="cursor-pointer transition hover:text-foreground"
                onKeyDown={handleKeyboardActivate}
                onClick={() =>
                  onCoordinateClick(config.lat!, config.lon!, config.name || t('node_unnamed_node'))
                }
                title={t('contact_view_on_map')}
              >
                {formatCoordinates(config.lat, config.lon, coordinateFormat, 4)}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Activity summary (the old Live Activity header) ───────────────────────

export function ActivitySummaryCard({ timeRange }: Props) {
  const t = useT();
  const { bins, historical, loading, error, range } = useBins(timeRange);
  const packets = bins.reduce((s, b) => s + b.packets, 0);
  const bytes = bins.reduce((s, b) => s + b.bytes, 0);
  const seconds = range.windowSeconds || 1;
  const summary = {
    packets,
    bytes: bytes.toLocaleString(),
    pktRate: (packets / seconds).toFixed(2),
    byteRate: (bytes / seconds).toFixed(1),
    avgBytes: packets > 0 ? (bytes / packets).toFixed(1) : '0',
  };
  return (
    <div className="space-y-1 rounded-lg border border-border bg-card px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <span className="text-sm font-semibold text-foreground">
          {t('node_live_activity_heading')}
        </span>
        <span className="hidden text-xs text-muted-foreground sm:block">
          <span className="font-medium text-foreground">{rangeLabel(timeRange, t)}:</span>{' '}
          {t('node_live_activity_summary', summary)}
        </span>
        <span className="text-xs text-muted-foreground sm:hidden">
          {t('node_live_activity_summary_compact', { packets, bytes: summary.bytes })}
        </span>
        {loading && (
          <span className="text-micro text-muted-foreground animate-pulse">
            {t('node_loading')}
          </span>
        )}
      </div>
      {error && !historical && (
        <p className="text-micro text-destructive">{t('node_historical_load_error', { error })}</p>
      )}
      {!range.isLive && (
        <p className="text-micro text-muted-foreground">
          {t('node_historical_data_note')} {t('node_historical_signal_note')}
        </p>
      )}
    </div>
  );
}

// ── Stats (session and database) ──────────────────────────────────────────

export function StatsCard({ timeRange }: Props) {
  const t = useT();
  const { snapshot } = useSessionSnapshot();
  const { data: historicalStats, loading, error } = useHistoricalStats(timeRange);
  const [statsSource, setStatsSource] = useState<'session' | 'db'>('session');
  const windowLabel = rangeLabel(timeRange, t);

  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="border-b border-border px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-foreground">{t('node_stats_heading')}</span>
          {statsSource === 'db' && loading && (
            <span className="text-micro text-muted-foreground animate-pulse">
              {t('node_loading')}
            </span>
          )}
          {statsSource === 'db' && error && (
            <span className="text-micro text-destructive">{error}</span>
          )}
        </div>
        <div className="flex rounded border border-border overflow-hidden text-xs">
          <button
            type="button"
            onClick={() => setStatsSource('session')}
            className={cn(
              'px-2.5 py-1 font-medium transition-colors',
              statsSource === 'session'
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-muted-foreground hover:bg-accent/50'
            )}
          >
            {t('packet_window_session')}
          </button>
          <button
            type="button"
            onClick={() => setStatsSource('db')}
            disabled={!historicalStats && !loading}
            className={cn(
              'px-2.5 py-1 font-medium transition-colors border-l border-border',
              statsSource === 'db'
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-muted-foreground hover:bg-accent/50',
              !historicalStats && !loading && 'opacity-40 cursor-not-allowed'
            )}
          >
            {t('node_stats_db_tab', { window: windowLabel })}
          </button>
        </div>
      </div>

      {statsSource === 'session' &&
        (snapshot.packetCount > 0 ? (
          <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 p-3 md:grid-cols-4">
            <StatTile
              label={t('packet_stat_packets_per_min')}
              value={snapshot.packetsPerMinute.toFixed(1)}
              sub={t('node_total_suffix', { count: snapshot.packetCount.toLocaleString() })}
            />
            <StatTile
              label={t('packet_stat_decrypt_rate')}
              value={fmtPct(snapshot.decryptRate)}
              sub={`${snapshot.decryptedCount.toLocaleString()} / ${snapshot.packetCount.toLocaleString()}`}
            />
            <StatTile
              label={t('packet_stat_unique_sources')}
              value={snapshot.uniqueSources}
              sub={t('node_distinct_senders')}
            />
            <StatTile
              label={t('node_distinct_paths')}
              value={snapshot.distinctPaths}
              sub={t('node_path_bearing_pct', { percent: fmtPct(snapshot.pathBearingRate) })}
            />
            <StatTile label={t('node_best_rssi')} value={fmtRssi(snapshot.bestRssi, t)} />
            <StatTile
              label={t('packet_stat_median_rssi')}
              value={fmtRssi(snapshot.medianRssi, t)}
              sub={
                snapshot.averageRssi != null
                  ? t('node_avg_prefix', { value: fmtRssi(snapshot.averageRssi, t) })
                  : undefined
              }
            />
          </div>
        ) : (
          <p className="p-4 text-center text-xs italic text-muted-foreground">
            {t('node_no_session_data')}
          </p>
        ))}

      {statsSource === 'db' && historicalStats && (
        <div className="p-3 space-y-3">
          <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <StatTile
              label={t('repeater_packets_label')}
              value={historicalStats.total_packets.toLocaleString()}
              sub={t('node_per_min_suffix', {
                value: historicalStats.packets_per_minute.toFixed(2),
              })}
            />
            <StatTile
              label={t('node_bytes_label')}
              value={fmtBytes(historicalStats.total_bytes, t)}
              sub={t('node_value_bytes_compact', {
                value: historicalStats.total_bytes.toLocaleString(),
              })}
            />
            <StatTile
              label={t('node_best_rssi')}
              value={fmtRssi(historicalStats.best_rssi, t)}
              sub={
                historicalStats.avg_rssi != null
                  ? t('node_avg_prefix', { value: fmtRssi(historicalStats.avg_rssi, t) })
                  : undefined
              }
            />
            {/* Session-only fields not tracked by DB - borrow from live session */}
            {snapshot.packetCount > 0 && (
              <>
                <StatTile
                  label={t('packet_stat_decrypt_rate')}
                  value={fmtPct(snapshot.decryptRate)}
                  sub={t('node_this_session')}
                />
                <StatTile
                  label={t('packet_stat_unique_sources')}
                  value={snapshot.uniqueSources}
                  sub={t('node_this_session')}
                />
                <StatTile
                  label={t('node_distinct_paths')}
                  value={snapshot.distinctPaths}
                  sub={t('node_this_session')}
                />
              </>
            )}
          </div>

          {historicalStats.has_type_data && (
            <HBarSection
              title={t('packet_types_title')}
              items={Object.entries(historicalStats.type_counts)
                .sort((a, b) => b[1] - a[1])
                .map(([label, count]) => ({
                  label,
                  count,
                  share:
                    historicalStats.total_packets > 0 ? count / historicalStats.total_packets : 0,
                }))}
              colorFn={(type) => packetColor(type)}
            />
          )}

          {historicalStats.busiest_channels && historicalStats.busiest_channels.length > 0 && (
            <div>
              <SectionTitle>{t('node_busiest_channels')}</SectionTitle>
              <div className="space-y-1">
                {historicalStats.busiest_channels.map((ch) => {
                  const maxCount = historicalStats.busiest_channels![0].message_count;
                  const pct = maxCount > 0 ? (ch.message_count / maxCount) * 100 : 0;
                  return (
                    <div key={ch.channel_key} className="flex items-center gap-2">
                      <span className="w-28 shrink-0 truncate text-xs text-foreground">
                        {ch.channel_name ?? ch.channel_key.slice(0, 10)}
                      </span>
                      <div className="flex-1 overflow-hidden rounded-full bg-muted h-1.5">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-14 shrink-0 text-right tabular-nums text-micro text-muted-foreground">
                        {t('common_msg_count', {
                          count: ch.message_count,
                          n: ch.message_count.toLocaleString(),
                        })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {statsSource === 'db' && !historicalStats && loading && (
        <p className="p-4 text-center text-xs text-muted-foreground animate-pulse">
          {t('node_loading_db_stats')}
        </p>
      )}
      {statsSource === 'db' && !historicalStats && !loading && !error && (
        <p className="p-4 text-center text-xs italic text-muted-foreground">
          {t('node_no_db_stats')}
        </p>
      )}
    </div>
  );
}

export function useStatsHidden({ timeRange }: Props): boolean {
  const { snapshot } = useSessionSnapshot();
  const { data, loading, error } = useHistoricalStats(timeRange);
  return !(snapshot.packetCount > 0 || data || loading || error);
}

// ── Session breakdowns ────────────────────────────────────────────────────

export function SessionBreakdownsCard(_props: Props) {
  const t = useT();
  const { snapshot, session } = useSessionSnapshot();
  return (
    <Section
      title={t('node_session_breakdown_heading')}
      aside={
        <span className="text-micro text-muted-foreground">
          {t('node_session_packets_suffix', {
            count: snapshot.packetCount.toLocaleString(),
            time: relTime(Math.floor(session.sessionStartedAt / 1000), t),
          })}
        </span>
      }
    >
      {snapshot.packetCount === 0 ? (
        <p className="p-4 text-center text-xs italic text-muted-foreground">
          {t('node_no_session_data')}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-3 md:grid-cols-2">
          <HBarSection
            title={t('packet_types_title')}
            items={snapshot.payloadBreakdown}
            colorFn={(type) => packetColor(type)}
          />
          <HBarSection
            title={t('packet_route_mix_title')}
            items={snapshot.routeBreakdown}
            colorFn={(label) => {
              if (label.includes('Flood')) return 'hsl(var(--primary))';
              if (label.includes('Direct')) return 'hsl(var(--success))';
              if (label.includes('Transport')) return 'hsl(var(--info))';
              return 'hsl(var(--muted-foreground))';
            }}
          />
          <HBarSection
            title={t('packet_hop_profile_title')}
            items={snapshot.hopProfile}
            colorFn={(label) => {
              if (label === '0') return 'hsl(var(--success))';
              if (label === '1') return 'hsl(var(--primary))';
              if (label === '2-5') return 'hsl(var(--info))';
              if (label === '6-10') return 'hsl(var(--warning))';
              return 'hsl(var(--destructive))';
            }}
          />
          <HBarSection
            title={t('packet_signal_distribution_title')}
            items={snapshot.rssiBuckets}
            colorFn={(label) => {
              if (label.includes('Strong')) return 'hsl(var(--success))';
              if (label.includes('Okay')) return 'hsl(var(--warning))';
              return 'hsl(var(--destructive))';
            }}
          />
          <HBarSection
            title={t('packet_hop_byte_width_title')}
            items={snapshot.hopByteWidthProfile}
            colorFn={(label) => {
              if (label.includes('1 byte')) return 'hsl(var(--primary))';
              if (label.includes('2 bytes')) return 'hsl(var(--info))';
              if (label.includes('3 bytes')) return 'hsl(var(--success))';
              return 'hsl(var(--muted-foreground))';
            }}
          />
        </div>
      )}
    </Section>
  );
}

export function useSessionBreakdownsHidden(_props: Props): boolean {
  return useSessionSnapshot().snapshot.packetCount === 0;
}

// ── Live signal ───────────────────────────────────────────────────────────

export function LiveSignalDashCard(_props: Props) {
  return <LiveSignalCard packets={useRawPackets()} />;
}

// ── Directly heard radar ──────────────────────────────────────────────────

export function RadarCard({ timeRange }: Props) {
  const t = useT();
  const { contacts } = useDashboardContext();
  const { config } = useMyNodeBase();
  const { data: historicalStats } = useHistoricalStats(timeRange);
  const neighbors = historicalStats?.neighbors_by_count ?? [];
  const radarData = toRadarData(neighbors, config);
  const [shareOpen, setShareOpen] = useState(false);
  const shareBuild = useNodeReachBuild(neighbors, config, contacts, rangeLabel(timeRange, t));
  return (
    <Section
      title={t('node_radar_title')}
      aside={
        shareBuild ? (
          <Button
            variant="ghost"
            size="2xs"
            type="button"
            className="flex gap-1 text-muted-foreground hover:text-foreground"
            title={t('share_reach_button_title')}
            onClick={() => setShareOpen(true)}
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t('share_action')}
          </Button>
        ) : null
      }
    >
      <div className="p-3">
        <DirectRadar data={radarData} />
      </div>
      {shareOpen && shareBuild ? (
        <ShareCardDialog
          open
          onClose={() => setShareOpen(false)}
          title={t('share_dialog_title')}
          supportsHidePosition
          build={shareBuild}
        />
      ) : null}
    </Section>
  );
}

// ── Neighbours ─────────────────────────────────────────────────────────────

function NeighborRow({
  label,
  sub,
  value,
  strong,
}: {
  label: string;
  sub: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 rounded border border-border bg-background px-2 py-1.5">
      <div className="min-w-0">
        <div className="truncate text-xs font-medium text-foreground">{label}</div>
        <div className="text-micro text-muted-foreground">{sub}</div>
      </div>
      <span
        className={cn(
          'shrink-0 text-xs',
          strong ? 'font-medium text-foreground' : 'text-muted-foreground'
        )}
      >
        {value}
      </span>
    </div>
  );
}

function NeighborsCard({ timeRange, kind }: Props & { kind: 'active' | 'strongest' }) {
  const t = useT();
  const { contacts } = useDashboardContext();
  const range = useResolvedRange(timeRange);
  const direct = useDirectNeighbors();
  const { data: historicalStats, loading } = useHistoricalStats(timeRange, !range.isLive);
  const active = kind === 'active';
  const typeOf = (key: string) => contacts.find((c) => c.public_key === key)?.type;

  let body;
  if (range.isLive) {
    const list = active ? direct.mostActive : direct.strongest;
    body = (
      <>
        <p className="mb-2 text-tiny text-muted-foreground">
          {active ? t('node_direct_neighbors_count_desc') : t('node_direct_neighbors_rssi_desc')}
        </p>
        {list.length === 0 ? (
          <p className="py-3 text-center text-xs italic text-muted-foreground">
            {active ? t('node_no_direct_neighbors') : t('node_no_direct_neighbors_rssi')}
          </p>
        ) : (
          <div className="space-y-1.5">
            {list.map((n) => (
              <NeighborRow
                key={n.key}
                label={n.label}
                sub={
                  active
                    ? t('node_neighbor_packets_type_suffix', {
                        count: n.count.toLocaleString(),
                        type: nodeTypeLabel(n.type, t),
                      })
                    : t('node_neighbor_relseen_type_suffix', {
                        time: relTime(n.lastSeen, t),
                        type: nodeTypeLabel(n.type, t),
                      })
                }
                value={fmtRssi(n.bestRssi, t)}
                strong={!active}
              />
            ))}
          </div>
        )}
      </>
    );
  } else {
    const list = active
      ? historicalStats?.neighbors_by_count
      : historicalStats?.neighbors_by_signal;
    body = (
      <>
        <p className="mb-2 text-tiny text-muted-foreground">
          {active ? t('node_advert_count_desc') : t('node_strongest_advert_desc')}
        </p>
        {!list || list.length === 0 ? (
          <p className="py-3 text-center text-xs italic text-muted-foreground">
            {loading
              ? t('node_loading')
              : active
                ? t('node_no_neighbor_data_window')
                : t('node_no_signal_data_window')}
          </p>
        ) : (
          <div className="space-y-1.5">
            {list.slice(0, 10).map((n) => (
              <NeighborRow
                key={n.public_key}
                label={n.name || n.public_key.slice(0, 12)}
                sub={
                  active
                    ? t('node_neighbor_adverts_type_suffix', {
                        count: n.heard_count.toLocaleString(),
                        type: nodeTypeLabel(typeOf(n.public_key), t),
                      })
                    : t('node_neighbor_relseen_type_suffix', {
                        time: relTime(n.last_seen, t),
                        type: nodeTypeLabel(typeOf(n.public_key), t),
                      })
                }
                value={fmtRssi(n.best_rssi ?? null, t)}
                strong={!active}
              />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <Section
      title={active ? t('node_neighbors_most_active') : t('node_neighbors_strongest_signal')}
      aside={
        <span className="text-micro text-muted-foreground">
          {range.isLive ? t('node_live_session_label') : rangeLabel(timeRange, t)}
        </span>
      }
    >
      <div className="p-3">{body}</div>
    </Section>
  );
}

export function MostActiveNeighborsCard(props: Props) {
  return <NeighborsCard {...props} kind="active" />;
}

export function StrongestNeighborsCard(props: Props) {
  return <NeighborsCard {...props} kind="strongest" />;
}
