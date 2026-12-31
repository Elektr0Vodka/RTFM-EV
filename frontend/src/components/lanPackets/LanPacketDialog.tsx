/**
 * Details of a packet a LAN observer reported. Its own view, not the one of our own
 * packets: nothing in here may send, share, copy, export or look up the packet, because
 * what an observer reported does not leave RTFM-EV by itself (`lanPackets.test.tsx`).
 */
import { useMemo } from 'react';

import { useKnownPackets } from '../../hooks/useKnownPackets';
import type { LanObserverName } from '../../hooks/useLanObserverNames';
import { useT } from '../../i18n';
import type { Contact, LanPacket } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { hertz } from '../../utils/lanObserverStats';
import { inspectRawPacketWithOptions } from '../../utils/rawPacketInspector';
import { PacketBytesView } from '../RawPacketDetailModal';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { LanObserverChip } from './LanObserverChip';
import { LanReports } from './LanReports';

const TIME = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
} as const;

export function LanPacketDialog({
  packet,
  nameOf,
  contacts,
  onClose,
}: {
  packet: LanPacket;
  nameOf: (publicKey: string) => LanObserverName;
  contacts: Contact[];
  onClose: () => void;
}) {
  const t = useT();
  // Asked again on opening: our own copy may have come in after the report.
  const alsoOwn = useKnownPackets(useMemo(() => [packet.hash], [packet.hash])).has(packet.hash);
  const inspection = useMemo(
    () => inspectRawPacketWithOptions({ data: packet.data, payload_type: 'Unknown' }),
    [packet.data]
  );
  const facts: [string, string][] = [
    [t('lan_pkt_col_what'), t(packet.direction === 'tx' ? 'lan_pkt_sent' : 'lan_pkt_received')],
    [
      t('settings_fanout_transport_label'),
      `${inspection.routeTypeName} · ${inspection.payloadTypeName}`,
    ],
    [t('lan_pkt_col_hops'), String(inspection.pathTokens.length)],
    [
      t('packet_signal_label'),
      [
        packet.rssi === null ? null : `${packet.rssi} dBm RSSI`,
        packet.snr === null ? null : `${packet.snr.toFixed(1)} dB SNR`,
      ]
        .filter(Boolean)
        .join(' · ') || t('packet_signal_none'),
    ],
    ...(packet.freq_error === null
      ? []
      : [[t('lan_pkt_freq_error'), hertz(packet.freq_error)] as [string, string]]),
    [t('lan_pkt_col_reported'), formatDateTime(packet.received_at * 1000, TIME)],
    [
      t('lan_pkt_observer_clock'),
      packet.reported_at === null
        ? t('lan_pkt_no_clock')
        : formatDateTime(packet.reported_at * 1000, TIME),
    ],
  ];
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="full" className="flex h-[92dvh] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>{t('lan_pkt_details_title')}</DialogTitle>
          <DialogDescription>{t('lan_pkt_details_note')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <section className="rounded-lg border border-border/70 bg-card/70 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <LanObserverChip observer={nameOf(packet.public_key)} />
              <span className="min-w-0 break-words text-base font-semibold text-foreground">
                {inspection.summary.summary}
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words text-foreground">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-foreground" data-testid="lan-pkt-own">
              {t(alsoOwn ? 'lan_pkt_own_yes' : 'lan_pkt_own_no')}
            </p>
          </section>
          <LanReports packetHex={packet.data} title={t('lan_pkt_reported_by')} />
          <PacketBytesView packetHex={packet.data} inspection={inspection} contacts={contacts} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
