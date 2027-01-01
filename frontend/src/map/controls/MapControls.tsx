import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import {
  BookOpen,
  Download,
  Filter,
  Layers,
  Maximize,
  Minimize,
  Mountain,
  SlidersHorizontal,
} from 'lucide-react';
import { useT } from '../../i18n';
import { cn } from '@/lib/utils';
import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import { useIsCompactMap, useIsSidebarDrawer } from './breakpoints';
import { isBool, usePersistedMapSetting } from '../usePersistedMapSetting';
import { MapLegend } from './legend/MapLegend';
import { NODE_ROLE_TYPES, DEFAULT_NODE_ROLE_COLORS } from '../layers/nodeRoleColors';
import { ARC_FADE_PRESETS_MS, DEFAULT_ARC_FADE_MS } from '../packets/packetAnimMath';
import { LINK_MAX_KM_UPPER } from '../linkDistance';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';
import { Select } from '../../components/ui/select';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { SegmentedControl } from '../../components/ui/segmented';
import { SettingRow } from '../../components/ui/setting-row';
import { Slider } from '../../components/ui/slider';
import { FloatingPanel } from '../../components/ui/floating-panel';
import { BottomSheet } from '../../components/ui/bottom-sheet';
import { FilterChip } from '../../components/ui/filter-chip';
import { MapControlButton } from '../../components/ui/map-control';
import { useDismiss } from '../../hooks/useDismiss';
import { MapSearchBox } from './MapSearchBox';
import { MapNavGroup } from './MapNavGroup';
import { MapToolsMenu, type MapToolItem } from './MapToolsMenu';
import { MapChipControls } from './MapChipControls';
import { useMapArrangement } from './useMapArrangement';
import { useRailRows } from './useRailRows';
import {
  LAYER_ORDER,
  SETTINGS_ORDER,
  orderBy,
  type MapFilterSection,
  type MapLayerRow,
  type MapNodeRoles,
  type MapSettingsSection,
} from './mapPanelTypes';

export type { MapFilterSection, MapLayerRow, MapSettingsSection } from './mapPanelTypes';

export type MapLinkMode = 'liveness' | 'advert' | 'traffic';

export interface FabConfig {
  /** Base map picker (Layers panel). */
  layers?: boolean;
  legend?: boolean;
  search?: boolean;
  /** 3D view button (navigation group). */
  tilt?: boolean;
  /** "3D buildings in 3D view" (Map settings). */
  buildings?: boolean;
  nodeSize?: boolean;
  links?: boolean;
  labelMode?: boolean;
  telemetry?: boolean;
  fullscreen?: boolean;
  gpxExport?: boolean;
  lineOfSight?: boolean;
  /** Zoom, compass and (with onHome) Home buttons. */
  nav?: boolean;
}

export interface BasemapOption {
  id: string;
  label: string; // i18n key or literal
}

/** What a map search found among the nodes with a location. */
export interface MapSearchResult {
  /** Nodes on the map first; `hidden` = a filter keeps it off the map. */
  matches: { key: string; name: string; hidden: boolean }[];
  /** The map already flew to the one clear hit. */
  flown: boolean;
}

/** A map tool (Reach forecast) listed in the Tools menu after Line of sight. */
export interface MapToolToggle {
  id: string;
  label: string; // already-resolved label
  icon: ReactNode;
  /** On/off for a toggle; leave out for a plain action (Copy map link). */
  active?: boolean;
  onClick: () => void;
}

