import { useMemo, useState } from 'react';

import { useSeriesColor } from '../../hooks/useCvdColors';
import { useT } from '../../i18n';
import {
  NOTHING_HIDDEN,
  TRAFFIC_DIMENSIONS,
  bucketTotal,
  toggleHidden,
  type HiddenValues,
  type TrafficDimension,
} from '../../utils/packetTypeTraffic';
import { viewpointBuckets, viewpointValues } from '../../utils/viewpointTraffic';
import { StatTile, fmtBucketTime } from '../meshHealthShared';
import {
  DIMENSION_LABEL_KEYS,
  Segmented,
  ToggleChip,
  bucketSizeText,
  valueColor,
  valueLabel,
  type ChartStyle,
} from '../MeshPacketTypesPanel';
import { Button } from '../ui/button';
import { Loading } from '../ui/loading';
import { useViewpointTraffic } from './useViewpointTraffic';
import { ViewpointTrafficChart } from './ViewpointTrafficChart';

const whole = new Intl.NumberFormat();

/** Mesh Health > Packet types, for an observer or for Merged. */
export function ViewpointPacketTypes({
  hours,
  refreshKey,
  onLoadingChange,
}: {
  hours: number;
  refreshKey: number;
  onLoadingChange: (loading: boolean) => void;
}) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const { traffic, error } = useViewpointTraffic({ hours, refreshKey, onLoadingChange });
  const [splitBy, setSplitBy] = useState<TrafficDimension>('type');
  const [style, setStyle] = useState<ChartStyle>('lines');
  const [hidden, setHidden] = useState<HiddenValues>(NOTHING_HIDDEN);

  const buckets = useMemo(
    () => (traffic ? viewpointBuckets(traffic, splitBy, hidden) : []),
    [traffic, splitBy, hidden]
  );
  if (error) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {error}
      </p>
    );
  }
  if (!traffic) return <Loading />;

  const totalOf = (value: string) =>
    buckets.reduce((sum, bucket) => sum + (bucket.counts[value] ?? 0), 0);
  const series = viewpointValues(traffic, splitBy).map(({ value }, index) => ({
    value,
    label: valueLabel(splitBy, value, t),
    color: seriesColor(index, valueColor(splitBy, value)),
  }));
  const shown = series.filter(({ value }) => !hidden[splitBy].has(value));
  const totals = buckets.map((bucket) =>
    bucketTotal(
      bucket,
      shown.map(({ value }) => value)
    )
  );
  const packets = totals.reduce((sum, total) => sum + total, 0);
  const peak = Math.max(0, ...totals);
  const peakAt = peak > 0 ? buckets[totals.indexOf(peak)] : null;
  const anyHidden = TRAFFIC_DIMENSIONS.some((dimension) => hidden[dimension].size > 0);
  const heading = t('mesh_ptypes_chart_heading');

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('viewpoint_traffic_caption')}</p>
      {traffic.filling && (
        <p className="text-xs text-muted-foreground" role="status">
          {t('viewpoint_filling')}
        </p>
      )}
      {traffic.total_packets === 0 ? (
        <p className="text-xs text-muted-foreground">{t('viewpoint_traffic_empty')}</p>
      ) : (
        <>
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            data-slot="stat-strip"
            data-testid="viewpoint-traffic-tiles"
          >
            <StatTile
              label={t('mesh_ptypes_tile_packets')}
              value={whole.format(packets)}
              sub={
                anyHidden
                  ? t('mesh_ptypes_tile_packets_filtered', {
                      count: whole.format(traffic.total_packets),
                    })
                  : undefined
              }
            />
            {traffic.own_packets !== null && (
              <StatTile
                label={t('viewpoint_not_own')}
                value={whole.format(traffic.total_packets - traffic.own_packets)}
                sub={t('viewpoint_not_own_sub')}
              />
            )}
            <StatTile
              label={t('mesh_ptypes_tile_peak')}
              value={whole.format(peak)}
              sub={
                peakAt
                  ? fmtBucketTime(peakAt.ts * 1000, traffic.bucket_count * traffic.bucket_seconds)
                  : undefined
              }
            />
            <StatTile
              label={t('mesh_ptypes_tile_bucket')}
              value={bucketSizeText(traffic.bucket_seconds, t)}
              sub={t('mesh_ptypes_tile_bucket_sub', { count: traffic.bucket_count })}
            />
          </div>
          <div className="rounded border border-border bg-background p-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {heading}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label={t('mesh_ptypes_split_label')}
                  options={TRAFFIC_DIMENSIONS.map((dimension) => ({
                    key: dimension,
                    label: t(DIMENSION_LABEL_KEYS[dimension]),
                  }))}
                  value={splitBy}
                  onChange={setSplitBy}
                />
                <Segmented
                  label={t('mesh_ptypes_style_label')}
                  options={[
                    { key: 'lines' as const, label: t('mesh_ptypes_style_lines') },
                    { key: 'stacked' as const, label: t('mesh_ptypes_style_stacked') },
                  ]}
                  value={style}
                  onChange={setStyle}
                />
              </div>
            </div>
            <div
              className="mb-1.5 flex flex-wrap items-center gap-1"
              data-testid="packet-types-legend"
            >
              {series.map(({ value, label, color }) => (
                <ToggleChip
                  key={value}
                  label={label}
                  color={color}
                  total={totalOf(value)}
                  on={!hidden[splitBy].has(value)}
                  onToggle={() => setHidden((current) => toggleHidden(current, splitBy, value))}
                />
              ))}
            </div>
            {shown.length > 0 ? (
              <ViewpointTrafficChart
                buckets={buckets}
                series={shown}
                style={style}
                label={heading}
                graph="mesh-packet-types"
              />
            ) : (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {t('mesh_ptypes_none_shown')}
              </p>
            )}
            <div className="mt-2 space-y-1">
              {TRAFFIC_DIMENSIONS.filter((dimension) => dimension !== splitBy).map((dimension) => (
                <div
                  key={dimension}
                  className="flex flex-wrap items-center gap-1"
                  data-testid={`packet-types-filter-${dimension}`}
                >
                  <span className="mr-1 text-micro text-muted-foreground">
                    {t(DIMENSION_LABEL_KEYS[dimension])}
                  </span>
                  {viewpointValues(traffic, dimension).map(({ value, total }) => (
                    <ToggleChip
                      key={value}
                      label={valueLabel(dimension, value, t)}
                      total={total}
                      on={!hidden[dimension].has(value)}
                      onToggle={() =>
                        setHidden((current) => toggleHidden(current, dimension, value))
                      }
                    />
                  ))}
                </div>
              ))}
              {anyHidden && (
                <Button
                  type="button"
                  variant="ghost"
                  size="2xs"
                  onClick={() => setHidden(NOTHING_HIDDEN)}
                >
                  {t('mesh_ptypes_show_all')}
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
