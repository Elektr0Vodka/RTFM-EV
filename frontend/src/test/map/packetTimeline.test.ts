import { describe, expect, it, vi } from 'vitest';
import { PayloadType, RouteType } from '@michaelhart/meshcore-decoder';

import {
  buildPacketNetworkContext,
  createPacketNetworkState,
  ingestPacketIntoPacketNetwork,
  type PacketNetworkContext,
} from '../../networkGraph/packetNetworkGraph';
import { createPacketTimeline, type CoordResolver } from '../../map/packets/packetTimeline';
import type { PacketMarkColors } from '../../utils/packetMarkColors';
import { PULSE_MS, LINK_DIM_MS } from '../../map/packets/packetAnimMath';
import type { Contact, RadioConfig, RawPacket } from '../../types';

const { packetFixtures } = vi.hoisted(() => ({
  packetFixtures: new Map<string, unknown>(),
}));

vi.mock('../../utils/visualizerUtils', async () => {
  const actual = await vi.importActual<typeof import('../../utils/visualizerUtils')>(
    '../../utils/visualizerUtils'
  );
  return {
    ...actual,
    parsePacket: vi.fn(
      (hexData: string) => packetFixtures.get(hexData) ?? actual.parsePacket(hexData)
    ),
  };
});

const SELF_KEY = 'ffffffffffff0000000000000000000000000000000000000000000000000000';
const ALICE_KEY = 'aaaaaaaaaaaa0000000000000000000000000000000000000000000000000000';

packetFixtures.set('dm-direct', {
  payloadType: PayloadType.TextMessage,
  routeType: RouteType.Flood,
  messageHash: 'dm-direct',
  pathBytes: [],
  srcHash: 'aaaaaaaaaaaa',
  dstHash: 'ffffffffffff',
  advertPubkey: null,
  groupTextSender: null,
  anonRequestPubkey: null,
});

packetFixtures.set('dm-relay', {
  payloadType: PayloadType.TextMessage,
  routeType: RouteType.Flood,
  messageHash: 'dm-relay',
  pathBytes: ['32'],
  srcHash: 'aaaaaaaaaaaa',
  dstHash: 'ffffffffffff',
  advertPubkey: null,
  groupTextSender: null,
  anonRequestPubkey: null,
});

packetFixtures.set('dm-gap', {
  ...(packetFixtures.get('dm-relay') as object),
  messageHash: 'dm-gap',
  pathBytes: ['11', '22', '33', '44'],
});

function createConfig(): RadioConfig {
  return {
    public_key: SELF_KEY,
    name: 'Me',
    lat: 0,
    lon: 0,
    tx_power: 0,
    max_tx_power: 0,
    radio: { freq: 0, bw: 0, sf: 0, cr: 0 },
    path_hash_mode: 0,
    path_hash_mode_supported: true,
    advert_location_source: 'off',
  };
}

function createContact(publicKey: string, name: string): Contact {
  return {
    public_key: publicKey,
    name,
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: 0,
    direct_path_hash_mode: 0,
    route_override_path: null,
    route_override_len: null,
    route_override_hash_mode: null,
    last_advert: null,
    lat: null,
    lon: null,
    last_seen: null,
    on_radio: false,
    favorite: false,
    radio_policy: 'auto',
    last_contacted: null,
    last_read_at: null,
    first_seen: null,
  };
}

function createPacket(data: string): RawPacket {
  return {
    id: 1,
    observation_id: 1,
    timestamp: 1_700_000_000,
    data,
    payload_type: 'TEXT',
    snr: null,
    rssi: null,
    decrypted: false,
    decrypted_info: null,
  };
}

function makeContext(): PacketNetworkContext {
  return buildPacketNetworkContext({
    contacts: [createContact(ALICE_KEY, 'Alice')],
    config: createConfig(),
    repeaterAdvertPaths: [],
    splitAmbiguousByTraffic: false,
    useAdvertPathHints: false,
  });
}

/** Probe the real graph to learn the node ids for a fixture. */
function probePath(data: string): string[] {
  const state = createPacketNetworkState('Me');
  const r = ingestPacketIntoPacketNetwork(state, makeContext(), createPacket(data));
  return r?.canonicalPath ?? [];
}

