/**
 * The five kinds of packet the cockpit tells apart, and how bright one is.
 * A streak outside the window, a bar on the speed strip and a row of the
 * legend all use the same kind.
 */

export const PACKET_KINDS = ['advert', 'channel', 'direct', 'request', 'other'] as const;
export type PacketKind = (typeof PACKET_KINDS)[number];

const KIND_BY_TYPE: Readonly<Record<string, PacketKind>> = {
  ADVERT: 'advert',
  GROUPTEXT: 'channel',
  GROUPDATA: 'channel',
  TEXTMESSAGE: 'direct',
  REQUEST: 'request',
  RESPONSE: 'request',
  ANONREQUEST: 'request',
};

/** The kind of a payload type name, however it is spelled (`GROUP_TEXT`, `GroupText`). */
export function packetKindOf(payloadType: string | null | undefined): PacketKind {
  if (!payloadType) return 'other';
  return KIND_BY_TYPE[payloadType.toUpperCase().replace(/[^A-Z]/g, '')] ?? 'other';
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** The weakest and the strongest a streak is drawn. */
export const MIN_BRIGHTNESS = 0.3;
const UNKNOWN_BRIGHTNESS = 0.6;

/**
 * How bright a packet is, 0.3..1, from how well it was heard: its SNR when
 * there is one (-20 dB and worse is the weakest, +10 dB and better the
 * strongest), else its RSSI (-120 to -60 dBm). Without either it sits in the
 * middle.
 */
export function packetBrightness(snr: number | null, rssi: number | null): number {
  let level: number | null = null;
  if (typeof snr === 'number' && Number.isFinite(snr)) level = (snr + 20) / 30;
  else if (typeof rssi === 'number' && Number.isFinite(rssi)) level = (rssi + 120) / 60;
  if (level === null) return UNKNOWN_BRIGHTNESS;
  return MIN_BRIGHTNESS + (1 - MIN_BRIGHTNESS) * clamp01(level);
}

/** Packets a minute by kind over a sliding window, for the speed strip. */
export class PacketRate {
  private readonly stamps: { at: number; kind: PacketKind }[] = [];
  private head = 0;

  constructor(private readonly windowS = 60) {}

  add(kind: PacketKind, nowS: number): void {
    this.stamps.push({ at: nowS, kind });
  }

  private trim(nowS: number): void {
    while (this.head < this.stamps.length && nowS - this.stamps[this.head].at > this.windowS) {
      this.head += 1;
    }
    if (this.head > 512) {
      this.stamps.splice(0, this.head);
      this.head = 0;
    }
  }

  /** Counts over the window, scaled to one minute. */
  perMinute(nowS: number): { total: number; byKind: Record<PacketKind, number> } {
    this.trim(nowS);
    const byKind: Record<PacketKind, number> = {
      advert: 0,
      channel: 0,
      direct: 0,
      request: 0,
      other: 0,
    };
    for (let i = this.head; i < this.stamps.length; i++) byKind[this.stamps[i].kind] += 1;
    const scale = 60 / this.windowS;
    let total = 0;
    for (const kind of PACKET_KINDS) {
      byKind[kind] = Math.round(byKind[kind] * scale);
      total += byKind[kind];
    }
    return { total, byKind };
  }
}
