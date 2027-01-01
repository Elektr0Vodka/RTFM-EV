import type { Map as MlMap, ExpressionSpecification, SymbolLayerSpecification } from 'maplibre-gl';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  type Contact,
} from '../../types';

// GL node layer. Encoding preserves today's UX: fill colour by recency bucket,
// node TYPE by circle-stroke colour (a second, non-colliding encoding), and
// repeaters render larger. Ported in spirit from EU-Meshcore-Analyzer
// web/js/pages/livemap/livemap-nodes-gl.js, but the tiers/colours are RTFM's.

export type RecencyTier = 'recent' | 'today' | 'stale' | 'old';

export const NODE_RECENCY_COLORS: Record<RecencyTier, string> = {
  recent: '#06b6d4',
  today: '#2563eb',
  stale: '#f59e0b',
  old: '#64748b',
};

// Type -> stroke colour. Repeater keeps the near-white ring it has today.
export const NODE_TYPE_STROKE: Record<number, string> = {
  [CONTACT_TYPE_CLIENT]: '#94a3b8',
  [CONTACT_TYPE_REPEATER]: '#f8fafc',
  [CONTACT_TYPE_ROOM]: '#a855f7',
  [CONTACT_TYPE_SENSOR]: '#22c55e',
};

// Labels only render at/above this zoom to keep wide views uncluttered.
export const LABEL_MIN_ZOOM = 11;

// Font for node labels. MUST be a single font, not a stack: MapLibre requests
// glyphs for the whole comma-joined fontstack as one key, and the basemap glyph
// servers we use (OpenFreeMap for the vector/Nova basemaps, openmaptiles for the
// raster ones) only serve pre-generated single fonts. A multi-font stack 404s
// and the labels silently disappear. "Noto Sans Regular" is served by both.
export const NODE_LABEL_FONT = ['Noto Sans Regular'];

export type NodeLabelMode = 'off' | 'name' | 'tag';

export function recencyTier(lastSeenSec: number | null | undefined, nowSec: number): RecencyTier {
  if (lastSeenSec == null) return 'old';
  const age = nowSec - lastSeenSec;
  if (age < 3600) return 'recent';
  if (age < 86400) return 'today';
  if (age < 3 * 86400) return 'stale';
  return 'old';
}

/**
 * Short ID tag for a node: the public-key prefix sized to the path-hash width
 * observed for that node. hash_mode 0/1/2 -> 1/2/3 bytes -> 2/4/6 hex chars.
 * Unknown / out-of-range modes (null, -1, 3, non-integer) fall back to 1 byte.
 */
export function observedIdTag(publicKey: string, hashMode: number | null | undefined): string {
  const mode =
    typeof hashMode === 'number' && Number.isInteger(hashMode) && hashMode >= 0 && hashMode <= 2
      ? hashMode
      : 0;
  return publicKey.slice(0, (mode + 1) * 2).toUpperCase();
}

export function nodeLabel(c: Contact, mode: NodeLabelMode): string {
  if (mode === 'name') return c.nickname?.trim() || (c.name ?? c.public_key.slice(0, 12));
  if (mode === 'tag') return observedIdTag(c.public_key, c.direct_path_hash_mode);
  return '';
}

// Label collision priority. MapLibre places the LOWEST `symbol-sort-key` first,
// and with `text-allow-overlap: false` the first-placed label wins when two
// labels would overlap. So a lower key = higher priority. Repeaters must beat
// nearby companions when a cluster can only show one name (the #reported bug:
// a repeater like nl-aer-openhop losing its label to a co-located cp call).
const LABEL_SORT_RANK: Record<number, number> = {
  [CONTACT_TYPE_REPEATER]: 0,
  [CONTACT_TYPE_ROOM]: 1,
  [CONTACT_TYPE_SENSOR]: 2,
  [CONTACT_TYPE_CLIENT]: 3,
};

export function labelSortKey(type: number): number {
  return LABEL_SORT_RANK[type] ?? 4;
}

