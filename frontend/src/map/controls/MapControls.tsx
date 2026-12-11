import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import {
  Layers,
  Search,
  Building2,
  Rotate3d,
  Filter,
  Activity,
  Pin,
  Settings,
  Maximize,
  Minimize,
  Download,
  X,
  ChevronDown,
  Mountain,
} from 'lucide-react';
import { useT } from '../../i18n';
import { BUDDY_ANCHORS } from '../../buddy/buddyAnchors';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../../components/ui/sheet';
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
import { Checkbox } from '../../components/ui/checkbox';
import { Button } from '../../components/ui/button';
import { useDismiss } from '../../hooks/useDismiss';

export type MapLinkMode = 'liveness' | 'advert' | 'traffic';

export interface FabConfig {
  layers?: boolean;
  legend?: boolean;
  search?: boolean;
  tilt?: boolean;
  buildings?: boolean;
  nodeSize?: boolean;
  links?: boolean;
  labelMode?: boolean;
  telemetry?: boolean;
  fullscreen?: boolean;
  gpxExport?: boolean;
  lineOfSight?: boolean;
}

export interface BasemapOption {
  id: string;
  label: string; // i18n key or literal
}

export interface ExtraFab {
  id: string;
  label: string; // already-resolved label
  icon: ReactNode;
  panel: ReactNode;
  /** A filter set away from its default; counted on the group's rail button. */
  active?: boolean;
}

/** What a map search found among the nodes with a location. */
export interface MapSearchResult {
  /** Nodes on the map first; `hidden` = a filter keeps it off the map. */
  matches: { key: string; name: string; hidden: boolean }[];
  /** The map already flew to the one clear hit. */
  flown: boolean;
}

/** Search results listed at most; the rest is counted. */
const SEARCH_LIST_MAX = 8;

/** A map tool button (Reach forecast) placed right after Line of sight. */
export interface MapToolToggle {
  id: string;
  label: string; // already-resolved label
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
}

export interface MapControlsProps {
  fabs: FabConfig;
  basemaps?: BasemapOption[];
  selectedBasemapId?: string;
  onSelectBasemap?: (id: string) => void;
  tilt3D?: boolean;
  onToggleTilt?: (on: boolean) => void;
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
  /** Omitted when the browser cannot go fullscreen; the FAB is then hidden. */
  onToggleFullscreen?: () => void;
  /** Export the currently-filtered nodes as a GPX file. Omitted hides the FAB. */
  onExportGpx?: () => void;
  /** Line of sight tool on/off. */
  lineOfSightOn?: boolean;
  onToggleLineOfSight?: (on: boolean) => void;
  /** Where the compact bottom sheet portals to (the fullscreen element, if any). */
  portalContainer?: HTMLElement | null;
  telemetryOn?: boolean;
  onToggleTelemetry?: (on: boolean) => void;
  sidebarOpen?: boolean;
  onSearch?: (query: string) => MapSearchResult | undefined;
  /** A node picked from the result list; `hidden` asks to show it anyway. */
  onSearchPick?: (key: string, hidden: boolean) => void;
  legendContent?: ReactNode;
  extraFabs?: ExtraFab[];
  /** The map, so a click on it closes the desktop panel. */
  mapRef?: RefObject<MlMap | null>;
  /** Tool buttons drawn right after Line of sight. */
  toolToggles?: MapToolToggle[];
}

const FAB_CLASS =
  'relative flex h-11 w-11 items-center justify-center rounded-full border border-border ' +
  'bg-card text-card-foreground shadow-lg transition-colors hover:border-foreground/40 ' +
  'focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-primary';

type PanelPos = { x: number; y: number };
// Right of the rail (12 + 44) and a 224px panel beside it (+8 +224 +8), so a
// newly pinned legend does not cover the panel it was pinned from.
const DEFAULT_LEGEND_POS: PanelPos = { x: 296, y: 8 };
const isPanelPos = (v: unknown): v is PanelPos =>
  typeof v === 'object' &&
  v !== null &&
  Number.isFinite((v as PanelPos).x) &&
  Number.isFinite((v as PanelPos).y);
