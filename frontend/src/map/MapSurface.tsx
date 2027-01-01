import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { Map as MlMap, setWorkerUrl, type StyleSpecification } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './maplibreTheme.css';
// MapLibre 6 loads its worker from a file beside its own module, which does not
// exist once Vite has bundled it into a hashed chunk (no tiles or GeoJSON ever
// load, the map stays blank). Let Vite bundle the worker and point MapLibre at it.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useT } from '../i18n';
import { useIsDarkTheme } from '../hooks/useIsDarkTheme';
import { isDarkTheme } from '../utils/theme';
import { cn } from '../lib/utils';
import {
  BASEMAPS,
  getBasemap,
  novaBasemap,
  getSavedBasemapId,
  saveBasemapId,
  resolveBasemapId,
  AUTO_BASEMAP_ID,
  rasterStyle,
  rasterFallbackFor,
  applyBasemap,
  markBasemapApplied,
  type BasemapEntry,
  type NovaTint,
} from './engine/basemaps';
import {
  CRT_CHANGE_EVENT,
  CRT_PHOSPHOR_HUE,
  getActiveCrtPhosphor,
  getCrtMapTint,
} from '../utils/crt';
import { setMapLock2D } from './engine/mapLock2D';
import { transformTileRequest } from './engine/tileProxy';
import { BUILDINGS_MIN_ZOOM, setBuildings3D } from './engine/buildings3D';
import { isWebglAvailable } from './engine/webgl';
import { useIsCompactMap } from './controls/breakpoints';
import { useMapArrangement } from './controls/useMapArrangement';
import type { MapNodeRoles } from './controls/mapPanelTypes';
import {
  MapControls,
  type FabConfig,
  type MapFilterSection,
  type MapLayerRow,
  type MapSettingsSection,
  type MapToolToggle,
  type MapLinkMode,
  type MapSearchResult,
} from './controls/MapControls';

setWorkerUrl(maplibreWorkerUrl);

/** The loading indicator gives up after this long. */
const MAP_LOADING_MAX_MS = 30000;

export interface MapSurfaceProps {
  fabs: FabConfig;
  /** full: the Node Map's controls (search, rail, navigation, phone bottom
   *  bar); embed (default): a small map with only what `fabs` asks for. */
  controlsVariant?: 'full' | 'embed';
  initialCenter?: [number, number];
  initialZoom?: number;
  onReady?: (map: MlMap) => void;
  onBasemapReapply?: () => void;
  /** Called with the selected basemap's tone on mount and on every basemap
   *  switch, so overlays can pick a colour that contrasts with the map. */
  onBasemapTone?: (tone: 'light' | 'dark') => void;
  /** Base map choice for this load only (a map link); not saved until the
   *  user picks one. Unknown ids are ignored. */
  initialBasemapId?: string;
  /** Called when the user picks a base map (Auto or a basemap id). */
  onBasemapChange?: (id: string) => void;
  className?: string;
  children?: ReactNode;
  // Control passthrough to MapControls.
  tilt3D?: boolean;
  onToggleTilt?: (on: boolean) => void;
  /** Buildings drawn now (restored on the first load and on basemap switches). */
  buildings?: boolean;
  /** The "3D buildings in 3D view" preference shown in Map settings. */
  buildingsPref?: boolean;
  onToggleBuildings?: (on: boolean) => void;
  /** Fly to the map's start view (Home button). */
  onHome?: () => void;
  nodeScale?: number;
  onNodeScale?: (v: number) => void;
  roleColors?: Record<number, string>;
  onRoleColorChange?: (type: number, color: string) => void;
  onResetRoleColors?: () => void;
  labelMode?: 'off' | 'name' | 'tag';
  onLabelMode?: (mode: 'off' | 'name' | 'tag') => void;
  steadyLabels?: boolean;
  onToggleSteadyLabels?: (on: boolean) => void;
  arcWidthScale?: number;
  onArcWidthScale?: (v: number) => void;
  arcFadeMs?: number;
  onArcFadeMs?: (ms: number) => void;
  linkWidthScale?: number;
  onLinkWidthScale?: (v: number) => void;
  neonNodes?: boolean;
  onToggleNeon?: (on: boolean) => void;
  equalNodeSizes?: boolean;
  onToggleEqualNodeSizes?: (on: boolean) => void;
  linksOn?: boolean;
  onToggleLinks?: (on: boolean) => void;
  linkMode?: MapLinkMode;
  onLinkMode?: (mode: MapLinkMode) => void;
  linkConfidence?: 1 | 2 | 3;
  onLinkConfidence?: (level: 1 | 2 | 3) => void;
  linkMaxKm?: number;
  onLinkMaxKm?: (km: number) => void;
  /** Link-age control for the server-backed link modes. */
  linkAgePanel?: ReactNode;
  telemetryOn?: boolean;
  onToggleTelemetry?: (on: boolean) => void;
  sidebarOpen?: boolean;
  onSearch?: (query: string) => MapSearchResult | undefined;
  onSearchPick?: (key: string, hidden: boolean) => void;
  legendContent?: ReactNode;
  layerLegend?: (layers: string[]) => ReactNode;
  nodeRoles?: MapNodeRoles;
  extraLayers?: MapLayerRow[];
  filterSections?: MapFilterSection[];
  extraSettings?: MapSettingsSection[];
  toolToggles?: MapToolToggle[];
  onExportGpx?: () => void;
  lineOfSightOn?: boolean;
  onToggleLineOfSight?: (on: boolean) => void;
}