// Layout for the rt-node-labels symbol layer. Extracted so the collision
// priority (symbol-sort-key) is unit-testable. `symbol-sort-key` places lower
// values first; with `text-allow-overlap: false` the first-placed label wins,
// so repeaters (lowest sortKey) keep their name in a cluster over companions.
// `steady` ("Keep every label in place") draws every label, so none comes and
// goes while the map moves. With overlap allowed MapLibre turns the sort key
// around (the highest is drawn on top), hence the minus.
export function nodeLabelLayout(steady = false): NonNullable<SymbolLayerSpecification['layout']> {
  return {
    'text-field': ['get', 'label'],
    'text-size': 11,
    'text-offset': [0, 1.1],
    'text-anchor': 'top',
    'text-allow-overlap': steady,
    'text-optional': true,
    'text-font': NODE_LABEL_FONT,
    'symbol-sort-key': steady ? ['-', ['get', 'sortKey']] : ['get', 'sortKey'],
  };
}

export function circleColorExpr(
  colors: Record<RecencyTier, string> = NODE_RECENCY_COLORS
): ExpressionSpecification {
  const out: unknown[] = ['match', ['get', 'tier']];
  (Object.keys(colors) as RecencyTier[]).forEach((k) => out.push(k, colors[k]));
  out.push(colors.old);
  return out as unknown as ExpressionSpecification;
}

export function strokeColorExpr(
  colors: Record<number, string> = NODE_TYPE_STROKE
): ExpressionSpecification {
  const out: unknown[] = ['match', ['get', 'type']];
  Object.entries(colors).forEach(([type, color]) => out.push(Number(type), color));
  // Key 0 is the set's colour for unknown roles (MCEU); else today's dark ring.
  out.push(colors[0] ?? '#0f172a');
  return out as unknown as ExpressionSpecification;
}

export function circleRadiusExpr(baseR: number, repeaterR: number): ExpressionSpecification {
  return ['case', ['get', 'repeater'], repeaterR, baseR] as unknown as ExpressionSpecification;
}

export function buildNodeFeatures(
  contacts: Contact[],
  nowSec: number,
  labelMode: NodeLabelMode = 'off'
) {
  const features = contacts
    .filter((c) => c.lat != null && c.lon != null)
    .map((c) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [c.lon as number, c.lat as number] },
      properties: {
        id: c.public_key,
        name: c.nickname?.trim() || (c.name ?? c.public_key.slice(0, 12)),
        label: nodeLabel(c, labelMode),
        type: c.type,
        repeater: c.type === CONTACT_TYPE_REPEATER,
        sortKey: labelSortKey(c.type),
        tier: recencyTier(c.last_seen, nowSec),
      },
    }));
  return { type: 'FeatureCollection' as const, features };
}

export interface NodesLayerOptions {
  baseR?: number;
  repeaterR?: number;
  onClick?: (id: string) => void;
  /** Per-role stroke colours (type encoding). Defaults to NODE_TYPE_STROKE. */
  roleColors?: Record<number, string>;
  /** Fill colour per recency tier. Defaults to NODE_RECENCY_COLORS. */
  recencyColors?: Record<RecencyTier, string>;
}

