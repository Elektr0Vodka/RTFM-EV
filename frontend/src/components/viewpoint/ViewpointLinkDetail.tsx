/**
 * One link in a viewpoint: what the chosen sources reported about the packets that went
 * over it. The nodes come from whoever opens it and stay out of the address: one that only
 * an observer heard may not reach a page of our own radio, not even over a reload.
 */
import { useCallback, useMemo, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

import { api } from '../../api';
import { useSeriesColor } from '../../hooks/useCvdColors';
import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { haversineKm } from '../../utils/geo';
import { formatTime } from '../../utils/messageParser';
import { isPlaced } from '../../utils/viewpointMesh';
import { linkTotals, linkTraffic, onLink } from '../../utils/viewpointReports';
import { CHART_SERIES } from '../charts/chartTheme';
import { LanTimeChart, type LanTimePoint } from '../lanObservers/LanTimeChart';
import { useRefreshed } from '../lanObservers/useRefreshed';
import { StatTile } from '../meshHealthShared';
import { Button } from '../ui/button';
import { Loading } from '../ui/loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from '../ui/table';
import { useViewpointNodes } from './useViewpointMesh';
import { useViewpointNames } from './useViewpointNames';
import { ViewpointNotes, sinceNote } from './viewpointTable';
import { ViewpointTrafficChart } from './ViewpointTrafficChart';

const DAYS = 7;
const STEP = 50;
const HEADING = 'mb-2 text-sm font-semibold';

export function ViewpointLinkDetail({
  a,
  b,
  contacts,
  config,
  refreshKey = 0,
  onBack,
}: {
  /** Two whole public keys. */
  a: string;
  b: string;
  contacts: Contact[];
  config: RadioConfig | null;
  /** Another number asks for everything again. */
  refreshKey?: number;
  onBack: () => void;
}) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const { ownRadio, shown, historyDays } = useViewpoint();
  const mesh = useViewpointNodes(contacts, config, refreshKey);
  const { nameOf, sourceName } = useViewpointNames(mesh.nodes);
  const [limit, setLimit] = useState(STEP);
  const days = Math.min(DAYS, historyDays);
  const [nodeA, nodeB] = [a, b].map((key) => mesh.nodes.find((node) => node.node_key === key));
  // Our own data only about nodes that are in it: the rest is not its business.
  const askOwn = ownRadio && nodeA?.own === true && nodeB?.own === true;
  const { loaded, resolve } = mesh;
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (!loaded) return null;
      const end = Math.floor(Date.now() / 1000);
      const since = end - days * 86400;
      const [summary, series, lan] = await Promise.all([
        askOwn ? api.getLinkSummary(a, b, { since }, signal) : null,
        askOwn ? api.getLinkTimeseries(a, b, { since, bucket: 'hour' }, signal) : null,
        shown.length === 0
          ? null
          : api.lanLink({ observers: shown.map((o) => o.public_key), a, b, since }, signal),
      ]);
      return { since, end, summary, series, lan };
    },
    [a, b, askOwn, days, loaded, shown]
  );
  const { value, error } = useRefreshed(load, refreshKey);

  const link = useMemo(() => {
    if (!value) return null;
    const totals = onLink(value.lan?.links ?? [], a, b, resolve);
    const packets = onLink(value.lan?.packets ?? [], a, b, resolve);
    const measured = new Map<string, LanTimePoint[]>();
    for (const { observer, snr, received_at: time } of [...packets.found].reverse()) {
      if (snr === null) continue;
      const points = measured.get(observer) ?? [];
      points.push({ time, value: snr });
      measured.set(observer, points);
    }
    const buckets = linkTraffic(packets.found, value.series?.traffic ?? [], value.since, value.end);
    const sources = [
      ...((value.summary?.total_packets ?? 0) > 0 ? ['own'] : []),
      ...shown
        .map(({ public_key }) => public_key)
        .filter((key) => packets.found.some(({ observer }) => observer === key)),
    ];
    return {
      totals: linkTotals(totals.found, resolve),
      unsure: totals.unsure,
      packets,
      measured,
      buckets,
      sources,
    };
  }, [value, a, b, resolve, shown]);

  const own = value?.summary && value.summary.total_packets > 0 ? value.summary : null;
  const seen = [...(link?.totals ?? []), ...(own ? [own] : [])];
  const first = seen.map((part) => part.first_seen).filter((time) => time !== null);
  const last = seen.map((part) => part.last_seen).filter((time) => time !== null);
  const distance =
    nodeA && nodeB && isPlaced(nodeA) && isPlaced(nodeB)
      ? haversineKm(nodeA.lat, nodeA.lon, nodeB.lat, nodeB.lon)
      : null;
  const series = (link?.sources ?? []).map((source, index) => ({
    value: source,
    label: sourceName(source === 'own' ? null : source),
    color: seriesColor(index, CHART_SERIES[index % CHART_SERIES.length]),
  }));
  const ownSignal = (value?.series?.signal ?? [])
    .filter(({ snr_avg }) => snr_avg !== null)
    .map(({ bucket, snr_avg }) => ({ time: bucket, value: snr_avg as number }));
  const signals: [string, string | null, LanTimePoint[]][] = [
    ...(config?.public_key
      ? [[config.public_key.toLowerCase(), null, ownSignal] as [string, null, LanTimePoint[]]]
      : []),
    ...[...(link?.measured ?? [])].map(([key, points]): [string, string, LanTimePoint[]] => [
      key,
      key,
      points,
    ]),
  ];
  const drawn = signals.filter(([, , points]) => points.length > 1);
  const failed = error ?? mesh.error;
  const direction = (from: string, to: string) => `${nameOf(from)} → ${nameOf(to)}`;
  const wholeKey = (end: string) => resolve(end) ?? end;

  return (
    <div className="min-w-0 space-y-4" data-testid="viewpoint-link">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('link_detail_back')}
        </Button>
        <h2 className="min-w-0 break-words text-base font-semibold">
          {t('link_detail_title', { a: nameOf(a), b: nameOf(b) })}
        </h2>
      </div>
      <p className="text-xs text-muted-foreground">{t('viewpoint_link_caption', { days })}</p>
      <ViewpointNotes
        error={failed}
        notes={[
          value?.lan?.filling && t('viewpoint_mesh_filling'),
          value?.lan && sinceNote(value.lan.since, value.since, t),
          !!link?.unsure && t('viewpoint_walk_unsure', { count: link.unsure }),
        ]}
      />
      {(!link || !value) && failed == null && <Loading />}
      {link && value && seen.length === 0 && link.packets.found.length === 0 && (
        <p className="text-compact text-muted-foreground">{t('viewpoint_link_empty', { days })}</p>
      )}
      {link && value && (seen.length > 0 || link.packets.found.length > 0) && (
        <>
          <div
            data-slot="stat-strip"
            data-testid="viewpoint-link-tiles"
            className="grid grid-cols-2 gap-2 md:grid-cols-4"
          >
            <StatTile
              label={t('viewpoint_reports')}
              value={link.totals.reduce((sum, { reports }) => sum + reports, 0)}
              sub={own ? t('viewpoint_link_own', { count: own.total_packets }) : undefined}
            />
            <StatTile
              label={t('link_detail_distance')}
              value={
                distance === null ? '-' : t('mesh_health_distance_km', { km: distance.toFixed(1) })
              }
            />
            <StatTile
              label={t('link_detail_first_seen')}
              value={first.length ? formatTime(Math.min(...first)) : '-'}
            />
            <StatTile
              label={t('link_detail_last_seen')}
              value={last.length ? formatTime(Math.max(...last)) : '-'}
            />
          </div>
          {link.totals.length > 0 && (
            <section>
              <h3 className={HEADING}>{t('viewpoint_link_totals')}</h3>
              <TableScroll>
                <Table data-testid="viewpoint-link-totals">
                  <TableHeader>
                    <TableRow className="text-left text-muted-foreground">
                      <TableHead>{t('viewpoint_link_direction')}</TableHead>
                      <TableHead>{t('viewpoint_link_how')}</TableHead>
                      <TableHead>{t('viewpoint_heard_by')}</TableHead>
                      <TableHead>{t('viewpoint_reports')}</TableHead>
                      <TableHead>{t('link_detail_col_snr')}</TableHead>
                      <TableHead>{t('link_detail_last_seen')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {link.totals.map((part) => (
                      <TableRow
                        key={`${part.observer}~${part.kind}~${part.from_id}~${part.to_id}`}
                        className="border-t border-border"
                      >
                        <TableCell>{direction(part.from_id, part.to_id)}</TableCell>
                        <TableCell>{t(`viewpoint_link_kind_${part.kind}`)}</TableCell>
                        <TableCell>{sourceName(part.observer)}</TableCell>
                        <TableCell className="tabular-nums">{part.reports}</TableCell>
                        <TableCell className="tabular-nums">
                          {part.snr === null ? '-' : part.snr.toFixed(1)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatTime(part.last_seen)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableScroll>
            </section>
          )}
          {series.length > 0 && (
            <section>
              <h3 className={HEADING}>{t('viewpoint_link_traffic')}</h3>
              <ul className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-tiny text-muted-foreground">
                {series.map(({ value: source, label, color }) => (
                  <li key={source} className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    {label}
                  </li>
                ))}
              </ul>
              <ViewpointTrafficChart
                buckets={link.buckets}
                series={series}
                label={t('viewpoint_link_traffic')}
                graph="link-traffic"
              />
            </section>
          )}
          {drawn.length > 0 && (
            <section className="space-y-3">
              <h3 className={HEADING}>{t('viewpoint_link_signal')}</h3>
              {drawn.map(([key, source, points], index) => (
                <div key={source ?? 'own'}>
                  <p className="mb-1 text-xs text-muted-foreground">
                    {t('viewpoint_link_signal_at', { name: sourceName(source) })}
                  </p>
                  <LanTimeChart
                    publicKey={key}
                    points={points}
                    label={t('viewpoint_link_signal_at', { name: sourceName(source) })}
                    color={seriesColor(index, CHART_SERIES[index % CHART_SERIES.length])}
                    format={(snr) => `${snr.toFixed(1)} dB`}
                  />
                </div>
              ))}
            </section>
          )}
          {link.packets.found.length > 0 && (
            <section>
              <h3 className={HEADING}>{t('viewpoint_link_packets')}</h3>
              <TableScroll>
                <Table data-testid="viewpoint-link-packets">
                  <TableHeader>
                    <TableRow className="text-left text-muted-foreground">
                      <TableHead>{t('link_detail_col_time')}</TableHead>
                      <TableHead>{t('link_detail_col_type')}</TableHead>
                      <TableHead>{t('viewpoint_link_direction')}</TableHead>
                      <TableHead>{t('viewpoint_heard_by')}</TableHead>
                      <TableHead>{t('link_detail_col_snr')}</TableHead>
                      <TableHead>{t('link_detail_col_rssi')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {link.packets.found.slice(0, limit).map((packet, index) => (
                      <TableRow key={index} className="border-t border-border">
                        <TableCell className="whitespace-nowrap">
                          {formatTime(packet.received_at)}
                        </TableCell>
                        <TableCell>{packet.payload_type}</TableCell>
                        <TableCell>
                          {direction(wholeKey(packet.from_id), wholeKey(packet.to_id))}
                        </TableCell>
                        <TableCell>{sourceName(packet.observer)}</TableCell>
                        <TableCell className="tabular-nums">
                          {packet.snr === null ? '-' : packet.snr.toFixed(1)}
                        </TableCell>
                        <TableCell className="tabular-nums">{packet.rssi ?? '-'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableScroll>
              {link.packets.found.length > limit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => setLimit(limit + STEP)}
                >
                  {t('viewpoint_nodes_show_more')}
                </Button>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
