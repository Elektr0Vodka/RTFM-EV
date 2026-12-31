import { useMemo, useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { ChannelCrypto, PayloadType } from '@michaelhart/meshcore-decoder';

import type { AnalyzerSite, Channel, Contact, RawPacket } from '../types';
import { buildNodeLookupUrl } from '../utils/analyzerLink';
import { resolvePathHopNames } from '../utils/pathHopNames';
import { formatDateTime } from '../utils/dateTimeFormat';
import { hertz } from '../utils/frequencyError';
import { isDamaged } from '../utils/damagedFrames';
import { cn } from '@/lib/utils';
import {
  createDecoderOptions,
  inspectRawPacketWithOptions,
  type PacketByteField,
  type RawPacketInspection,
} from '../utils/rawPacketInspector';
import { toast } from './ui/sonner';
import { Button } from './ui/button';
import { LanReports } from './lanPackets/LanReports';
import { PacketWhoHeard } from './PacketWhoHeard';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from './ui/dialog';
import { useT, type TFn } from '../i18n';
import { copyText } from '../utils/clipboard';
import { Textarea } from './ui/textarea';

interface RawPacketDetailModalProps {
  packet: RawPacket | null;
  channels: Channel[];
  onClose: () => void;
}

type RawPacketInspectorDialogSource =
  | {
      kind: 'packet';
      packet: RawPacket;
    }
  | {
      kind: 'paste';
    }
  | {
      kind: 'loading';
      message: string;
    }
  | {
      kind: 'unavailable';
      message: string;
    };

interface SignalOverride {
  rssi: number | null;
  snr: number | null;
}

interface RawPacketInspectorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  source: RawPacketInspectorDialogSource;
  title: string;
  description: string;
  notice?: ReactNode;
  signalOverride?: SignalOverride;
  /** Known contacts, used to resolve path-hop hex prefixes to names. */
  contacts?: Contact[];
  /** External analyzers the packet's sender can be looked up on. */
  analyzerSites?: AnalyzerSite[];
  /** Seen through another viewpoint, next to LAN data: no copy and no lookup. */
  viewOnly?: boolean;
  /** Portal target; see `DialogContent`. Needed when a host pane uses `requestFullscreen()`. */
  container?: HTMLElement | null;
}

interface RawPacketInspectionPanelProps {
  packet: RawPacket;
  signalOverride?: SignalOverride;
  channels: Channel[];
  contacts?: Contact[];
  analyzerSites?: AnalyzerSite[];
  viewOnly?: boolean;
}

interface FieldPaletteEntry {
  box: string;
  boxActive: string;
  hex: string;
  hexActive: string;
}

interface GroupTextResolutionCandidate {
  key: string;
  name: string;
  hash: string;
}

