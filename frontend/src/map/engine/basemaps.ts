import type { StyleSpecification, Map as MlMap } from 'maplibre-gl';
import { recolorNovaDark, recolorNovaTinted } from './novaRecolor';
import { proxiedUrl } from './tileProxy';
import { isDarkTheme } from '../../utils/theme';

export type BasemapKind = 'vector' | 'vector-recolor' | 'raster';

export interface BasemapEntry {
  id: string;
  kind: BasemapKind;
  /** i18n key OR literal label; MapControls resolves keys via t(). */
  label: string;
  styleUrl?: string;
  tiles?: string[];
  maxzoom?: number;
  attribution: string;
  recolorId?: string;
  recolor?: (style: StyleSpecification) => StyleSpecification;
  /** dark|light hint: picks the tone-matched raster fallback and lets overlays
   *  (e.g. the path route line) choose a contrasting colour. */
  tone?: 'dark' | 'light';
}

export const OFM_ATTRIBUTION =
  '&copy; <a href="https://openfreemap.org">OpenFreeMap</a> ' +
  '&copy; <a href="https://www.openmaptiles.org/">OpenMapTiles</a> ' +
  'Data from <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const ESRI_ATTRIBUTION =
  'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Esri, HERE, Garmin, ' +
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, ' +
  'and the GIS user community';

export function rasterStyle(entry: BasemapEntry): StyleSpecification {
  const carto: Record<string, unknown> = {
    type: 'raster',
    tiles: entry.tiles,
    tileSize: 256,
    attribution: entry.attribution,
  };
  if (entry.maxzoom) carto.maxzoom = entry.maxzoom;
  return {
    version: 8,
    glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
    sources: { carto } as unknown as StyleSpecification['sources'],
    layers: [{ id: 'carto', type: 'raster', source: 'carto' }],
  } as StyleSpecification;
}

export function basemapSig(entry: BasemapEntry): string {
  if (entry.kind === 'vector-recolor') return entry.styleUrl + '#' + (entry.recolorId || 'recolor');
  return entry.kind === 'vector'
    ? String(entry.styleUrl)
    : Array.isArray(entry.tiles)
      ? entry.tiles.join('|')
      : '';
}

export function resolveBasemapKind(entry: BasemapEntry): 'vector' | 'raster' {
  return entry.kind === 'vector' || entry.kind === 'vector-recolor' ? 'vector' : 'raster';
}

export function switchStrategy(
  currentIsRaster: boolean,
  targetKind: 'vector' | 'raster'
): 'setTiles' | 'setStyle' {
  if (targetKind === 'vector') return 'setStyle';
  return currentIsRaster ? 'setTiles' : 'setStyle';
}

// Keyless raster fallbacks (the app's previous raster tile presets). MapLibre
// does not expand the legacy {s} subdomain token, so those URLs are
// pre-expanded into an a/b/c tiles array. Ids and maxZoom caps are kept so a
// saved `remoteterm-map-layer` value keeps resolving and the zoom ceilings match.
const RASTER_FALLBACKS: BasemapEntry[] = [
  {
    id: 'light',
    kind: 'raster',
    label: 'map_tile_layer_light',
    tiles: [
      'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
      'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
      'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
    ],
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    maxzoom: 19,
    tone: 'light',
  },
  {
    id: 'darkgray',
    kind: 'raster',
    label: 'map_tile_layer_darkgray',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: ESRI_ATTRIBUTION,
    maxzoom: 16,
    tone: 'dark',
  },
  {
    id: 'lightgray',
    kind: 'raster',
    label: 'map_tile_layer_lightgray',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution: ESRI_ATTRIBUTION,
    maxzoom: 16,
    tone: 'light',
  },
  {
    id: 'topographic',
    kind: 'raster',
    label: 'map_tile_layer_topographic',
    tiles: [
      'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
      'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
    ],
    attribution:
      'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, ' +
      '<a href="http://viewfinderpanoramas.org">SRTM</a> | Map style: &copy; ' +
      '<a href="https://opentopomap.org">OpenTopoMap</a> ' +
      '(<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)',
    maxzoom: 17,
    tone: 'light',
  },
  {
    id: 'natgeo',
    kind: 'raster',
    label: 'map_tile_layer_natgeo',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution:
      'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; National Geographic, Esri, ' +
      'Garmin, HERE, UNEP-WCMC, USGS, NASA, ESA, METI, NRCAN, GEBCO, NOAA, iPC',
    maxzoom: 12,
    tone: 'light',
  },
  {
    id: 'satellite',
    kind: 'raster',
    label: 'map_tile_layer_satellite',
    tiles: [
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    ],
    attribution:
      'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &mdash; Source: Esri, Maxar, ' +
      'Earthstar Geographics, and the GIS User Community',
    maxzoom: 18,
    tone: 'dark',
  },
];

