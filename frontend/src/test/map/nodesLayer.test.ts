import { describe, it, expect } from 'vitest';
import {
  buildNodeFeatures,
  circleRadiusExpr,
  circleColorExpr,
  createNodesLayer,
  recencyTier,
  observedIdTag,
  labelSortKey,
  nodeLabelLayout,
  LABEL_MIN_ZOOM,
  NODE_LABEL_FONT,
} from '../../map/layers/nodesLayer';
import {
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  CONTACT_TYPE_CLIENT,
  type Contact,
} from '../../types';

const now = 1_000_000; // seconds
const contact = (over: Partial<Contact>): Contact => ({
  public_key: 'aa',
  name: 'n',
  type: CONTACT_TYPE_CLIENT,
  flags: 0,
  direct_path: null,
  direct_path_len: 0,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: 52,
  lon: 5,
  last_seen: now,
  on_radio: true,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});

describe('recencyTier', () => {
  it('buckets by age', () => {
    expect(recencyTier(now, now)).toBe('recent');
    expect(recencyTier(now - 2 * 3600, now)).toBe('today');
    expect(recencyTier(now - 2 * 86400, now)).toBe('stale');
    expect(recencyTier(now - 10 * 86400, now)).toBe('old');
    expect(recencyTier(null, now)).toBe('old');
  });
});

describe('circleRadiusExpr', () => {
  it('makes repeaters larger via a case on the repeater property', () => {
    expect(circleRadiusExpr(7, 10)).toEqual(['case', ['get', 'repeater'], 10, 7]);
  });
});

describe('createNodesLayer equal sizes', () => {
  function fakeMap() {
    const layers = new Map<string, { paint: Record<string, unknown> }>();
    const sources = new Set<string>();
    const map = {
      getSource: (id: string) => (sources.has(id) ? { setData: () => {} } : undefined),
      addSource: (id: string) => sources.add(id),
      getLayer: (id: string) => layers.get(id),
      addLayer: (l: { id: string; paint?: Record<string, unknown> }) =>
        layers.set(l.id, { paint: { ...(l.paint ?? {}) } }),
      setPaintProperty: (id: string, prop: string, value: unknown) => {
        const layer = layers.get(id);
        if (layer) layer.paint[prop] = value;
      },
      on: () => {},
      getCanvas: () => ({ style: {} }),
    };
    return { map, radius: () => layers.get('rt-nodes')?.paint['circle-radius'] };
  }

  it('uses the repeater radius for all nodes when on, and restores it when off', () => {
    const { map, radius } = fakeMap();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const layer = createNodesLayer(map as any);
    layer.ensure();
    expect(radius()).toEqual(circleRadiusExpr(7, 10));
    layer.setEqualSizes(true);
    expect(radius()).toEqual(circleRadiusExpr(10, 10));
    layer.setNodeScale(2);
    expect(radius()).toEqual(circleRadiusExpr(20, 20));
    layer.setEqualSizes(false);
    expect(radius()).toEqual(circleRadiusExpr(14, 20));
  });

  it('repaints the fill when the recency colours change', () => {
    const { map } = fakeMap();
    const recency = { recent: '#010203', today: '#040506', stale: '#070809', old: '#0a0b0c' };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const layer = createNodesLayer(map as any);
    layer.ensure();
    expect(map.getLayer('rt-nodes')?.paint['circle-color']).toEqual(circleColorExpr());
    layer.setRecencyColors(recency);
    expect(map.getLayer('rt-nodes')?.paint['circle-color']).toEqual(circleColorExpr(recency));
  });
});

