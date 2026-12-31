/**
 * Which LAN observers reported a packet. On a packet of our own radio it is an extra
 * section that only shows when there is something; on a LAN packet it lists them all.
 */
import { useEffect, useState } from 'react';

import { api } from '../../api';
import { useLanObserverNames } from '../../hooks/useLanObserverNames';
import { useT } from '../../i18n';
import { useMarkLanOnScreen } from '../../stores/lanOnScreen';
import type { LanPacket } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { subscribeLanPacketsEvents } from '../../utils/lanObserverEvents';
import { hertz } from '../../utils/lanObserverStats';
import { lanPacketSummary } from '../../utils/lanPackets';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { LanObserverChip } from './LanObserverChip';

/** Copies of one packet differ in front, never at the end; an ACK has 4 bytes there. */
const TAIL = 8;

export function LanReports({ packetHex, title }: { packetHex: string; title: string }) {
  const t = useT();
  const [reports, setReports] = useState<LanPacket[]>([]);
  const nameOf = useLanObserverNames(reports.length > 0);
  useMarkLanOnScreen(reports.length > 0);

  useEffect(() => {
    let cancelled = false;
    setReports([]);
    const look = () =>
      api
        .lookupLanPacket(packetHex)
        .then((found) => {
          if (!cancelled) setReports(found);
        })
        .catch(() => {
          // Not a packet the server can read: the section stays away.
        });
    void look();
    // Reports come in seconds after our own reception.
    const tail = packetHex.slice(-TAIL).toLowerCase();
    const unsubscribe = subscribeLanPacketsEvents(({ receptions, more }) => {
      if (more > 0 || receptions.some((r) => r.data.endsWith(tail))) void look();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [packetHex]);

  if (reports.length === 0) return null;
  const measured = reports.some((report) => report.freq_error !== null);
  return (
    <div
      className="mt-3 rounded-lg border border-border/70 bg-card/70 p-3"
      data-testid="lan-reports"
    >
      <div className="text-xl font-semibold text-foreground">{title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{t('lan_pkt_reports_note')}</p>
      <div className="mt-2 max-h-72 overflow-auto rounded-md border border-border/60">
        <Table className="w-full text-left text-xs">
          <TableHeader className="sticky top-0 bg-card text-muted-foreground">
            <TableRow>
              <TableHead className="px-2 py-1">{t('packet_who_heard_col_observer')}</TableHead>
              <TableHead className="px-2 py-1">{t('lan_pkt_col_what')}</TableHead>
              <TableHead className="px-2 py-1 text-right">{t('lan_pkt_col_hops')}</TableHead>
              <TableHead className="px-2 py-1 text-right">{t('relay_detail_col_rssi')}</TableHead>
              <TableHead className="px-2 py-1 text-right">{t('relay_detail_col_snr')}</TableHead>
              {measured && (
                <TableHead className="px-2 py-1 text-right">{t('lan_pkt_freq_error')}</TableHead>
              )}
              <TableHead className="px-2 py-1">{t('lan_pkt_col_reported')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.map((report) => (
              <TableRow key={report.id} className="border-t border-border/60">
                <TableCell className="px-2 py-1">
                  <LanObserverChip observer={nameOf(report.public_key)} />
                </TableCell>
                <TableCell className="px-2 py-1 text-foreground">
                  {t(report.direction === 'tx' ? 'lan_pkt_sent' : 'lan_pkt_received')}
                </TableCell>
                <TableCell className="px-2 py-1 text-right font-mono text-foreground">
                  {lanPacketSummary(report).pathTokens?.length ?? 0}
                </TableCell>
                <TableCell className="px-2 py-1 text-right font-mono text-foreground">
                  {report.rssi ?? ''}
                </TableCell>
                <TableCell className="px-2 py-1 text-right font-mono text-foreground">
                  {report.snr === null ? '' : report.snr.toFixed(1)}
                </TableCell>
                {measured && (
                  <TableCell className="whitespace-nowrap px-2 py-1 text-right font-mono text-foreground">
                    {report.freq_error === null ? '' : hertz(report.freq_error)}
                  </TableCell>
                )}
                <TableCell className="px-2 py-1 font-mono text-muted-foreground">
                  {formatDateTime(report.received_at * 1000, {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
