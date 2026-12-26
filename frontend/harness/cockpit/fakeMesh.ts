import type {
  CockpitContext,
  CockpitEvent,
  CockpitSource,
  HeardPacket,
} from '../../src/cockpit/cockpitRuntime';
import type { ChatMessageLike } from '../../src/cockpit/data/chatModel';
import { EMPTY_RADIO } from '../../src/cockpit/data/cockpitState';
import { packetBrightness, type PacketKind } from '../../src/cockpit/data/packetKinds';
import type { LatLon, ScopeNode } from '../../src/cockpit/data/scopeModel';

/**
 * A mesh that does not exist: made-up nodes at made-up places in the middle of
 * an ocean, made-up people and made-up messages. Nothing here comes from a real
 * install, so pictures taken of the preview can be shown to anyone.
 */

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FAKE_OWN: LatLon = { lat: 10.42, lon: -35.18 };
export const FAKE_OWN_KEY = 'e0e0e0e0';

const REPEATERS = [
  'Dune Relay',
  'Harbour Mast',
  'Old Mill',
  'Kite Hill',
  'Lantern Rock',
  'Saltmarsh',
  'Greywater',
  'Fennel Top',
  'Quarry Edge',
  'North Buoy',
  'Pier Seven',
  'Windbreak',
  'Copper Ridge',
  'Low Meadow',
];
const PEOPLE = [
  'Mara',
  'Tobi',
  'Ilse',
  'Joram',
  'Fenna',
  'Quill',
  'Bram V',
  'Noor',
  'Sepp',
  'Lotte',
  'Hask',
  'Wren',
  'Okke',
  'Dieuwke',
  'Pim',
  'Runa',
  'Teun',
  'Yara',
];
const ROOMS = ['Orchard Room', 'Tide Table'];
const SENSORS = ['Weir Sensor', 'Roof Station', 'Greenhouse'];

const LINES = [
  'antenna is up again, try now',
  'copy that, 3 hops from the pier',
  'anyone near Kite Hill today?',
  'new node on the ridge, solar',
  'battery at 3.9 V after the night',
  'testing from the old mill',
  'good morning mesh',
  'signal is much better since the move',
  'who put a repeater on the buoy',
  'range test at noon, listen in',
];

export interface FakeMeshOptions {
  /** No own position: every node sits on the direction-unknown arc. */
  noPosition?: boolean;
  seed?: number;
}

export class FakeMesh implements CockpitSource {
  private readonly random: () => number;
  private readonly packetHandlers = new Set<(packet: HeardPacket) => void>();
  private readonly eventHandlers = new Set<(event: CockpitEvent) => void>();
  private readonly nodes: ScopeNode[] = [];
  private readonly hops = new Map<string, number>();
  private readonly guessed = new Map<string, LatLon>();
  private timer = 0;
  private chatTimer = 0;
  private nextMessageId = 1;
  private connected = true;
  private lostAt: number | null = null;
  /** Packets a second. */
  rate = 0.9;

  constructor(private readonly options: FakeMeshOptions = {}) {
    this.random = mulberry32(options.seed ?? 20261225);
    const now = Date.now() / 1000;
    const place = (maxKm: number): LatLon => {
      const angle = this.random() * Math.PI * 2;
      const km = 2 + this.random() ** 0.8 * maxKm;
      return {
        lat: FAKE_OWN.lat + (Math.cos(angle) * km) / 111,
        lon:
          FAKE_OWN.lon + (Math.sin(angle) * km) / (111 * Math.cos((FAKE_OWN.lat * Math.PI) / 180)),
      };
    };
    const add = (name: string, type: number, index: number, located: number, guess = 0) => {
      const key = `${type.toString(16)}${index.toString(16).padStart(2, '0')}c0de${index
        .toString(16)
        .padStart(2, '0')}`;
      const roll = this.random();
      const position = roll < located ? place(type === 2 ? 46 : 24) : null;
      const hops = Math.floor(this.random() ** 1.6 * 4.4);
      this.nodes.push({
        key,
        name,
        lat: position?.lat ?? null,
        lon: position?.lon ?? null,
        lastSeen: now - Math.floor(this.random() ** 2 * 20 * 3600),
        firstSeen: now - 86400 * (3 + Math.floor(this.random() * 200)),
        type,
      });
      if (this.random() < 0.86) this.hops.set(key, hops);
      if (!position && roll < located + guess) this.guessed.set(key, place(18));
    };
    REPEATERS.forEach((name, i) => add(name, 2, i, 0.95));
    PEOPLE.forEach((name, i) => add(name, 1, i, 0.45, 0.25));
    ROOMS.forEach((name, i) => add(name, 3, i, 1));
    SENSORS.forEach((name, i) => add(name, 4, i, 0.7));
    // Two that were first seen just now, so the scope has something lit.
    this.nodes[3].firstSeen = now - 40;
    this.nodes[3].lastSeen = now - 20;
    this.nodes[17].firstSeen = now - 190;
    this.nodes[17].lastSeen = now - 60;
  }