/** Synchronous initial style for map creation. A vector-recolor basemap cannot
 *  be built synchronously (it fetches then recolours), so it mounts on the
 *  tone-matched keyless raster (which paints instantly and reliably) and is
 *  upgraded via applyBasemap once the map has loaded. Mounting on the raster
 *  instead of a second OpenFreeMap style avoids the double vector fetch that
 *  could race and leave the basemap blank under OpenFreeMap rate-limiting, and
 *  guarantees a visible map even if the vector upgrade never completes. */
export function initialStyleFor(entry: BasemapEntry): string | StyleSpecification {
  if (entry.kind === 'raster') return rasterStyle(entry);
  if (entry.kind === 'vector') return String(entry.styleUrl);
  return rasterStyle(rasterFallbackFor(entry));
}

/** Current Nova tint from CRT prefs, or undefined when the tint is off or the
 *  active theme is not a CRT theme (no phosphor hue to tint to). */
function novaTintFromPrefs(): NovaTint | undefined {
  if (!getCrtMapTint()) return undefined;
  const p = getActiveCrtPhosphor();
  if (!p) return undefined;
  return { id: p, hue: CRT_PHOSPHOR_HUE[p], desaturate: p === 'white' };
}

/** Resolve a basemap choice to an entry: Auto by the theme, then the CRT tint
 *  on Nova Dark only. */
export function resolveBasemapEntry(
  id: string,
  theme: 'light' | 'dark' = isDarkTheme() ? 'dark' : 'light'
): BasemapEntry {
  const entry = getBasemap(resolveBasemapId(id, theme));
  if (entry.id === 'nova') {
    const tint = novaTintFromPrefs();
    if (tint) return novaBasemap(tint);
  }
  return entry;
}

const BASEMAP_CHOICES = [
  { id: AUTO_BASEMAP_ID, label: 'map_layer_auto' },
  ...BASEMAPS.map((b) => ({ id: b.id, label: b.label })),
];