describe('buildNodeFeatures', () => {
  it('emits one feature per mappable contact with type/repeater/tier props', () => {
    const fc = buildNodeFeatures(
      [
        contact({ public_key: 'a', type: CONTACT_TYPE_REPEATER }),
        contact({ public_key: 'b', lat: null }),
      ],
      now
    );
    expect(fc.features).toHaveLength(1); // 'b' has no lat, dropped
    expect(fc.features[0].geometry).toEqual({ type: 'Point', coordinates: [5, 52] });
    expect(fc.features[0].properties).toMatchObject({
      id: 'a',
      type: CONTACT_TYPE_REPEATER,
      repeater: true,
      tier: 'recent',
    });
  });
});

describe('observedIdTag', () => {
  const pk = '0123456789abcdef0123456789abcdef'; // 32 hex chars

  it('sizes the tag to the observed hash width (mode+1 bytes, uppercase)', () => {
    expect(observedIdTag(pk, 0)).toBe('01'); // 1 byte  -> 2 hex
    expect(observedIdTag(pk, 1)).toBe('0123'); // 2 bytes -> 4 hex
    expect(observedIdTag(pk, 2)).toBe('012345'); // 3 bytes -> 6 hex
  });

  it('defaults unknown / out-of-range modes to 1 byte', () => {
    expect(observedIdTag(pk, -1)).toBe('01');
    expect(observedIdTag(pk, 3)).toBe('01');
    expect(observedIdTag(pk, null)).toBe('01');
    expect(observedIdTag(pk, undefined)).toBe('01');
    expect(observedIdTag(pk, 1.5)).toBe('01');
  });

  it('returns what exists when the pubkey is shorter than the width', () => {
    expect(observedIdTag('ab', 2)).toBe('AB');
  });
});

describe('buildNodeFeatures label property', () => {
  const pk = '0123456789abcdef0123456789abcdef';

  it("defaults to an empty label ('off')", () => {
    const fc = buildNodeFeatures([contact({ public_key: pk, name: 'Alice' })], now);
    expect(fc.features[0].properties.label).toBe('');
  });

  it("uses the advert name in 'name' mode, falling back to a 12-char prefix", () => {
    const named = buildNodeFeatures([contact({ public_key: pk, name: 'Alice' })], now, 'name');
    expect(named.features[0].properties.label).toBe('Alice');
    const unnamed = buildNodeFeatures([contact({ public_key: pk, name: null })], now, 'name');
    expect(unnamed.features[0].properties.label).toBe(pk.slice(0, 12));
  });

  it("uses the observed-width ID tag in 'tag' mode", () => {
    const fc = buildNodeFeatures(
      [contact({ public_key: pk, direct_path_hash_mode: 1 })],
      now,
      'tag'
    );
    expect(fc.features[0].properties.label).toBe('0123');
  });
});

describe('labelSortKey (label collision priority)', () => {
  it('ranks repeaters ahead of rooms, sensors, then companions (lower wins)', () => {
    // MapLibre places the lowest symbol-sort-key first; with text-allow-overlap
    // off, the first-placed label wins the collision. So a repeater must have a
    // strictly lower key than a nearby companion to win the cluster label.
    expect(labelSortKey(CONTACT_TYPE_REPEATER)).toBeLessThan(labelSortKey(CONTACT_TYPE_ROOM));
    expect(labelSortKey(CONTACT_TYPE_ROOM)).toBeLessThan(labelSortKey(CONTACT_TYPE_SENSOR));
    expect(labelSortKey(CONTACT_TYPE_SENSOR)).toBeLessThan(labelSortKey(CONTACT_TYPE_CLIENT));
  });

  it('gives repeaters the lowest key of all roles', () => {
    const repeater = labelSortKey(CONTACT_TYPE_REPEATER);
    for (const t of [CONTACT_TYPE_ROOM, CONTACT_TYPE_SENSOR, CONTACT_TYPE_CLIENT, 99]) {
      expect(repeater).toBeLessThan(labelSortKey(t));
    }
  });
});

