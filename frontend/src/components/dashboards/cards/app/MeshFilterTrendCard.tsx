import { useT } from '../../../../i18n';
import type { FilterStatsReport } from '../../../../utils/filterStatsReport';
import { TrendChart, type TrendMode } from '../../../MeshFilterStatsPanel';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { fetchRangeReport } from './appData';
import { cardWindow, parseWindowOverride } from './cardWindow';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { ChartWindowSetting, SettingSelect } from './SettingSelect';

export interface FilterTrendConfig {
  window: string | null;
  mode: TrendMode;
}

export function parseFilterTrendConfig(v: unknown): FilterTrendConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return {
    window: parseWindowOverride(raw.window),
    mode: raw.mode === 'share' ? 'share' : 'count',
  };
}

/** Mesh Health "Spam & bots" trend: flagged messages over time. Read-only. */
export function MeshFilterTrendCard({ card, timeRange }: CardRenderProps<FilterTrendConfig>) {
  const t = useT();
  const config = parseFilterTrendConfig(card.config);
  const w = cardWindow(timeRange, config.window);
  const { data, error, loading } = useSharedQuery(
    `mesh:filter-stats:${w.key}`,
    (signal) => fetchRangeReport<FilterStatsReport>('filter-stats', w.resolve(), signal),
    { refreshMs: w.refreshMs }
  );
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  if (!data || !data.totals || data.totals.messages === 0 || data.series.length === 0) {
    return <CardEmpty />;
  }
  return (
    <TrendChart series={data.series} mode={config.mode} label={t('mesh_filter_trend_heading')} />
  );
}

export function MeshFilterTrendSettings({
  config,
  onChange,
}: CardSettingsProps<FilterTrendConfig>) {
  const t = useT();
  const c = parseFilterTrendConfig(config);
  return (
    <div className="space-y-3">
      <ChartWindowSetting value={c.window} onChange={(window) => onChange({ ...c, window })} />
      <SettingSelect
        label={t('dashboards_app_trend_mode_label')}
        value={c.mode}
        options={[
          { value: 'count', label: t('mesh_filter_trend_counts') },
          { value: 'share', label: t('mesh_filter_trend_share') },
        ]}
        onChange={(mode) => onChange({ ...c, mode })}
      />
    </div>
  );
}
