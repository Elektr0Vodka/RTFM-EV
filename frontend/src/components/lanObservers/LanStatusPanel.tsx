import { useCallback, useMemo } from 'react';
import { api } from '../../api';
import { useT } from '../../i18n';
import type { LanStatusSample } from '../../types';
import { Loading } from '../ui/loading';
import { LanNoiseByHour } from './LanNoiseByHour';
import { CHART } from '../charts/chartTheme';
import { LanTimeChart, type LanTimePoint } from './LanTimeChart';
import { useRefreshed } from './useRefreshed';

/** Airtime in percent of the time between two status messages, from the running totals. */
export function airtimePoints(
  samples: LanStatusSample[],
  key: 'tx_air_secs' | 'rx_air_secs'
): LanTimePoint[] {
  const points: LanTimePoint[] = [];
  let last: { at: number; total: number } | null = null;
  for (const sample of samples) {
    const total = sample[key];
    if (total === null) continue;
    const at = sample.received_at;
    // A lower total is a restart: there is nothing to compare with.
    if (last && at > last.at && total >= last.total) {
      const percent = ((total - last.total) / (at - last.at)) * 100;
      points.push({ time: at, value: Math.min(100, Math.round(percent * 100) / 100) });
    }
    last = { at, total };
  }
  return points;
}

function reported(samples: LanStatusSample[], key: 'battery_mv' | 'noise_floor') {
  return samples.flatMap((sample) => {
    const value = sample[key];
    return value === null ? [] : [{ time: sample.received_at, value }];
  });
}

const CHARTS = [
  {
    title: 'lan_obs_battery',
    color: CHART.amber,
    unit: 'V',
    points: (samples: LanStatusSample[]) =>
      reported(samples, 'battery_mv').map(({ time, value }) => ({ time, value: value / 1000 })),
  },
  {
    title: 'lan_obs_noise_floor',
    color: CHART.sky,
    unit: 'dBm',
    points: (samples: LanStatusSample[]) => reported(samples, 'noise_floor'),
  },
  {
    title: 'lan_obs_tx_air',
    color: CHART.rose,
    unit: '%',
    points: (samples: LanStatusSample[]) => airtimePoints(samples, 'tx_air_secs'),
  },
  {
    title: 'lan_obs_rx_air',
    color: CHART.emerald,
    unit: '%',
    points: (samples: LanStatusSample[]) => airtimePoints(samples, 'rx_air_secs'),
  },
];

/** What an observer reported about itself, from the stored status messages. */
export function LanStatusPanel({
  publicKey,
  hours,
  noiseByHour = false,
}: {
  publicKey: string;
  hours: number;
  /** Also the noise floor per hour of the day, for a period of two days or more. */
  noiseByHour?: boolean;
}) {
  const t = useT();
  const load = useCallback(
    (signal: AbortSignal) => api.lanObserverHistory(publicKey, hours, signal),
    [publicKey, hours]
  );
  const { value: samples, error } = useRefreshed(load);

  const charts = useMemo(
    () =>
      CHARTS.map((chart) => ({ ...chart, points: chart.points(samples ?? []) })).filter(
        (chart) => chart.points.length > 1
      ),
    [samples]
  );

  if (error !== null) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_history_failed')}
      </p>
    );
  }
  if (samples === null) return <Loading />;
  if (charts.length === 0) {
    return <p className="text-xs text-muted-foreground">{t('lan_obs_history_empty')}</p>;
  }
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {charts.map(({ title, color, unit, points }) => (
          <div key={title} className="min-w-0">
            <h4 className="mb-1 text-xs font-medium text-muted-foreground">
              {t(title)} ({unit})
            </h4>
            <LanTimeChart
              publicKey={publicKey}
              points={points}
              label={t(title)}
              color={color}
              format={(value) => `${value} ${unit}`}
            />
          </div>
        ))}
      </div>
      {noiseByHour && hours >= 48 && <LanNoiseByHour samples={samples} />}
    </>
  );
}
