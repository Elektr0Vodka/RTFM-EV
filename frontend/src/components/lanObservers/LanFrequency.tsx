/**
 * How far each relay is beside the frequency of one observer: every radio has its own
 * deviation, so it can tell one transmitter from another. Shown only, like all LAN data.
 */
import { useCallback } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { Contact, LanObserver, LanRelayFrequency } from '../../types';
import { hertz } from '../../utils/lanObserverStats';
import { errorText } from '../../utils/localizedError';
import { formatTime } from '../../utils/messageParser';
import { resolvePathHopNames } from '../../utils/pathHopNames';
import { Loading } from '../ui/loading';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from '../ui/table';
import { useRefreshed } from './useRefreshed';

/** The relays with a value, those with the most packets first. */
const MAX_ROWS = 50;

/** The slot that sends to a broker of one's own, when the settings say there is just one. */
function customSlot(observer: LanObserver): number | null {
  const presets = observer.config?.data.mqtt.slot_presets ?? [];
  const slot = presets.indexOf('custom');
  return slot >= 0 && slot === presets.lastIndexOf('custom') ? slot + 1 : null;
}

export function LanFrequency({
  observer,
  hours,
  contacts,
}: {
  observer: LanObserver;
  hours: number;
  contacts: Contact[];
}) {
  const t = useT();
  const { public_key: publicKey } = observer;
  const load = useCallback(
    async (signal: AbortSignal) => {
      const endTs = Math.floor(Date.now() / 1000) + 1;
      // As far back as the server goes for one answer.
      const startTs = endTs - Math.min(hours, 31 * 24) * 3600;
      const answer = await api.lanRelays({ observers: [publicKey], startTs, endTs }, signal);
      const measured = answer.relays.flatMap(({ relay_id: id, frequency, last_seen }) =>
        id !== null && frequency !== null ? [{ id, frequency, lastSeen: last_seen }] : []
      );
      return { startTs, since: answer.since, relays: measured.sort(byMeasured) };
    },
    [publicKey, hours]
  );
  const { value, error } = useRefreshed(load);

  if (error !== null) {
    return (
      <p className="text-xs text-destructive" role="alert">
        {t('lan_obs_packets_failed', { error: errorText(error, t) })}
      </p>
    );
  }
  if (value === null) return <Loading />;
  if (value.relays.length === 0) {
    const slot = customSlot(observer);
    return (
      <div className="space-y-1 text-xs text-muted-foreground" data-testid="lan-freq-empty">
        <p>{t('lan_obs_freq_empty')}</p>
        <p>
          {t('lan_obs_freq_turn_on')}{' '}
          <code className="whitespace-nowrap font-mono">{`set mqtt${slot ?? 'N'}.freqerror on`}</code>
        </p>
      </div>
    );
  }
  const shown = value.relays.slice(0, MAX_ROWS);
  const names = resolvePathHopNames(
    shown.map(({ id }) => id),
    contacts
  );
  return (
    <div className="space-y-2">
      <TableScroll>
        <Table data-testid="lan-freq">
          <TableHeader>
            <TableRow className="text-left text-muted-foreground">
              <TableHead>{t('relay_reception_col_relay')}</TableHead>
              <TableHead className="text-right">{t('lan_obs_freq_col_packets')}</TableHead>
              <TableHead className="text-right">{t('lan_obs_freq_col_median')}</TableHead>
              <TableHead className="text-right">{t('lan_obs_freq_col_range')}</TableHead>
              <TableHead>{t('relay_reception_col_last_seen')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map(({ id, frequency, lastSeen }, index) => (
              <TableRow key={id} className="border-t border-border">
                <TableCell>
                  {names[index].name && (
                    <span className="mr-1.5 font-medium">{names[index].name}</span>
                  )}
                  <span className="font-mono text-muted-foreground">{id.toUpperCase()}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{frequency.measured}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                  {hertz(frequency.median)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums text-muted-foreground">
                  {frequency.low === frequency.high
                    ? hertz(frequency.low)
                    : t('lan_obs_freq_range', {
                        low: hertz(frequency.low),
                        high: hertz(frequency.high),
                      })}
                </TableCell>
                <TableCell className="whitespace-nowrap">{formatTime(lastSeen)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableScroll>
      {value.relays.length > shown.length && (
        <p className="text-micro text-muted-foreground">
          {t('lan_obs_freq_more', { count: value.relays.length - shown.length })}
        </p>
      )}
      {value.since > value.startTs && (
        <p className="text-micro text-muted-foreground">
          {t('viewpoint_packets_since', { time: formatTime(value.since) })}
        </p>
      )}
      <p className="text-micro text-muted-foreground">{t('lan_obs_freq_caption')}</p>
    </div>
  );
}

function byMeasured(
  a: { id: string; frequency: LanRelayFrequency },
  b: { id: string; frequency: LanRelayFrequency }
): number {
  return b.frequency.measured - a.frequency.measured || a.id.localeCompare(b.id);
}
