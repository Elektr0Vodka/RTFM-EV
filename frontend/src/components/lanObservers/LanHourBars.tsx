import { useT } from '../../i18n';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { packetsPerHour } from '../../utils/lanObserverStats';
import { CHART } from '../charts/chartTheme';
import { useObserverTraffic } from './useObserverTraffic';

const whole = new Intl.NumberFormat();

/** A day of what one observer heard: a bar per hour, a gap where nothing came in. */
export function LanHourBars({ publicKey }: { publicKey: string }) {
  const t = useT();
  const { traffic, error } = useObserverTraffic(publicKey, 24);
  if (error) return <p className="text-micro text-destructive">{error}</p>;
  if (!traffic) return <div className="h-11" aria-hidden />;
  const counts = packetsPerHour(traffic);
  const peak = Math.max(1, ...counts);
  const count = whole.format(traffic.total_packets);
  return (
    <div>
      <div
        role="img"
        aria-label={t('lan_obs_bars', { count })}
        className="flex h-7 items-end gap-0.5 border-b border-border"
      >
        {counts.map((packets, hour) => {
          const from = formatDateTime((traffic.start_ts + hour * traffic.bucket_seconds) * 1000, {
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <span
              key={hour}
              className="flex h-full min-w-0 flex-1 items-end"
              title={`${from}: ${whole.format(packets)}`}
            >
              {packets > 0 && (
                <span
                  className="min-h-px w-full rounded-t-sm"
                  style={{ height: `${(packets / peak) * 100}%`, backgroundColor: CHART.sky }}
                />
              )}
            </span>
          );
        })}
      </div>
      <p className="mt-0.5 text-micro tabular-nums text-muted-foreground" aria-hidden>
        {t('lan_obs_bars_short', { count })}
      </p>
    </div>
  );
}