const FIELD_PALETTE: FieldPaletteEntry[] = [
  {
    box: 'border-cat-sky/30 bg-cat-sky/10',
    boxActive: 'border-cat-sky bg-cat-sky/20 shadow-xs shadow-cat-sky/20',
    hex: 'bg-cat-sky/20 ring-1 ring-inset ring-cat-sky/35',
    hexActive: 'bg-cat-sky/40 ring-1 ring-inset ring-cat-sky/70',
  },
  {
    box: 'border-cat-emerald/30 bg-cat-emerald/10', // cvd-decorative: field colours are labelled + hover-linked
    boxActive: 'border-cat-emerald bg-cat-emerald/20 shadow-xs shadow-cat-emerald/20', // cvd-decorative: field colours are labelled + hover-linked
    hex: 'bg-cat-emerald/20 ring-1 ring-inset ring-cat-emerald/35', // cvd-decorative: field colours are labelled + hover-linked
    hexActive: 'bg-cat-emerald/40 ring-1 ring-inset ring-cat-emerald/70', // cvd-decorative: field colours are labelled + hover-linked
  },
  {
    box: 'border-cat-amber/30 bg-cat-amber/10', // cvd-decorative: field colours are labelled + hover-linked
    boxActive: 'border-cat-amber bg-cat-amber/20 shadow-xs shadow-cat-amber/20', // cvd-decorative: field colours are labelled + hover-linked
    hex: 'bg-cat-amber/20 ring-1 ring-inset ring-cat-amber/35', // cvd-decorative: field colours are labelled + hover-linked
    hexActive: 'bg-cat-amber/40 ring-1 ring-inset ring-cat-amber/70', // cvd-decorative: field colours are labelled + hover-linked
  },
  {
    box: 'border-cat-rose/30 bg-cat-rose/10',
    boxActive: 'border-cat-rose bg-cat-rose/20 shadow-xs shadow-cat-rose/20',
    hex: 'bg-cat-rose/20 ring-1 ring-inset ring-cat-rose/35',
    hexActive: 'bg-cat-rose/40 ring-1 ring-inset ring-cat-rose/70',
  },
  {
    box: 'border-cat-violet/30 bg-cat-violet/10',
    boxActive: 'border-cat-violet bg-cat-violet/20 shadow-xs shadow-cat-violet/20',
    hex: 'bg-cat-violet/20 ring-1 ring-inset ring-cat-violet/35',
    hexActive: 'bg-cat-violet/40 ring-1 ring-inset ring-cat-violet/70',
  },
  {
    box: 'border-cat-cyan/30 bg-cat-cyan/10',
    boxActive: 'border-cat-cyan bg-cat-cyan/20 shadow-xs shadow-cat-cyan/20',
    hex: 'bg-cat-cyan/20 ring-1 ring-inset ring-cat-cyan/35',
    hexActive: 'bg-cat-cyan/40 ring-1 ring-inset ring-cat-cyan/70',
  },
  {
    box: 'border-cat-lime/30 bg-cat-lime/10', // cvd-decorative: field colours are labelled + hover-linked
    boxActive: 'border-cat-lime bg-cat-lime/20 shadow-xs shadow-cat-lime/20', // cvd-decorative: field colours are labelled + hover-linked
    hex: 'bg-cat-lime/20 ring-1 ring-inset ring-cat-lime/35', // cvd-decorative: field colours are labelled + hover-linked
    hexActive: 'bg-cat-lime/40 ring-1 ring-inset ring-cat-lime/70', // cvd-decorative: field colours are labelled + hover-linked
  },
  {
    box: 'border-cat-fuchsia/30 bg-cat-fuchsia/10',
    boxActive: 'border-cat-fuchsia bg-cat-fuchsia/20 shadow-xs shadow-cat-fuchsia/20',
    hex: 'bg-cat-fuchsia/20 ring-1 ring-inset ring-cat-fuchsia/35',
    hexActive: 'bg-cat-fuchsia/40 ring-1 ring-inset ring-cat-fuchsia/70',
  },
];

