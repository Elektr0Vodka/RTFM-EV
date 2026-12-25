import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Scatter,
  ScatterChart,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { api } from '../../api';
import { useT } from '../../i18n';
import { heardSignals, median, type HeardSignal } from '../../utils/lanObserverStats';
import { errorText } from '../../utils/localizedError';
import { CHART_AXIS_TICK, CHART_GRID_PROPS, CHART_TOOLTIP_STYLE } from '../charts/chartTheme';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { Loading } from '../ui/loading';
import { StatTile } from '../ui/stat-tile';

// One page of packets, the most the server gives at once.
const NEWEST = 500;

/** RSSI against SNR of the newest packets one observer heard. No time axis, so no zoom. */
export function LanSignal({ publicKey }: { publicKey: string }) {
  const t = useT();
  const [signals, setSignals] = useState<HeardSignal[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setSignals(null);
    setError(null);
    api.lanPackets({ limit: NEWEST, observers: [publicKey] }).then(
      ({ packets }) => current && setSignals(heardSignals(packets)),
      (err) => current && setError(errorText(err, t))
    );
    return () => {
      current = false;
    };
  }, [publicKey, t]);

  if (error) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_packets_failed', { error })}
      </p>
    );
  }
  if (signals === null) return <Loading />;
  const snr = median(signals.map((signal) => signal.snr));
  const rssi = median(signals.map((signal) => signal.rssi));
  if (snr === null || rssi === null) {
    return <p className="text-xs text-muted-foreground">{t('lan_obs_signal_empty')}</p>;
  }
  return (
    <div className="space-y-3">
      <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <StatTile label={t('lan_obs_snr_median')} value={`${snr} dB`} />
        <StatTile label={t('lan_obs_rssi_median')} value={`${rssi} dBm`} />
      </div>
      <div role="img" aria-label={t('lan_obs_signal')}>
        <ResponsiveContainer width="100%" height={220}>
          <ScatterChart margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...CHART_GRID_PROPS} />
            <XAxis
              dataKey="rssi"
              type="number"
              name="RSSI"
              unit=" dBm"
              domain={['dataMin - 3', 'dataMax + 3']}
              tick={CHART_AXIS_TICK}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              dataKey="snr"
              type="number"
              name="SNR"
              unit=" dB"
              width={56}
              tick={CHART_AXIS_TICK}
              tickLine={false}
              axisLine={false}
            />
            <RechartsTooltip {...CHART_TOOLTIP_STYLE} cursor={false} />
            <Scatter
              data={signals}
              fill="var(--cat-sky)"
              fillOpacity={0.45}
              isAnimationActive={false}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <p className="text-micro text-muted-foreground">
        {t('lan_obs_signal_caption', { count: signals.length })}
      </p>
    </div>
  );
}
