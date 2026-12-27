import { describe, expect, it } from 'vitest';
import { PayloadType, RouteType } from '@michaelhart/meshcore-decoder';

import {
  buildPacketNetworkContext,
  createPacketNetworkState,
  ingestPacketIntoPacketNetwork,
  provesTravelledPath,
} from '../networkGraph/packetNetworkGraph';
import { createPacketTimeline } from '../map/packets/packetTimeline';
import type { Contact, RadioConfig, RawPacket } from '../types';
import { BASEMAP_GROUND, readPacketMarkColors } from '../utils/packetMarkColors';
import { parsePacket } from '../utils/visualizerUtils';
import { REAL_ADVERT, REAL_ADVERT_KEY } from './wardrive/decodeVectors';

// Real frames, read by the real decoder: header, [transport codes], path length,
// path, payload. The path says "aa, then bb", with one byte per relay.
const FRESH = '0102'.padEnd(36, '1');
const PAYLOADS: Record<number, string> = {
  [PayloadType.Request]: `ddee${FRESH}`,
  [PayloadType.Response]: `ddee${FRESH}`,
  [PayloadType.TextMessage]: `ddee${FRESH}`,
  [PayloadType.Ack]: '01020304',
  [PayloadType.Advert]: 'ee'.repeat(32) + '00000001' + '22'.repeat(64) + '0141',
  [PayloadType.GroupText]: `11${FRESH}`,
  [PayloadType.GroupData]: `11${FRESH}`,
  [PayloadType.AnonRequest]: 'dd' + 'ee'.repeat(32) + FRESH,
  [PayloadType.Path]: `ddee${FRESH}`,
  [PayloadType.Multipart]: '0301020304',
  [PayloadType.Control]: '8001020304',
  [PayloadType.RawCustom]: '01020304',
};
const hex = (n: number) => n.toString(16).padStart(2, '0');
function frame(payloadType: number, routeType: number, relays = ['aa', 'bb']): string {
  const codes =
    routeType === RouteType.TransportFlood || routeType === RouteType.TransportDirect
      ? '01020304'
      : '';
  return (
    hex((payloadType << 2) | routeType) +
    codes +
    hex(relays.length) +
    relays.join('') +
    PAYLOADS[payloadType]
  );
}
// A trace names its planned relays in the payload; its path holds one SNR per hop done.
const trace = (snrs: string[]) =>
  hex((PayloadType.Trace << 2) | RouteType.Direct) +
  hex(snrs.length) +
  snrs.join('') +
  '010203040000000000aabbcc';

const key = (prefix: string) => prefix.padEnd(64, '0');
const contacts = [
  { public_key: key('aa1111111111'), name: 'Relay A', type: 2, lat: 52, lon: 5 },
  { public_key: key('bb2222222222'), name: 'Relay B', type: 2, lat: 52.1, lon: 5.1 },
  { public_key: key('cc3333333333'), name: 'Relay C', type: 2, lat: 52.2, lon: 5.2 },
  { public_key: REAL_ADVERT_KEY, name: 'Beacon', type: 2, lat: 52.4, lon: 5.4 },
  { public_key: 'ee'.repeat(32), name: 'Far friend', type: 1, lat: 52.3, lon: 5.3 },
] as unknown as Contact[];
const context = buildPacketNetworkContext({
  contacts,
  config: { public_key: key('f0f0f0f0f0f0'), name: 'Me' } as unknown as RadioConfig,
  repeaterAdvertPaths: [],
  splitAmbiguousByTraffic: false,
  useAdvertPathHints: false,
});
const packet = (data: string): RawPacket =>
  ({ id: 1, observation_id: 1, timestamp: 1_700_000_000, data }) as unknown as RawPacket;

function linksOf(data: string): string[] {
  const state = createPacketNetworkState('Me');
  ingestPacketIntoPacketNetwork(state, context, packet(data));
  const name = (id: string) => state.nodes.get(id)?.name ?? id;
  return [...state.links.values()].map((l) => `${name(l.sourceId)} > ${name(l.targetId)}`);
}

const RELAYED = ['Relay A > Relay B', 'Relay B > Me'];
const FLOODED: Array<[string, number, string[]]> = [
  ['request', PayloadType.Request, RELAYED],
  ['response', PayloadType.Response, RELAYED],
  ['direct message', PayloadType.TextMessage, ['Far friend > Relay A', ...RELAYED]],
  ['acknowledgment', PayloadType.Ack, RELAYED],
  ['advert', PayloadType.Advert, ['Far friend > Relay A', ...RELAYED]],
  ['channel message', PayloadType.GroupText, RELAYED],
  ['channel data', PayloadType.GroupData, RELAYED],
  ['anonymous request', PayloadType.AnonRequest, ['Far friend > Relay A', ...RELAYED]],
  ['returned path', PayloadType.Path, RELAYED],
];

