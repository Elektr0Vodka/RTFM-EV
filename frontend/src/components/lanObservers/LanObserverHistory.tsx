import { useEffect, useMemo, useState } from 'react';
import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { LanStatusSample } from '../../types';
import { SnmpSeriesChart } from '../snmp/SnmpSeriesChart';
import { Loading } from '../ui/loading';
import { contactSubject } from '../../eventMarks/subject';

const CHARTS = [
  { key: 'battery_mv', title: 'lan_obs_battery', unit: 'mV', color: 'var(--cat-amber)' },
  { key: 'noise_floor', title: 'lan_obs_noise_floor', unit: 'dBm', color: 'var(--cat-sky)' },
] as const;

/** Battery and noise floor from the stored status messages. */
export function LanObserverHistory({ publicKey, days }: { publicKey: string; days: number }) {
  const t = useT();
  const [samples, setSamples] = useState<LanStatusSample[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.lanObserverHistory(publicKey, days * 24, controller.signal).then(setSamples, (err) => {
      if (!isAbortError(err)) setFailed(true);
    });
    return () => controller.abort();
  }, [publicKey, days]);

  const charts = useMemo(
    () =>
      CHARTS.map((chart) => ({
        ...chart,
        points: (samples ?? []).flatMap((sample) => {
          const value = sample[chart.key];
          return value === null ? [] : [{ time: sample.received_at, value }];
        }),
      })).filter((chart) => chart.points.length > 1),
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
    <div className="grid gap-4 md:grid-cols-2">
      {charts.map((chart) => (
        <div key={chart.key} className="min-w-0">
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">{t(chart.title)}</h4>
          <SnmpSeriesChart
            series={[
              { key: chart.key, label: t(chart.title), color: chart.color, points: chart.points },
            ]}
            marks={{ graph: 'lan-observer', subject: contactSubject(publicKey) }}
            format={(value) => `${value} ${chart.unit}`}
            ariaLabel={t(chart.title)}
          />
        </div>
      ))}
    </div>
  );
}