const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');

interface PanelDef {
  id: string;
  label: string;
  icon: ReactNode;
  body: ReactNode;
  /** Labels of the sections that are set away from their default (filters). */
  activeLabels?: string[];
}

/** A floating, draggable copy of a panel body that stays on screen until
 *  closed. Dragged by its header; clamped to the map (its offset parent). */
function PinnedPanel({
  title,
  dragHint,
  closeLabel,
  initial,
  onMoveEnd,
  onClose,
  children,
}: {
  title: string;
  dragHint: string;
  closeLabel: string;
  initial: PanelPos;
  onMoveEnd?: (pos: PanelPos) => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState(initial);

  // A remembered position may sit outside a smaller map; pull it back in.
  useEffect(() => {
    const card = cardRef.current;
    const parent = card?.offsetParent as HTMLElement | null;
    if (!card || !parent) return;
    const maxX = Math.max(0, parent.clientWidth - card.offsetWidth);
    const maxY = Math.max(0, parent.clientHeight - card.offsetHeight);
    setPos((p) =>
      p.x > maxX || p.y > maxY ? { x: Math.min(p.x, maxX), y: Math.min(p.y, maxY) } : p
    );
  }, []);

  const onPointerDown = (e: ReactPointerEvent) => {
    const card = cardRef.current;
    if (!card) return;
    const rect = card.getBoundingClientRect();
    grab.current = { dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const card = cardRef.current;
    const parent = card?.offsetParent as HTMLElement | null;
    if (!grab.current || !card || !parent) return;
    const pr = parent.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(e.clientX - pr.left - grab.current.dx, pr.width - card.offsetWidth)
    );
    const y = Math.max(
      0,
      Math.min(e.clientY - pr.top - grab.current.dy, pr.height - card.offsetHeight)
    );
    setPos({ x, y });
  };
  const onPointerUp = (e: ReactPointerEvent) => {
    if (grab.current) onMoveEnd?.(pos);
    grab.current = null;
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
  };

  return (
    <div
      ref={cardRef}
      className="pointer-events-auto absolute z-map-popover w-56 rounded-md border border-border bg-popover text-popover-foreground shadow-lg"
      style={{ left: pos.x, top: pos.y }}
    >
      <div
        className="flex cursor-move touch-none select-none items-center justify-between gap-2 border-b border-border px-3 py-2"
        title={dragHint}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        <span className="text-sm font-semibold">{title}</span>
        <button
          type="button"
          aria-label={closeLabel}
          title={closeLabel}
          className="rounded p-0.5 text-muted-foreground hover:bg-accent/50 hover:text-foreground"
          onClick={onClose}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <X size={16} aria-hidden />
        </button>
      </div>
      <div className="max-h-[50vh] overflow-y-auto p-3">{children}</div>
    </div>
  );
}

export function MapControls(props: MapControlsProps) {
  const t = useT();
  const compact = useIsCompactMap();
  // The sidebar overlays the FABs only where it is the slide-in drawer (below
  // 768px). Tablets/touch laptops keep the persistent sidebar, so the shift
  // uses the drawer query itself, not the compact map (or MOBILE_QUERY, which
  // also matches at exactly 768px where there is no drawer).
  const isMobile = useIsSidebarDrawer();
  const [openPanel, setOpenPanel] = useState<string | null>(null);
  const [legendPinned, setLegendPinned] = usePersistedMapSetting(
    'remoteterm-map-legend-pinned',
    false,
    isBool
  );
  const [legendPos, setLegendPos] = usePersistedMapSetting<PanelPos>(
    'remoteterm-map-legend-pos',
    DEFAULT_LEGEND_POS,
    isPanelPos
  );
  // Section ids the user folded shut inside the group panels; all start open.
  const [collapsedSections, setCollapsedSections] = usePersistedMapSetting<string[]>(
    'remoteterm-map-collapsed-sections',
    [],
    isStringArray
  );
  const toggleSection = (id: string) =>
    setCollapsedSections((cur) =>
      cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id].sort()
    );

  const {
    fabs,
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
    extraFabs = [],
    mapRef,
    toolToggles = [],
  } = props;

  const [searchValue, setSearchValue] = useState('');
  const [searchResult, setSearchResult] = useState<{
    query: string;
    result: MapSearchResult;
  } | null>(null);

  const roleLabel: Record<number, string> = {
    [CONTACT_TYPE_CLIENT]: t('map_type_client'),
    [CONTACT_TYPE_REPEATER]: t('map_type_repeater'),
    [CONTACT_TYPE_ROOM]: t('map_type_room'),
    [CONTACT_TYPE_SENSOR]: t('map_type_sensor'),
  };

  const legendBody = legendContent ?? <MapLegend roleColors={roleColors} />;

  // Each control's panel body, keyed by control id. Built-in bodies are defined
  // here; the MapView-supplied extra panels are folded in by id below. Group FABs
  // then stack their member sections into one panel.
  type Section = { id: string; title: string; body: ReactNode; active?: boolean };
  const sectionById: Record<string, Section> = {};

  if (fabs.layers) {
    sectionById.layers = {
      id: 'layers',
      title: t('map_basemap_label'),
      body: (
        <Select
          fieldSize="sm"
          aria-label={t('map_basemap_label')}

          value={selectedBasemapId}
          onChange={(e) => onSelectBasemap?.(e.target.value)}
        >
          {basemaps.map((b) => (
            <option key={b.id} value={b.id}>
              {t(b.label)}
            </option>
          ))}
        </Select>
      ),
    };
  }
  if (fabs.nodeSize) {
    sectionById.nodeSize = {
      id: 'nodeSize',
      title: t('map_node_size_label'),
      body: (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t('map_node_size_label')}
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={nodeScale}
              aria-label={t('map_node_size_label')}
              onChange={(e) => onNodeScale?.(Number(e.target.value))}
            />
          </label>
          {onToggleEqualNodeSizes && (
            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{t('map_equal_node_sizes_label')}</span>
              <Checkbox
                checked={equalNodeSizes}
                aria-label={t('map_equal_node_sizes_label')}
                onChange={(e) => onToggleEqualNodeSizes(e.target.checked)}
              />
            </label>
          )}
          {onToggleNeon && (
            <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{t('map_neon_nodes_label')}</span>
              <Checkbox
                checked={neonNodes}
                aria-label={t('map_neon_nodes_label')}
                onChange={(e) => onToggleNeon(e.target.checked)}
              />
            </label>
          )}
          {onArcWidthScale && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t('map_arc_width_label')}
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.5}
                value={arcWidthScale}
                aria-label={t('map_arc_width_label')}
                onChange={(e) => onArcWidthScale(Number(e.target.value))}
              />
            </label>
          )}
          {onArcFadeMs && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              <span>
                {t('map_arc_fade_label')}:{' '}
                {arcFadeMs < 60_000
                  ? t('map_arc_fade_value_s', { seconds: Math.round(arcFadeMs / 1000) })
                  : t('map_arc_fade_value_min', { minutes: Math.round(arcFadeMs / 60_000) })}
              </span>
              <input
                type="range"
                min={0}
                max={ARC_FADE_PRESETS_MS.length - 1}
                step={1}
                value={Math.max(0, (ARC_FADE_PRESETS_MS as readonly number[]).indexOf(arcFadeMs))}
                aria-label={t('map_arc_fade_label')}
                onChange={(e) => onArcFadeMs(ARC_FADE_PRESETS_MS[Number(e.target.value)])}
              />
            </label>
          )}
          {onLinkWidthScale && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t('map_link_width_label')}
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.5}
                value={linkWidthScale}
                aria-label={t('map_link_width_label')}
                onChange={(e) => onLinkWidthScale(Number(e.target.value))}
              />
            </label>
          )}
          {onRoleColorChange && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  {t('map_node_colors_label')}
                </span>
                {onResetRoleColors && (
                  <button
                    type="button"
                    className="text-tiny text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    onClick={onResetRoleColors}
                  >
                    {t('map_node_colors_reset')}
                  </button>
                )}
              </div>
              {NODE_ROLE_TYPES.map((type) => (
                <label
                  key={type}
                  className="flex items-center justify-between gap-2 text-xs text-muted-foreground"
                >
                  <span>{roleLabel[type]}</span>
                  <input
                    type="color"
                    className="h-6 w-9 cursor-pointer rounded border border-border bg-transparent p-0"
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
    };
  }
  if (fabs.labelMode) {
    const labelOptions: { value: 'off' | 'name' | 'tag'; label: string }[] = [
      { value: 'off', label: t('map_labels_off') },
      { value: 'name', label: t('map_labels_name') },
      { value: 'tag', label: t('map_labels_tag') },
    ];
    sectionById.labelMode = {
      id: 'labelMode',
      title: t('map_labels_label'),
      body: (
        <div role="radiogroup" aria-label={t('map_labels_label')} className="flex flex-col gap-1">
          {labelOptions.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={labelMode === opt.value}
              className={
                'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ' +
                (labelMode === opt.value
                  ? 'bg-accent text-accent-foreground'
                  : 'hover:bg-accent/50')
              }
              onClick={() => onLabelMode?.(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      ),
    };
  }
  if (fabs.legend) {
    sectionById.legend = {
      id: 'legend',
      title: t('map_legend'),
      body: (
        <div className="flex flex-col gap-2">
          {!legendPinned && (
            <button
              type="button"
              className="flex items-center gap-1.5 self-start rounded border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-accent/50 hover:text-foreground"
              onClick={() => {
                setLegendPinned(true);
                setOpenPanel(null);
              }}
            >
              <Pin size={14} aria-hidden />
              {t('map_legend_pin')}
            </button>
          )}
          {legendBody}
        </div>
      ),
    };
  }
  if (fabs.links) {
    const confidenceOptions: { level: 1 | 2 | 3; label: string }[] = [
      { level: 1, label: t('map_links_confidence_low') },
      { level: 2, label: t('map_links_confidence_medium') },
      { level: 3, label: t('map_links_confidence_high') },
    ];
    sectionById.links = {
      id: 'links',
      title: t('map_links_label'),
      body: (
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              size="sm"
              checked={linksOn}
              onChange={(e) => onToggleLinks?.(e.target.checked)}
            />
            {t('map_links_enable')}
          </label>
          {linksOn && (
            <div
              role="radiogroup"
              aria-label={t('map_links_mode_label')}
              className="flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {t('map_links_mode_label')}
              </span>
              {(['liveness', 'advert', 'traffic'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={linkMode === mode}
                  className={
                    'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ' +
                    (linkMode === mode ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/50')
                  }
                  onClick={() => onLinkMode?.(mode)}
                >
                  {t(
                    mode === 'liveness'
                      ? 'map_links_mode_liveness'
                      : mode === 'advert'
                        ? 'map_links_mode_advert'
                        : 'map_links_mode_traffic'
                  )}
                </button>
              ))}
            </div>
          )}
          {linksOn && linkMode !== 'liveness' && (
            <div
              role="radiogroup"
              aria-label={t('map_links_confidence_label')}
              className="flex flex-col gap-1"
            >
              <span className="text-xs font-medium text-muted-foreground">
                {t('map_links_confidence_label')}
              </span>
              {confidenceOptions.map((opt) => (
                <button
                  key={opt.level}
                  type="button"
                  role="radio"
                  aria-checked={linkConfidence === opt.level}
                  className={
                    'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ' +
                    (linkConfidence === opt.level
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-accent/50')
                  }
                  onClick={() => onLinkConfidence?.(opt.level)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
          {linksOn && linkMode !== 'liveness' && linkAgePanel}
          {linksOn && onLinkMaxKm && (
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              <span className="font-medium">{t('map_links_max_km_label')}</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={LINK_MAX_KM_UPPER}
                step={1}
                value={linkMaxKm > 0 ? linkMaxKm : ''}
                placeholder={t('map_links_max_km_placeholder')}
                aria-label={t('map_links_max_km_label')}
                className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm text-foreground"
                onChange={(e) => {
                  const km = e.target.value === '' ? 0 : Number(e.target.value);
                  if (Number.isFinite(km) && km >= 0 && km <= LINK_MAX_KM_UPPER) onLinkMaxKm(km);
                }}
              />
              <span>{t('map_links_max_km_hint')}</span>
            </label>
          )}
        </div>
      ),
    };
  }

  if (fabs.telemetry) {
    sectionById.telemetry = {
      id: 'telemetry',
      title: t('map_telemetry_label'),
      body: (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            size="sm"
            checked={telemetryOn}
            onChange={(e) => onToggleTelemetry?.(e.target.checked)}
          />
          {t('map_telemetry_enable')}
        </label>
      ),
    };
  }

  // Fold the MapView-supplied extra panels (since, packets, heard, external) in by id.
  for (const ex of extraFabs) {
    sectionById[ex.id] = { id: ex.id, title: ex.label, body: ex.panel, active: ex.active };
  }

  const GROUPS: { id: string; label: string; icon: ReactNode; memberIds: string[] }[] = [
    {
      id: 'display',
      label: t('map_group_display'),
      icon: <Layers size={20} aria-hidden />,
      memberIds: ['layers', 'labelMode', 'legend', 'screensaver'],
    },
    {
      id: 'style',
      label: t('map_group_style'),
      icon: <Settings size={20} aria-hidden />,
      memberIds: ['nodeSize'],
    },
    {
      id: 'filters',
      label: t('map_group_filters'),
      icon: <Filter size={20} aria-hidden />,
      memberIds: ['since', 'heard', 'roles', 'power', 'hops', 'external', 'wrong-location'],
    },
    {
      id: 'overlays',
      label: t('map_group_overlays'),
      icon: <Activity size={20} aria-hidden />,
      memberIds: [
        'packets',
        'links',
        'telemetry',
        'shared-locations',
        'beacons',
        'trackers',
        'relay-signal',
        'guessed-locations',
        'antenna-register',
      ],
    },
  ];

  const panels: PanelDef[] = [];
  for (const g of GROUPS) {
    const sections = g.memberIds.map((id) => sectionById[id]).filter(Boolean) as Section[];
    if (sections.length === 0) continue;
    panels.push({
      id: g.id,
      label: g.label,
      icon: g.icon,
      activeLabels: sections.filter((s) => s.active).map((s) => s.title),
      body: (
        <div className="flex flex-col gap-4">
          {sections.map((s) => {
            const open = !collapsedSections.includes(s.id);
            const bodyId = `map-section-${s.id}`;
            return (
              <div key={s.id} className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={bodyId}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
                  onClick={() => toggleSection(s.id)}
                >
                  <span>{s.title}</span>
                  <ChevronDown
                    size={14}
                    aria-hidden
                    className={'shrink-0 transition-transform' + (open ? '' : ' -rotate-90')}
                  />
                </button>
                {open && <div id={bodyId}>{s.body}</div>}
              </div>
            );
          })}
        </div>
      ),
    });
  }

  // Search stays standalone (a distinct quick action, not a category).
  if (fabs.search) {
    panels.push({
      id: 'search',
      label: t('map_search'),
      icon: <Search size={20} aria-hidden />,
      body: (
        <div className="flex flex-col gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const result = onSearch?.(searchValue);
              setSearchResult(result ? { query: searchValue.trim(), result } : null);
              // The map flew to the node: get the panel (a sheet on a phone) out of the way.
              if (result?.flown) setOpenPanel(null);
            }}
          >
            <input
              type="search"
              value={searchValue}
              onChange={(e) => {
                setSearchValue(e.target.value);
                setSearchResult(null);
              }}
              aria-label={t('map_search')}
              placeholder={t('map_search')}
              className="w-full rounded border border-border bg-background px-2 py-1.5 text-sm"
            />
          </form>
          {searchResult && !searchResult.result.flown && (
            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              {searchResult.result.matches.length === 0 ? (
                <p role="status">{t('map_search_no_match', { query: searchResult.query })}</p>
              ) : (
                <>
                  <p role="status">
                    {t('map_search_count', { count: searchResult.result.matches.length })}
                  </p>
                  <ul className="flex flex-col gap-0.5" aria-label={t('map_search_results')}>
                    {searchResult.result.matches.slice(0, SEARCH_LIST_MAX).map((m) => (
                      <li key={m.key}>
                        <button
                          type="button"
                          className="flex w-full flex-col items-start rounded px-2 py-1.5 text-left text-sm text-foreground hover:bg-accent/50"
                          onClick={() => {
                            onSearchPick?.(m.key, m.hidden);
                            setSearchResult(null);
                            setOpenPanel(null);
                          }}
                        >
                          <span className="truncate">{m.name}</span>
                          {m.hidden && (
                            <span className="text-xs text-muted-foreground">
                              {t('map_search_hidden_show')}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {searchResult.result.matches.length > SEARCH_LIST_MAX && (
                    <p>
                      {t('map_search_more', {
                        count: searchResult.result.matches.length - SEARCH_LIST_MAX,
                      })}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      ),
    });
  }

  // Direct-toggle FABs (no panel). `active` is omitted for a plain action
  // button (nothing to show pressed) so it renders without aria-pressed.
  const toggles: {
    id: string;
    label: string;
    icon: ReactNode;
    active?: boolean;
    /** Looks muted: switched on but has no effect right now. */
    dimmed?: boolean;
    onClick: () => void;
  }[] = [];
  if (fabs.tilt) {
    toggles.push({
      id: 'tilt',
      // One fixed name; aria-pressed carries on/off (was "2D"/"3D", the state).
      label: t('map_3d_view'),
      icon: <Rotate3d size={20} aria-hidden />,
      active: tilt3D,
      onClick: () => onToggleTilt?.(!tilt3D),
    });
  }
  if (fabs.buildings) {
    toggles.push({
      id: 'buildings',
      label: buildingsBelowZoom ? t('map_buildings_zoom_hint') : t('map_buildings_label'),
      icon: <Building2 size={20} aria-hidden />,
      active: buildings,
      dimmed: buildingsBelowZoom,
      onClick: () => onToggleBuildings?.(!buildings),
    });
  }
  if (fabs.fullscreen && onToggleFullscreen) {
    toggles.push({
      id: 'fullscreen',
      label: fullscreen ? t('map_fullscreen_exit') : t('map_fullscreen_enter'),
      icon: fullscreen ? <Minimize size={20} aria-hidden /> : <Maximize size={20} aria-hidden />,
      active: fullscreen,
      onClick: onToggleFullscreen,
    });
  }
  if (fabs.lineOfSight && onToggleLineOfSight) {
    toggles.push({
      id: 'line-of-sight',
      label: t('los_title'),
      icon: <Mountain size={20} aria-hidden />,
      active: lineOfSightOn,
      onClick: () => onToggleLineOfSight(!lineOfSightOn),
    });
  }
  toggles.push(...toolToggles);
  if (fabs.gpxExport && onExportGpx) {
    toggles.push({
      id: 'gpx-export',
      label: t('map_gpx_export'),
      icon: <Download size={20} aria-hidden />,
      onClick: onExportGpx,
    });
  }

  const activePanel = panels.find((p) => p.id === openPanel) ?? null;
  // Desktop panel: Escape, a click on the map or its own close button shut it.
  // The compact bottom sheet does this itself (Radix).
  const desktopPanelOpen = !compact && activePanel != null;
  const panelRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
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
    const map = mapRef?.current;
    if (!desktopPanelOpen || !map) return;
    // MapLibre's click: not fired after a drag, nor for presses on popups or
    // other overlays, so panning the map keeps the panel open.
    const onMapClick = () => setOpenPanel(null);
    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [desktopPanelOpen, mapRef]);

  return (
    <>
      <div
        data-testid="map-fab-stack"
        className={
          // top-3 + bottom-3 give the rail a height to fill, so it can wrap (below).
          'pointer-events-none absolute bottom-3 top-3 z-map-chrome flex items-start gap-2 transition-[left] duration-200 ' +
          (isMobile && sidebarOpen ? 'left-[288px]' : 'left-3') +
          // The round buttons sit above the bottom sheet, so hide them while it is open.
          (compact && activePanel ? ' invisible' : '')
        }
      >
        {/* A column of 44 px buttons; on a short map (phone landscape) the rest
            flows into a second column instead of dropping below the map. */}
        <div
          ref={railRef}
          data-testid="map-fab-rail"
          className="pointer-events-auto grid max-h-full grid-flow-col grid-rows-[repeat(auto-fit,2.75rem)] gap-2.5"
          data-buddy-anchor={BUDDY_ANCHORS.mapControls}
        >
          {panels.map((p) => {
            const activeCount = p.activeLabels?.length ?? 0;
            // With filters set, the name says which ones, so they are not
            // forgotten once the panel is closed.
            const name =
              activeCount > 0
                ? t('map_group_active', {
                    label: p.label,
                    count: activeCount,
                    list: (p.activeLabels ?? []).join(', '),
                  })
                : p.label;
            return (
              <button
                key={p.id}
                type="button"
                data-panel-id={p.id}
                title={name}
                aria-label={name}
                aria-pressed={openPanel === p.id}
                className={FAB_CLASS + (openPanel === p.id ? ' border-primary' : '')}
                onClick={() => setOpenPanel((cur) => (cur === p.id ? null : p.id))}
              >
                {p.icon}
                {activeCount > 0 && (
                  <span
                    aria-hidden
                    data-testid={`map-fab-badge-${p.id}`}
                    className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-tiny font-semibold leading-none text-primary-foreground"
                  >
                    {activeCount}
                  </span>
                )}
              </button>
            );
          })}
          {toggles.map((tg) => (
            <button
              key={tg.id}
              type="button"
              title={tg.label}
              aria-label={tg.label}
              aria-pressed={tg.active === undefined ? undefined : tg.active}
              className={
                FAB_CLASS +
                (tg.active ? ' border-primary text-primary' : '') +
                (tg.dimmed ? ' opacity-60' : '')
              }
              onClick={tg.onClick}
            >
              {tg.icon}
            </button>
          ))}
        </div>

        {/* Desktop: anchored panel beside the stack. */}
        {!compact && activePanel && (
          <div
            ref={panelRef}
            data-testid="map-panel"
            className="pointer-events-auto max-h-[70vh] w-56 overflow-y-auto rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-lg"
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">{activePanel.label}</span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('common_close')}
                title={t('common_close')}
                onClick={() => closePanel(true)}
              >
                <X size={16} aria-hidden />
              </Button>
            </div>
            {activePanel.body}
          </div>
        )}
      </div>

      {/* Compact: bottom sheet host. */}
      {compact && (
        <Sheet open={activePanel != null} onOpenChange={(o) => !o && setOpenPanel(null)}>
          <SheetContent
            side="bottom"
            className="max-h-[70vh] overflow-y-auto"
            container={portalContainer}
          >
            {/* Padding goes on the children: SheetContent sets its own side padding inline. */}
            <SheetHeader className="px-4">
              <SheetTitle>{activePanel?.label ?? t('map_controls_title')}</SheetTitle>
              <SheetDescription className="sr-only">{t('map_controls_title')}</SheetDescription>
            </SheetHeader>
            <div className="px-4 pb-4 pt-2">{activePanel?.body}</div>
          </SheetContent>
        </Sheet>
      )}

      {/* Legend pinned to the map, draggable, until dismissed. */}
      {legendPinned && (
        <PinnedPanel
          title={t('map_legend')}
          dragHint={t('map_legend_drag_hint')}
          closeLabel={t('map_legend_unpin')}
          initial={legendPos}
          onMoveEnd={setLegendPos}
          onClose={() => setLegendPinned(false)}
        >
          {legendBody}
        </PinnedPanel>
      )}
    </>
  );
}
