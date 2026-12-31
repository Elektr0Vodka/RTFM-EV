/** One packet a LAN observer reported, in the lists of the Packets page. */
import type { LanObserverName } from '../../hooks/useLanObserverNames';
import { useT } from '../../i18n';
import type { Contact } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { hertz } from '../../utils/lanObserverStats';
import { lanPacketSummary, type LanPacketGroup } from '../../utils/lanPackets';
import { resolvePathHopNames } from '../../utils/pathHopNames';
import { LanObserverChip } from './LanObserverChip';

export function LanPacketRow({
  group,
  nameOf,
  alsoOwn,
  contacts,
  onOpen,
}: {
  group: LanPacketGroup;
  nameOf: (publicKey: string) => LanObserverName;
  /** Our own radio received this packet too. */
  alsoOwn: boolean;
  contacts: Contact[];
  onOpen: () => void;
}) {
  const t = useT();
  const { packet, observers, count } = group;
  const { summary, pathTokens } = lanPacketSummary(packet);
  const signal = [
    packet.snr === null ? null : `SNR: ${packet.snr.toFixed(1)} dB`,
    packet.rssi === null ? null : `RSSI: ${packet.rssi} dBm`,
    packet.freq_error === null ? null : `${t('lan_pkt_freq_error')}: ${hertz(packet.freq_error)}`,
  ].filter(Boolean);
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="lan-packet-row"
      data-slot="lan-packet-row"
      className="w-full rounded-md border border-dashed border-info/50 bg-card px-3 py-2 text-left transition-colors hover:bg-accent/40"
    >
      <span className="flex flex-wrap items-center gap-2">
        {observers.map((key) => (
          <LanObserverChip key={key} observer={nameOf(key)} />
        ))}
        {count > 1 && (
          <span
            className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-micro text-primary"
            title={t('packet_fold_copies', { count })}
          >
            ×{count}
          </span>
        )}
        {packet.direction === 'tx' && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-micro text-foreground">
            {t('lan_pkt_sent')}
          </span>
        )}
        {alsoOwn && (
          <span
            className="rounded bg-status-connected/15 px-1.5 py-0.5 text-micro text-status-connected"
            title={t('lan_pkt_also_own_title')}
          >
            {t('lan_pkt_also_own')}
          </span>
        )}
        <span className="text-compact text-foreground">{summary}</span>
        <span
          className="ml-auto text-xs tabular-nums text-muted-foreground"
          title={t('lan_pkt_reported_title')}
        >
          {formatDateTime(packet.received_at * 1000, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}
        </span>
      </span>
      {signal.length > 0 && (
        <span className="mt-0.5 block text-tiny tabular-nums text-muted-foreground">
          {signal.join(' | ')}
        </span>
      )}
      {pathTokens && pathTokens.length > 0 && (
        <span className="mt-1 flex flex-wrap items-center gap-1 text-micro">
          {resolvePathHopNames(pathTokens, contacts).map((hop, i) => (
            <span
              key={`${hop.hex}-${i}`}
              title={hop.resolved ? hop.hex : undefined}
              className="max-w-40 truncate rounded bg-background/60 px-1 py-0.5 font-mono text-muted-foreground"
            >
              {hop.resolved ? hop.name : hop.hex.toUpperCase()}
            </span>
          ))}
        </span>
      )}
      <span className="mt-1.5 block break-all rounded bg-background/60 p-1.5 font-mono text-micro text-muted-foreground">
        {packet.data.toUpperCase()}
      </span>
    </button>
  );
}