function formatTimestamp(timestamp: number): string {
  return formatDateTime(new Date(timestamp * 1000), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatSignal(
  packet: RawPacket,
  t: TFn,
  signalOverride?: SignalOverride
): { lines: string[]; label: string } {
  const rssi = signalOverride?.rssi ?? packet.rssi;
  const snr = signalOverride?.snr ?? packet.snr;
  const lines: string[] = [];
  if (rssi !== null) lines.push(`${rssi} dBm RSSI`);
  if (snr !== null) lines.push(`${snr.toFixed(1)} dB SNR`);
  const isOverride =
    signalOverride != null && (signalOverride.rssi != null || signalOverride.snr != null);
  // An override is the signal of another copy than this packet's own.
  if (!isOverride && packet.freq_error != null) {
    lines.push(`${t('freq_error')}: ${hertz(packet.freq_error)}`);
  }
  return {
    lines: lines.length > 0 ? lines : [t('packet_signal_none')],
    label: isOverride ? t('packet_signal_label_last_hop') : t('packet_signal_label'),
  };
}

function formatByteRange(field: PacketByteField, t: TFn): string {
  if (field.absoluteStartByte === field.absoluteEndByte) {
    return t('packet_byte_single', { n: field.absoluteStartByte });
  }
  return t('packet_byte_range', {
    start: field.absoluteStartByte,
    end: field.absoluteEndByte,
  });
}

function formatPathMode(hashSize: number | undefined, hopCount: number, t: TFn): string {
  if (hopCount === 0) {
    return t('packet_no_path_hops');
  }
  const hopsText = t('packet_hop_count', { count: hopCount });
  if (!hashSize) {
    return hopsText;
  }
  const hashText = t('packet_hash_size', { count: hashSize });
  return `${hopsText} · ${hashText}`;
}

function formatTransportCodes(codes: [number, number]): string {
  return codes.map((c) => `0x${c.toString(16).padStart(4, '0')}`).join(', ');
}

function buildGroupTextResolutionCandidates(channels: Channel[]): GroupTextResolutionCandidate[] {
  return channels.map((channel) => ({
    key: channel.key,
    name: channel.name,
    hash: ChannelCrypto.calculateChannelHash(channel.key).toUpperCase(),
  }));
}

function resolveGroupTextChannelName(
  payload: {
    channelHash?: string;
    cipherMac?: string;
    ciphertext?: string;
    decrypted?: { message?: string };
  },
  candidates: GroupTextResolutionCandidate[]
): string | null {
  if (!payload.channelHash) {
    return null;
  }

  const hashMatches = candidates.filter(
    (candidate) => candidate.hash === payload.channelHash?.toUpperCase()
  );
  if (hashMatches.length === 1) {
    return hashMatches[0].name;
  }
  if (
    hashMatches.length <= 1 ||
    !payload.cipherMac ||
    !payload.ciphertext ||
    !payload.decrypted?.message
  ) {
    return null;
  }

  const decryptMatches = hashMatches.filter(
    (candidate) =>
      ChannelCrypto.decryptGroupTextMessage(payload.ciphertext!, payload.cipherMac!, candidate.key)
        .success
  );
  return decryptMatches.length === 1 ? decryptMatches[0].name : null;
}

function packetShowsDecryptedState(
  packet: RawPacket,
  inspection: ReturnType<typeof inspectRawPacketWithOptions>
): boolean {
  const payload = inspection.decoded?.payload.decoded as { decrypted?: unknown } | null | undefined;
  return packet.decrypted || Boolean(packet.decrypted_info) || Boolean(payload?.decrypted);
}

function getPacketContext(
  packet: RawPacket,
  inspection: ReturnType<typeof inspectRawPacketWithOptions>,
  groupTextCandidates: GroupTextResolutionCandidate[],
  t: TFn
) {
  const fallbackSender = packet.decrypted_info?.sender ?? null;
  const fallbackChannel = packet.decrypted_info?.channel_name ?? null;

  if (!inspection.decoded?.payload.decoded) {
    if (!fallbackSender && !fallbackChannel) {
      return null;
    }
    return {
      title: fallbackChannel
        ? t('packet_context_title_channel')
        : t('packet_context_title_context'),
      primary: fallbackChannel ?? t('packet_sender_metadata_available'),
      secondary: fallbackSender ? t('packet_sender_prefix', { sender: fallbackSender }) : null,
    };
  }

  if (inspection.decoded.payloadType === PayloadType.GroupText) {
    const payload = inspection.decoded.payload.decoded as {
      channelHash?: string;
      cipherMac?: string;
      ciphertext?: string;
      decrypted?: { sender?: string; message?: string };
    };
    const channelName =
      fallbackChannel ?? resolveGroupTextChannelName(payload, groupTextCandidates);
    return {
      title: t('packet_context_title_channel'),
      primary:
        channelName ??
        (payload.channelHash
          ? t('packet_channel_hash_prefix', { hash: payload.channelHash })
          : 'GroupText'),
      secondary: payload.decrypted?.sender
        ? t('packet_sender_prefix', { sender: payload.decrypted.sender })
        : fallbackSender
          ? t('packet_sender_prefix', { sender: fallbackSender })
          : null,
    };
  }

  if (fallbackSender) {
    return {
      title: t('packet_context_title_context'),
      primary: fallbackSender,
      secondary: null,
    };
  }

  return null;
}

function buildDisplayFields(inspection: ReturnType<typeof inspectRawPacketWithOptions>) {
  return [
    ...inspection.packetFields.filter((field) => field.name !== 'Payload'),
    ...inspection.payloadFields,
  ];
}

function buildFieldColorMap(fields: PacketByteField[]) {
  return new Map(
    fields.map((field, index) => [field.id, FIELD_PALETTE[index % FIELD_PALETTE.length]])
  );
}

function buildByteOwners(totalBytes: number, fields: PacketByteField[]) {
  const owners = new Array<string | null>(totalBytes).fill(null);
  for (const field of fields) {
    for (let index = field.absoluteStartByte; index <= field.absoluteEndByte; index += 1) {
      if (index >= 0 && index < owners.length) {
        owners[index] = field.id;
      }
    }
  }
  return owners;
}

function buildByteRuns(bytes: string[], owners: Array<string | null>) {
  const runs: Array<{ fieldId: string | null; text: string }> = [];

  for (let index = 0; index < bytes.length; index += 1) {
    const fieldId = owners[index];
    const lastRun = runs[runs.length - 1];
    if (lastRun && lastRun.fieldId === fieldId) {
      lastRun.text += ` ${bytes[index]}`;
      continue;
    }

    runs.push({
      fieldId,
      text: bytes[index],
    });
  }

  return runs;
}

function CompactMetaCard({
  label,
  primary,
  secondary,
}: {
  label: string;
  primary: string;
  secondary?: string | null;
}) {
  return (
    <div className="rounded-lg border border-border/70 bg-card/70 p-2.5">
      <div className="text-micro uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium leading-tight text-foreground">{primary}</div>
      {secondary ? (
        <div className="mt-1 text-xs leading-tight text-muted-foreground">{secondary}</div>
      ) : null}
    </div>
  );
}

function FullPacketHex({
  packetHex,
  fields,
  colorMap,
  hoveredFieldId,
  onHoverField,
}: {
  packetHex: string;
  fields: PacketByteField[];
  colorMap: Map<string, FieldPaletteEntry>;
  hoveredFieldId: string | null;
  onHoverField: (fieldId: string | null) => void;
}) {
  const normalized = packetHex.toUpperCase();
  const bytes = useMemo(() => normalized.match(/.{1,2}/g) ?? [], [normalized]);
  const byteOwners = useMemo(() => buildByteOwners(bytes.length, fields), [bytes.length, fields]);
  const byteRuns = useMemo(() => buildByteRuns(bytes, byteOwners), [byteOwners, bytes]);

  return (
    <div className="font-mono text-[0.9375rem] leading-7 text-foreground">
      {byteRuns.map((run, index) => {
        const fieldId = run.fieldId;
        const palette = fieldId ? colorMap.get(fieldId) : null;
        const active = fieldId !== null && hoveredFieldId === fieldId;
        return (
          <span key={`${fieldId ?? 'plain'}-${index}`}>
            <span
              onMouseEnter={() => onHoverField(fieldId)}
              onMouseLeave={() => onHoverField(null)}
              className={cn(
                'inline rounded-sm px-0.5 py-0.5 transition-colors',
                palette ? (active ? palette.hexActive : palette.hex) : ''
              )}
            >
              {run.text}
            </span>
            {index < byteRuns.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </div>
  );
}

function renderFieldValue(field: PacketByteField, contacts?: Contact[]) {
  if (field.name !== 'Path Data') {
    return field.value.toUpperCase();
  }

  const parts = field.value
    .toUpperCase()
    .split(' → ')
    .filter((part) => part.length > 0);

  if (parts.length <= 1) {
    return field.value.toUpperCase();
  }

  // Resolve each hop hex prefix to a known contact name (unique match only).
  const resolved = resolvePathHopNames(parts, contacts ?? []);

  return (
    <span className="inline-flex flex-wrap justify-start gap-x-1 sm:justify-end">
      {resolved.map((hop, index) => {
        const isLast = index === resolved.length - 1;
        const label = hop.resolved ? hop.name : hop.hex;
        return (
          <span
            key={`${field.id}-${hop.hex}-${index}`}
            className={cn('whitespace-nowrap', hop.resolved && 'text-primary')}
            title={hop.resolved ? hop.hex : undefined}
          >
            {isLast ? label : `${label} →`}
          </span>
        );
      })}
    </span>
  );
}

function normalizePacketHex(input: string): string {
  return input.replace(/\s+/g, '').toUpperCase();
}

function validatePacketHex(input: string, t: TFn): string | null {
  if (!input) {
    return t('packet_paste_hex_prompt');
  }
  if (!/^[0-9A-F]+$/.test(input)) {
    return t('packet_hex_invalid_chars');
  }
  if (input.length % 2 !== 0) {
    return t('packet_hex_odd_length');
  }
  return null;
}

function buildPastedRawPacket(packetHex: string): RawPacket {
  return {
    id: -1,
    timestamp: Math.floor(Date.now() / 1000),
    data: packetHex,
    payload_type: 'Unknown',
    snr: null,
    rssi: null,
    decrypted: false,
    decrypted_info: null,
  };
}

function FieldBox({
  field,
  palette,
  active,
  onHoverField,
  contacts,
}: {
  field: PacketByteField;
  palette: FieldPaletteEntry;
  active: boolean;
  onHoverField: (fieldId: string | null) => void;
  contacts?: Contact[];
}) {
  const t = useT();
  return (
    <div
      onMouseEnter={() => onHoverField(field.id)}
      onMouseLeave={() => onHoverField(null)}
      className={cn(
        'rounded-lg border p-2.5 transition-colors',
        active ? palette.boxActive : palette.box
      )}
    >
      <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between">
        <div className="min-w-0">
          <div className="text-base font-semibold leading-tight text-foreground">{field.name}</div>
          <div className="mt-0.5 text-tiny text-muted-foreground">{formatByteRange(field, t)}</div>
        </div>
        <div
          className={cn(
            'w-full font-mono text-sm leading-5 text-foreground sm:max-w-56 sm:text-right',
            field.name === 'Path Data' ? 'break-normal' : 'break-all'
          )}
        >
          {renderFieldValue(field, contacts)}
        </div>
      </div>

      <div className="mt-2 whitespace-pre-wrap text-sm leading-5 text-foreground">
        {field.description}
      </div>

      {field.decryptedMessage ? (
        <div className="mt-2 rounded border border-border/50 bg-background/40 p-2">
          <div className="text-micro uppercase tracking-wider text-muted-foreground">
            {field.name === 'Ciphertext'
              ? t('packet_plaintext_label')
              : t('packet_decoded_value_label')}
          </div>
          <PlaintextContent text={field.decryptedMessage} />
        </div>
      ) : null}

      {field.headerBreakdown ? (
        <div className="mt-2 space-y-1.5">
          <div className="font-mono text-xs tracking-[0.16em] text-muted-foreground">
            {field.headerBreakdown.fullBinary}
          </div>
          {field.headerBreakdown.fields.map((part) => (
            <div
              key={`${field.id}-${part.bits}-${part.field}`}
              className="rounded border border-border/50 bg-background/40 p-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-medium leading-tight text-foreground">
                    {part.field}
                  </div>
                  <div className="mt-0.5 text-tiny text-muted-foreground">
                    {t('packet_bits_label', { bits: part.bits })}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-mono text-sm text-foreground">{part.binary}</div>
                  <div className="mt-0.5 text-tiny text-muted-foreground">{part.value}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PlaintextContent({ text }: { text: string }) {
  const lines = text.split('\n');

  return (
    <div className="mt-1 space-y-1 text-sm leading-5 text-foreground">
      {lines.map((line, index) => {
        const separatorIndex = line.indexOf(': ');
        if (separatorIndex === -1) {
          return (
            <div key={`${line}-${index}`} className="font-mono">
              {line}
            </div>
          );
        }

        const label = line.slice(0, separatorIndex + 1);
        const value = line.slice(separatorIndex + 2);

        return (
          <div key={`${line}-${index}`}>
            <span>{label} </span>
            <span className="font-mono">{value}</span>
          </div>
        );
      })}
    </div>
  );
}

function FieldSection({
  title,
  fields,
  colorMap,
  hoveredFieldId,
  onHoverField,
  contacts,
}: {
  title: string;
  fields: PacketByteField[];
  colorMap: Map<string, FieldPaletteEntry>;
  hoveredFieldId: string | null;
  onHoverField: (fieldId: string | null) => void;
  contacts?: Contact[];
}) {
  const t = useT();
  return (
    <section className="rounded-lg border border-border/70 bg-card/70 p-3">
      <div className="mb-2 text-sm font-semibold text-foreground">{title}</div>
      {fields.length === 0 ? (
        <div className="text-sm text-muted-foreground">{t('packet_no_decoded_fields')}</div>
      ) : (
        <div className="grid gap-2">
          {fields.map((field) => (
            <FieldBox
              key={field.id}
              field={field}
              palette={colorMap.get(field.id) ?? FIELD_PALETTE[0]}
              active={hoveredFieldId === field.id}
              onHoverField={onHoverField}
              contacts={contacts}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** The bytes of a packet with its fields, linked by colour. `children` go in between. */
export function PacketBytesView({
  packetHex,
  inspection,
  contacts,
  action,
  children,
}: {
  packetHex: string;
  inspection: RawPacketInspection;
  contacts?: Contact[];
  /** A button next to the heading. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const [hoveredFieldId, setHoveredFieldId] = useState<string | null>(null);
  const packetDisplayFields = useMemo(
    () => inspection.packetFields.filter((field) => field.name !== 'Payload'),
    [inspection]
  );
  const fullPacketFields = useMemo(() => buildDisplayFields(inspection), [inspection]);
  const colorMap = useMemo(() => buildFieldColorMap(fullPacketFields), [fullPacketFields]);
  return (
    <>
      <div className="mt-3 rounded-lg border border-border/70 bg-card/70 p-3">
        <div className="flex items-center justify-between gap-3">
          <div className="text-xl font-semibold text-foreground">
            {t('packet_full_hex_heading')}
          </div>
          {action}
        </div>
        <div className="mt-2.5">
          <FullPacketHex
            packetHex={packetHex}
            fields={fullPacketFields}
            colorMap={colorMap}
            hoveredFieldId={hoveredFieldId}
            onHoverField={setHoveredFieldId}
          />
        </div>
      </div>

      {children}

      <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <FieldSection
          title={t('packet_fields_heading')}
          fields={packetDisplayFields}
          colorMap={colorMap}
          hoveredFieldId={hoveredFieldId}
          onHoverField={setHoveredFieldId}
          contacts={contacts}
        />

        <FieldSection
          title={t('packet_payload_fields_heading')}
          fields={inspection.payloadFields}
          colorMap={colorMap}
          hoveredFieldId={hoveredFieldId}
          onHoverField={setHoveredFieldId}
          contacts={contacts}
        />
      </div>
    </>
  );
}

export function RawPacketInspectionPanel({
  packet,
  channels,
  signalOverride,
  contacts,
  analyzerSites = [],
  viewOnly = false,
}: RawPacketInspectionPanelProps) {
  const t = useT();
  // Only a packet that resolved to a full sender key can be looked up.
  const senderKey = viewOnly ? null : (packet.decrypted_info?.contact_key ?? null);
  const senderLookups = senderKey
    ? analyzerSites.flatMap((site) => {
        const url = buildNodeLookupUrl(site, senderKey);
        return url ? [{ name: site.name, url }] : [];
      })
    : [];
  const decoderOptions = useMemo(() => createDecoderOptions(channels), [channels]);
  const groupTextCandidates = useMemo(
    () => buildGroupTextResolutionCandidates(channels),
    [channels]
  );
  const inspection = useMemo(
    () => inspectRawPacketWithOptions(packet, decoderOptions),
    [decoderOptions, packet]
  );
  const packetContext = useMemo(
    () => getPacketContext(packet, inspection, groupTextCandidates, t),
    [groupTextCandidates, inspection, packet, t]
  );
  const packetIsDecrypted = useMemo(
    () => packetShowsDecryptedState(packet, inspection),
    [inspection, packet]
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3">
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <section className="rounded-lg border border-border/70 bg-card/70 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-micro uppercase tracking-wider text-muted-foreground">
                {t('packet_summary_label')}
              </div>
              <div className="mt-1 text-base font-semibold leading-tight text-foreground">
                {inspection.summary.summary}
              </div>
            </div>
            <div className="shrink-0 text-xs text-muted-foreground">
              {formatTimestamp(packet.timestamp)}
            </div>
          </div>
          {packetContext ? (
            <div className="mt-2 rounded-md border border-border/60 bg-background/35 px-2.5 py-2">
              <div className="text-micro uppercase tracking-wider text-muted-foreground">
                {packetContext.title}
              </div>
              <div className="mt-1 text-sm font-medium leading-tight text-foreground">
                {packetContext.primary}
              </div>
              {packetContext.secondary ? (
                <div className="mt-1 text-xs leading-tight text-muted-foreground">
                  {packetContext.secondary}
                </div>
              ) : null}
            </div>
          ) : null}
          {senderLookups.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {senderLookups.map((lookup) => (
                <Button
                  variant="outline"
                  size="2xs"
                  key={lookup.name}
                  type="button"
                  className="gap-1 border-border/60 text-muted-foreground hover:text-primary bg-transparent"
                  onClick={() => window.open(lookup.url, '_blank', 'noopener,noreferrer')}
                  title={t('packet_lookup_sender_title', { name: lookup.name })}
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  {t('packet_lookup_sender_label', { name: lookup.name })}
                </Button>
              ))}
            </div>
          ) : null}
        </section>

        <section
          className={cn(
            'grid gap-2 lg:grid-cols-1',
            inspection.decoded?.transportCodes
              ? 'sm:grid-cols-2 xl:grid-cols-4'
              : 'sm:grid-cols-3 xl:grid-cols-3'
          )}
        >
          <CompactMetaCard
            label={t('packet_meta_label_packet')}
            primary={t('packet_bytes_status', {
              count: packet.data.length / 2,
              status: isDamaged(packet)
                ? t('packet_status_damaged')
                : packetIsDecrypted
                  ? t('settings_statistics_decrypted_label')
                  : inspection.summary.notEncrypted
                    ? t('packet_status_not_encrypted')
                    : t('packet_status_encrypted'),
            })}
            secondary={
              t('packet_storage_number', { id: packet.id }) +
              (packet.observation_id !== undefined
                ? t('packet_observation_number_suffix', { id: packet.observation_id })
                : '')
            }
          />
          <CompactMetaCard
            label={t('settings_fanout_transport_label')}
            primary={`${inspection.routeTypeName} · ${inspection.payloadTypeName}`}
            secondary={`${inspection.payloadVersionName} · ${formatPathMode(inspection.decoded?.pathHashSize, inspection.pathTokens.length, t)}`}
          />
          {inspection.decoded?.transportCodes ? (
            <CompactMetaCard
              label={t('packet_meta_label_scope')}
              primary={packet.region ? packet.region : t('packet_region_regional_fallback')}
              secondary={
                packet.region
                  ? formatTransportCodes(inspection.decoded.transportCodes)
                  : `${formatTransportCodes(inspection.decoded.transportCodes)}${t('packet_region_unknown_suffix')}`
              }
            />
          ) : null}
          {(() => {
            const sig = formatSignal(packet, t, signalOverride);
            return (
              <div className="rounded-lg border border-border/70 bg-card/70 p-2.5">
                <div className="text-micro uppercase tracking-wider text-muted-foreground">
                  {sig.label}
                </div>
                {sig.lines.map((line, i) => (
                  <div
                    key={i}
                    className={`${i === 0 ? 'mt-1' : 'mt-0.5'} text-sm font-medium leading-tight text-foreground`}
                  >
                    {line}
                  </div>
                ))}
              </div>
            );
          })()}
        </section>
      </div>

      {inspection.validationErrors.length > 0 ? (
        <div className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-2.5">
          <div className="text-sm font-semibold text-foreground">
            {t('packet_validation_notes_heading')}
          </div>
          <div className="mt-1.5 space-y-1 text-sm text-foreground">
            {inspection.validationErrors.map((error) => (
              <div key={error}>{error}</div>
            ))}
          </div>
        </div>
      ) : null}

      <PacketBytesView
        packetHex={packet.data}
        inspection={inspection}
        contacts={contacts}
        action={
          !viewOnly && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void copyText(packet.data).then(
                  () => {
                    toast.success(t('toast_packet_hex_copied'));
                  },
                  () => {}
                );
              }}
            >
              {t('packet_copy_button')}
            </Button>
          )
        }
      >
        {!isDamaged(packet) && !viewOnly && <PacketWhoHeard packetHex={packet.data} />}
        {!isDamaged(packet) && packet.id > 0 && (
          <LanReports packetHex={packet.data} title={t('lan_pkt_also_reported_by')} />
        )}
      </PacketBytesView>
    </div>
  );
}

/**
 * The paste-a-hex-string inspector body, shared by the modal dialog and the
 * standalone Analyze Packet tool view. Owns its own textarea state, so it resets
 * whenever it is unmounted (the dialog unmounts its content when closed).
 */
export function RawPacketPasteInspector({ channels }: { channels: Channel[] }) {
  const t = useT();
  const [packetInput, setPacketInput] = useState('');

  const normalizedPacketInput = useMemo(() => normalizePacketHex(packetInput), [packetInput]);
  const packetInputError = useMemo(
    () => (normalizedPacketInput.length > 0 ? validatePacketHex(normalizedPacketInput, t) : null),
    [normalizedPacketInput, t]
  );
  const analyzedPacket = useMemo(
    () =>
      normalizedPacketInput.length > 0 && packetInputError === null
        ? buildPastedRawPacket(normalizedPacketInput)
        : null,
    [normalizedPacketInput, packetInputError]
  );

  return (
    <>
      <div className="border-b border-border px-4 py-3 pr-14">
        <div className="flex flex-col gap-3">
          <label className="text-sm font-medium text-foreground" htmlFor="raw-packet-input">
            {t('packet_hex_input_label')}
          </label>
          <Textarea
            id="raw-packet-input"
            value={packetInput}
            onChange={(event) => setPacketInput(event.target.value)}
            placeholder={t('packet_hex_input_placeholder')}
            className="min-h-14 font-mono text-foreground outline-hidden transition-colors"
            spellCheck={false}
          />
          {packetInputError ? (
            <div className="text-sm text-destructive">{packetInputError}</div>
          ) : null}
        </div>
      </div>
      {analyzedPacket ? (
        <RawPacketInspectionPanel packet={analyzedPacket} channels={channels} />
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {t('packet_paste_prompt')}
        </div>
      )}
    </>
  );
}

export function RawPacketInspectorDialog({
  open,
  onOpenChange,
  channels,
  source,
  title,
  description,
  notice,
  signalOverride,
  contacts,
  analyzerSites,
  viewOnly,
  container,
}: RawPacketInspectorDialogProps) {
  let body: ReactNode;
  if (source.kind === 'packet') {
    body = (
      <RawPacketInspectionPanel
        packet={source.packet}
        channels={channels}
        signalOverride={signalOverride}
        contacts={contacts}
        analyzerSites={analyzerSites}
        viewOnly={viewOnly}
      />
    );
  } else if (source.kind === 'paste') {
    body = <RawPacketPasteInspector channels={channels} />;
  } else if (source.kind === 'loading') {
    body = (
      <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
        {source.message}
      </div>
    );
  } else {
    body = (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-xl rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-foreground">
          {source.message}
        </div>
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        container={container}
        size="full"
        className="flex h-[92dvh] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="border-b border-border px-5 py-3">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{description}</DialogDescription>
        </DialogHeader>
        {notice ? (
          <div className="border-b border-border px-3 py-3 text-sm text-foreground">
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
              {notice}
            </div>
          </div>
        ) : null}
        {body}
      </DialogContent>
    </Dialog>
  );
}

export function RawPacketDetailModal({ packet, channels, onClose }: RawPacketDetailModalProps) {
  const t = useT();
  if (!packet) {
    return null;
  }

  return (
    <RawPacketInspectorDialog
      open={packet !== null}
      onOpenChange={(isOpen) => !isOpen && onClose()}
      channels={channels}
      source={{ kind: 'packet', packet }}
      title={t('packet_details_title')}
      description={t('packet_details_description')}
    />
  );
}
