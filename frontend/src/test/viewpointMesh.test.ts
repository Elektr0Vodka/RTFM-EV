import { globSync, readFileSync } from 'node:fs';
import { resolve as path } from 'node:path';
import { describe, expect, it } from 'vitest';

import { linkFeatures, mapLabel, nodeFeatures } from '../components/viewpoint/viewpointMapData';
import {
  byStrength,
  endResolver,
  isPlaced,
  mergeLinks,
  mergeNodes,
  neighboursOf,
  type OwnNode,
} from '../utils/viewpointMesh';
import { ATTIC, SHED, lanLink, lanNode } from './viewpointFixtures';

const HILL = `b1c2d3${'0'.repeat(58)}`;
const LAKE = `b1ffee${'0'.repeat(58)}`;
const TOWN = `c4c4c4${'0'.repeat(58)}`;
const own = (key: string, changes: Partial<OwnNode> = {}): OwnNode => ({
  ...{ key, name: 'Ours', role: 2, lat: 51, lon: 4, heardAt: 50 },
  ...changes,
});

describe('mergeNodes', () => {
  it('has each node once, with every report, newest first', () => {
    const [node, ...rest] = mergeNodes(
      [
        lanNode(HILL, { last_seen: 100, name: 'Old', lat: 50 }),
        lanNode(HILL, { observer: SHED, last_seen: 200, name: 'New', lat: null, lon: null }),
      ],
      []
    );
    expect(rest).toEqual([]);
    expect(node).toMatchObject({ name: 'New', heard_at: 200, own: false, lat: 50 });
    expect(node.reports.map((report) => report.observer)).toEqual([SHED, ATTIC]);
    expect(node.data_source).toBe('lan_observer');
  });

  it('lets our own name and position go first, and fills what we lack', () => {
    const lan = [lanNode(HILL, { last_seen: 100 }), lanNode(LAKE, { last_seen: 10 })];
    const nodes = mergeNodes(lan, [own(HILL), own(LAKE, { name: null, lat: 0, lon: 0 })]);
    expect(nodes.map(({ name, lat, own, heard_at }) => [name, lat, own, heard_at])).toEqual([
      ['Ours', 51, true, 100],
      ['Hill', 52.1, true, 50],
    ]);
  });

  it('has no position at 0, 0', () => {
    expect(mergeNodes([lanNode(HILL, { lat: 0, lon: 0 })], []).filter(isPlaced)).toEqual([]);
  });

  it('gives nothing the shape of a contact', () => {
    expect(Object.keys(mergeNodes([], [own(HILL)])[0])).not.toContain('public_key');
  });
});

describe('endResolver', () => {
  const nodes = mergeNodes(
    [lanNode(HILL), lanNode(LAKE), lanNode(TOWN), lanNode(`d5${'1'.repeat(62)}`, { role: 1 })],
    []
  );
  const resolve = endResolver(nodes);
  it.each([
    ['c4', TOWN],
    ['b1', null], // two relays start with it
    ['b1c2', HILL],
    ['b1ffee', LAKE],
    ['d5', null], // a companion does not relay
    ['99', null],
    [ATTIC, ATTIC], // a whole key is what it says
  ])('%s', (end, key) => expect(resolve(end)).toBe(key));
});

describe('mergeLinks', () => {
  const resolve = endResolver(mergeNodes([lanNode(HILL), lanNode(TOWN)], []));

  it('has a link once, both ways and from everyone', () => {
    const { links, unknown } = mergeLinks(
      [
        lanLink('b1', 'c4', { last_seen: 10 }),
        lanLink('c4c4', 'b1c2', { observer: SHED, last_seen: 30 }),
        lanLink('b1', '77', { reports: 6 }),
      ],
      [{ a: TOWN, b: HILL, heardAt: 20 }],
      resolve
    );
    expect(unknown).toBe(6); // reports, not lines
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ a: HILL, b: TOWN, own: true, heard_at: 30, snr: null });
    expect(links[0].observers.sort()).toEqual([ATTIC, SHED]);
  });

  it('keeps the newest measured signal', () => {
    const { links } = mergeLinks(
      [
        lanLink('b1', ATTIC, { kind: 'heard', snr: 3, last_seen: 10 }),
        lanLink('b1c2', ATTIC, { kind: 'neighbour', snr: 5, last_seen: 20 }),
        lanLink('b1c2d3', 'b1', { last_seen: 20 }), // the same node: no link
      ],
      [],
      resolve
    );
    expect(links.map(({ snr }) => snr)).toEqual([5]);
  });
});

