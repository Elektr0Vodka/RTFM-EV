import { useMemo } from 'react';

import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { TrafficBucket } from '../../utils/packetTypeTraffic';
import {
  HOUR,
  countPackets,
  trafficSince,
  type ViewpointTraffic,
} from '../../utils/viewpointTraffic';
import { LanStatusPanel } from '../lanObservers/LanStatusPanel';
import { DistBars, StatTile } from '../meshHealthShared';
import { bucketSizeText, valueColor, valueLabel } from '../MeshPacketTypesPanel';
import { Loading } from '../ui/loading';
import { useObserverSources, ViewpointNodeStatus } from './ViewpointNodeStatus';
import { useViewpointTraffic } from './useViewpointTraffic';
import { CHART } from '../charts/chartTheme';
import { ViewpointTrafficChart } from './ViewpointTrafficChart';
import { ViewpointTrafficNotes } from './ViewpointTrafficNotes';

const HOURS = 72;
const whole = new Intl.NumberFormat();
const HEADING = 'mb-2 text-base font-semibold tracking-tight';

function packetsPerBucket(traffic: ViewpointTraffic): TrafficBucket[] {
  const buckets: TrafficBucket[] = Array.from({ length: traffic.bucket_count }, (_, index) => ({
    ts: traffic.start_ts + index * traffic.bucket_seconds,
    counts: { packets: 0 },
  }));
  for (const cell of traffic.cells) buckets[cell.bucket].counts.packets += cell.packets;
  return buckets;
}

/**
 * Mesh Health > Trends, for an observer or for Merged: the packet counts of the stored
 * history, and what each observer reported about itself.
 */
export function ViewpointTrends() {
  const t = useT();
  const { shown } = useViewpoint();
  const sources = useObserverSources();
  const { traffic, error } = useViewpointTraffic({ hours: HOURS });
  const buckets = useMemo(() => (traffic ? packetsPerBucket(traffic) : []), [traffic]);
  const lastDay = traffic ? trafficSince(traffic, traffic.end_ts - 24 * HOUR) : [];
  const packetsLabel = t('mesh_ptypes_tile_packets');
  const reports = Object.values(traffic?.receptions ?? {}).reduce((sum, count) => sum + count, 0);

  return (
    <div className="h-full space-y-6 overflow-y-auto p-4">
      <p className="text-xs text-muted-foreground">{t('viewpoint_trends_caption')}</p>
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
      {!traffic && !error && <Loading />}
      {traffic && (
        <>
          <section>
            <h3 className={HEADING}>{t('viewpoint_trends_packets')}</h3>
            <div className="mb-2 space-y-1 empty:hidden">
              <ViewpointTrafficNotes traffic={traffic} />
            </div>
            <div
              className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4"
              data-slot="stat-strip"
              data-testid="viewpoint-traffic-tiles"
            >
              <StatTile
                label={t('viewpoint_trends_last_day')}
                value={whole.format(countPackets(lastDay))}
              />
              <StatTile
                label={t('viewpoint_trends_last_three')}
                value={whole.format(traffic.total_packets)}
              />
              {traffic.own_packets !== null ? (
                <StatTile
                  label={t('viewpoint_not_own')}
                  value={whole.format(traffic.total_packets - traffic.own_packets)}
                  sub={t('viewpoint_not_own_sub')}
                />
              ) : (
                <StatTile
                  label={t('viewpoint_reports')}
                  value={whole.format(reports)}
                  sub={t('viewpoint_reports_sub')}
                />
              )}
            </div>
            <h4 className="mb-1 text-xs font-medium text-muted-foreground">
              {t('viewpoint_trends_chart', { size: bucketSizeText(traffic.bucket_seconds, t) })}
            </h4>
            <ViewpointTrafficChart
              buckets={buckets}
              series={[{ value: 'packets', label: packetsLabel, color: CHART.sky }]}
              label={t('viewpoint_trends_packets')}
              graph="trends-packets"
            />
          </section>
          <section>
            <h3 className={HEADING}>{t('settings_statistics_path_hash_width_heading')}</h3>
            <DistBars
              items={['1', '2', '3', '0'].map((size) => ({
                label: valueLabel('hash', size, t),
                color: valueColor('hash', size),
                count: countPackets(lastDay.filter((cell) => String(cell.hash_size) === size)),
              }))}
            />
          </section>
        </>
      )}
      {shown.map((observer) => (
        <section key={observer.public_key} aria-label={observer.name}>
          <h3 className={HEADING}>{t('viewpoint_status_of', { name: observer.name })}</h3>
          <ViewpointNodeStatus publicKey={observer.public_key} sources={sources} />
          <LanStatusPanel publicKey={observer.public_key} hours={HOURS} />
        </section>
      ))}
      <p className="text-xs text-muted-foreground">{t('viewpoint_trends_rest')}</p>
    </div>
  );
}
