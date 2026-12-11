import { ChevronDown } from 'lucide-react';
import { useT } from '../../../i18n';
import type { RadioStatsSnapshot } from '../../../types';

function formatUptime(secs: number): string {
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function formatAirtime(secs: number): string {
  if (secs < 60) return `${secs}s`;
  const hours = Math.floor(secs / 3600);
  const minutes = Math.floor((secs % 3600) / 60);
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function StatRow({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={`text-xs font-mono tabular-nums ${warn ? 'text-warning font-semibold' : ''}`}
      >
        {value}
      </span>
    </div>
  );
}

export function RadioDetailsCollapsible({ stats }: { stats: RadioStatsSnapshot }) {
  const t = useT();
  const age = stats.timestamp ? Math.max(0, Math.floor(Date.now() / 1000) - stats.timestamp) : null;
  const packets = {
    recv: stats.packets_recv,
    sent: stats.packets_sent,
    flood_tx: stats.flood_tx,
    direct_tx: stats.direct_tx,
    flood_rx: stats.flood_rx,
    direct_rx: stats.direct_rx,
  };

  return (
    <details className="group">
      <summary className="text-sm font-medium text-foreground cursor-pointer select-none flex items-center gap-1">
        <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-0 -rotate-90" />
        {t('settings_radio_details_heading')}
      </summary>
      <div className="mt-2 space-y-2 rounded-md border border-input bg-muted/20 p-3">
        {age !== null && (
          <p className="text-micro uppercase tracking-wider text-muted-foreground font-medium">
            {age < 5
              ? t('settings_radio_updated_just_now')
              : t('settings_radio_updated_seconds_ago', { age })}
          </p>
        )}

        {/* Core */}
        {stats.uptime_secs != null && (
          <StatRow
            label={t('settings_radio_stat_uptime')}
            value={formatUptime(stats.uptime_secs)}
          />
        )}
        {stats.battery_mv != null && stats.battery_mv > 0 && (
          <StatRow
            label={t('settings_radio_stat_battery')}
            value={`${(stats.battery_mv / 1000).toFixed(2)}V`}
          />
        )}
        {stats.queue_len != null && (
          <StatRow
            label={t('settings_radio_stat_tx_queue')}
            value={`${stats.queue_len} / 16`}
            warn={stats.queue_len >= 14}
          />
        )}
        {stats.errors != null && (
          <StatRow
            label={t('settings_radio_stat_errors')}
            value={String(stats.errors)}
            warn={stats.errors > 0}
          />
        )}

        {/* RF */}
        {stats.noise_floor != null && (
          <StatRow
            label={t('settings_radio_stat_noise_floor')}
            value={`${stats.noise_floor} dBm`}
          />
        )}
        {stats.last_rssi != null && (
          <StatRow label={t('settings_radio_stat_last_rssi')} value={`${stats.last_rssi} dBm`} />
        )}
        {stats.last_snr != null && (
          <StatRow label={t('settings_radio_stat_last_snr')} value={`${stats.last_snr} dB`} />
        )}

        {/* Airtime */}
        {(stats.tx_air_secs != null || stats.rx_air_secs != null) && (
          <>
            {stats.tx_air_secs != null && (
              <StatRow
                label={t('settings_radio_stat_tx_airtime')}
                value={formatAirtime(stats.tx_air_secs)}
              />
            )}
            {stats.rx_air_secs != null && (
              <StatRow
                label={t('settings_radio_stat_rx_airtime')}
                value={formatAirtime(stats.rx_air_secs)}
              />
            )}
          </>
        )}

        {/* Packets */}
        {packets.recv != null && (
          <StatRow label={t('settings_radio_stat_packets_received')} value={String(packets.recv)} />
        )}
        {packets.sent != null && (
          <StatRow label={t('settings_radio_stat_packets_sent')} value={String(packets.sent)} />
        )}
        {packets.flood_tx != null && (
          <StatRow label={t('settings_radio_stat_flood_tx')} value={String(packets.flood_tx)} />
        )}
        {packets.flood_rx != null && (
          <StatRow label={t('settings_radio_stat_flood_rx')} value={String(packets.flood_rx)} />
        )}
        {packets.direct_tx != null && (
          <StatRow label={t('settings_radio_stat_direct_tx')} value={String(packets.direct_tx)} />
        )}
        {packets.direct_rx != null && (
          <StatRow label={t('settings_radio_stat_direct_rx')} value={String(packets.direct_rx)} />
        )}
      </div>
    </details>
  );
}