describe('neighboursOf', () => {
  it('keeps what is about this node, and says how much may not be', () => {
    const resolve = endResolver(mergeNodes([lanNode(HILL), lanNode(LAKE), lanNode(TOWN)], []));
    const { neighbours, unsure } = neighboursOf(
      HILL,
      [
        lanLink('b1c2', 'c4', { last_seen: 30 }),
        lanLink('c4c4', 'b1c2', { observer: SHED, last_seen: 20 }),
        lanLink('b1c2', SHED, { kind: 'heard', snr: 4 }),
        lanLink('b1c2', '99'),
        lanLink('b1', 'c4', { reports: 5 }), // Hill or Lake
      ],
      resolve
    );
    expect(unsure).toBe(5);
    const sorted = neighbours.sort(byStrength);
    expect(sorted[0]).toMatchObject({ id: SHED, snr: 4, measured: true, known: true });
    expect(neighbours.find(({ id }) => id === TOWN)?.observers.sort()).toEqual([ATTIC, SHED]);
    expect(neighbours.find(({ id }) => id === '99')?.known).toBe(false);
  });
});

describe('the map of a viewpoint', () => {
  // The camera decides which map pictures an outside server is asked for.
  it('is never moved by the app, and its camera is not remembered', () => {
    const folder = path(__dirname, '..');
    const moves =
      /\b(flyTo|jumpTo|easeTo|panTo|panBy|setCenter|setZoom|fit(Bounds|Screen\w+|Points)|writeLastView|MiniMap)\b/;
    const files = globSync('{components/viewpoint/*,map/layers/viewpointLayer.ts}', {
      cwd: folder,
    });
    expect(files.map((file) => file.replace(/\\/g, '/'))).toContain(
      'components/viewpoint/ViewpointMap.tsx'
    );
    const moving = files.filter((file) => moves.test(readFileSync(path(folder, file), 'utf8')));
    expect(moving).toEqual([]);
  });

  it('asks for no letters of another script', () => {
    expect(mapLabel('Café 🏔 Heuvel', HILL)).toBe('Café  Heuvel');
    expect(mapLabel('Гора', HILL)).toBe('B1C2D3');
    expect(mapLabel(null, HILL)).toBe('B1C2D3');
  });

  it('marks what our own radio does not have, only when it takes part', () => {
    const nodes = mergeNodes([lanNode(HILL), lanNode(TOWN)], [own(HILL)]).filter(isPlaced);
    const extra = (ownRadio: boolean) =>
      Object.fromEntries(
        nodeFeatures(nodes, 100, ownRadio).features.map((f) => [
          f.properties.id,
          f.properties.extra,
        ])
      );
    expect(extra(true)).toEqual({ [HILL]: false, [TOWN]: true });
    expect(extra(false)).toEqual({ [HILL]: false, [TOWN]: false });
    // The layers read this name; with another one the ring falls behind its node.
    const relay = nodeFeatures(nodes, 100, true).features.map((f) => f.properties.repeater);
    expect(relay).toEqual([true, true]);
    const placed = new Map(nodes.map((node) => [node.node_key, node]));
    const resolve = endResolver(nodes);
    const { links } = mergeLinks([lanLink('b1', 'c4'), lanLink('c4', ATTIC)], [], resolve);
    const drawn = linkFeatures(links, placed, true).features;
    expect(drawn.map(({ properties }) => properties)).toEqual([{ a: HILL, b: TOWN, extra: true }]);
  });
});