export const BASEMAPS: BasemapEntry[] = [
  {
    id: 'nova',
    kind: 'vector-recolor',
    label: 'map_layer_nova',
    styleUrl: 'https://tiles.openfreemap.org/styles/dark',
    recolorId: 'nova',
    recolor: recolorNovaDark,
    attribution: OFM_ATTRIBUTION,
    tone: 'dark',
  },
  {
    id: 'ofm-positron',
    kind: 'vector',
    label: 'map_layer_ofm_positron',
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    attribution: OFM_ATTRIBUTION,
    tone: 'light',
  },
  {
    id: 'ofm-liberty',
    kind: 'vector',
    label: 'map_layer_ofm_liberty',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
    attribution: OFM_ATTRIBUTION,
    tone: 'light',
  },
  {
    id: 'ofm-dark',
    kind: 'vector',
    label: 'map_layer_ofm_dark',
    styleUrl: 'https://tiles.openfreemap.org/styles/dark',
    attribution: OFM_ATTRIBUTION,
    tone: 'dark',
  },
  {
    id: 'ofm-fiord',
    kind: 'vector',
    label: 'map_layer_ofm_fiord',
    styleUrl: 'https://tiles.openfreemap.org/styles/fiord',
    attribution: OFM_ATTRIBUTION,
    tone: 'dark',
  },
  ...RASTER_FALLBACKS,
];

/** Fallback entry for an unknown id (and the dark half of Auto). */
export const DEFAULT_BASEMAP_ID = 'nova';
export const BASEMAP_STORAGE_KEY = 'remoteterm-map-layer';
/** "Auto (follow theme)": Nova Dark on a dark theme, Positron on a light one.
 *  The default when nothing is saved; not an entry in BASEMAPS. */
export const AUTO_BASEMAP_ID = 'auto';
const AUTO_LIGHT_ID = 'ofm-positron';

/** The basemap a choice draws: Auto resolves by the theme, any other id is itself. */
export function resolveBasemapId(id: string, theme: 'light' | 'dark'): string {
  if (id !== AUTO_BASEMAP_ID) return id;
  return theme === 'light' ? AUTO_LIGHT_ID : DEFAULT_BASEMAP_ID;
}

/** True when `id` is a choice the picker offers (Auto or a basemap). */
export function isBasemapChoice(id: string | null | undefined): id is string {
  return id === AUTO_BASEMAP_ID || BASEMAPS.some((b) => b.id === id);
}

export function getBasemap(id: string | null | undefined): BasemapEntry {
  return BASEMAPS.find((b) => b.id === id) ?? BASEMAPS.find((b) => b.id === DEFAULT_BASEMAP_ID)!;
}

export interface NovaTint {
  /** stable id per colour (e.g. the phosphor name); folded into recolorId/cache */
  id: string;
  /** target hue in HSL degrees */
  hue: number;
  /** greyscale instead of a hue (for the white phosphor) */
  desaturate: boolean;
}

/** The Nova Dark entry, optionally tinted to a CRT phosphor colour. Folding the
 *  tint id into recolorId gives it a distinct basemapSig and recolour-cache key,
 *  so switching phosphor re-applies (and caches) a differently tinted style. */
export function novaBasemap(tint?: NovaTint): BasemapEntry {
  const base = getBasemap('nova');
  if (!tint) return base;
  return {
    ...base,
    recolorId: 'nova-' + tint.id,
    recolor: recolorNovaTinted(tint.hue, tint.desaturate),
  };
}

// Keyless raster ids used as the reliable fallback when a vector style fails to
// load (OpenFreeMap rate-limiting / blank basemap). Tone-matched so a dark
// vector falls back to a dark raster and vice versa.
export const RASTER_FALLBACK_DARK_ID = 'darkgray';
export const RASTER_FALLBACK_LIGHT_ID = 'lightgray';

/** The keyless raster basemap to fall back to for a given (usually vector) entry. */
export function rasterFallbackFor(entry: BasemapEntry): BasemapEntry {
  return getBasemap(entry.tone === 'light' ? RASTER_FALLBACK_LIGHT_ID : RASTER_FALLBACK_DARK_ID);
}

export function getSavedBasemapId(): string {
  try {
    const stored = localStorage.getItem(BASEMAP_STORAGE_KEY);
    // The former CARTO layer had id 'dark'; migrate a saved selection to the
    // replacement Esri dark basemap so users keep a dark map after the swap.
    if (stored === 'dark') return 'darkgray';
    if (isBasemapChoice(stored)) return stored;
  } catch {
    /* ignore */
  }
  return AUTO_BASEMAP_ID;
}

/** The saved choice as the basemap it draws now (Auto resolved by the theme). */
export function getSavedBasemap(): BasemapEntry {
  return getBasemap(resolveBasemapId(getSavedBasemapId(), isDarkTheme() ? 'dark' : 'light'));
}