export interface MapControlsProps {
  fabs: FabConfig;
  /** full: the Node Map (search, chips, rail, navigation, phone bottom bar);
   *  embed: a small map (a Layers button, nothing else). */
  variant?: 'full' | 'embed';
  basemaps?: BasemapOption[];
  selectedBasemapId?: string;
  onSelectBasemap?: (id: string) => void;
  tilt3D?: boolean;
  onToggleTilt?: (on: boolean) => void;
  /** "3D buildings in 3D view" preference. */
  buildings?: boolean;
  onToggleBuildings?: (on: boolean) => void;
  /** The map is zoomed out past where buildings are drawn. */
  buildingsBelowZoom?: boolean;
  nodeScale?: number;
  onNodeScale?: (v: number) => void;
  arcWidthScale?: number;
  onArcWidthScale?: (v: number) => void;
  arcFadeMs?: number;
  onArcFadeMs?: (ms: number) => void;
  linkWidthScale?: number;
  onLinkWidthScale?: (v: number) => void;
  neonNodes?: boolean;
  onToggleNeon?: (on: boolean) => void;
  /** Draw companions/rooms/sensors at the repeater size. */
  equalNodeSizes?: boolean;
  onToggleEqualNodeSizes?: (on: boolean) => void;
  roleColors?: Record<number, string>;
  onRoleColorChange?: (type: number, color: string) => void;
  onResetRoleColors?: () => void;
  labelMode?: 'off' | 'name' | 'tag';
  onLabelMode?: (mode: 'off' | 'name' | 'tag') => void;
  /** Every label is drawn, also over another one. */
  steadyLabels?: boolean;
  onToggleSteadyLabels?: (on: boolean) => void;
  linksOn?: boolean;
  onToggleLinks?: (on: boolean) => void;
  linkMode?: MapLinkMode;
  onLinkMode?: (mode: MapLinkMode) => void;
  /** Link-age control, shown for the server-backed link modes. */
  linkAgePanel?: ReactNode;
  linkConfidence?: 1 | 2 | 3;
  onLinkConfidence?: (level: 1 | 2 | 3) => void;
  /** Max link length in km; 0 = no limit. */
  linkMaxKm?: number;
  onLinkMaxKm?: (km: number) => void;
  fullscreen?: boolean;
  /** Omitted when the browser cannot go fullscreen; the menu item is then hidden. */
  onToggleFullscreen?: () => void;
  /** Export the currently-filtered nodes as a GPX file. Omitted hides it. */
  onExportGpx?: () => void;
  /** Line of sight tool on/off. */
  lineOfSightOn?: boolean;
  onToggleLineOfSight?: (on: boolean) => void;
  /** Where the bottom sheet portals to (the fullscreen element, if any). */
  portalContainer?: HTMLElement | null;
  telemetryOn?: boolean;
  onToggleTelemetry?: (on: boolean) => void;
  sidebarOpen?: boolean;
  onSearch?: (query: string) => MapSearchResult | undefined;
  /** A node picked from the result list; `hidden` asks to show it anyway. */
  onSearchPick?: (key: string, hidden: boolean) => void;
  legendContent?: ReactNode;
  /** The legend of these layers only (chip arrangement: in the layer's card). */
  layerLegend?: (layers: string[]) => ReactNode;
  /** The role filter, as the Nodes chip's switch (chip arrangement). */
  nodeRoles?: MapNodeRoles;
  /** Layer rows MapView adds to the Layers panel. */
  extraLayers?: MapLayerRow[];
  /** The filters (Filters panel, chips and the Filters badge). */
  filterSections?: MapFilterSection[];
  /** Sections MapView adds to the Map settings panel. */
  extraSettings?: MapSettingsSection[];
  /** The map, so a click on it closes the desktop panel and the navigation works. */
  map?: MlMap | null;
  /** Fly to the map's start view (Home button). */
  onHome?: () => void;
  /** Tools listed after Line of sight in the Tools menu. */
  toolToggles?: MapToolToggle[];
}

type PanelId = 'layers' | 'filters' | 'settings';

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');

/** The legend, docked at the bottom of the desktop rail: a Legend button and
 *  the legend card above it while open. Only the layers that are on add rows. */
function LegendDock({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div
      data-testid="map-legend-dock"
      className="pointer-events-auto flex min-h-0 flex-col items-start gap-2"
    >
      {open && (
        <section
          id="map-legend"
          aria-label={t('map_legend')}
          className="max-h-[40vh] min-h-0 w-60 overflow-y-auto rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-lg"
        >
          {children}
        </section>
      )}
      <MapControlButton
        label={t('map_legend')}
        expanded={open}
        controls="map-legend"
        onClick={() => onOpenChange(!open)}
      >
        <BookOpen size={20} aria-hidden />
      </MapControlButton>
    </div>
  );
}