describe('which packets prove a link', () => {
  describe.each(FLOODED)('%s', (_name, type, links) => {
    it.each([RouteType.Flood, RouteType.TransportFlood])(
      'flooded (route type %i): every relay added its own code, so each hop was travelled',
      (route) => {
        expect(parsePacket(frame(type, route))?.payloadType).toBe(type);
        expect(linksOf(frame(type, route))).toEqual(links);
      }
    );

    it.each([RouteType.Direct, RouteType.TransportDirect])(
      'direct (route type %i): the path is what is still to come, so it proves nothing',
      (route) => {
        expect(linksOf(frame(type, route))).toEqual([]);
        const own = type === PayloadType.Advert && route === RouteType.Direct;
        expect(linksOf(frame(type, route, []))).toEqual(own ? ['Far friend > Me'] : []);
      }
    );
  });

  it('a local advert was heard from its sender, a shared one was not', () => {
    // A node's own (`sendZeroHop`): direct, nothing in the path, no transport codes.
    expect(linksOf(frame(PayloadType.Advert, RouteType.Direct, []))).toEqual(['Far friend > Me']);
    // Somebody else's, passed on with Share: transport codes 0,0.
    const shared = '13' + '00000000' + '00' + PAYLOADS[PayloadType.Advert];
    expect(parsePacket(shared)?.advertPubkey?.toLowerCase()).toBe('ee'.repeat(32));
    expect(linksOf(shared)).toEqual([]);
  });

  describe('the local advert of a repeater, as heard on air', () => {
    // The same signed advert as a companion sends it on with Share: only the
    // route changes, with codes 0,0 (`shareContactZeroHop`).
    const shared = '13' + '00000000' + REAL_ADVERT.slice(2);

    it('is direct with an empty path, and links the repeater to my radio', () => {
      expect(parsePacket(REAL_ADVERT)).toMatchObject({
        payloadType: PayloadType.Advert,
        routeType: RouteType.Direct,
        pathBytes: [],
      });
      expect(linksOf(REAL_ADVERT)).toEqual(['Beacon > Me']);
    });

    it('gives no link when somebody else shared it', () => {
      const parsed = parsePacket(shared);
      expect(parsed).toMatchObject({ routeType: RouteType.TransportDirect, pathBytes: [] });
      expect(parsed?.advertPubkey?.toLowerCase()).toBe(REAL_ADVERT_KEY);
      expect(linksOf(shared)).toEqual([]);
    });
  });

  it('a flooded packet without relays was heard from its sender', () => {
    expect(linksOf(frame(PayloadType.Advert, RouteType.Flood, []))).toEqual(['Far friend > Me']);
  });

  it.each([[[]], [['14']], [['14', '20', '08']]])('a trace with SNRs %j proves nothing', (snrs) => {
    expect(parsePacket(trace(snrs))?.payloadType).toBe(PayloadType.Trace);
    expect(linksOf(trace(snrs))).toEqual([]);
  });

  it.each([PayloadType.Multipart, PayloadType.Control, PayloadType.RawCustom, PayloadType.Trace])(
    'payload type %i is never flooded on by a relay, whatever its header says',
    (payloadType) => {
      expect(provesTravelledPath({ payloadType, routeType: RouteType.Flood, pathBytes: [] })).toBe(
        false
      );
    }
  );

  it('the packet lines of the Node Map follow the same rule', () => {
    const places = new Map(contacts.map((c) => [c.public_key.slice(0, 12), c]));
    const arcs = (data: string) => {
      const timeline = createPacketTimeline({
        state: createPacketNetworkState('Me'),
        getTypeColors: () => readPacketMarkColors(BASEMAP_GROUND.dark, 'dark'),
        getContext: () => context,
        resolveCoord: (id) => {
          const c = places.get(id);
          return id === 'self' ? { lat: 51.9, lon: 4.9 } : c && { lat: c.lat!, lon: c.lon! };
        },
      });
      timeline.ingest([packet(data)]);
      return timeline.stateAsOf(1_700_000_000_000).arcs.length;
    };
    expect(arcs(frame(PayloadType.TextMessage, RouteType.Flood))).toBe(3);
    expect(arcs(frame(PayloadType.TextMessage, RouteType.Direct))).toBe(0);
    expect(arcs(trace(['14']))).toBe(0);
  });
});