export function MapSurface(props: MapSurfaceProps) {
  const {
    fabs,
    controlsVariant = 'embed',
    initialCenter = [5.1, 52.1],
    initialZoom = 7,
    onReady,
    onBasemapReapply,
    onBasemapTone,
    className,
    children,
    tilt3D = false,
    buildings = false,
  } = props;
  const t = useT();
  const dark = useIsDarkTheme();
  const theme: 'light' | 'dark' = dark ? 'dark' : 'light';
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  // Lazy initialiser: probe once per mount. `useRef(isWebglAvailable())` ran the
  // probe (a new WebGL context) on every render, and the live packet overlay
  // re-renders several times a second; Chrome then force-lost the map's context.
  const [webglOk] = useState(isWebglAvailable);
  const [selectedBasemapId, setSelectedBasemapId] = useState<string>(
    () => props.initialBasemapId ?? getSavedBasemapId()
  );
  // Only a pick in the Layers panel is saved: a link's base map is for this
  // load, and small maps without a picker never write the Node Map's choice.
  const onBasemapChange = props.onBasemapChange;
  const selectBasemap = useCallback(
    (id: string) => {
      setSelectedBasemapId(id);
      saveBasemapId(id);
      onBasemapChange?.(id);
    },
    [onBasemapChange]
  );
  // The overlay re-apply callback changes identity whenever its inputs change
  // (every few seconds while live packets run). Keep it in a ref so a new
  // callback never re-applies the basemap: after a raster fallback that retried
  // the vector style, timed out again, and looped (black map, endless setStyle).
  const reapplyRef = useRef(onBasemapReapply);
  useEffect(() => {
    reapplyRef.current = onBasemapReapply;
  }, [onBasemapReapply]);
  const reapplyOverlays = useCallback(() => reapplyRef.current?.(), []);

  // Browser fullscreen for the whole map surface (map, overlays and FABs). The
  // FAB is offered only where the Fullscreen API works (not on iPhone Safari).
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreenEl, setFullscreenEl] = useState<HTMLElement | null>(null);
  const fullscreenSupported =
    typeof document !== 'undefined' && document.fullscreenEnabled === true;
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onChange = () => {
      const root = rootRef.current;
      setFullscreenEl(root && document.fullscreenElement === root ? root : null);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : root.requestFullscreen();
    request.catch((err: unknown) => console.warn('Map fullscreen toggle failed', err));
  }, []);

  // Until the first full render there is only a blank or half-drawn canvas, which
  // on a slow link looks broken. The timer covers a style that never loads, where
  // `load` is never fired and the indicator would stay forever.
  const [mapLoading, setMapLoading] = useState(true);
  // The map for the controls (zoom, compass, a click that closes a panel).
  const [mapInstance, setMapInstance] = useState<MlMap | null>(null);
  const compactControls = useIsCompactMap();
  const chips = useMapArrangement() === 'chips' && controlsVariant === 'full';
  // Below this zoom the 3D buildings toggle draws nothing; the rail says so.
  const [belowBuildingsZoom, setBelowBuildingsZoom] = useState(false);
  useEffect(() => {
    if (!mapLoading) return;
    const timer = setTimeout(() => setMapLoading(false), MAP_LOADING_MAX_MS);
    return () => clearTimeout(timer);
  }, [mapLoading]);

  // Create the map once.
  useEffect(() => {
    if (!webglOk || !containerRef.current) return;
    const entry = resolveBasemapEntry(selectedBasemapId, theme);
    const map = new MlMap({
      container: containerRef.current,
      style: initialStyleFor(entry),
      center: initialCenter,
      zoom: initialZoom,
      attributionControl: { compact: true },
      // Route allow-listed basemap requests through the backend tile cache when on.
      transformRequest: transformTileRequest,
    });
    mapRef.current = map;
    setMapInstance(map);
    const updateBuildingsZoom = () => setBelowBuildingsZoom(map.getZoom() < BUILDINGS_MIN_ZOOM);
    updateBuildingsZoom();
    map.on('zoomend', updateBuildingsZoom);
    if (entry.kind === 'vector-recolor') markBasemapApplied(map, rasterFallbackFor(entry));
    else markBasemapApplied(map, entry);

    // MapLibre opens the compact attribution until the first drag; fold it to
    // its (i) button from the start so it does not sit under the playback bar.
    const foldAttribution = () =>
      map
        .getContainer()
        .querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')
        ?.classList.remove('maplibregl-compact-show');
    map.once('idle', foldAttribution);
    map.on('load', () => {
      setMapLoading(false);
      foldAttribution();
      setMapLock2D(map, !tilt3D);
      if (entry.kind === 'vector-recolor') {
        applyBasemap(map, entry, {
          reapplyOverlays,
          theme,
          buildingsOn: buildings,
          onBuildings: setBuildings3D,
        });
      } else if (buildings) {
        // Restore a remembered 3D-buildings toggle on first load.
        void setBuildings3D(map, true, theme);
      }
      onReady?.(map);
    });

    return () => {
      map.remove();
      mapRef.current = null;
      setMapInstance(null);
    };
    // Mount-once: subsequent basemap/theme changes are handled by other effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resize with the container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current?.resize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-tint the Nova basemap when a CRT preference changes (phosphor colour or the
  // map-tint toggle). A bump forces the apply-basemap effect below to re-run.
  const [tintSig, setTintSig] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCrtChange = () => setTintSig((n) => n + 1);
    window.addEventListener(CRT_CHANGE_EVENT, onCrtChange);
    return () => window.removeEventListener(CRT_CHANGE_EVENT, onCrtChange);
  }, []);

  // Apply basemap changes after mount.
  const firstBasemap = useRef(true);
  useEffect(() => {
    if (firstBasemap.current) {
      firstBasemap.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    // applyBasemap no-ops when the entry's signature is unchanged, so a tintSig
    // bump on a non-Nova basemap costs nothing.
    applyBasemap(map, resolveBasemapEntry(selectedBasemapId, theme), {
      reapplyOverlays,
      theme,
      buildingsOn: buildings,
      onBuildings: setBuildings3D,
    });
  }, [selectedBasemapId, reapplyOverlays, theme, buildings, tintSig]);

  // Report the basemap tone (raster fallbacks are tone-matched, so it holds
  // even when a vector style falls back).
  useEffect(() => {
    onBasemapTone?.(getBasemap(resolveBasemapId(selectedBasemapId, theme)).tone ?? 'dark');
  }, [selectedBasemapId, theme, onBasemapTone]);

  if (!webglOk) {
    return (
      <div
        className={cn(
          'flex h-full w-full items-center justify-center bg-muted p-4 text-center text-sm text-muted-foreground',
          className
        )}
      >
        {t('map_webgl_unavailable')}
      </div>
    );
  }

  return (
    // `isolate`: the map's own z-layers (control bar, popovers, popups) stay
    // inside it, so app drawers and dialogs (z-50) always draw above the map.
    <div
      ref={rootRef}
      className={cn('relative isolate h-full w-full', className)}
      // The phone bottom bar covers the bottom edge: the attribution moves above it.
      data-map-bottom-bar={controlsVariant === 'full' && compactControls && !chips ? '' : undefined}
      data-map-chips={chips ? '' : undefined}
    >
      {/* Fill the parent for real: maplibre-gl.css forces `.maplibregl-map`
          to position:relative, which cancels an `absolute inset-0` container
          and collapses its height to 0. Use h-full/w-full so the height
          resolves against the relative parent instead. */}
      <div ref={containerRef} className="h-full w-full" />
      {mapLoading && webglOk && (
        <div
          role="status"
          data-testid="map-loading"
          className="pointer-events-none absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-border bg-background/90 px-3 py-1.5 text-xs text-foreground shadow-md"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {t('map_loading')}
        </div>
      )}
      {children}
      <MapControls
        fabs={fabs}
        basemaps={BASEMAP_CHOICES}
        selectedBasemapId={selectedBasemapId}
        onSelectBasemap={selectBasemap}
        tilt3D={props.tilt3D}
        onToggleTilt={props.onToggleTilt}
        buildings={props.buildingsPref ?? props.buildings}
        onToggleBuildings={props.onToggleBuildings}
        onHome={props.onHome}
        buildingsBelowZoom={belowBuildingsZoom}
        nodeScale={props.nodeScale}
        onNodeScale={props.onNodeScale}
        arcWidthScale={props.arcWidthScale}
        onArcWidthScale={props.onArcWidthScale}
        arcFadeMs={props.arcFadeMs}
        onArcFadeMs={props.onArcFadeMs}
        linkWidthScale={props.linkWidthScale}
        onLinkWidthScale={props.onLinkWidthScale}
        neonNodes={props.neonNodes}
        onToggleNeon={props.onToggleNeon}
        equalNodeSizes={props.equalNodeSizes}
        onToggleEqualNodeSizes={props.onToggleEqualNodeSizes}
        roleColors={props.roleColors}
        onRoleColorChange={props.onRoleColorChange}
        onResetRoleColors={props.onResetRoleColors}
        labelMode={props.labelMode}
        onLabelMode={props.onLabelMode}
        steadyLabels={props.steadyLabels}
        onToggleSteadyLabels={props.onToggleSteadyLabels}
        linksOn={props.linksOn}
        onToggleLinks={props.onToggleLinks}
        linkMode={props.linkMode}
        onLinkMode={props.onLinkMode}
        linkConfidence={props.linkConfidence}
        onLinkConfidence={props.onLinkConfidence}
        linkMaxKm={props.linkMaxKm}
        onLinkMaxKm={props.onLinkMaxKm}
        linkAgePanel={props.linkAgePanel}
        fullscreen={fullscreenEl != null}
        onToggleFullscreen={fullscreenSupported ? toggleFullscreen : undefined}
        onExportGpx={props.onExportGpx}
        lineOfSightOn={props.lineOfSightOn}
        onToggleLineOfSight={props.onToggleLineOfSight}
        portalContainer={fullscreenEl}
        telemetryOn={props.telemetryOn}
        onToggleTelemetry={props.onToggleTelemetry}
        sidebarOpen={props.sidebarOpen}
        onSearch={props.onSearch}
        onSearchPick={props.onSearchPick}
        legendContent={props.legendContent}
        layerLegend={props.layerLegend}
        nodeRoles={props.nodeRoles}
        extraLayers={props.extraLayers}
        filterSections={props.filterSections}
        extraSettings={props.extraSettings}
        variant={controlsVariant}
        map={mapInstance}
        toolToggles={props.toolToggles}
      />
    </div>
  );
}
