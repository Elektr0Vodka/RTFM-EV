import { useEffect, useMemo, useState } from 'react';
import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { LanStatusSample } from '../../types';
import { Loading } from '../ui/loading';
import { LanNoiseByHour } from './LanNoiseByHour';
import { LanTimeChart, type LanTimePoint } from './LanTimeChart';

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

function reported(samples: LanStatusSample[], key: 'battery_mv' | 'noise_floor'): LanTimePoint[] {
  return samples.flatMap((sample) => {
    const value = sample[key];
    return value === null ? [] : [{ time: sample.received_at, value }];
  });
}

const CHARTS = [
  {
    title: 'lan_obs_battery',
    color: 'var(--cat-amber)',
    unit: 'V',
    points: (samples: LanStatusSample[]) =>
      reported(samples, 'battery_mv').map(({ time, value }) => ({ time, value: value / 1000 })),
  },
  {
    title: 'lan_obs_noise_floor',
    color: 'var(--cat-sky)',
    unit: 'dBm',
    points: (samples: LanStatusSample[]) => reported(samples, 'noise_floor'),
  },
  {
    title: 'lan_obs_tx_air',
    color: 'var(--cat-rose)',
    unit: '%',
    points: (samples: LanStatusSample[]) => airtimePoints(samples, 'tx_air_secs'),
  },
  {
    title: 'lan_obs_rx_air',
    color: 'var(--cat-emerald)',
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
  /** Also the noise floor per hour of the day, from two days on. */
  noiseByHour?: boolean;
}) {
  const t = useT();
  const [samples, setSamples] = useState<LanStatusSample[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setSamples(null);
    setFailed(false);
    api.lanObserverHistory(publicKey, hours, controller.signal).then(setSamples, (err) => {
      if (!isAbortError(err)) setFailed(true);
    });
    return () => controller.abort();
  }, [publicKey, hours]);

  const charts = useMemo(
    () =>
      CHARTS.map((chart) => ({ ...chart, points: chart.points(samples ?? []) })).filter(
        (chart) => chart.points.length > 1
      ),
    [samples]
  );

  if (failed) {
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
      {noiseByHour && <LanNoiseByHour samples={samples} />}
    </>
  );
}
