/**
 * Node watch: labels shared by the contact page section and the Watched nodes
 * list in Settings. Passive: watching and checking never transmit.
 */
import type { TFn } from '../../i18n';
import { formatWatchNumber } from '../../buddy/buddyCatalog';
import type { NodeWatch, NodeWatchEvent } from '../../types';
import { formatTime } from '../../utils/messageParser';

/** One open alert, short: "Silent for 30 h", "Low battery: 3.41 V", "SNR down 7 dB". */
export function openEventLabel(event: NodeWatchEvent, t: TFn): string {
  if (event.kind === 'silent') {
    return t('node_watch_open_silent', { hours: formatWatchNumber(event.value) });
  }
  if (event.kind === 'battery') {
    return t('node_watch_open_battery', { volts: formatWatchNumber(event.value, 2) });
  }
  return t('node_watch_open_snr', { drop: formatWatchNumber(event.value) });
}

/** The measurement lines for a watched node (stored data only). */
export function statusLines(watch: NodeWatch, t: TFn): string[] {
  const s = watch.status;
  const lines = [
    s.last_heard
      ? t('node_watch_status_last_heard', { time: formatTime(s.last_heard) })
      : t('node_watch_status_never'),
  ];
  if (watch.rules.battery) {
    lines.push(
      s.battery_volts !== null && s.battery_at !== null
        ? t('node_watch_status_battery', {
            volts: formatWatchNumber(s.battery_volts, 2),
            pct: s.battery_pct ?? '?',
            time: formatTime(s.battery_at),
          })
        : t('node_watch_status_no_battery')
    );
  }
  if (watch.rules.snr) {
    if (!s.snr_available) lines.push(t('node_watch_status_snr_unavailable'));
    else if (s.snr_recent === null && s.snr_baseline === null)
      lines.push(t('node_watch_status_snr_none'));
    else
      lines.push(
        t('node_watch_status_snr', {
          recent: formatWatchNumber(s.snr_recent),
          recentCount: s.snr_recent_samples,
          baseline: formatWatchNumber(s.snr_baseline),
          baselineCount: s.snr_baseline_samples,
        })
      );
  }
  return lines;
}

export function OpenEventBadges({ watch, t }: { watch: NodeWatch; t: TFn }) {
  if (watch.open_events.length === 0) {
    return (
      <span className="rounded bg-muted px-1.5 py-0.5 text-[0.6875rem] text-muted-foreground">
        {t('node_watch_ok')}
      </span>
    );
  }
  return (
    <>
      {watch.open_events.map((event) => (
        <span
          key={event.id}
          className="rounded bg-destructive/15 px-1.5 py-0.5 text-[0.6875rem] text-destructive"
          data-testid={`node-watch-open-${event.kind}`}
        >
          {openEventLabel(event, t)}
        </span>
      ))}
    </>
  );
}
