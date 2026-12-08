import { VolumeChart, type RequestTrafficResponse } from '../../../MeshRequestsPanel';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { fetchRangeReport } from './appData';
import { cardWindow, parseWindowOverride } from './cardWindow';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { ChartWindowSetting } from './SettingSelect';

export interface RequestsConfig {
  window: string | null;
}

export function parseRequestsConfig(v: unknown): RequestsConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { window: parseWindowOverride(raw.window) };
}

/** Mesh Health request volume: flood and direct requests plus responses. Read-only. */
export function MeshRequestsCard({ card, timeRange }: CardRenderProps<RequestsConfig>) {
  const config = parseRequestsConfig(card.config);
  const w = cardWindow(timeRange, config.window);
  const { data, error, loading } = useSharedQuery(
    `mesh:request-traffic:${w.key}`,
    (signal) =>
      fetchRangeReport<RequestTrafficResponse>('packets/request-traffic', w.resolve(), signal),
    { refreshMs: w.refreshMs }
  );
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  const totals = data?.totals;
  if (!data || !totals || (totals.requests === 0 && totals.responses === 0)) return <CardEmpty />;
  return <VolumeChart series={data.series} />;
}

export function MeshRequestsSettings({ config, onChange }: CardSettingsProps<RequestsConfig>) {
  const c = parseRequestsConfig(config);
  return <ChartWindowSetting value={c.window} onChange={(window) => onChange({ ...c, window })} />;
}