  onPacket(handler: (packet: HeardPacket) => void): () => void {
    this.packetHandlers.add(handler);
    return () => this.packetHandlers.delete(handler);
  }

  onEvent(handler: (event: CockpitEvent) => void): () => void {
    this.eventHandlers.add(handler);
    return () => this.eventHandlers.delete(handler);
  }

  emit(event: CockpitEvent): void {
    for (const handler of this.eventHandlers) handler(event);
  }

  /** What the app would hand the cockpit. */
  context(): CockpitContext {
    const now = Date.now() / 1000;
    return {
      nodes: this.nodes,
      own: this.options.noPosition ? null : FAKE_OWN,
      ownKey: FAKE_OWN_KEY,
      hops: this.hops,
      guessed: this.guessed,
      radio: this.connected
        ? {
            connected: true,
            lostForS: null,
            noiseFloor: -112,
            rssi: -87,
            snr: 8.5,
            txShare: 0.014,
            rxShare: 0.083,
            batteryV: 4.02,
            upForS: 3 * 86400 + 4 * 3600,
          }
        : { ...EMPTY_RADIO, connected: false, lostForS: this.lostAt ? now - this.lostAt : 0 },
      chat: {
        blockedKeys: new Set(),
        blockedNames: new Set(),
        mutedChannels: new Set(),
        channelNames: new Map([
          ['ch-ridge', 'ridge'],
          ['ch-harbour', 'harbour'],
        ]),
        contactNames: new Map(
          this.nodes.filter((n) => n.type === 1).map((n) => [n.key, n.name ?? ''])
        ),
      },
      counts: { channels: 7, direct: 2, mention: false },
    };
  }

  setConnected(connected: boolean): void {
    this.connected = connected;
    this.lostAt = connected ? null : Date.now() / 1000 - 185;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  /** One packet, of a kind picked the way a real mesh divides them. */
  packet(kindOverride?: PacketKind): void {
    if (!this.connected) return;
    const roll = this.random();
    const kind: PacketKind =
      kindOverride ??
      (roll < 0.44
        ? 'advert'
        : roll < 0.7
          ? 'channel'
          : roll < 0.8
            ? 'direct'
            : roll < 0.88
              ? 'request'
              : 'other');
    const node = this.nodes[Math.floor(this.random() * this.nodes.length)];
    const snr = -14 + this.random() * 24;
    const rssi = -118 + this.random() * 50;
    node.lastSeen = Date.now() / 1000;
    const packet: HeardPacket = {
      kind,
      brightness: packetBrightness(snr, rssi),
      sourceKey: node.key,
      snr: Math.round(snr * 10) / 10,
      rssi: Math.round(rssi),
      direct: (this.hops.get(node.key) ?? 1) === 0,
    };
    for (const handler of this.packetHandlers) handler(packet);
  }

  /** A made-up message arrives. */
  message(kind: 'channel' | 'direct' = 'channel'): void {
    const people = this.nodes.filter((n) => n.type === 1);
    const person = people[Math.floor(this.random() * people.length)];
    const text = LINES[Math.floor(this.random() * LINES.length)];
    const message: ChatMessageLike =
      kind === 'channel'
        ? {
            id: this.nextMessageId++,
            type: 'CHAN',
            conversation_key: this.random() < 0.6 ? 'ch-ridge' : 'ch-harbour',
            text: `${person.name}: ${text}`,
            received_at: Date.now() / 1000,
            outgoing: false,
            sender_key: person.key,
            sender_name: person.name,
          }
        : {
            id: this.nextMessageId++,
            type: 'PRIV',
            conversation_key: person.key,
            text,
            received_at: Date.now() / 1000,
            outgoing: false,
            sender_key: person.key,
            sender_name: person.name,
          };
    this.emit({ type: 'message', message, hidden: false });
  }

  /** Run: packets at `rate`, a message now and then. */
  start(): void {
    this.stop();
    let carry = 0;
    let last = performance.now();
    this.timer = window.setInterval(() => {
      const now = performance.now();
      carry += ((now - last) / 1000) * this.rate;
      last = now;
      // Arrivals are uneven, as on air.
      while (carry >= 1) {
        carry -= 1;
        if (this.random() < 0.85) this.packet();
        else carry += 0.6;
      }
    }, 60);
    this.chatTimer = window.setInterval(() => {
      this.message(this.random() < 0.75 ? 'channel' : 'direct');
    }, 9000);
  }

  stop(): void {
    window.clearInterval(this.timer);
    window.clearInterval(this.chatTimer);
  }
}