describe('packetTimeline', () => {
  const directPath = probePath('dm-direct');
  const relayPath = probePath('dm-relay');
  const srcId = directPath[0];
  const SELF: [number, number] = [5, 52];
  const SRC: [number, number] = [6, 53];
  const resolveCoord: CoordResolver = (id) => {
    if (id === 'self') return { lat: SELF[1], lon: SELF[0] };
    if (id === srcId) return { lat: SRC[1], lon: SRC[0] };
    return undefined; // relay + unknowns unresolved
  };

  let typeColors: PacketMarkColors = {
    AD: '#000001',
    GT: '#000002',
    DM: '#000003',
    ACK: '#000004',
    RQ: '#000005',
    RS: '#000006',
    '?': '#000007',
  };

  function makeTimeline() {
    return createPacketTimeline({
      resolveCoord,
      getContext: makeContext,
      getTypeColors: () => typeColors,
      state: createPacketNetworkState('Me'),
    });
  }

  it('colours new arcs with the signal stops it is given', () => {
    const tl = createPacketTimeline({
      resolveCoord,
      getContext: makeContext,
      getTypeColors: () => typeColors,
      state: createPacketNetworkState('Me'),
      getSignalColors: () => ({ bad: '#010203', mid: '#040506', good: '#0a0b0c' }),
    });
    tl.ingest([{ ...createPacket('dm-direct'), snr: 12 }]);
    const { maxMs } = tl.range();
    expect(tl.stateAsOf(maxMs).arcs[0].color).toEqual([10, 11, 12]);
  });

  it('colours packets by type, also the ones on their way when a colour changes', () => {
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-direct')]);
    const { maxMs } = tl.range();
    const colors = () => [
      tl.stateAsOf(maxMs + PULSE_MS / 2).pulses[0].color,
      tl.stateAsOf(maxMs).glows[0].color,
    ];
    const was = typeColors;
    expect(colors()).toEqual([
      [0, 0, 3],
      [0, 0, 3],
    ]);
    typeColors = { ...was, DM: '#0a0b0c' };
    expect(colors()).toEqual([
      [10, 11, 12],
      [10, 11, 12],
    ]);
    typeColors = was;
  });

  it('resolves a direct packet to one witnessed arc with pulse and glow', () => {
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-direct')]);
    const { minMs, maxMs } = tl.range();
    expect(minMs).toBe(maxMs);
    const heardMs = maxMs;

    const now = tl.stateAsOf(heardMs);
    expect(now.arcs).toHaveLength(1);
    expect(now.arcs[0].witnessed).toBe(true);
    expect(now.arcs[0].opacity).toBe(1);
    expect(now.arcs[0].color).toEqual([150, 150, 150]); // null snr -> neutral
    expect(now.glows).toHaveLength(1);
    expect(now.glows[0].intensity).toBeCloseTo(1, 5);
    expect(now.pulses).toHaveLength(0); // p=0 at exactly heardMs

    const mid = tl.stateAsOf(heardMs + PULSE_MS / 2);
    expect(mid.pulses).toHaveLength(1);
    expect(mid.pulses[0].color).toHaveLength(3);

    const old = tl.stateAsOf(heardMs + LINK_DIM_MS + 1);
    expect(old.arcs).toHaveLength(0);
    expect(old.glows).toHaveLength(0);
    expect(old.pulses).toHaveLength(0);
  });

  it('honours a custom arc fade-out time', () => {
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-direct')]);
    const heardMs = tl.range().maxMs;
    const fadeMs = 60_000;
    // Full for the first 1/15 (4s), fading after, gone at fadeMs.
    expect(tl.stateAsOf(heardMs + 3_000, { fadeMs }).arcs[0].opacity).toBe(1);
    const mid = tl.stateAsOf(heardMs + 30_000, { fadeMs }).arcs[0].opacity;
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.15);
    expect(tl.stateAsOf(heardMs + fadeMs + 1, { fadeMs }).arcs).toHaveLength(0);
    // The same age is still full opacity under the default 15 min lifetime.
    expect(tl.stateAsOf(heardMs + 30_000).arcs[0].opacity).toBe(1);
  });

  it('dedupes repeated ingests of the same observation', () => {
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-direct')]);
    tl.ingest([createPacket('dm-direct')]);
    const heardMs = tl.range().maxMs;
    expect(tl.stateAsOf(heardMs).arcs).toHaveLength(1);
  });

  it('draws nothing over a relay without a known place', () => {
    expect(relayPath.length).toBeGreaterThanOrEqual(3); // source -> relay -> self
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-relay')]);
    const heardMs = tl.range().maxMs;
    // The radio heard the relay, not the source: no line between those two.
    expect(tl.stateAsOf(heardMs).arcs).toEqual([]);
    expect(tl.stateAsOf(heardMs + PULSE_MS / 2).pulses).toEqual([]);
  });

  it('draws the hops it knows, up to the gap and after it', () => {
    const at: Record<string, [number, number]> = {
      aaaaaaaaaaaa: [6, 53],
      '?11': [6.1, 53.1],
      '?33': [5.2, 52.2],
      '?44': [5.1, 52.1],
      self: SELF,
    };
    const tl = createPacketTimeline({
      resolveCoord: (id) => at[id] && { lon: at[id][0], lat: at[id][1] },
      getContext: makeContext,
      getTypeColors: () => typeColors,
      state: createPacketNetworkState('Me'),
    });
    expect(probePath('dm-gap')).toEqual(['aaaaaaaaaaaa', '?11', '?22', '?33', '?44', 'self']);
    tl.ingest([createPacket('dm-gap')]);
    const arcs = tl.stateAsOf(tl.range().maxMs).arcs;
    expect(arcs.map((a) => [a.s.slice(0, 2), a.t.slice(0, 2), a.witnessed])).toEqual([
      [at.aaaaaaaaaaaa, at['?11'], false],
      [at['?33'], at['?44'], false],
      [at['?44'], SELF, true],
    ]);
  });

  it('lifts arc ends, pulses and glows to the height at each node', () => {
    const tl = makeTimeline();
    tl.ingest([createPacket('dm-direct')]);
    const heardMs = tl.range().maxMs;
    const base = tl.stateAsOf(heardMs);
    const [s, t] = [base.arcs[0].s, base.arcs[0].t];
    const heightAt = (lon: number, lat: number) =>
      lon === s[0] && lat === s[1] ? 20 : lon === t[0] && lat === t[1] ? 8 : 0;

    const lifted = tl.stateAsOf(heardMs, { heightAt });
    expect(lifted.arcs[0].s).toEqual([s[0], s[1], 20]);
    expect(lifted.arcs[0].t).toEqual([t[0], t[1], 8]);
    const glow = lifted.glows[0].pos;
    expect(glow[2]).toBe(heightAt(glow[0], glow[1]));

    // Mid-flight the pulse rides the same bow, raised by the interpolated ends.
    const mid = tl.stateAsOf(heardMs + PULSE_MS / 2);
    const midLifted = tl.stateAsOf(heardMs + PULSE_MS / 2, { heightAt });
    expect(midLifted.pulses[0].pos[2]).toBeCloseTo(mid.pulses[0].pos[2] + (20 + 8) / 2, 6);
  });
});
