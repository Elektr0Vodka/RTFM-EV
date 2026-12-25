import { useMemo } from 'react';

import { useSeriesColor } from '../../hooks/useCvdColors';
import { useT } from '../../i18n';
import { NOTHING_HIDDEN } from '../../utils/packetTypeTraffic';
import { viewpointBuckets, viewpointValues } from '../../utils/viewpointTraffic';
import { fmtBucketTime } from '../meshHealthShared';
import { bucketSizeText, valueColor, valueLabel } from '../MeshPacketTypesPanel';
import { Loading } from '../ui/loading';
import { StatTile } from '../ui/stat-tile';
import { ViewpointTrafficChart } from '../viewpoint/ViewpointTrafficChart';
import { useObserverTraffic } from './useObserverTraffic';

const whole = new Intl.NumberFormat();
// As long as the server answers for.
const MAX_HOURS = 31 * 24;

/** What one observer heard over a period, by packet type. */
export function LanHeardPackets({ publicKey, hours }: { publicKey: string; hours: number }) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const { traffic, error } = useObserverTraffic(publicKey, Math.min(hours, MAX_HOURS));
  const buckets = useMemo(
    () =>
      traffic ? viewpointBuckets({ ...traffic, own_packets: null }, 'type', NOTHING_HIDDEN) : [],
    [traffic]
  );
  if (error) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_packets_failed', { error })}
      </p>
    );
  }
  if (!traffic) return <Loading />;
  if (traffic.total_packets === 0) {
    return <p className="text-xs text-muted-foreground">{t('viewpoint_traffic_empty')}</p>;
  }

  const series = viewpointValues({ ...traffic, own_packets: null }, 'type').map(
    ({ value, total }, index) => ({
      value,
      total,
      label: valueLabel('type', value, t),
      color: seriesColor(index, valueColor('type', value)),
    })
  );
  const totals = buckets.map(({ counts }) => Object.values(counts).reduce((a, b) => a + b, 0));
  const peak = Math.max(...totals);
  const span = traffic.bucket_count * traffic.bucket_seconds;
  return (
    <div className="space-y-3">
      {traffic.filling && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('viewpoint_filling')}
        </p>
      )}
      <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile
          label={t('mesh_ptypes_tile_packets')}
          value={whole.format(traffic.total_packets)}
        />
        <StatTile
          label={t('viewpoint_reports')}
          value={whole.format(traffic.receptions[publicKey] ?? 0)}
          sub={t('viewpoint_reports_sub')}
        />
        <StatTile
          label={t('mesh_ptypes_tile_peak')}
          value={whole.format(peak)}
          sub={fmtBucketTime(buckets[totals.indexOf(peak)].ts * 1000, span)}
        />
        <StatTile
          label={t('mesh_ptypes_tile_bucket')}
          value={bucketSizeText(traffic.bucket_seconds, t)}
        />
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1 text-micro text-muted-foreground">
        {series.map(({ value, label, color, total }) => (
          <li key={value} className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm" style={{ background: color }} aria-hidden />
            <span className="text-foreground">{label}</span>
            <span className="tabular-nums">{whole.format(total)}</span>
          </li>
        ))}
      </ul>
      <ViewpointTrafficChart
        buckets={buckets}
        series={series}
        style="stacked"
        label={t('lan_obs_heard')}
        graph="mesh-packet-types"
      />
      <p className="text-micro text-muted-foreground">
        {t('lan_obs_heard_caption')}
        {hours > MAX_HOURS && ` ${t('lan_obs_heard_limit')}`}
      </p>
    </div>
  );
}