export function createNodesLayer(map: MlMap, opts: NodesLayerOptions = {}) {
  const baseR = opts.baseR ?? 7;
  const repeaterR = opts.repeaterR ?? 10;
  let nodeScale = 1;
  // "Equal node sizes": every node uses the repeater radius.
  let equalSizes = false;
  let roleColors: Record<number, string> = opts.roleColors ?? NODE_TYPE_STROKE;
  let recencyColors: Record<RecencyTier, string> = opts.recencyColors ?? NODE_RECENCY_COLORS;
  let labelMode: NodeLabelMode = 'off';
  let steadyLabels = false;
  // The flat circle layer is hidden when the neon node overlay takes over; the
  // label layer stays visible either way. Preserved across style re-attaches.
  let circlesVisible = true;
  let lastContacts: Contact[] = [];
  let lastNowSec = 0;
  let listenersBound = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const m = map as any;

  const radiusExpr = () =>
    circleRadiusExpr((equalSizes ? repeaterR : baseR) * nodeScale, repeaterR * nodeScale);

  function addSourceAndLayer() {
    if (m.getSource('rt-nodes')) return;
    m.addSource('rt-nodes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({
      id: 'rt-nodes',
      type: 'circle',
      source: 'rt-nodes',
      // Always kept 'visible' so the layer stays hit-testable; when the neon
      // overlay takes over, the circles are made fully transparent (opacity 0)
      // rather than hidden, so node clicks still open the info pane. See #132.
      layout: { visibility: 'visible' },
      paint: {
        'circle-color': circleColorExpr(recencyColors),
        'circle-radius': radiusExpr(),
        'circle-opacity': circlesVisible ? 0.9 : 0,
        'circle-stroke-color': strokeColorExpr(roleColors),
        'circle-stroke-width': ['case', ['get', 'repeater'], 3, 2],
        'circle-stroke-opacity': circlesVisible ? 1 : 0,
      },
    });
    if (!m.getLayer('rt-node-labels')) {
      m.addLayer({
        id: 'rt-node-labels',
        type: 'symbol',
        source: 'rt-nodes',
        minzoom: LABEL_MIN_ZOOM,
        layout: nodeLabelLayout(steadyLabels),
        paint: {
          // Outlined label: near-white fill with a dark halo reads on both
          // light and dark basemaps without needing theme detection. Empty
          // labels ('off' mode) render nothing.
          'text-color': '#f8fafc',
          'text-halo-color': '#0f172a',
          'text-halo-width': 1.5,
        },
      });
    }
  }

  function bindListeners() {
    if (listenersBound) return;
    listenersBound = true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    m.on('click', 'rt-nodes', (e: any) => {
      const id = e.features?.[0]?.properties?.id;
      if (id && opts.onClick) opts.onClick(id);
    });
    m.on('mouseenter', 'rt-nodes', () => {
      m.getCanvas().style.cursor = 'pointer';
    });
    m.on('mouseleave', 'rt-nodes', () => {
      m.getCanvas().style.cursor = '';
    });
  }

  function setData(contacts: Contact[], nowSec: number) {
    lastContacts = contacts;
    lastNowSec = nowSec;
    const src = m.getSource('rt-nodes');
    if (src) src.setData(buildNodeFeatures(contacts, nowSec, labelMode));
  }

  function setLabelMode(mode: NodeLabelMode) {
    labelMode = mode;
    const src = m.getSource('rt-nodes');
    if (src) src.setData(buildNodeFeatures(lastContacts, lastNowSec, labelMode));
  }

  function setSteadyLabels(on: boolean) {
    steadyLabels = on;
    if (!m.getLayer('rt-node-labels')) return;
    const layout = nodeLabelLayout(on);
    for (const key of ['text-allow-overlap', 'symbol-sort-key'] as const) {
      m.setLayoutProperty('rt-node-labels', key, layout[key]);
    }
  }

  function setNodeScale(factor: number) {
    nodeScale = factor;
    if (m.getLayer('rt-nodes')) m.setPaintProperty('rt-nodes', 'circle-radius', radiusExpr());
  }

  function setEqualSizes(on: boolean) {
    equalSizes = on;
    if (m.getLayer('rt-nodes')) m.setPaintProperty('rt-nodes', 'circle-radius', radiusExpr());
  }

  function setRoleColors(colors: Record<number, string>) {
    roleColors = colors;
    if (m.getLayer('rt-nodes')) {
      m.setPaintProperty('rt-nodes', 'circle-stroke-color', strokeColorExpr(roleColors));
    }
  }

  function setRecencyColors(colors: Record<RecencyTier, string>) {
    recencyColors = colors;
    if (m.getLayer('rt-nodes')) {
      m.setPaintProperty('rt-nodes', 'circle-color', circleColorExpr(recencyColors));
    }
  }

  function setCirclesVisible(v: boolean) {
    circlesVisible = v;
    if (m.getLayer('rt-nodes')) {
      // Toggle transparency, not layout visibility: a 'none' layer is excluded
      // from hit-testing, which would stop neon-mode node clicks from opening the
      // info pane. Transparent (opacity 0) circles stay clickable.
      m.setPaintProperty('rt-nodes', 'circle-opacity', v ? 0.9 : 0);
      m.setPaintProperty('rt-nodes', 'circle-stroke-opacity', v ? 1 : 0);
    }
  }

  function ensure() {
    addSourceAndLayer();
    bindListeners();
  }
  function reattach() {
    addSourceAndLayer();
  }

  return {
    ensure,
    reattach,
    setData,
    setNodeScale,
    setEqualSizes,
    setRoleColors,
    setRecencyColors,
    setLabelMode,
    setSteadyLabels,
    setCirclesVisible,
  };
}