describe('buildNodeFeatures sortKey property', () => {
  it('attaches the role sort key so repeaters win label collisions', () => {
    const fc = buildNodeFeatures(
      [
        contact({ public_key: 'r', type: CONTACT_TYPE_REPEATER }),
        contact({ public_key: 'c', type: CONTACT_TYPE_CLIENT }),
      ],
      now
    );
    const rep = fc.features.find((f) => f.properties.id === 'r')!;
    const cli = fc.features.find((f) => f.properties.id === 'c')!;
    expect(rep.properties.sortKey).toBe(labelSortKey(CONTACT_TYPE_REPEATER));
    expect(cli.properties.sortKey).toBe(labelSortKey(CONTACT_TYPE_CLIENT));
    expect(rep.properties.sortKey).toBeLessThan(cli.properties.sortKey);
  });
});

describe('nodeLabelLayout', () => {
  it('drives label placement priority off the per-feature sortKey', () => {
    const layout = nodeLabelLayout();
    // Sort key must reference the feature property, and overlap must stay off,
    // otherwise the sort key has no effect on which label survives a collision.
    expect(layout['symbol-sort-key']).toEqual(['get', 'sortKey']);
    expect(layout['text-allow-overlap']).toBe(false);
    expect(layout['text-font']).toBe(NODE_LABEL_FONT);
  });
});

describe('keep every label in place', () => {
  function fakeMap() {
    const layers = new Map<string, { layout: Record<string, unknown> }>();
    const sources = new Set<string>();
    const map = {
      getSource: (id: string) => (sources.has(id) ? { setData: () => {} } : undefined),
      addSource: (id: string) => sources.add(id),
      getLayer: (id: string) => layers.get(id),
      addLayer: (l: { id: string; layout?: Record<string, unknown> }) =>
        layers.set(l.id, { layout: { ...(l.layout ?? {}) } }),
      setLayoutProperty: (id: string, prop: string, value: unknown) => {
        layers.get(id)!.layout[prop] = value;
      },
      on: () => {},
      getCanvas: () => ({ style: {} }),
    };
    const dropStyle = () => {
      layers.clear();
      sources.clear();
    };
    return { map, dropStyle, layout: () => layers.get('rt-node-labels')!.layout };
  }

  it('draws every label, with the repeaters still on top', () => {
    const layout = nodeLabelLayout(true);
    expect(layout['text-allow-overlap']).toBe(true);
    // With overlap allowed MapLibre draws the HIGHEST sort key on top, so the
    // rank (repeater = 0) has to be turned around.
    expect(layout['symbol-sort-key']).toEqual(['-', ['get', 'sortKey']]);
  });

  it('switches a live layer both ways', () => {
    const { map, layout } = fakeMap();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const layer = createNodesLayer(map as any);
    layer.ensure();
    expect(layout()).toEqual(nodeLabelLayout());
    layer.setSteadyLabels(true);
    expect(layout()).toEqual(nodeLabelLayout(true));
    layer.setSteadyLabels(false);
    expect(layout()).toEqual(nodeLabelLayout());
  });

  it('is kept when another basemap drops the layers', () => {
    const { map, dropStyle, layout } = fakeMap();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const layer = createNodesLayer(map as any);
    layer.ensure();
    layer.setSteadyLabels(true);
    dropStyle();
    layer.reattach();
    expect(layout()).toEqual(nodeLabelLayout(true));
  });
});

describe('label layer config', () => {
  it('hides labels below the density zoom threshold', () => {
    expect(LABEL_MIN_ZOOM).toBe(11);
  });

  it('requests a single font, not a stack (a stack 404s on the OFM/openmaptiles glyph servers)', () => {
    // Regression guard: a multi-font text-font makes MapLibre request the
    // comma-joined stack as one glyph key, which our basemap glyph servers do
    // not serve, so node labels silently vanish on the default (Nova) basemap.
    expect(NODE_LABEL_FONT).toHaveLength(1);
    expect(NODE_LABEL_FONT[0]).toBe('Noto Sans Regular');
  });
});
