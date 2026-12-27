import { useMemo } from 'react';

import { useT } from '../../i18n';
import type { LanStatusSample } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { noiseByHour } from '../../utils/lanObserverStats';
import { CHART } from '../charts/chartTheme';

const day = (time: number) => formatDateTime(time, { weekday: 'short', day: 'numeric' });
const GRID = 'grid grid-cols-[3.5rem_repeat(24,minmax(0,1fr))] items-center gap-0.5';

/** Noise floor as a row per day and a cell per hour: shows a source that keeps hours. */
export function LanNoiseByHour({ samples }: { samples: LanStatusSample[] }) {
  const t = useT();
  const { days, low, high } = useMemo(() => noiseByHour(samples), [samples]);
  if (days.length < 2) return null;
  const strength = (noise: number) =>
    high === low ? 50 : Math.round(12 + ((noise - low) / (high - low)) * 88);
  const title = t('lan_obs_noise_hours');
  const scale = t('lan_obs_noise_scale', { low: Math.round(low), high: Math.round(high) });
  return (
    <div className="mt-4">
      <h4 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h4>
      <div role="img" aria-label={`${title}. ${scale}`} className="space-y-0.5">
        {days.map(({ day: midnight, hours }) => (
          <div key={midnight} className={GRID}>
            <span className="truncate text-micro text-muted-foreground">{day(midnight)}</span>
            {hours.map((noise, hour) => (
              <span
                key={hour}
                className="h-4 rounded-sm border border-border/60"
                title={`${day(midnight)} ${hour}:00: ${noise === null ? '-' : `${noise.toFixed(1)} dBm`}`}
                style={
                  noise === null
                    ? undefined
                    : {
                        background: `color-mix(in srgb, ${CHART.sky} ${strength(noise)}%, transparent)`,
                      }
                }
              />
            ))}
          </div>
        ))}
        <div className={GRID} aria-hidden>
          <span />
          {days[0].hours.map((_, hour) => (
            <span key={hour} className="text-micro tabular-nums text-muted-foreground">
              {hour % 6 === 0 ? hour : ''}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-1 text-micro text-muted-foreground">{scale}</p>
    </div>
  );
}
