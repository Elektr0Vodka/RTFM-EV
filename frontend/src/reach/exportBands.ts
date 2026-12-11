// Reach forecast export: the drawn bands (or a compare view) as polygons in
// GeoJSON and KML. Own code, no library: the category grid is traced along
// cell edges into rings (outer rings counter-clockwise, holes clockwise, as
// RFC 7946 asks), so the polygons follow the cells exactly. Large grids are
// thinned to at most EXPORT_MAX_SIDE cells a side first (nearest cell), which
// keeps the files to a few MB. Pure apart from nothing: the caller downloads.

import { pixelToLatLon, type GridPlan } from './terrainGrid';

export const EXPORT_MAX_SIDE = 1000;

export interface ExportLayer {
  cat: number;
  name: string;
  /** #rrggbb */
  color: string;
  /** 0..1 */
  alpha: number;
}

export interface ExportMeta {
  title: string;
  /** "Theoretical forecast ..." */
  note: string;
  credit: string;
  /** Settings shown as properties / in the KML description. */
  settings: Record<string, string | number>;
}

type Ring = Array<[number, number]>;

/** The grid thinned so neither side passes maxSide; `factor` cells per kept cell. */
export function thinCategories(
  plan: GridPlan,
  cats: Uint8Array,
  maxSide: number = EXPORT_MAX_SIDE
): { width: number; height: number; cats: Uint8Array; factor: number } {
  const factor = Math.max(1, Math.ceil(Math.max(plan.width, plan.height) / maxSide));
  if (factor === 1) return { width: plan.width, height: plan.height, cats, factor };
  const width = Math.ceil(plan.width / factor);
  const height = Math.ceil(plan.height / factor);
  const out = new Uint8Array(width * height);
  const half = Math.floor(factor / 2);
  for (let r = 0; r < height; r++) {
    const sr = Math.min(plan.height - 1, r * factor + half);
    for (let c = 0; c < width; c++) {
      const sc = Math.min(plan.width - 1, c * factor + half);
      out[r * width + c] = cats[sr * plan.width + sc];
    }
  }
  return { width, height, cats: out, factor };
}

// Directions on the cell lattice, y pointing down: east, south, west, north.
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * Rings around the cells where mask is set, in lattice coordinates (cell
 * corners, y down), closed (last point equals the first), corners only. Each
 * ring keeps its cells on the right when walked with y pointing down; at a
 * corner where two cells only touch diagonally the walk turns right, so the
 * two stay separate rings.
 */
export function traceRings(mask: Uint8Array, width: number, height: number): Ring[] {
  const vw = width + 1;
  const nv = vw * (height + 1);
  const first = new Int32Array(nv).fill(-1);
  const second = new Int32Array(nv).fill(-1);
  const starts: number[] = [];
  const dirs: number[] = [];
  const add = (v: number, dir: number) => {
    const e = starts.length;
    starts.push(v);
    dirs.push(dir);
    if (first[v] < 0) first[v] = e;
    else second[v] = e;
  };
  const inside = (c: number, r: number) =>
    c >= 0 && r >= 0 && c < width && r < height && mask[r * width + c] !== 0;
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (!inside(c, r)) continue;
      if (!inside(c, r - 1)) add(r * vw + c, 0);
      if (!inside(c + 1, r)) add(r * vw + c + 1, 1);
      if (!inside(c, r + 1)) add((r + 1) * vw + c + 1, 2);
      if (!inside(c - 1, r)) add((r + 1) * vw + c, 3);
    }
  }
  const used = new Uint8Array(starts.length);
  const rings: Ring[] = [];
  for (let e0 = 0; e0 < starts.length; e0++) {
    if (used[e0]) continue;
    const ring: Ring = [];
    let e = e0;
    let guard = starts.length + 1;
    while (guard-- > 0) {
      used[e] = 1;
      const v = starts[e];
      const dir = dirs[e];
      const x = (v % vw) + DX[dir];
      const y = Math.floor(v / vw) + DY[dir];
      const end = y * vw + x;
      const a = first[end];
      const b = second[end];
      const next = b < 0 ? a : dirs[a] === (dir + 1) % 4 ? a : b;
      if (next < 0) break;
      // A corner: the direction changes here.
      if (dirs[next] !== dir) ring.push([x, y]);
      if (next === e0) break;
      e = next;
    }
    if (ring.length >= 4) {
      ring.push([ring[0][0], ring[0][1]]);
      rings.push(ring);
    }
  }
  return rings;
}

/** Twice the signed area; positive for rings that are clockwise with y pointing down. */
function signedArea2(ring: Ring): number {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return s;
}

function pointInRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length - 1; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Rings grouped as polygons: each outer ring with the holes inside it. */
export function groupRings(rings: Ring[]): Ring[][] {
  const outers: Array<{ ring: Ring; area: number; holes: Ring[] }> = [];
  const holes: Ring[] = [];
  for (const ring of rings) {
    const a = signedArea2(ring);
    if (a > 0) outers.push({ ring, area: a, holes: [] });
    else if (a < 0) holes.push(ring);
  }
  for (const hole of holes) {
    // Half a cell along the hole's first side: the middle of one cell edge,
    // which belongs to this ring only.
    const mx = hole[0][0] + 0.5 * Math.sign(hole[1][0] - hole[0][0]);
    const my = hole[0][1] + 0.5 * Math.sign(hole[1][1] - hole[0][1]);
    let best: (typeof outers)[number] | null = null;
    for (const o of outers) {
      if (pointInRing(o.ring, mx, my) && (!best || o.area < best.area)) best = o;
    }
    best?.holes.push(hole);
  }
  return outers.map((o) => [o.ring, ...o.holes]);
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** One category as MultiPolygon coordinates in [lon, lat]. */
export function categoryMultiPolygon(
  plan: GridPlan,
  thinned: { width: number; height: number; cats: Uint8Array; factor: number },
  cat: number
): number[][][][] {
  const mask = new Uint8Array(thinned.cats.length);
  for (let i = 0; i < mask.length; i++) mask[i] = thinned.cats[i] === cat ? 1 : 0;
  const polys = groupRings(traceRings(mask, thinned.width, thinned.height));
  const toLonLat = ([x, y]: [number, number]): number[] => {
    const px = plan.x0 + Math.min(plan.width, x * thinned.factor);
    const py = plan.y0 + Math.min(plan.height, y * thinned.factor);
    const p = pixelToLatLon(px, py, plan.zoom);
    return [round6(p.lon), round6(p.lat)];
  };
  // The lattice is drawn north up, so its outer rings are clockwise on the map
  // too: reversed, outer rings run counter-clockwise and holes clockwise.
  return polys.map((rings) => rings.map((ring) => ring.map(toLonLat).reverse()));
}

export function bandsGeoJson(
  plan: GridPlan,
  cats: Uint8Array,
  layers: ExportLayer[],
  meta: ExportMeta
): string {
  const thinned = thinCategories(plan, cats);
  const features = layers
    .map((layer) => ({ layer, coords: categoryMultiPolygon(plan, thinned, layer.cat) }))
    .filter((f) => f.coords.length > 0)
    .map(({ layer, coords }) => ({
      type: 'Feature',
      properties: {
        name: layer.name,
        fill: layer.color,
        'fill-opacity': layer.alpha,
        title: meta.title,
        note: meta.note,
        credit: meta.credit,
        cell_m: Math.round(plan.metresPerPixel * thinned.factor * 10) / 10,
        ...meta.settings,
      },
      geometry: { type: 'MultiPolygon', coordinates: coords },
    }));
  return JSON.stringify({ type: 'FeatureCollection', features });
}

function xml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** #rrggbb and 0..1 to KML's aabbggrr. */
export function kmlColor(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const rgb = m ? m[1] : '808080';
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${a}${rgb.slice(4, 6)}${rgb.slice(2, 4)}${rgb.slice(0, 2)}`.toLowerCase();
}

export function bandsKml(
  plan: GridPlan,
  cats: Uint8Array,
  layers: ExportLayer[],
  meta: ExportMeta
): string {
  const thinned = thinCategories(plan, cats);
  const ringXml = (ring: number[][]) =>
    `<LinearRing><coordinates>${ring.map(([lon, lat]) => `${lon},${lat}`).join(' ')}</coordinates></LinearRing>`;
  const description = [
    meta.note,
    ...Object.entries(meta.settings).map(([k, v]) => `${k}: ${v}`),
    meta.credit,
  ]
    .map(xml)
    .join('<br/>');
  const styles = layers
    .map(
      (l) =>
        `<Style id="c${l.cat}"><LineStyle><width>0</width></LineStyle>` +
        `<PolyStyle><color>${kmlColor(l.color, l.alpha)}</color><outline>0</outline></PolyStyle></Style>`
    )
    .join('');
  const placemarks = layers
    .map((l) => {
      const polys = categoryMultiPolygon(plan, thinned, l.cat);
      if (polys.length === 0) return '';
      const geom = polys
        .map(
          ([outer, ...holes]) =>
            `<Polygon><outerBoundaryIs>${ringXml(outer)}</outerBoundaryIs>` +
            holes.map((h) => `<innerBoundaryIs>${ringXml(h)}</innerBoundaryIs>`).join('') +
            '</Polygon>'
        )
        .join('');
      return (
        `<Placemark><name>${xml(l.name)}</name><styleUrl>#c${l.cat}</styleUrl>` +
        `<MultiGeometry>${geom}</MultiGeometry></Placemark>`
      );
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
    `<name>${xml(meta.title)}</name><description>${description}</description>` +
    styles +
    placemarks +
    '</Document></kml>\n'
  );
}