export function saveBasemapId(id: string): void {
  try {
    localStorage.setItem(BASEMAP_STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
}

// --- applyBasemap: switch basemaps with a no-op guard + overlay re-apply ---
// Ported from EU-Meshcore-Analyzer web/js/lib/maplibre-basemap.js.

export interface ApplyBasemapCtx {
  reapplyOverlays?: () => void;
  buildingsOn?: boolean;
  theme?: 'light' | 'dark';
  onBuildings?: (map: MlMap, on: boolean, theme: 'light' | 'dark') => void;
}

// How long a vector style has to reach a rendered/idle state before we assume it
// failed (blank basemap under OpenFreeMap slowness) and fall back to a keyless
// raster. Chosen to comfortably clear a normal load (a few seconds) while still
// recovering a hung style promptly.
export const VECTOR_LOAD_TIMEOUT_MS = 8000;

const _activeBasemap = new WeakMap<object, string>();
const _recolorCache = new Map<string, Promise<StyleSpecification>>();

// After switching to a vector style, watch for it to reach `idle` (rendered). If
// it does not within VECTOR_LOAD_TIMEOUT_MS, fall back to the tone-matched
// keyless raster so the map never stays blank. Skipped on stub maps without an
// `off` method (unit tests) and when timers are unavailable.
//
// `idle` alone is not enough: while something animates (the live packet
// overlay repaints every frame) the map never goes idle, so the watchdog fired
// on a healthy style, swapped to raster, and the next overlay re-apply swapped
// back to vector: an endless loop of full style reloads (layers flashing, then
// black). A rendered frame with the style and all tiles loaded also counts.
function armRasterWatchdog(map: MlMap, entry: BasemapEntry, ctx: ApplyBasemapCtx): void {
  const m = map as unknown as {
    on?: (ev: string, cb: () => void) => void;
    off?: (ev: string, cb: () => void) => void;
    once?: (ev: string, cb: () => void) => void;
    isStyleLoaded?: () => boolean | void;
    areTilesLoaded?: () => boolean;
  };
  if (typeof m.off !== 'function' || typeof m.once !== 'function') return;
  if (typeof setTimeout !== 'function') return;
  let settled = false;
  const detach = () => {
    try {
      m.off?.('idle', settle);
      m.off?.('render', onRender);
    } catch {
      /* ignore */
    }
  };
  function settle() {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    detach();
  }
  function onRender() {
    if (m.isStyleLoaded?.() && m.areTilesLoaded?.()) settle();
  }
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    detach();
    _activeBasemap.delete(map);
    applyBasemap(map, rasterFallbackFor(entry), ctx);
  }, VECTOR_LOAD_TIMEOUT_MS);
  m.once('idle', settle);
  m.on?.('render', onRender);
}

function recoloredStyle(entry: BasemapEntry): Promise<StyleSpecification> {
  const key = entry.styleUrl + '#' + (entry.recolorId || 'recolor');
  let p = _recolorCache.get(key);
  if (p) return p;
  p = fetch(proxiedUrl(String(entry.styleUrl)))
    .then((r) => {
      if (!r.ok) throw new Error('style ' + r.status);
      return r.json();
    })
    .then((s) => entry.recolor!(s as StyleSpecification));
  _recolorCache.set(key, p);
  p.catch(() => _recolorCache.delete(key));
  return p;
}

export function markBasemapApplied(map: MlMap, entry: BasemapEntry): void {
  if (entry) _activeBasemap.set(map, basemapSig(entry));
}

export function applyBasemap(map: MlMap, entry: BasemapEntry, ctx: ApplyBasemapCtx = {}): void {
  if (!entry) return;
  const sig = basemapSig(entry);
  if (_activeBasemap.get(map) === sig) return;
  _activeBasemap.set(map, sig);

  const afterStyle = () =>
    map.once('styledata', () => {
      ctx.reapplyOverlays?.();
      if (ctx.buildingsOn && ctx.onBuildings) ctx.onBuildings(map, true, ctx.theme ?? 'dark');
    });

  const currentIsRaster = !!map.getSource('carto');
  const targetKind = resolveBasemapKind(entry);
  const strategy = switchStrategy(currentIsRaster, targetKind);

  if (strategy === 'setTiles') {
    const src = map.getSource('carto') as { setTiles?: (t: string[]) => void } | undefined;
    if (src?.setTiles && entry.tiles) src.setTiles(entry.tiles);
    return;
  }
  if (entry.kind === 'vector-recolor') {
    recoloredStyle(entry)
      .then((style) => {
        map.setStyle(style);
        afterStyle();
        armRasterWatchdog(map, entry, ctx);
      })
      .catch(() => {
        // Vector style fetch failed (OpenFreeMap unreachable/rate-limited):
        // fall back to a keyless raster rather than another vector source.
        _activeBasemap.delete(map);
        applyBasemap(map, rasterFallbackFor(entry), ctx);
      });
    return;
  }
  const nextStyle = targetKind === 'vector' ? String(entry.styleUrl) : rasterStyle(entry);
  map.setStyle(nextStyle as string | StyleSpecification);
  afterStyle();
  if (targetKind === 'vector') armRasterWatchdog(map, entry, ctx);
}
