import { useMemo } from 'react';
import { useT } from '../../../../i18n';
import { useSeriesColor } from '../../../../hooks/useCvdColors';
import {
  NOTHING_HIDDEN,
  buildBuckets,
  dimensionValues,
  type PacketTypeTrafficReport,
  type TrafficDimension,
} from '../../../../utils/packetTypeTraffic';
import {
  TrafficChart,
  valueColor,
  valueLabel,
  type ChartStyle,
  type Series,
} from '../../../MeshPacketTypesPanel';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { fetchRangeReport } from './appData';
import { cardWindow, parseWindowOverride } from './cardWindow';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { ChartWindowSetting, SettingSelect } from './SettingSelect';

export interface PacketTypesConfig {
  window: string | null;
  split: TrafficDimension;
  style: ChartStyle;
}

const SPLITS: TrafficDimension[] = ['type', 'route', 'hash'];
const STYLES: ChartStyle[] = ['lines', 'stacked'];

export function parsePacketTypesConfig(v: unknown): PacketTypesConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    window: parseWindowOverride(raw.window),
    split: SPLITS.includes(raw.split as TrafficDimension)
      ? (raw.split as TrafficDimension)
      : 'type',
    style: STYLES.includes(raw.style as ChartStyle) ? (raw.style as ChartStyle) : 'lines',
  };
}

/** Mesh Health "Packet types" chart: received packets over time. Read-only. */
export function MeshPacketTypesCard({ card, timeRange }: CardRenderProps<PacketTypesConfig>) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const config = parsePacketTypesConfig(card.config);
  const w = cardWindow(timeRange, config.window);
  const { data, error, loading } = useSharedQuery(
    `mesh:type-traffic:${w.key}`,
    (signal) =>
      fetchRangeReport<PacketTypeTrafficReport>('packets/type-traffic', w.resolve(), signal),
    { refreshMs: w.refreshMs }
  );
  const series: Series[] = useMemo(
    () =>
      data
        ? dimensionValues(data, config.split).map((v, index) => ({
            value: v.value,
            label: valueLabel(config.split, v.value, t),
            color: seriesColor(index, valueColor(config.split, v.value)),
          }))
        : [],
    [data, config.split, seriesColor, t]
  );
  const buckets = useMemo(
    () => (data ? buildBuckets(data, config.split, NOTHING_HIDDEN) : []),
    [data, config.split]
  );

  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  if (!data || data.total_packets === 0 || buckets.length === 0) return <CardEmpty />;
  return (
    <TrafficChart
      buckets={buckets}
      series={series}
      style={config.style}
      label={t('mesh_ptypes_chart_heading')}
    />
  );
}

export function MeshPacketTypesSettings({
  config,
  onChange,
}: CardSettingsProps<PacketTypesConfig>) {
  const t = useT();
  const c = parsePacketTypesConfig(config);
  return (
    <div className="space-y-3">
      <ChartWindowSetting value={c.window} onChange={(window) => onChange({ ...c, window })} />
      <SettingSelect
        label={t('dashboards_app_split_label')}
        value={c.split}
        options={[
          { value: 'type', label: t('mesh_ptypes_split_type') },
          { value: 'route', label: t('mesh_ptypes_split_route') },
          { value: 'hash', label: t('mesh_ptypes_split_hash') },
        ]}
        onChange={(split) => onChange({ ...c, split })}
      />
      <SettingSelect
        label={t('mesh_ptypes_style_label')}
        value={c.style}
        options={[
          { value: 'lines', label: t('mesh_ptypes_style_lines') },
          { value: 'stacked', label: t('mesh_ptypes_style_stacked') },
        ]}
        onChange={(style) => onChange({ ...c, style })}
      />
    </div>
  );
}
