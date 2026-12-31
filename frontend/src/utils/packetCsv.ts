import { fileStamp, toLocalIsoString } from './timeStamp';
import { csvNumber, escapeCsvValue } from './csv';
import type { Channel, Contact, RawPacket } from '../types';
import { createDecoderOptions, decodePacketSummary } from './rawPacketInspector';
import { resolvePathHopNames } from './pathHopNames';

/** CSV column keys, in output order. Headers are supplied (translated) by the caller. */
export const PACKET_CSV_COLUMN_KEYS = [
  'timestamp_iso',
  'timestamp_unix',
  'payload_type',
  'route_type',
  'snr',
  'rssi',
  'decrypted',
  'summary',
  'path',
  'policy_action',
  'policy_rule',
  'data_hex',
  'freq_error',
] as const;

export type PacketCsvColumnKey = (typeof PACKET_CSV_COLUMN_KEYS)[number];

export { escapeCsvValue, toLocalIsoString };

/** `packet-history_YYYYMMDD_HHMMSS.csv` (or another extension, e.g. `pcapng`). */
export function packetCsvFilename(at: Date, extension = 'csv'): string {
  const stamp = fileStamp(at);
  return `packet-history_${stamp}.${extension}`;
}

/**
 * Build CSV text for the given packets. Each packet is decoded (summary, route
 * type, path) the same way the list renders it; path hops resolve to contact
 * names when a unique prefix matches, else raw hex. `headers` supplies the
 * translated column headers so this stays pure and testable.
 */
export function buildPacketCsv(
  packets: RawPacket[],
  headers: Record<PacketCsvColumnKey, string>,
  options?: { channels?: Channel[]; contacts?: Contact[] }
): string {
  const decoderOptions = createDecoderOptions(options?.channels);
  const contacts = options?.contacts ?? [];

  const rows: string[] = [PACKET_CSV_COLUMN_KEYS.map((k) => escapeCsvValue(headers[k])).join(',')];

  for (const packet of packets) {
    const decoded = decodePacketSummary(packet, decoderOptions);
    const path =
      decoded.pathTokens && decoded.pathTokens.length > 0
        ? resolvePathHopNames(decoded.pathTokens, contacts)
            .map((hop) => (hop.resolved && hop.name ? hop.name : hop.hex.toUpperCase()))
            .join(' > ')
        : '';

    const record: Record<PacketCsvColumnKey, string> = {
      timestamp_iso: toLocalIsoString(new Date(packet.timestamp * 1000)),
      timestamp_unix: `${packet.timestamp}`,
      payload_type: packet.payload_type ?? '',
      route_type: decoded.routeType ?? '',
      snr: packet.snr == null ? '' : csvNumber(packet.snr),
      rssi: packet.rssi == null ? '' : csvNumber(packet.rssi),
      decrypted: packet.decrypted ? 'yes' : 'no',
      summary: decoded.summary ?? '',
      path,
      // The OpenHop policy verdict stored with the packet; blank when no rule decided it.
      policy_action: packet.policy?.action ?? '',
      policy_rule: packet.policy?.rule ?? '',
      data_hex: packet.data.toUpperCase(),
      freq_error: packet.freq_error == null ? '' : csvNumber(packet.freq_error),
    };
    rows.push(PACKET_CSV_COLUMN_KEYS.map((k) => escapeCsvValue(record[k])).join(','));
  }

  return rows.join('\r\n');
}