export function MapControls(props: MapControlsProps) {
  const t = useT();
  const compact = useIsCompactMap();
  const arrangement = useMapArrangement();
  // The sidebar overlays the controls only where it is the slide-in drawer
  // (below 768px); tablets and touch laptops keep the persistent sidebar.
  const isMobile = useIsSidebarDrawer();
  const [openPanel, setOpenPanel] = useState<PanelId | null>(null);
  // Legend open (the key from when it was a pinned card; same meaning: on screen).
  const [legendPinned, setLegendPinned] = usePersistedMapSetting('legend-pinned', false, isBool);
  // Ids of rows and sections the user folded shut; all start open.
  const [collapsedSections, setCollapsedSections] = usePersistedMapSetting<string[]>(
    'collapsed-sections',
    [],
    isStringArray
  );
  const isOpenSection = (id: string) => !collapsedSections.includes(id);
  const setSectionOpen = (id: string, open: boolean) =>
    setCollapsedSections((cur) =>
      open ? cur.filter((s) => s !== id) : cur.includes(id) ? cur : [...cur, id].sort()
    );

  const {
    fabs,
    variant = 'embed',
    basemaps = [],
    selectedBasemapId,
    onSelectBasemap,
    tilt3D = false,
    onToggleTilt,
    buildings = false,
    onToggleBuildings,
    buildingsBelowZoom = false,
    nodeScale = 1,
    onNodeScale,
    arcWidthScale = 1,
    onArcWidthScale,
    arcFadeMs = DEFAULT_ARC_FADE_MS,
    onArcFadeMs,
    linkWidthScale = 1,
    onLinkWidthScale,
    neonNodes = false,
    onToggleNeon,
    equalNodeSizes = false,
    onToggleEqualNodeSizes,
    roleColors = DEFAULT_NODE_ROLE_COLORS,
    onRoleColorChange,
    onResetRoleColors,
    labelMode = 'off',
    onLabelMode,
    steadyLabels = false,
    onToggleSteadyLabels,
    linksOn = false,
    onToggleLinks,
    linkMode = 'liveness',
    onLinkMode,
    linkAgePanel,
    linkConfidence = 2,
    onLinkConfidence,
    linkMaxKm = 0,
    onLinkMaxKm,
    fullscreen = false,
    onToggleFullscreen,
    onExportGpx,
    lineOfSightOn = false,
    onToggleLineOfSight,
    portalContainer,
    telemetryOn = false,
    onToggleTelemetry,
    sidebarOpen = false,
    onSearch,
    onSearchPick,
    legendContent,
    layerLegend,
    nodeRoles,
    extraLayers = [],
    filterSections = [],
    extraSettings = [],
    map = null,
    onHome,
    toolToggles = [],
  } = props;
  const full = variant === 'full';
  const asChips = full && arrangement === 'chips';

  const roleLabel: Record<number, string> = {
    [CONTACT_TYPE_CLIENT]: t('map_type_client'),
    [CONTACT_TYPE_REPEATER]: t('map_type_repeater'),
    [CONTACT_TYPE_ROOM]: t('map_type_room'),
    [CONTACT_TYPE_SENSOR]: t('map_type_sensor'),
  };
  const legendBody = legendContent ?? <MapLegend roleColors={roleColors} />;

  // --- Layers panel ----------------------------------------------------------
  const layerRows: MapLayerRow[] = [...extraLayers];
  if (fabs.links) {
    layerRows.push({
      id: 'links',
      label: t('map_links_label'),
      on: linksOn,
      onToggle: (on) => onToggleLinks?.(on),
      settings: (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              {t('map_links_mode_label')}
            </span>
            <SegmentedControl
              aria-label={t('map_links_mode_label')}
              value={linkMode}
              onValueChange={(mode) => onLinkMode?.(mode)}
              options={[
                { value: 'liveness', label: t('map_links_mode_liveness') },
                { value: 'advert', label: t('map_links_mode_advert') },
                { value: 'traffic', label: t('map_links_mode_traffic') },
              ]}
            />
          </div>
          {linkMode !== 'liveness' && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t('map_links_confidence_label')}
              </span>
              <SegmentedControl
                aria-label={t('map_links_confidence_label')}
                value={String(linkConfidence) as '1' | '2' | '3'}
                onValueChange={(v) => onLinkConfidence?.(Number(v) as 1 | 2 | 3)}
                options={[
                  { value: '1', label: t('map_links_confidence_low') },
                  { value: '2', label: t('map_links_confidence_medium') },
                  { value: '3', label: t('map_links_confidence_high') },
                ]}
              />
            </div>
          )}
          {linkMode !== 'liveness' && linkAgePanel}
          {onLinkMaxKm && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              <span className="font-medium">{t('map_links_max_km_label')}</span>
              <Input
                type="number"
                fieldSize="xs"
                inputMode="numeric"
                min={0}
                max={LINK_MAX_KM_UPPER}
                step={1}
                value={linkMaxKm > 0 ? linkMaxKm : ''}
                placeholder={t('map_links_max_km_placeholder')}
                aria-label={t('map_links_max_km_label')}
                onChange={(e) => {
                  const km = e.target.value === '' ? 0 : Number(e.target.value);
                  if (Number.isFinite(km) && km >= 0 && km <= LINK_MAX_KM_UPPER) onLinkMaxKm(km);
                }}
              />
              <span>{t('map_links_max_km_hint')}</span>
            </label>
          )}
        </>
      ),
    });
  }
  if (fabs.telemetry) {
    layerRows.push({
      id: 'telemetry',
      label: t('map_telemetry_label'),
      on: telemetryOn,
      onToggle: (on) => onToggleTelemetry?.(on),
    });
  }
  const orderedLayers = orderBy(layerRows, LAYER_ORDER);
  const hasLayersPanel = fabs.layers || fabs.labelMode || fabs.legend || orderedLayers.length > 0;
  const mapFields = (
    <>
      {fabs.layers && (
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          {t('map_basemap_label')}
          <Select
            fieldSize="sm"
            value={selectedBasemapId}
            onChange={(e) => onSelectBasemap?.(e.target.value)}
          >
            {basemaps.map((b) => (
              <option key={b.id} value={b.id}>
                {t(b.label)}
              </option>
            ))}
          </Select>
        </label>
      )}
      {fabs.labelMode && (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">{t('map_labels_label')}</span>
          <SegmentedControl
            aria-label={t('map_labels_label')}
            value={labelMode}
            onValueChange={(mode) => onLabelMode?.(mode)}
            options={[
              { value: 'off', label: t('map_labels_off') },
              { value: 'name', label: t('map_labels_name') },
              { value: 'tag', label: t('map_labels_tag') },
            ]}
          />
          {onToggleSteadyLabels && labelMode !== 'off' && (
            <SettingRow
              label={t('map_steady_labels_label')}
              checked={steadyLabels}
              onCheckedChange={onToggleSteadyLabels}
              hint={t('map_steady_labels_hint')}
            />
          )}
        </div>
      )}
    </>
  );
  const layersBody = (
    <div className="flex flex-col gap-3">
      {mapFields}
      {orderedLayers.length > 0 && (
        <div className="flex flex-col divide-y divide-border">
          {orderedLayers.map((row) => (
            <SettingRow
              key={row.id}
              data-testid={`map-layer-${row.id}`}
              label={row.label}
              checked={row.on}
              onCheckedChange={row.onToggle}
              hint={row.hint}
              status={row.on ? row.status : undefined}
              open={isOpenSection(row.id)}
              onOpenChange={(open) => setSectionOpen(row.id, open)}
            >
              {row.on ? row.settings : undefined}
            </SettingRow>
          ))}
        </div>
      )}
      {/* On a phone the legend lives here, at the end of the Layers sheet. */}
      {fabs.legend && compact && (
        <section aria-label={t('map_legend')} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t('map_legend')}
          </h3>
          {legendBody}
        </section>
      )}
    </div>
  );

  // --- Filters panel ---------------------------------------------------------
  const activeFilters = filterSections.filter((f) => f.active);
  const resetAllFilters = () => activeFilters.forEach((f) => f.onReset());
  const panelFilters = filterSections.filter((f) => !f.layer);
  const openFilter = (f: MapFilterSection) => {
    if (f.layer) {
      setSectionOpen(f.layer, true);
      setOpenPanel('layers');
    } else {
      setOpenPanel('filters');
    }
  };
  const filtersBody = (
    <div className="flex flex-col divide-y divide-border">
      {panelFilters.map((f) => (
        <SettingRow
          key={f.id}
          data-testid={`map-filter-${f.id}`}
          label={f.title}
          hint={f.hint}
          open={isOpenSection(f.id)}
          onOpenChange={(open) => setSectionOpen(f.id, open)}
        >
          {f.body}
        </SettingRow>
      ))}
    </div>
  );
  const activePanelFilters = panelFilters.filter((f) => f.active);
  const filtersName =
    activePanelFilters.length > 0
      ? t('map_group_active', {
          label: t('map_group_filters'),
          count: activePanelFilters.length,
          list: activePanelFilters.map((f) => f.chipLabel).join(', '),
        })
      : t('map_group_filters');

  // --- Map settings panel ----------------------------------------------------
  const settingsSections: MapSettingsSection[] = [...extraSettings];
  if (fabs.nodeSize) {
    settingsSections.push({
      id: 'nodes',
      title: t('map_settings_nodes'),
      body: (
        <div className="flex flex-col gap-2">
          <Slider
            label={t('map_node_size_label')}
            min={0.5}
            max={2.5}
            step={0.1}
            value={nodeScale}
            valueText={`${nodeScale.toFixed(1)}x`}
            onValueChange={(v) => onNodeScale?.(v)}
          />
          {onToggleEqualNodeSizes && (
            <SettingRow
              label={t('map_equal_node_sizes_label')}
              checked={equalNodeSizes}
              onCheckedChange={onToggleEqualNodeSizes}
            />
          )}
          {onToggleNeon && (
            <SettingRow
              label={t('map_neon_nodes_label')}
              checked={neonNodes}
              onCheckedChange={onToggleNeon}
            />
          )}
          {onRoleColorChange && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('map_node_colors_label')}
                </span>
                {onResetRoleColors && (
                  <Button variant="link" size="2xs" onClick={onResetRoleColors}>
                    {t('map_node_colors_reset')}
                  </Button>
                )}
              </div>
              {NODE_ROLE_TYPES.map((type) => (
                <label key={type} className="flex items-center justify-between gap-2 text-sm">
                  <span>{roleLabel[type]}</span>
                  <input
                    type="color"
                    className="h-7 w-10 cursor-pointer rounded border border-border bg-transparent p-0"
                    value={roleColors[type] ?? DEFAULT_NODE_ROLE_COLORS[type]}
                    aria-label={t('map_node_color_for', { role: roleLabel[type] })}
                    onChange={(e) => onRoleColorChange(type, e.target.value)}
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      ),
    });
  }
  if (onArcWidthScale || onArcFadeMs) {
    settingsSections.push({
      id: 'packet-style',
      title: t('map_settings_packets'),
      body: (
        <div className="flex flex-col gap-2">
          {onArcWidthScale && (
            <Slider
              label={t('map_arc_width_label')}
              min={0.5}
              max={4}
              step={0.5}
              value={arcWidthScale}
              valueText={`${arcWidthScale}x`}
              onValueChange={onArcWidthScale}
            />
          )}
          {onArcFadeMs && (
            <Slider
              label={t('map_arc_fade_label')}
              min={0}
              max={ARC_FADE_PRESETS_MS.length - 1}
              step={1}
              value={Math.max(0, (ARC_FADE_PRESETS_MS as readonly number[]).indexOf(arcFadeMs))}
              valueText={
                arcFadeMs < 60_000
                  ? t('map_arc_fade_value_s', { seconds: Math.round(arcFadeMs / 1000) })
                  : t('map_arc_fade_value_min', { minutes: Math.round(arcFadeMs / 60_000) })
              }
              onValueChange={(i) => onArcFadeMs(ARC_FADE_PRESETS_MS[i])}
            />
          )}
        </div>
      ),
    });
  }
  if (onLinkWidthScale) {
    settingsSections.push({
      id: 'link-style',
      title: t('map_settings_links'),
      body: (
        <Slider
          label={t('map_link_width_label')}
          min={0.5}
          max={4}
          step={0.5}
          value={linkWidthScale}
          valueText={`${linkWidthScale}x`}
          onValueChange={onLinkWidthScale}
        />
      ),
    });
  }
  if (fabs.buildings && onToggleBuildings) {
    settingsSections.push({
      id: 'buildings',
      title: t('map_3d_view'),
      body: (
        <SettingRow
          label={t('map_buildings_in_3d')}
          checked={buildings}
          onCheckedChange={onToggleBuildings}
          hint={t('map_buildings_in_3d_help')}
        />
      ),
    });
  }
  const orderedSettings = orderBy(settingsSections, SETTINGS_ORDER);
  const settingsBody = (
    <div className="flex flex-col gap-4">
      {orderedSettings.map((s) => (
        <section
          key={s.id}
          aria-labelledby={`map-settings-${s.id}`}
          className="flex flex-col gap-2"
        >
          <h3
            id={`map-settings-${s.id}`}
            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            {s.title}
          </h3>
          {s.body}
        </section>
      ))}
    </div>
  );

  // --- Panels and tools --------------------------------------------------------
  const panels: {
    id: PanelId;
    label: string;
    name: string;
    icon: ReactNode;
    body: ReactNode;
    badge?: number;
  }[] = [];
  if (hasLayersPanel) {
    panels.push({
      id: 'layers',
      label: t('map_group_layers'),
      name: t('map_group_layers'),
      icon: <Layers size={20} aria-hidden />,
      body: layersBody,
    });
  }
  if (panelFilters.length > 0) {
    panels.push({
      id: 'filters',
      label: t('map_group_filters'),
      name: filtersName,
      icon: <Filter size={20} aria-hidden />,
      body: filtersBody,
      badge: activePanelFilters.length || undefined,
    });
  }
  if (orderedSettings.length > 0) {
    panels.push({
      id: 'settings',
      label: t('map_group_settings'),
      name: t('map_group_settings'),
      icon: <SlidersHorizontal size={20} aria-hidden />,
      body: settingsBody,
    });
  }

  const tools: MapToolItem[] = [];
  if (fabs.lineOfSight && onToggleLineOfSight) {
    tools.push({
      id: 'line-of-sight',
      label: t('los_title'),
      icon: <Mountain size={16} aria-hidden />,
      active: lineOfSightOn,
      onSelect: () => onToggleLineOfSight(!lineOfSightOn),
    });
  }
  for (const tool of toolToggles) {
    tools.push({
      id: tool.id,
      label: tool.label,
      icon: tool.icon,
      active: tool.active,
      onSelect: tool.onClick,
    });
  }
  if (fabs.gpxExport && onExportGpx) {
    tools.push({
      id: 'gpx-export',
      label: t('map_gpx_export'),
      icon: <Download size={16} aria-hidden />,
      onSelect: onExportGpx,
    });
  }
  // The chips have a button of their own for fullscreen.
  if (fabs.fullscreen && onToggleFullscreen && !asChips) {
    tools.push({
      id: 'fullscreen',
      label: fullscreen ? t('map_fullscreen_exit') : t('map_fullscreen_enter'),
      icon: fullscreen ? <Minimize size={16} aria-hidden /> : <Maximize size={16} aria-hidden />,
      active: fullscreen,
      onSelect: onToggleFullscreen,
    });
  }

  const activePanel = asChips ? null : (panels.find((p) => p.id === openPanel) ?? null);
  const togglePanel = (id: PanelId) => setOpenPanel((cur) => (cur === id ? null : id));

  // Desktop panel: Escape, a click on the map or its own close button shut it.
  // The phone sheet does this itself.
  const desktopPanelOpen = !compact && activePanel != null;
  const panelRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  // Only the desktop button column; the phone bar and the chip row have no rows to count.
  const railRows = useRailRows(railRef, !asChips && !(full && compact));
  const closePanel = (focusTrigger: boolean) => {
    const id = openPanel;
    setOpenPanel(null);
    if (focusTrigger && id)
      railRef.current?.querySelector<HTMLElement>(`[data-panel-id="${id}"]`)?.focus();
  };
  useDismiss({
    enabled: desktopPanelOpen,
    inside: [panelRef, railRef],
    onDismiss: () => closePanel(true),
    // Presses on popups, the playback bar or the line of sight panel must not
    // close it; only a click on the map itself does (below).
    outside: false,
    // An Escape that closed a dialog above the map leaves the panel open.
    skipHandledEscape: true,
  });
  useEffect(() => {
    if (!desktopPanelOpen || !map) return;
    // MapLibre's click: not fired after a drag, nor for presses on popups or
    // other overlays, so panning the map keeps the panel open.
    const onMapClick = () => setOpenPanel(null);
    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [desktopPanelOpen, map]);
  // Move focus into a panel that opens, so Tab continues inside it.
  useEffect(() => {
    if (desktopPanelOpen) panelRef.current?.focus();
  }, [desktopPanelOpen, openPanel]);

  if (asChips) {
    return (
      <MapChipControls
        map={map}
        layers={orderedLayers}
        filters={filterSections}
        settings={orderedSettings}
        mapFields={mapFields}
        tools={tools}
        nodeRoles={nodeRoles}
        legend={fabs.legend ? legendBody : undefined}
        layerLegend={layerLegend}
        onSearch={fabs.search ? onSearch : undefined}
        onSearchPick={onSearchPick}
        zoom={fabs.nav}
        tilt3D={tilt3D}
        onToggleTilt={fabs.tilt ? onToggleTilt : undefined}
        buildingsBelowZoom={buildings && buildingsBelowZoom}
        onHome={fabs.nav ? onHome : undefined}
        fullscreen={fullscreen}
        onToggleFullscreen={fabs.fullscreen ? onToggleFullscreen : undefined}
      />
    );
  }

  const panelButton = (p: (typeof panels)[number]) => (
    <MapControlButton
      key={p.id}
      label={p.name}
      data-panel-id={p.id}
      expanded={openPanel === p.id}
      controls={`map-panel-${p.id}`}
      badge={p.badge}
      onClick={() => togglePanel(p.id)}
    >
      {p.icon}
    </MapControlButton>
  );

  const chips =
    full && activeFilters.length > 0 ? (
      <div
        role="group"
        aria-label={t('map_active_filters')}
        data-testid="map-filter-chips"
        className={cn(
          'pointer-events-none flex max-w-full gap-1.5',
          compact ? 'overflow-x-auto [scrollbar-width:none]' : 'flex-wrap'
        )}
      >
        {activeFilters.map((f) => (
          <FilterChip
            key={f.id}
            label={f.chipLabel}
            onRemove={f.onReset}
            onOpen={() => openFilter(f)}
          />
        ))}
        {activeFilters.length > 1 && (
          <Button
            variant="outline"
            size="2xs"
            className="pointer-events-auto h-7 shrink-0 rounded-full bg-card shadow-sm pointer-coarse:h-9"
            onClick={resetAllFilters}
          >
            {t('map_filters_reset_all')}
          </Button>
        )}
      </div>
    ) : null;

  const resetAllButton =
    activePanel?.id === 'filters' && activeFilters.length > 0 ? (
      <Button variant="link" size="2xs" onClick={resetAllFilters}>
        {t('map_filters_reset_all')}
      </Button>
    ) : null;

  const sheet = compact && (
    <BottomSheet
      open={activePanel != null}
      onOpenChange={(o) => !o && setOpenPanel(null)}
      title={activePanel?.label ?? t('map_controls_title')}
      description={t('map_controls_title')}
      container={portalContainer}
    >
      {resetAllButton && <div className="-mt-1 mb-1 flex justify-end">{resetAllButton}</div>}
      <div id={activePanel ? `map-panel-${activePanel.id}` : undefined}>{activePanel?.body}</div>
    </BottomSheet>
  );

  const leftOffset = isMobile && sidebarOpen ? 'left-[288px]' : 'left-3';

  // --- Phone and touch tablet: top row, navigation, bottom bar, sheets ---------
  if (full && compact) {
    return (
      <>
        <div
          data-testid="map-top-bar"
          className={cn(
            'pointer-events-none absolute right-3 top-3 z-map-chrome flex items-start gap-2 transition-[left] duration-200',
            leftOffset
          )}
        >
          {fabs.search && onSearch && (
            <MapSearchBox collapsible onSearch={onSearch} onSearchPick={onSearchPick} />
          )}
          <div className="min-w-0 flex-1 pt-1.5">{chips}</div>
          <div className="pointer-events-auto">
            <MapToolsMenu items={tools} placement="below" />
          </div>
        </div>
        {(fabs.nav || fabs.tilt) && (
          <MapNavGroup
            className="absolute right-3 top-16 z-map-chrome mt-1"
            hideZoom
            map={map}
            tilt3D={tilt3D}
            onToggleTilt={fabs.tilt ? onToggleTilt : undefined}
            buildingsBelowZoom={buildings && buildingsBelowZoom}
            onHome={fabs.nav ? onHome : undefined}
          />
        )}
        <nav
          ref={railRef}
          aria-label={t('map_controls_title')}
          data-testid="map-bottom-bar"
          data-buddy-anchor={BUDDY_ANCHORS.mapControls}
          className="pointer-events-auto absolute inset-x-0 bottom-0 z-map-chrome flex h-12 items-stretch justify-around border-t border-border bg-card/95 text-card-foreground"
          style={{ paddingBottom: 'var(--safe-area-bottom)' }}
        >
          {panels.map((p) => (
            <Button
              key={p.id}
              variant="ghost"
              data-panel-id={p.id}
              aria-label={p.name}
              aria-expanded={openPanel === p.id}
              aria-controls={`map-panel-${p.id}`}
              className={cn(
                'relative h-full flex-1 gap-1.5 rounded-none text-xs',
                openPanel === p.id && 'text-primary'
              )}
              onClick={() => togglePanel(p.id)}
            >
              {p.icon}
              <span>{p.label}</span>
              {p.badge != null && (
                <span
                  aria-hidden
                  className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-tiny font-semibold leading-none text-primary-foreground"
                >
                  {p.badge}
                </span>
              )}
            </Button>
          ))}
        </nav>
        {sheet}
      </>
    );
  }

  // --- Desktop (and every small embedded map) -----------------------------------
  return (
    <>
      <div
        data-testid="map-fab-stack"
        className={cn(
          // top-3 + bottom-3 give the rail a height to fill, so it can wrap (below).
          'pointer-events-none absolute bottom-3 top-3 z-map-chrome flex flex-col items-start gap-2 transition-[left] duration-200',
          leftOffset,
          full && 'right-16'
        )}
      >
        {full && fabs.search && onSearch && !compact && (
          <MapSearchBox onSearch={onSearch} onSearchPick={onSearchPick} />
        )}
        {!compact && chips}
        <div className="flex min-h-0 flex-1 items-start gap-2">
          {/* A column of 40 px buttons; on a short map the rest flows into a
              second column instead of dropping below the map. The row count
              comes from useRailRows; auto-fit is only the fallback until the
              column is laid out. */}
          <div
            ref={railRef}
            data-testid="map-fab-rail"
            className={cn(
              'pointer-events-auto grid max-h-full grid-flow-col grid-rows-[repeat(auto-fit,2.5rem)] gap-2.5',
              compact && activePanel && 'invisible'
            )}
            style={railRows ? { gridTemplateRows: `repeat(${railRows}, 2.5rem)` } : undefined}
            data-buddy-anchor={BUDDY_ANCHORS.mapControls}
          >
            {panels.map(panelButton)}
            <MapToolsMenu items={tools} placement="right" />
          </div>
          {desktopPanelOpen && activePanel && (
            <FloatingPanel
              ref={panelRef}
              id={`map-panel-${activePanel.id}`}
              data-testid="map-panel"
              title={activePanel.label}
              onClose={() => closePanel(true)}
              headerExtra={resetAllButton}
              className="max-h-full"
            >
              {activePanel.body}
            </FloatingPanel>
          )}
        </div>
        {fabs.legend && !compact && (
          <LegendDock open={legendPinned} onOpenChange={setLegendPinned}>
            {legendBody}
          </LegendDock>
        )}
      </div>
      {full && (fabs.nav || fabs.tilt) && (
        <MapNavGroup
          className="absolute right-3 top-3 z-map-chrome"
          map={map}
          tilt3D={tilt3D}
          onToggleTilt={fabs.tilt ? onToggleTilt : undefined}
          buildingsBelowZoom={buildings && buildingsBelowZoom}
          onHome={fabs.nav ? onHome : undefined}
        />
      )}
      {sheet}
    </>
  );
}
