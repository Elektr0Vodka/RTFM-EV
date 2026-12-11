import { downloadBlob } from '../utils/download';
import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Popup as MlPopup, Marker as MlMarker, type Map as MlMap } from 'maplibre-gl';
import {
  Zap,
  Clock,
  Globe,
  Radio,
  MapPinOff,
  Boxes,
  MapPin,
  HelpCircle,
  Signal,
  BatteryCharging,
  Navigation,
  Crosshair,
  Orbit,
  RadioTower,
  Waypoints,
} from 'lucide-react';
import type {
  AdvertLinkEdge,
  Contact,
  ExternalMapNode,
  LatestTelemetry,
  RadioConfig,
  TrafficLinkEdge,
} from '../types';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../types';
import { api, isAbortError } from '../api';
import { formatTime } from '../utils/messageParser';
import { contactMatchesQuery } from '../utils/pubkey';
import {
  isValidLocation,
  getEffectiveLocation,
  resolveNodeCoord,
  hasEffectiveLocation,
} from '../utils/pathUtils';
import { parsePacket } from '../utils/visualizerUtils';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import { BASE_TIME_RANGES } from '../utils/timeRanges';
import { useRawPackets } from '../stores/rawPacketStore';
import { useIsDarkTheme } from '../hooks/useIsDarkTheme';
import { useT } from '../i18n';
import { MapSurface } from '../map/MapSurface';
import { setMapLock2D } from '../map/engine/mapLock2D';
import { setBuildings3D } from '../map/engine/buildings3D';
import { createBuildingHeights, type BuildingHeights } from '../map/engine/buildingHeights';
import { createNodesLayer } from '../map/layers/nodesLayer';
import { createNeonNodesOverlay, type NeonNodesOverlay } from '../map/layers/neonNodesLayer';
import { createTelemetryLayer } from '../map/layers/telemetryLayer';
import { NodeMapPopup } from '../map/NodeMapPopup';
import { DateTimeField } from './DateTimeField';
import {
  effectiveRoleColors,
  getSavedNodeRoleColors,
  saveNodeRoleColors,
  DEFAULT_NODE_ROLE_COLORS,
  type NodeRoleColors,
} from '../map/layers/nodeRoleColors';
import { createPacketDeckOverlay, type PacketDeckOverlay } from '../map/layers/packetDeckOverlay';
import { createPacketTimeline, type PacketTimeline } from '../map/packets/packetTimeline';
import {
  createPlaybackController,
  type PlaybackController,
  type PlaybackSnapshot,
} from '../map/packets/playbackController';
import { LOOKBACK_OPTIONS, PlaybackBar } from '../map/controls/PlaybackBar';
import { isBool, isNumberIn, isOneOf, usePersistedMapSetting } from '../map/usePersistedMapSetting';
import {
  SCREENSAVER_DEFAULT_MINUTES,
  SCREENSAVER_MAX_MINUTES,
  SCREENSAVER_MIN_MINUTES,
  SCREENSAVER_MODES,
  flyoverPoints,
  type ScreensaverMode,
} from '../map/screensaver';
import { useMapScreensaver } from '../map/useMapScreensaver';
import { prefersReducedMotion } from '../utils/a11y';
import {
  LINK_MAX_KM_STORAGE_KEY,
  LINK_MAX_KM_UPPER,
  heardContactsOnly,
  isWithinLinkRange,
} from '../map/linkDistance';
import {
  ARC_FADE_PRESETS_MS,
  BUFFER_MAX_MS,
  DEFAULT_ARC_FADE_MS,
} from '../map/packets/packetAnimMath';
import { MapLegend } from '../map/controls/legend/MapLegend';
import { PacketLegend } from '../map/controls/legend/PacketLegend';
import { createClickAudio, type ClickAudio } from '../map/packets/clickAudio';
import { createLinksLayer, type ResolveCoord } from '../map/layers/linksLayer';
import { createAdvertLinksLayer, type LinkClickInfo } from '../map/layers/advertLinksLayer';
import { createExternalNodesLayer, type ExternalNodeProps } from '../map/layers/externalNodesLayer';
import { isContactVisibleForFilters, type HeardFilterMode } from '../map/heardFilter';
import {
  ROLE_FILTER_TYPES,
  isRoleVisibleForFilter,
  parseHiddenRoles,
  serializeHiddenRoles,
} from '../map/roleFilter';
import {
  POWER_SOURCES,
  POWER_SOURCE_LABEL_KEY,
  parseHiddenPowerSources,
  resolvePowerSource,
  serializeHiddenPowerSources,
  type PowerSource,
} from '../utils/powerSource';
import { computeWrongLocationKeys } from '../map/wrongLocation';
import { useSharedLocations } from '../map/useSharedLocations';
import { useTeamBeacons } from '../map/useTeamBeacons';
import { useTrackers } from '../map/useTrackers';
import { useGuessedLocations, type GuessSelf } from '../map/useGuessedLocations';
import { useAdvertPathSummaries } from '../map/useAdvertPathSummaries';
import {
  MAX_HOPS_OPTIONS,
  isMaxHops,
  latestAdvertHops,
  passesHopFilter,
  type MaxHops,
} from '../map/hopFilter';
import { useAntennaRegister } from '../map/useAntennaRegister';
import { ANTENNA_BANDS, type AntennaBand } from '../map/layers/antennaRegisterLayer';
import {
  DEFAULT_PATTERN_LEVEL,
  DEFAULT_PATTERN_MIN_ZOOM,
  PATTERN_LEVELS_DBM,
  PATTERN_MIN_ZOOM_RANGE,
  type PatternLevel,
} from '../map/antennaPatterns';
import { useRelaySignal } from '../map/useRelaySignal';
import { useDistanceUnit } from '../contexts/DistanceUnitContext';
import { formatCoordinates, useCoordinateFormat } from '../utils/coordinateFormat';
import type { SearchNavigateTarget } from './SearchView';
import {
  LINK_AGE_CUSTOM_ID,
  LINK_AGE_FOLLOW_KEY,
  LINK_AGE_FROM_KEY,
  LINK_AGE_PRESET_KEY,
  LINK_AGE_UNTIL_KEY,
  isRelativeLinkAge,
  isStr,
  localDateTimeToEpochSec,
  resolveLinkWindow,
} from '../map/linkAge';
import { LinkAgeControl } from '../map/controls/LinkAgeControl';
import { buildLinkPopup } from '../map/linkPopup';
import { buildTriangulatorUrl } from '../utils/triangulatorLink';
import {
  resolveHomeView,
  readLastView,
  writeLastView,
  type MapHomeMode,
  type MapHomeSettings,
} from '../map/homeView';
import {
  buildPacketNetworkContext,
  createPacketNetworkState,
  ensureSelfNode,
  ingestPacketIntoPacketNetwork,
  projectPacketNetwork,
} from '../networkGraph/packetNetworkGraph';
import type { ExtraFab, MapLinkMode } from '../map/controls/MapControls';
import { buildNodesGpx, gpxExportFilename } from '../utils/gpxExport';
import { contactTypeLabel } from './ContactInfoBody';
import { useCvdColors, useCvdMode } from '../hooks/useCvdColors';
import type { LosEndpoint, LosWorstPoint } from '../los/LineOfSightPanel';
import { LineOfSightMapPanel, nextLosPoints } from '../los/LineOfSightMapPanel';
import { useLineOfSightMap } from '../los/useLineOfSightMap';
import { useReachForecastTool } from '../reach/useReachForecastTool';
import type { Tone } from '../utils/accessibility';
import { Select } from './ui/select';
import { Checkbox } from './ui/checkbox';

interface MapViewProps {
  contacts: Contact[];
  focusedKey?: string | null;
  config?: RadioConfig | null;
  blockedKeys?: string[];
  blockedNames?: string[];
  onSelectContact?: (contact: Contact) => void;
  onOpenContactInfo?: (publicKey: string) => void;
  /** Open the link detail page for the node pair (a, b). */
  onOpenLink?: (a: string, b: string) => void;
  focusedLatLon?: [number, number];
  focusedLabel?: string;
  sidebarOpen?: boolean;
  /** Map startup camera mode (server-side app setting). Defaults to 'auto'. */
  mapHomeMode?: MapHomeMode;
  mapHomeLat?: number | null;
  mapHomeLon?: number | null;
  mapHomeZoom?: number | null;
  /** Open a chat message (shared-locations popup "Open in chat"). */
  onNavigateToMessage?: (target: SearchNavigateTarget) => void;
}

// --- "Heard since" filter ---
// Map adopts the shared base ranges (single source of truth) and keeps its own
// "All" extra. Custom stays a single "heard since <datetime>" input, which fits
// the map better than a From/To range.
type SincePreset = { id: string; labelKey: string; seconds: number | null };
const MAP_SINCE_PRESETS: SincePreset[] = [
  ...BASE_TIME_RANGES.map((r) => ({ id: r.id, labelKey: r.labelKey, seconds: r.seconds })),
  { id: 'all', labelKey: 'time_range_all', seconds: null },
];

type MapSinceId = string;
const DEFAULT_MAP_SINCE_ID: MapSinceId = '7d';
const MAP_SINCE_STORAGE_KEY = 'remoteterm-map-since';
const MAP_SINCE_CUSTOM_KEY = 'remoteterm-map-since-custom';
// Optional upper bound for the custom range ("To"); empty = up to now.
const MAP_SINCE_CUSTOM_UNTIL_KEY = 'remoteterm-map-since-custom-until';

// --- "Heard by server" filter (contacts layer only) ---
const HEARD_FILTER_MODES = ['all', 'hide', 'only'] as const satisfies readonly HeardFilterMode[];
const DEFAULT_HEARD_MODE: HeardFilterMode = 'all';
const MAP_HEARD_STORAGE_KEY = 'remoteterm-map-heard';

// --- Node role filter (repeater / room / companion / sensor toggles) ---
const MAP_HIDDEN_ROLES_STORAGE_KEY = 'remoteterm-map-hidden-roles';

// --- Power source filter (contact override, else DTIS prefix or power icon in the name) ---
const MAP_HIDDEN_POWER_STORAGE_KEY = 'remoteterm-map-hidden-power';

const MAP_NODE_SCALE_STORAGE_KEY = 'remoteterm-map-node-scale';

// --- Line / arc thickness (multipliers, 0.5-4x) ---
const MAP_ARC_WIDTH_STORAGE_KEY = 'remoteterm-map-arc-width';
const MAP_ARC_FADE_STORAGE_KEY = 'remoteterm-map-arc-fade';
const MAP_LINK_WIDTH_STORAGE_KEY = 'remoteterm-map-link-width';

// --- Neon node rendering (deck.gl halo+core nodes vs the flat GL circles) ---
const MAP_NEON_NODES_STORAGE_KEY = 'remoteterm-map-neon-nodes';
// Roof-height lookups run at most this often (map moves, tile loads, data).
const HEIGHT_REFRESH_MS = 300;

// --- Node labels (off / advert name / observed-width ID tag) ---
const MAP_LABEL_MODE_STORAGE_KEY = 'remoteterm-map-label-mode';
const NODE_LABEL_MODES = ['off', 'name', 'tag'] as const;
type NodeLabelMode = (typeof NODE_LABEL_MODES)[number];

// --- Telemetry overlay (opt-in, off by default) ---
const MAP_TELEMETRY_STORAGE_KEY = 'remoteterm-map-telemetry';
const TELEMETRY_REFRESH_MS = 60_000;

// --- Hide nodes reporting wrong location (opt-in, off by default) ---
const MAP_HIDE_WRONG_LOCATION_STORAGE_KEY = 'remoteterm-map-hide-wrong-location';

function getSavedHideWrongLocation(): boolean {
  try {
    return localStorage.getItem(MAP_HIDE_WRONG_LOCATION_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

const MAP_SINCE_TICK_MS = 60_000;

const THREE_DAYS_SEC = 3 * 24 * 60 * 60;
const DEFAULT_LOOKBACK_MS = 60 * 60 * 1000; // 1h replay look-back

function getSavedSinceId(): MapSinceId {
  try {
    const stored = localStorage.getItem(MAP_SINCE_STORAGE_KEY);
    if (stored === 'custom') return 'custom';
    if (stored && MAP_SINCE_PRESETS.some((p) => p.id === stored)) return stored as MapSinceId;
  } catch {
    /* ignore */
  }
  return DEFAULT_MAP_SINCE_ID;
}

function getSavedHeardMode(): HeardFilterMode {
  try {
    const stored = localStorage.getItem(MAP_HEARD_STORAGE_KEY);
    if (stored && (HEARD_FILTER_MODES as readonly string[]).includes(stored)) {
      return stored as HeardFilterMode;
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_HEARD_MODE;
}

function getSavedHiddenRoles(): Set<number> {
  try {
    return parseHiddenRoles(localStorage.getItem(MAP_HIDDEN_ROLES_STORAGE_KEY));
  } catch {
    return new Set();
  }
}

function getSavedHiddenPower(): Set<PowerSource> {
  try {
    return parseHiddenPowerSources(localStorage.getItem(MAP_HIDDEN_POWER_STORAGE_KEY));
  } catch {
    return new Set();
  }
}

function getSavedNodeScale(): number {
  try {
    const v = Number(localStorage.getItem(MAP_NODE_SCALE_STORAGE_KEY));
    if (Number.isFinite(v) && v >= 0.5 && v <= 2.5) return v;
  } catch {
    /* ignore */
  }
  return 1;
}

/** Width multiplier (arcs / links), clamped to the slider's 0.5-4x range. */
function getSavedWidthScale(key: string): number {
  try {
    const v = Number(localStorage.getItem(key));
    if (Number.isFinite(v) && v >= 0.5 && v <= 4) return v;
  } catch {
    /* ignore */
  }
  return 1;
}

/** Packet-arc lifetime, restricted to the offered presets. */
function getSavedArcFadeMs(): number {
  try {
    const v = Number(localStorage.getItem(MAP_ARC_FADE_STORAGE_KEY));
    if ((ARC_FADE_PRESETS_MS as readonly number[]).includes(v)) return v;
  } catch {
    /* ignore */
  }
  return DEFAULT_ARC_FADE_MS;
}

function getSavedNeonOn(): boolean {
  try {
    return localStorage.getItem(MAP_NEON_NODES_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getSavedLabelMode(): NodeLabelMode {
  try {
    const stored = localStorage.getItem(MAP_LABEL_MODE_STORAGE_KEY);
    if (stored && (NODE_LABEL_MODES as readonly string[]).includes(stored)) {
      return stored as NodeLabelMode;
    }
  } catch {
    /* ignore */
  }
  return 'off';
}

function getSavedTelemetryOn(): boolean {
  try {
    return localStorage.getItem(MAP_TELEMETRY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function resolveNameToGps(name: string, nameIndex: Map<string, Contact>): Contact | null {
  const c = nameIndex.get(name);
  if (!c) return null;
  return hasEffectiveLocation(c) ? c : null;
}

// Which contacts a packet reveals in discovery mode. A contact is revealed only
// when it can be placed on the map, using the effective location
// (advertised-wins, manual-fallback) so a manual-only node is discoverable too.
// Exported for unit testing.
export function resolvePacketContacts(
  parsed: ReturnType<typeof parsePacket>,
  prefixIndex: Map<string, Contact[]>,
  nameIndex: Map<string, Contact>,
  myLatLon: [number, number] | null,
  config?: RadioConfig | null
): Set<string> {
  const keys = new Set<string>();
  if (!parsed) return keys;
  const sourcePrefixes = parsed.advertPubkey
    ? [parsed.advertPubkey.slice(0, 12).toLowerCase()]
    : parsed.srcHash
      ? [parsed.srcHash.toLowerCase()]
      : [];
  for (const prefix of sourcePrefixes) {
    const matches = prefixIndex.get(prefix);
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  if (parsed.groupTextSender) {
    const c = resolveNameToGps(parsed.groupTextSender, nameIndex);
    if (c) keys.add(c.public_key);
  }
  for (const hop of parsed.pathBytes) {
    if (hop.length < 4) continue;
    const matches = prefixIndex.get(hop.toLowerCase());
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  if (myLatLon && config?.public_key) keys.add(config.public_key.toLowerCase());
  if (parsed.dstHash) {
    const matches = prefixIndex.get(parsed.dstHash.toLowerCase());
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  return keys;
}

export function MapView({
  contacts,
  focusedKey,
  config,
  blockedKeys,
  blockedNames,
  onSelectContact,
  onOpenContactInfo,
  onOpenLink,
  focusedLatLon,
  focusedLabel,
  sidebarOpen,
  mapHomeMode,
  mapHomeLat,
  mapHomeLon,
  mapHomeZoom,
  onNavigateToMessage,
}: MapViewProps) {
  const t = useT();
  const dark = useIsDarkTheme();
  const rawPackets = useRawPackets();
  const [sinceId, setSinceId] = useState<MapSinceId>(getSavedSinceId);
  const [heardFilter, setHeardFilter] = useState<HeardFilterMode>(getSavedHeardMode);
  const [hiddenRoles, setHiddenRoles] = useState<Set<number>>(getSavedHiddenRoles);
  const [hiddenPower, setHiddenPower] = useState<Set<PowerSource>>(getSavedHiddenPower);
  const [hideWrongLocation, setHideWrongLocation] = useState<boolean>(getSavedHideWrongLocation);
  const [customSince, setCustomSince] = useState(() => {
    try {
      return localStorage.getItem(MAP_SINCE_CUSTOM_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [customUntil, setCustomUntil] = useState(() => {
    try {
      return localStorage.getItem(MAP_SINCE_CUSTOM_UNTIL_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [nowSec, setNowSec] = useState(() => Date.now() / 1000);
  const [showPackets, setShowPackets] = usePersistedMapSetting(
    'remoteterm-map-show-packets',
    false,
    isBool
  );
  const [discoveryMode, setDiscoveryMode] = usePersistedMapSetting(
    'remoteterm-map-discovery',
    false,
    isBool
  );
  const [discoveredKeys, setDiscoveredKeys] = useState<Set<string>>(new Set());
  const [pulsesOn, setPulsesOn] = usePersistedMapSetting('remoteterm-map-pulses', true, isBool);
  const [glowOn, setGlowOn] = usePersistedMapSetting('remoteterm-map-glow', true, isBool);
  const [bufferMs, setBufferMs] = usePersistedMapSetting(
    'remoteterm-map-packet-buffer',
    0,
    isNumberIn(0, BUFFER_MAX_MS)
  );
  const [lookbackMs, setLookbackMs] = usePersistedMapSetting(
    'remoteterm-map-lookback',
    DEFAULT_LOOKBACK_MS,
    isOneOf(LOOKBACK_OPTIONS.map((o) => o.ms))
  );
  const [soundOn, setSoundOn] = usePersistedMapSetting('remoteterm-map-sound', false, isBool);
  const [volume, setVolume] = usePersistedMapSetting(
    'remoteterm-map-volume',
    0.3,
    isNumberIn(0, 1)
  );
  const [playSnap, setPlaySnap] = useState<PlaybackSnapshot>({
    mode: 'live',
    currentMs: 0,
    rate: 1,
    playing: true,
  });
  const [playRange, setPlayRange] = useState<{ minMs: number; maxMs: number }>({
    minMs: 0,
    maxMs: 0,
  });
  const [tilt3D, setTilt3D] = usePersistedMapSetting('remoteterm-map-tilt-3d', false, isBool);
  const [screensaverOn, setScreensaverOn] = usePersistedMapSetting(
    'remoteterm-map-screensaver',
    false,
    isBool
  );
  const [screensaverMode, setScreensaverMode] = usePersistedMapSetting<ScreensaverMode>(
    'remoteterm-map-screensaver-mode',
    'orbit',
    isOneOf(SCREENSAVER_MODES)
  );
  const [screensaverMinutes, setScreensaverMinutes] = usePersistedMapSetting(
    'remoteterm-map-screensaver-minutes',
    SCREENSAVER_DEFAULT_MINUTES,
    isNumberIn(SCREENSAVER_MIN_MINUTES, SCREENSAVER_MAX_MINUTES)
  );
  const [buildings, setBuildings] = usePersistedMapSetting(
    'remoteterm-map-buildings',
    false,
    isBool
  );
  const [nodeScale, setNodeScale] = useState(getSavedNodeScale);
  const [equalNodeSizes, setEqualNodeSizes] = usePersistedMapSetting(
    'remoteterm-map-equal-node-sizes',
    false,
    isBool
  );
  const [arcFadeMs, setArcFadeMs] = useState(getSavedArcFadeMs);
  const [arcWidthScale, setArcWidthScale] = useState(() =>
    getSavedWidthScale(MAP_ARC_WIDTH_STORAGE_KEY)
  );
  const [linkWidthScale, setLinkWidthScale] = useState(() =>
    getSavedWidthScale(MAP_LINK_WIDTH_STORAGE_KEY)
  );
  const [neonNodes, setNeonNodes] = useState(getSavedNeonOn);
  const [roleColors, setRoleColors] = useState<NodeRoleColors>(getSavedNodeRoleColors);
  // Colourblind mode: map marks take the palette for the basemap's tone (the
  // surface they are drawn on), and stock role colours follow the palette.
  const [basemapTone, setBasemapTone] = useState<Tone>('dark');
  const cvdMode = useCvdMode();
  const mapColors = useCvdColors(basemapTone);
  const mapColorsRef = useRef(mapColors);
  mapColorsRef.current = mapColors;
  const drawnRoleColors = useMemo(
    () => effectiveRoleColors(roleColors, cvdMode, basemapTone),
    [roleColors, cvdMode, basemapTone]
  );
  const [labelMode, setLabelMode] = useState<NodeLabelMode>(getSavedLabelMode);
  const [telemetryOn, setTelemetryOn] = useState<boolean>(getSavedTelemetryOn);
  const [latestTelemetry, setLatestTelemetry] = useState<Record<string, LatestTelemetry>>({});
  const [linksOn, setLinksOn] = usePersistedMapSetting('remoteterm-map-links', false, isBool);
  const [linkMode, setLinkMode] = usePersistedMapSetting<MapLinkMode>(
    'remoteterm-map-link-mode',
    'liveness',
    isOneOf(['liveness', 'advert', 'traffic'] as const)
  );
  const [linkConfidence, setLinkConfidence] = usePersistedMapSetting<1 | 2 | 3>(
    'remoteterm-map-link-confidence',
    2,
    isOneOf([1, 2, 3] as const)
  );
  // Max link length in km (0 = no limit), applied to both link modes.
  const [linkMaxKm, setLinkMaxKm] = usePersistedMapSetting(
    LINK_MAX_KM_STORAGE_KEY,
    0,
    isNumberIn(0, LINK_MAX_KM_UPPER)
  );
  const [advertEdges, setAdvertEdges] = useState<AdvertLinkEdge[]>([]);
  // Link age: follow the node "Heard since" window unless overridden.
  const [linkAgeFollow, setLinkAgeFollow] = usePersistedMapSetting(
    LINK_AGE_FOLLOW_KEY,
    true,
    isBool
  );
  const [linkAgePreset, setLinkAgePreset] = usePersistedMapSetting(
    LINK_AGE_PRESET_KEY,
    DEFAULT_MAP_SINCE_ID,
    isOneOf([...MAP_SINCE_PRESETS.map((p) => p.id), LINK_AGE_CUSTOM_ID])
  );
  const [linkAgeFrom, setLinkAgeFrom] = usePersistedMapSetting(LINK_AGE_FROM_KEY, '', isStr);
  const [linkAgeUntil, setLinkAgeUntil] = usePersistedMapSetting(LINK_AGE_UNTIL_KEY, '', isStr);
  const [trafficEdges, setTrafficEdges] = useState<TrafficLinkEdge[]>([]);
  // Unfiltered edges (all located nodes, no length cap) for the wrong-location
  // filter, which needs the implausibly long edges to spot bad coordinates.
  const [wrongLocationEdges, setWrongLocationEdges] = useState<AdvertLinkEdge[]>([]);
  const [showExternalNodes, setShowExternalNodes] = usePersistedMapSetting(
    'remoteterm-map-external-nodes',
    false,
    isBool
  );
  const [externalNodes, setExternalNodes] = useState<ExternalMapNode[]>([]);
  const [showSharedLocations, setShowSharedLocations] = usePersistedMapSetting(
    'remoteterm-map-shared-locations',
    false,
    isBool
  );
  // Off = newest share per sender; on = every share in the window.
  const [sharedLocationsAll, setSharedLocationsAll] = usePersistedMapSetting(
    'remoteterm-map-shared-locations-all',
    false,
    isBool
  );
  const [showBeacons, setShowBeacons] = usePersistedMapSetting(
    'remoteterm-map-beacons',
    false,
    isBool
  );
  // Off = newest beacon per sender; on = every beacon in the window, as a track.
  const [beaconTrails, setBeaconTrails] = usePersistedMapSetting(
    'remoteterm-map-beacons-trails',
    false,
    isBool
  );
  const [showTrackers, setShowTrackers] = usePersistedMapSetting(
    'remoteterm-map-trackers',
    false,
    isBool
  );
  // Off = newest fix per tracker; on = every fix in the window, as a track.
  const [trackerTrails, setTrackerTrails] = usePersistedMapSetting(
    'remoteterm-map-trackers-trails',
    false,
    isBool
  );
  const [showGuessedLocations, setShowGuessedLocations] = usePersistedMapSetting(
    'remoteterm-map-guessed-locations',
    false,
    isBool
  );
  // Hops filter: only nodes whose latest heard advert came within this many
  // hops (null = any). Shares the advert-path fetch with guessed locations.
  const [maxHops, setMaxHops] = usePersistedMapSetting<MaxHops>(
    'remoteterm-map-max-hops',
    null,
    isMaxHops
  );
  const advertPathSummaries = useAdvertPathSummaries(showGuessedLocations || maxHops !== null);
  const advertHopsByKey = useMemo(
    () => (advertPathSummaries ? latestAdvertHops(advertPathSummaries) : null),
    [advertPathSummaries]
  );
  const [showAntennas, setShowAntennas] = usePersistedMapSetting(
    'remoteterm-map-antenna-register',
    false,
    isBool
  );
  // Which mesh band's neighbours the antenna layer shows.
  const [antennaBand, setAntennaBand] = usePersistedMapSetting<AntennaBand>(
    'remoteterm-map-antenna-register-band',
    '868',
    isOneOf(ANTENNA_BANDS)
  );
  // Estimated radiation patterns: on/off, from which zoom, and the edge level.
  const [antennaPatterns, setAntennaPatterns] = usePersistedMapSetting(
    'remoteterm-map-antenna-patterns',
    false,
    isBool
  );
  const [antennaPatternZoom, setAntennaPatternZoom] = usePersistedMapSetting(
    'remoteterm-map-antenna-patterns-zoom',
    DEFAULT_PATTERN_MIN_ZOOM,
    isNumberIn(PATTERN_MIN_ZOOM_RANGE[0], PATTERN_MIN_ZOOM_RANGE[1])
  );
  const [antennaPatternLevel, setAntennaPatternLevel] = usePersistedMapSetting<PatternLevel>(
    'remoteterm-map-antenna-patterns-level',
    DEFAULT_PATTERN_LEVEL,
    isOneOf(PATTERN_LEVELS_DBM)
  );
  const [showRelaySignal, setShowRelaySignal] = usePersistedMapSetting(
    'remoteterm-map-relay-signal',
    false,
    isBool
  );
  const { distanceUnit } = useDistanceUnit();
  const coordinateFormat = useCoordinateFormat();
  // Popups are built imperatively; they read the display format at open time.
  const coordinateFormatRef = useRef(coordinateFormat);
  coordinateFormatRef.current = coordinateFormat;
  const [viewBounds, setViewBounds] = useState<{
    west: number;
    south: number;
    east: number;
    north: number;
  } | null>(null);

  const seenObservationsRef = useRef(new Set<string>());
  const pulsesOnRef = useRef(pulsesOn);
  const glowOnRef = useRef(glowOn);
  const arcFadeMsRef = useRef(arcFadeMs);
  const mapRef = useRef<MlMap | null>(null);
  const nodesRef = useRef<ReturnType<typeof createNodesLayer> | null>(null);
  const neonOverlayRef = useRef<NeonNodesOverlay | null>(null);
  // Roof heights under nodes while 3D buildings are drawn, so neon nodes and the
  // packet arcs landing on them sit on the roof instead of inside the building.
  const buildingHeightsRef = useRef<BuildingHeights | null>(null);
  const heightsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mappableContactsRef = useRef<Contact[]>([]);
  // Re-read roof heights for the on-screen nodes. Throttled rather than
  // debounced: tile loads fire sourcedata continuously while panning.
  const scheduleHeightRefresh = useCallback(() => {
    if (heightsTimerRef.current) return;
    heightsTimerRef.current = setTimeout(() => {
      heightsTimerRef.current = null;
      const bh = buildingHeightsRef.current;
      if (!bh) return;
      const points: Array<[number, number]> = [];
      for (const c of mappableContactsRef.current) {
        if (c.lat != null && c.lon != null) points.push([c.lon, c.lat]);
      }
      try {
        if (bh.refresh(points)) {
          neonOverlayRef.current?.setHeights({ at: bh.heightAt, version: bh.version() });
        }
      } catch {
        /* map torn down mid-refresh */
      }
    }, HEIGHT_REFRESH_MS);
  }, []);
  const telemetryRef = useRef<ReturnType<typeof createTelemetryLayer> | null>(null);
  // Mirror of latestTelemetry so the node-click popup can read the latest known
  // battery/temperature without rebuilding its callback on every refresh.
  const latestTelemetryRef = useRef<Record<string, LatestTelemetry>>({});
  // React roots mounted into the current contact popup (telemetry history chart);
  // unmounted when the popup is replaced or closed.
  const popupChartRootsRef = useRef<Root[]>([]);
  const roleColorsRef = useRef<NodeRoleColors>(roleColors);
  const packetOverlayRef = useRef<PacketDeckOverlay | null>(null);
  const timelineRef = useRef<PacketTimeline | null>(null);
  const controllerRef = useRef<PlaybackController | null>(null);
  if (!controllerRef.current) controllerRef.current = createPlaybackController();
  const resolveCoordRef = useRef<ResolveCoord | null>(null);
  const linkContextRef = useRef<ReturnType<typeof buildPacketNetworkContext> | null>(null);
  const snapPushRef = useRef(0);
  const clickAudioRef = useRef<ClickAudio | null>(null);
  if (!clickAudioRef.current) clickAudioRef.current = createClickAudio();
  const linksLayerRef = useRef<ReturnType<typeof createLinksLayer> | null>(null);
  const advertLinksLayerRef = useRef<ReturnType<typeof createAdvertLinksLayer> | null>(null);
  const trafficLinksLayerRef = useRef<ReturnType<typeof createAdvertLinksLayer> | null>(null);
  const linkPopupRef = useRef<MlPopup | null>(null);
  const linkStateRef = useRef(createPacketNetworkState(config?.name || 'Me'));
  const linkProcessedRef = useRef(new Set<string>());
  const popupRef = useRef<MlPopup | null>(null);
  // Line of sight tool (los/): two points from map or node clicks, local only.
  const [losOn, setLosOn] = useState(false);
  const [losPoints, setLosPoints] = useState<{ a: LosEndpoint | null; b: LosEndpoint | null }>({
    a: null,
    b: null,
  });
  const [losWorst, setLosWorst] = useState<LosWorstPoint | null>(null);
  const losOnRef = useRef(false);
  losOnRef.current = losOn;
  const pickLosPoint = useCallback(
    (p: LosEndpoint) => setLosPoints((cur) => nextLosPoints(cur, p)),
    []
  );
  const { attach: attachLos, reattach: reattachLos } = useLineOfSightMap({
    enabled: losOn,
    a: losPoints.a,
    b: losPoints.b,
    worst: losWorst,
    onPick: pickLosPoint,
    onMove: (which, p) => setLosPoints((cur) => ({ ...cur, [which]: { ...p } })),
  });
  const setLineOfSight = useCallback((on: boolean) => {
    setLosOn(on);
    setLosPoints({ a: null, b: null });
    setLosWorst(null);
    if (on) popupRef.current?.remove();
  }, []);
  const externalRef = useRef<ReturnType<typeof createExternalNodesLayer> | null>(null);
  const externalPopupRef = useRef<MlPopup | null>(null);
  // Latest visible external nodes, so a basemap restyle can re-feed the layer.
  const visibleExternalRef = useRef<ExternalMapNode[]>([]);
  // Latest "external overlay on" flag for the map's moveend listener (bound once).
  const showExternalRef = useRef(false);
  const focusMarkerRef = useRef<MlMarker | null>(null);

  const { prefixIndex, nameIndex } = useMemo(() => {
    const prefix = new Map<string, Contact[]>();
    const name = new Map<string, Contact>();
    for (const c of contacts) {
      const pubkey = c.public_key.toLowerCase();
      for (let len = 1; len <= 12 && len <= pubkey.length; len++) {
        const p = pubkey.slice(0, len);
        const arr = prefix.get(p);
        if (arr) arr.push(c);
        else prefix.set(p, [c]);
      }
      if (c.name && !name.has(c.name)) name.set(c.name, c);
    }
    return { prefixIndex: prefix, nameIndex: name };
  }, [contacts]);

  // External analyzer node overlay: track the viewport, fetch nodes for it, and
  // hide any node we already track locally (or our own radio) so the overlay
  // only adds nodes the mesh has not surfaced to us.
  const onViewBounds = useCallback(
    (bounds: { getWest(): number; getSouth(): number; getEast(): number; getNorth(): number }) => {
      const next = {
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth(),
      };
      // Keep the previous reference when the box has not moved so React bails out
      // of the re-render (and we skip a redundant viewport fetch).
      setViewBounds((prev) =>
        prev &&
        prev.west === next.west &&
        prev.south === next.south &&
        prev.east === next.east &&
        prev.north === next.north
          ? prev
          : next
      );
    },
    []
  );

  const localPubkeys = useMemo(() => {
    const set = new Set(contacts.map((c) => c.public_key.toLowerCase()));
    if (config?.public_key) set.add(config.public_key.toLowerCase());
    return set;
  }, [contacts, config?.public_key]);

  useEffect(() => {
    if (!showExternalNodes) {
      setExternalNodes([]);
      return;
    }
    if (!viewBounds) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .getExternalMapNodes(viewBounds, controller.signal)
        .then(setExternalNodes)
        .catch((err) => {
          if (!isAbortError(err)) console.error('External node fetch failed', err);
        });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [showExternalNodes, viewBounds]);

  const visibleExternalNodes = useMemo(
    () => externalNodes.filter((n) => !localPubkeys.has(n.pubkey.toLowerCase())),
    [externalNodes, localPubkeys]
  );

  const myLatLon = useMemo<[number, number] | null>(() => {
    if (!config || !isValidLocation(config.lat, config.lon)) return null;
    return [config.lat, config.lon];
  }, [config]);

  // The local radio as the guessed-locations anchor for nodes heard direct.
  const guessSelf = useMemo<GuessSelf | null>(() => {
    if (!config || !myLatLon) return null;
    return { public_key: config.public_key, name: config.name, lat: myLatLon[0], lon: myLatLon[1] };
  }, [config, myLatLon]);

  // Per-link layer: derive edges client-side from the packet network graph.
  // (No advert-path hints here; links are liveness-only, a Tertiary overlay.)
  const linkContext = useMemo(
    () =>
      buildPacketNetworkContext({
        contacts,
        config: config ?? null,
        repeaterAdvertPaths: [],
        splitAmbiguousByTraffic: false,
        useAdvertPathHints: false,
      }),
    [contacts, config]
  );

  // Liveness links resolve hops only against contacts this server has heard, so
  // a hop hash cannot land on a never-heard node far outside radio range. The
  // packet overlay keeps the full context above.
  const heardLinkContext = useMemo(
    () =>
      buildPacketNetworkContext({
        contacts: heardContactsOnly(contacts),
        config: config ?? null,
        repeaterAdvertPaths: [],
        splitAmbiguousByTraffic: false,
        useAdvertPathHints: false,
      }),
    [contacts, config]
  );

  // Resolve a graph node id to coordinates: 'self' is my node, otherwise a
  // 12-char public-key prefix matched to a single contact (see resolveNode in
  // packetNetworkGraph.ts, which keys nodes by contactIndex.byPrefix12). Uses
  // the effective location so a node placed only by a manual override is still
  // drawn into links and packet paths.
  const resolveLinkCoord = useCallback<ResolveCoord>(
    (nodeId) =>
      resolveNodeCoord(
        nodeId,
        myLatLon ? { lat: myLatLon[0], lon: myLatLon[1] } : null,
        prefixIndex
      ),
    [prefixIndex, myLatLon]
  );

  const refreshLinks = useCallback(() => {
    const layer = linksLayerRef.current;
    if (!layer || !linksOn) return;
    const projection = projectPacketNetwork(linkStateRef.current, {
      showAmbiguousNodes: false,
      showAmbiguousPaths: false,
      collapseLikelyKnownSiblingRepeaters: false,
    });
    const links = Array.from(projection.links.values()).filter((link) => {
      const a = resolveLinkCoord(link.sourceId);
      const b = resolveLinkCoord(link.targetId);
      return !a || !b || isWithinLinkRange(a, b, linkMaxKm);
    });
    layer.setData(links, resolveLinkCoord);
  }, [linksOn, resolveLinkCoord, linkMaxKm]);

  // Keep refs in sync so the packet timeline (created once) always resolves with
  // the latest coordinate resolver and network context without being rebuilt.
  useEffect(() => {
    resolveCoordRef.current = resolveLinkCoord;
  }, [resolveLinkCoord]);
  useEffect(() => {
    linkContextRef.current = linkContext;
  }, [linkContext]);
  useEffect(() => {
    pulsesOnRef.current = pulsesOn;
  }, [pulsesOn]);
  useEffect(() => {
    glowOnRef.current = glowOn;
  }, [glowOn]);
  // Persist the packet-arc lifetime; the animation loop reads it via the ref.
  useEffect(() => {
    arcFadeMsRef.current = arcFadeMs;
    try {
      localStorage.setItem(MAP_ARC_FADE_STORAGE_KEY, String(arcFadeMs));
    } catch {
      /* ignore */
    }
  }, [arcFadeMs]);
  useEffect(() => {
    clickAudioRef.current?.setEnabled(soundOn);
  }, [soundOn]);
  useEffect(() => {
    clickAudioRef.current?.setVolume(volume);
  }, [volume]);

  const ensureTimeline = useCallback((): PacketTimeline => {
    if (!timelineRef.current) {
      timelineRef.current = createPacketTimeline({
        resolveCoord: (id) => resolveCoordRef.current?.(id),
        getContext: () => linkContextRef.current ?? linkContext,
        state: createPacketNetworkState(config?.name || 'Me'),
        getSignalColors: () => mapColorsRef.current.signal,
      });
    }
    return timelineRef.current;
  }, [config?.name, linkContext]);

  // Ingest packets into the link graph and refresh the layer while links are on.
  useEffect(() => {
    if (!linksOn) return;
    const state = linkStateRef.current;
    ensureSelfNode(state, config?.name || 'Me');
    for (const pkt of rawPackets ?? []) {
      const key = getRawPacketObservationKey(pkt);
      if (linkProcessedRef.current.has(key)) continue;
      linkProcessedRef.current.add(key);
      ingestPacketIntoPacketNetwork(state, heardLinkContext, pkt);
    }
    if (linkProcessedRef.current.size > 2000) {
      linkProcessedRef.current = new Set(Array.from(linkProcessedRef.current).slice(-1000));
    }
    refreshLinks();
  }, [rawPackets, linksOn, heardLinkContext, refreshLinks, config]);

  // The wrong-location filter measures neighbour distances on the unfiltered
  // edge set (all located nodes, no cap), as before the heard-only change.
  useEffect(() => {
    if (!hideWrongLocation) return;
    const controller = new AbortController();
    api
      .getAdvertLinks(controller.signal)
      .then(setWrongLocationEdges)
      .catch((err) => {
        if (!isAbortError(err)) console.error('Advert links fetch failed', err);
      });
    return () => controller.abort();
  }, [hideWrongLocation]);

  // Pubkeys hidden by the wrong-location filter (empty unless the toggle is on).
  const wrongLocationKeys = useMemo(
    () => (hideWrongLocation ? computeWrongLocationKeys(wrongLocationEdges) : new Set<string>()),
    [hideWrongLocation, wrongLocationEdges]
  );

  // Paint advert edges (filtered by the confidence selector) and switch which
  // links layer is visible based on the mode. Also called once the layers exist
  // (map load) and after a basemap swap re-adds them: the edge fetch can resolve
  // before either, and state alone would not re-run this.
  const paintLinks = useCallback(() => {
    const liveness = linksLayerRef.current;
    const advert = advertLinksLayerRef.current;
    const traffic = trafficLinksLayerRef.current;
    const keep = (e: AdvertLinkEdge) =>
      e.hop_width >= linkConfidence &&
      !wrongLocationKeys.has(e.a.pubkey.toLowerCase()) &&
      !wrongLocationKeys.has(e.b.pubkey.toLowerCase());
    if (!linksOn) {
      liveness?.hide();
      advert?.hide();
      traffic?.hide();
      return;
    }
    if (linkMode === 'advert') {
      liveness?.hide();
      traffic?.hide();
      advert?.setData(advertEdges.filter(keep));
      advert?.show();
    } else if (linkMode === 'traffic') {
      liveness?.hide();
      advert?.hide();
      traffic?.setData(trafficEdges.filter(keep));
      traffic?.show();
    } else {
      advert?.hide();
      traffic?.hide();
      liveness?.show();
      refreshLinks();
    }
  }, [
    linksOn,
    linkMode,
    linkConfidence,
    advertEdges,
    trafficEdges,
    refreshLinks,
    wrongLocationKeys,
  ]);
  const paintLinksRef = useRef(paintLinks);
  useEffect(() => {
    paintLinksRef.current = paintLinks;
    paintLinks();
  }, [paintLinks]);

  const threeDaysAgoSec = useMemo(() => Date.now() / 1000 - THREE_DAYS_SEC, []);
  const activeSincePreset = MAP_SINCE_PRESETS.find((p) => p.id === sinceId) ?? null;
  const sinceIsRelative = activeSincePreset != null && activeSincePreset.seconds != null;

  const linkAgeIsRelative = isRelativeLinkAge(linkAgeFollow, linkAgePreset, MAP_SINCE_PRESETS);
  useEffect(() => {
    if (!sinceIsRelative && !linkAgeIsRelative) return;
    const timer = setInterval(() => setNowSec(Date.now() / 1000), MAP_SINCE_TICK_MS);
    return () => clearInterval(timer);
  }, [sinceIsRelative, linkAgeIsRelative]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_SINCE_STORAGE_KEY, sinceId);
      localStorage.setItem(MAP_SINCE_CUSTOM_KEY, customSince);
      localStorage.setItem(MAP_SINCE_CUSTOM_UNTIL_KEY, customUntil);
    } catch {
      /* ignore */
    }
  }, [sinceId, customSince, customUntil]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_HEARD_STORAGE_KEY, heardFilter);
    } catch {
      /* ignore */
    }
  }, [heardFilter]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_HIDDEN_ROLES_STORAGE_KEY, serializeHiddenRoles(hiddenRoles));
    } catch {
      /* ignore */
    }
  }, [hiddenRoles]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_HIDDEN_POWER_STORAGE_KEY, serializeHiddenPowerSources(hiddenPower));
    } catch {
      /* ignore */
    }
  }, [hiddenPower]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_HIDE_WRONG_LOCATION_STORAGE_KEY, hideWrongLocation ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [hideWrongLocation]);

  useEffect(() => {
    try {
      localStorage.setItem(MAP_NODE_SCALE_STORAGE_KEY, String(nodeScale));
    } catch {
      /* ignore */
    }
  }, [nodeScale]);

  // Persist + apply the packet-arc width multiplier.
  useEffect(() => {
    try {
      localStorage.setItem(MAP_ARC_WIDTH_STORAGE_KEY, String(arcWidthScale));
    } catch {
      /* ignore */
    }
    packetOverlayRef.current?.setArcWidthScale(arcWidthScale);
  }, [arcWidthScale]);

  // Persist + apply the link-line width multiplier (liveness + advert layers).
  useEffect(() => {
    try {
      localStorage.setItem(MAP_LINK_WIDTH_STORAGE_KEY, String(linkWidthScale));
    } catch {
      /* ignore */
    }
    linksLayerRef.current?.setWidthScale(linkWidthScale);
    advertLinksLayerRef.current?.setWidthScale(linkWidthScale);
    trafficLinksLayerRef.current?.setWidthScale(linkWidthScale);
  }, [linkWidthScale]);

  // Persist the label mode and push it to the live layer.
  useEffect(() => {
    try {
      localStorage.setItem(MAP_LABEL_MODE_STORAGE_KEY, labelMode);
    } catch {
      /* ignore */
    }
    nodesRef.current?.setLabelMode(labelMode);
  }, [labelMode]);

  // Telemetry: persist the overlay toggle and show/hide the layer. Latest
  // readings are fetched once on mount (so the node-click popup can show known
  // battery/temperature even when the overlay is off) and refreshed on an
  // interval only while the overlay is on, to avoid constant polling.
  useEffect(() => {
    try {
      localStorage.setItem(MAP_TELEMETRY_STORAGE_KEY, telemetryOn ? '1' : '0');
    } catch {
      /* ignore */
    }
    telemetryRef.current?.setVisible(telemetryOn);

    const controller = new AbortController();
    let active = true;
    const load = async () => {
      try {
        const data = await api.getLatestTelemetry(controller.signal);
        if (active) setLatestTelemetry(data);
      } catch (err) {
        if (!isAbortError(err)) {
          // Non-fatal: keep the last values; the next tick retries.
          console.warn('telemetry fetch failed', err);
        }
      }
    };
    void load();
    if (!telemetryOn) {
      return () => {
        active = false;
        controller.abort();
      };
    }
    const id = window.setInterval(load, TELEMETRY_REFRESH_MS);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(id);
    };
  }, [telemetryOn]);

  // Keep a ref of the latest telemetry for the (imperatively built) popup.
  useEffect(() => {
    latestTelemetryRef.current = latestTelemetry;
  }, [latestTelemetry]);

  // Persist the per-role node colours the user picked.
  useEffect(() => {
    saveNodeRoleColors(roleColors);
  }, [roleColors]);

  // Push the colours actually drawn (picked, or the colourblind palette) to the
  // live layers; the legend reads the same values.
  useEffect(() => {
    roleColorsRef.current = drawnRoleColors;
    nodesRef.current?.setRoleColors(drawnRoleColors);
    neonOverlayRef.current?.setRoleColors(drawnRoleColors);
  }, [drawnRoleColors]);
  useEffect(() => {
    nodesRef.current?.setRecencyColors(mapColors.recency);
    neonOverlayRef.current?.setRecencyColors(mapColors.recency);
  }, [mapColors]);

  const handleRoleColorChange = useCallback((type: number, color: string) => {
    setRoleColors((prev) => ({ ...prev, [type]: color }));
  }, []);
  const handleResetRoleColors = useCallback(() => {
    setRoleColors({ ...DEFAULT_NODE_ROLE_COLORS });
  }, []);

  const sinceCutoffSec = useMemo(() => {
    if (sinceId === 'custom') return localDateTimeToEpochSec(customSince);
    if (!activeSincePreset || activeSincePreset.seconds == null) return null;
    return nowSec - activeSincePreset.seconds;
  }, [sinceId, customSince, activeSincePreset, nowSec]);

  // Optional upper bound for the custom range ("To"). Only custom mode has an
  // end; presets are always open-ended (heard since ...). Empty = up to now.
  const sinceUntilSec = useMemo(
    () => (sinceId === 'custom' ? localDateTimeToEpochSec(customUntil) : null),
    [sinceId, customUntil]
  );

  const isWithinSinceWindow = useCallback(
    (lastSeen: number | null | undefined) => {
      // Lower bound (From / preset): heard strictly after the cutoff.
      if (sinceCutoffSec != null && !(lastSeen != null && lastSeen > sinceCutoffSec)) {
        return false;
      }
      // Upper bound (To): heard at or before the end.
      if (sinceUntilSec != null && !(lastSeen != null && lastSeen <= sinceUntilSec)) {
        return false;
      }
      return true;
    },
    [sinceCutoffSec, sinceUntilSec]
  );

  // Window for the server-backed link layers (advert + traffic modes).
  const linkWindow = useMemo(
    () =>
      resolveLinkWindow({
        follow: linkAgeFollow,
        nodeWindow: {
          since: sinceCutoffSec == null ? null : Math.floor(sinceCutoffSec),
          until: sinceUntilSec == null ? null : Math.floor(sinceUntilSec),
        },
        presetId: linkAgePreset,
        presets: MAP_SINCE_PRESETS,
        customFrom: linkAgeFrom,
        customUntil: linkAgeUntil,
        nowSec,
      }),
    [linkAgeFollow, sinceCutoffSec, sinceUntilSec, linkAgePreset, linkAgeFrom, linkAgeUntil, nowSec]
  );

  // Fetch server-resolved edges for the active server-backed mode. Hops
  // resolve only against heard contacts, capped at the max link distance and
  // limited to the link window. Debounced so typing a distance does not fire
  // one request per key.
  useEffect(() => {
    if (!linksOn || linkMode === 'liveness') return;
    const controller = new AbortController();
    const opts = {
      heardOnly: true,
      maxKm: linkMaxKm,
      since: linkWindow.since,
      until: linkWindow.until,
    };
    const timer = window.setTimeout(() => {
      const request =
        linkMode === 'advert'
          ? api.getAdvertLinks(controller.signal, opts).then(setAdvertEdges)
          : api.getTrafficLinks(controller.signal, opts).then(setTrafficEdges);
      request.catch((err) => {
        if (!isAbortError(err)) console.error('Map links fetch failed', err);
      });
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [linksOn, linkMode, linkMaxKm, linkWindow.since, linkWindow.until]);

  const mappableContacts = useMemo(() => {
    const isBlocked = (c: Contact) =>
      (blockedKeys?.length && blockedKeys.includes(c.public_key.toLowerCase())) ||
      (blockedNames?.length && c.name != null && blockedNames.includes(c.name));
    // Hide nodes whose advertised location is implausible (nearest heard
    // neighbour > 300km). The focused node is always exempt, like the heard
    // filter, so a searched/selected node is never silently removed.
    const isHiddenForWrongLocation = (c: Contact) =>
      hideWrongLocation &&
      c.public_key !== focusedKey &&
      wrongLocationKeys.has(c.public_key.toLowerCase());
    // Role toggles hide whole node roles (repeater/room/companion/sensor). The
    // focused node is exempt, like the heard filter, so a searched/selected node
    // is never silently removed by a role being switched off.
    const isRoleVisible = (c: Contact) =>
      c.public_key === focusedKey || isRoleVisibleForFilter(c.type, hiddenRoles);
    // Power toggles hide nodes by their power source (manual override, else
    // DTIS prefix or power icon in the name). The focused node is exempt, like
    // the role filter.
    const isPowerVisible = (c: Contact) =>
      hiddenPower.size === 0 ||
      c.public_key === focusedKey ||
      !hiddenPower.has(resolvePowerSource(c));
    // Hops filter by the latest advert's hop count; a node with no stored
    // advert path is hidden while it is active. Nothing is filtered until the
    // advert paths have loaded, and the focused node is exempt.
    const isHopVisible = (c: Contact) =>
      maxHops === null ||
      advertHopsByKey === null ||
      c.public_key === focusedKey ||
      passesHopFilter(advertHopsByKey.get(c.public_key.toLowerCase()), maxHops);
    // Project the effective location (advertised-wins, manual-fallback) onto
    // lat/lon so a node with only manual coordinates is placed and rendered by
    // the standard downstream consumers that read c.lat / c.lon.
    const withEffectiveCoords = (c: Contact): Contact | null => {
      const loc = getEffectiveLocation(c);
      if (!loc) return null;
      return c.lat === loc.lat && c.lon === loc.lon ? c : { ...c, lat: loc.lat, lon: loc.lon };
    };
    if (showPackets && discoveryMode) {
      return contacts
        .filter(
          (c) =>
            discoveredKeys.has(c.public_key) &&
            !isBlocked(c) &&
            !isHiddenForWrongLocation(c) &&
            isRoleVisible(c) &&
            isPowerVisible(c) &&
            isHopVisible(c)
        )
        .map(withEffectiveCoords)
        .filter((c): c is Contact => c !== null);
    }
    return contacts
      .filter(
        (c) =>
          !isBlocked(c) &&
          isContactVisibleForFilters({
            lastSeen: c.last_seen,
            mode: heardFilter,
            isFocused: c.public_key === focusedKey,
            isWithinSinceWindow: isWithinSinceWindow(c.last_seen),
          }) &&
          !isHiddenForWrongLocation(c) &&
          isRoleVisible(c) &&
          isPowerVisible(c) &&
          isHopVisible(c)
      )
      .map(withEffectiveCoords)
      .filter((c): c is Contact => c !== null);
  }, [
    contacts,
    focusedKey,
    heardFilter,
    hiddenRoles,
    hiddenPower,
    maxHops,
    advertHopsByKey,
    isWithinSinceWindow,
    showPackets,
    discoveryMode,
    discoveredKeys,
    blockedKeys,
    blockedNames,
    hideWrongLocation,
    wrongLocationKeys,
  ]);

  const contactByKey = useMemo(() => {
    const m = new Map<string, Contact>();
    for (const c of contacts) m.set(c.public_key, c);
    return m;
  }, [contacts]);

  // Ingest packets into the timeline (path/visual resolution) and advance the
  // playback clock; separately track contacts discovered from packets so
  // discovery mode can filter the node layer. Path accuracy comes entirely from
  // the canonical packetNetworkGraph inside the timeline (single authority).
  useEffect(() => {
    if (!showPackets || !rawPackets?.length) return;
    const tl = ensureTimeline();
    const added = tl.ingest(rawPackets);
    tl.prune(lookbackMs);
    const controller = controllerRef.current;
    const { minMs, maxMs } = tl.range();
    if (controller && maxMs) {
      controller.setRange(minMs, maxMs);
      controller.setNewest(maxMs);
      setPlayRange((prev) =>
        prev.minMs === minMs && prev.maxMs === maxMs ? prev : { minMs, maxMs }
      );
    }
    if (soundOn && added > 0 && controller?.snapshot().mode === 'live') {
      clickAudioRef.current?.play();
    }
    const newDiscovered = new Set<string>();
    for (const pkt of rawPackets) {
      if (pkt.timestamp < threeDaysAgoSec) continue;
      const obsKey = getRawPacketObservationKey(pkt);
      if (seenObservationsRef.current.has(obsKey)) continue;
      const parsed = parsePacket(pkt.data);
      if (!parsed) continue;
      const resolvedContacts = resolvePacketContacts(
        parsed,
        prefixIndex,
        nameIndex,
        myLatLon,
        config
      );
      if (resolvedContacts.size === 0) continue;
      seenObservationsRef.current.add(obsKey);
      for (const key of resolvedContacts) newDiscovered.add(key);
    }
    if (newDiscovered.size > 0) {
      setDiscoveredKeys((prev) => {
        const next = new Set(prev);
        for (const k of newDiscovered) next.add(k);
        return next.size !== prev.size ? next : prev;
      });
    }
  }, [
    rawPackets,
    showPackets,
    ensureTimeline,
    lookbackMs,
    soundOn,
    threeDaysAgoSec,
    prefixIndex,
    nameIndex,
    myLatLon,
    config,
  ]);

  useEffect(() => {
    if (!discoveryMode) setDiscoveredKeys(new Set());
  }, [discoveryMode]);

  useEffect(() => {
    if (!showPackets) {
      setDiscoveredKeys(new Set());
      setDiscoveryMode(false);
      seenObservationsRef.current.clear();
      timelineRef.current?.reset();
      controllerRef.current?.goLive();
    }
  }, [showPackets, setDiscoveryMode]);

  // Neighbour count per node on the links layer currently drawn (advert or
  // traffic mode, same filter as paintLinks); null when no such layer is shown.
  const linkCounts = useMemo<Map<string, number> | null>(() => {
    if (!linksOn || linkMode === 'liveness') return null;
    const edges = linkMode === 'advert' ? advertEdges : trafficEdges;
    const neighbours = new Map<string, Set<string>>();
    const add = (a: string, b: string) => {
      let set = neighbours.get(a);
      if (!set) neighbours.set(a, (set = new Set()));
      set.add(b);
    };
    for (const e of edges) {
      const a = e.a.pubkey.toLowerCase();
      const b = e.b.pubkey.toLowerCase();
      if (e.hop_width < linkConfidence || wrongLocationKeys.has(a) || wrongLocationKeys.has(b))
        continue;
      add(a, b);
      add(b, a);
    }
    return new Map([...neighbours].map(([k, v]) => [k, v.size]));
  }, [linksOn, linkMode, advertEdges, trafficEdges, linkConfidence, wrongLocationKeys]);
  const linkCountsRef = useRef(linkCounts);
  linkCountsRef.current = linkCounts;
  // The colours actually drawn (picked or colourblind palette), so the popup's
  // icon ring and recency dot match the marker.
  const popupEnvRef = useRef({
    myLatLon,
    distanceUnit,
    roleColors: drawnRoleColors,
    recencyColors: mapColors.recency,
  });
  popupEnvRef.current = {
    myLatLon,
    distanceUnit,
    roleColors: drawnRoleColors,
    recencyColors: mapColors.recency,
  };

  const [mapReady, setMapReady] = useState(false);

  // Screensaver: orbit the selected node (open popup) or the map centre, or fly
  // between heard nodes the map currently shows, after the idle time.
  const screensaver = useMapScreensaver({
    mapRef,
    mapReady,
    enabled: screensaverOn,
    mode: screensaverMode,
    idleMinutes: screensaverMinutes,
    tilt3D,
    getSelectedCenter: () => {
      const popup = popupRef.current;
      if (!popup || !popup.isOpen()) return null;
      const at = popup.getLngLat();
      return [at.lng, at.lat];
    },
    getFlyoverPoints: () => flyoverPoints(mappableContactsRef.current),
  });
  const screensaverActiveRef = screensaver.activeRef;
  const startScreensaverAt = screensaver.startAt;

  // Build the per-type popup (map/NodeMapPopup) for a contact. It renders
  // synchronously so MapLibre measures real content when it places the popup;
  // the root is unmounted when the popup closes (popupChartRootsRef).
  const buildContactPopup = useCallback(
    (contact: Contact): HTMLElement => {
      const host = document.createElement('div');
      const root = createRoot(host);
      popupChartRootsRef.current.push(root);
      const env = popupEnvRef.current;
      const owner = contact.owner_key ? contactByKey.get(contact.owner_key) : undefined;
      // Popup Orbit/Flyover: close the popup so it does not sit over the view,
      // then start the screensaver from this node.
      const startFromNode = (mode: ScreensaverMode) => {
        const loc = getEffectiveLocation(contact);
        if (!loc) return;
        popupRef.current?.remove();
        startScreensaverAt(mode, [loc.lon, loc.lat]);
      };
      // Popup "Line of sight from here": the tool starts with this node as A.
      const startLosFromNode = () => {
        const loc = getEffectiveLocation(contact);
        if (!loc) return;
        popupRef.current?.remove();
        setLineOfSight(true);
        setLosPoints({
          a: {
            ...loc,
            label: contact.nickname?.trim() || contact.name || contact.public_key.slice(0, 12),
          },
          b: null,
        });
      };
      flushSync(() =>
        root.render(
          <NodeMapPopup
            t={t}
            contact={contact}
            nowSec={Date.now() / 1000}
            roleColor={env.roleColors[contact.type] ?? env.roleColors[CONTACT_TYPE_CLIENT]}
            recencyColors={env.recencyColors}
            selfLatLon={env.myLatLon}
            distanceUnit={env.distanceUnit}
            coordinateFormat={coordinateFormatRef.current}
            telemetry={latestTelemetryRef.current[contact.public_key]}
            linkCount={linkCountsRef.current?.get(contact.public_key.toLowerCase()) ?? null}
            triangulateUrl={buildTriangulatorUrl(contact.public_key)}
            onOpenChat={onSelectContact ? () => onSelectContact(contact) : undefined}
            onOpenDetails={
              onOpenContactInfo ? () => onOpenContactInfo(contact.public_key) : undefined
            }
            onOpenOwner={owner && onSelectContact ? () => onSelectContact(owner) : undefined}
            onOrbit={() => startFromNode('orbit')}
            onFlyover={() => startFromNode('flyover')}
            onLineOfSight={startLosFromNode}
            loadAdvertRate={(signal) =>
              api
                .getContactAnalytics({ publicKey: contact.public_key }, signal)
                .then((a) => a.advert_frequency)
            }
          />
        )
      );
      return host;
    },
    [onSelectContact, onOpenContactInfo, contactByKey, startScreensaverAt, setLineOfSight, t]
  );

  const openContactPopup = useCallback(
    (id: string) => {
      const map = mapRef.current;
      const contact = contactByKey.get(id);
      const loc = contact ? getEffectiveLocation(contact) : null;
      if (!map || !contact || !loc) return;
      popupRef.current?.remove();
      const popup = new MlPopup({ closeButton: true, offset: 12, maxWidth: '300px' })
        .setLngLat([loc.lon, loc.lat])
        .setDOMContent(buildContactPopup(contact))
        .addTo(map);
      // Unmount the popup's telemetry-history chart(s) when it closes. Deferred
      // so the unmount never runs during React's render/commit phase.
      popup.on('close', () => {
        const roots = popupChartRootsRef.current;
        popupChartRootsRef.current = [];
        roots.forEach((r) => setTimeout(() => r.unmount(), 0));
      });
      popupRef.current = popup;
    },
    [contactByKey, buildContactPopup]
  );

  // Reach forecast tool (reach/): lazily loaded panel, local only, never transmits.
  const reachTool = useReachForecastTool({
    mapRef,
    config,
    contacts: mappableContacts,
    signalColors: mapColors.signal,
    lineOfSightOn: losOn,
    setLineOfSight,
  });

  // A node click: a Line of sight point while that tool is on, else the popup.
  const nodeClickRef = useRef<(id: string) => void>(() => {});
  nodeClickRef.current = (id: string) => {
    if (reachTool.pickContact(contactByKey.get(id))) return;
    if (!losOnRef.current) {
      openContactPopup(id);
      return;
    }
    const contact = contactByKey.get(id);
    const loc = contact ? getEffectiveLocation(contact) : null;
    if (contact && loc) {
      pickLosPoint({
        ...loc,
        label: contact.nickname?.trim() || contact.name || contact.public_key.slice(0, 12),
      });
    }
  };

  const openExternalPopup = useCallback(
    (props: ExternalNodeProps) => {
      const map = mapRef.current;
      if (!map) return;
      const el = document.createElement('div');
      el.className = 'text-sm';
      const name = document.createElement('div');
      name.className = 'font-medium';
      name.textContent = props.name;
      const source = document.createElement('div');
      source.className = 'text-xs text-muted-foreground mt-1';
      source.textContent = t('map_external_node_source', {
        role: props.role || t('map_external_node'),
      });
      const heard = document.createElement('div');
      heard.className = 'text-xs text-muted-foreground';
      heard.textContent = t('map_last_heard', {
        label: props.last_seen != null ? formatTime(props.last_seen) : t('map_never_heard'),
      });
      const coords = document.createElement('div');
      coords.className = 'text-xs text-muted-foreground/80 mt-1 font-mono';
      coords.textContent = formatCoordinates(props.lat, props.lon, coordinateFormatRef.current, 5);
      el.append(name, source, heard, coords);
      externalPopupRef.current?.remove();
      externalPopupRef.current = new MlPopup({ closeButton: true, offset: 10 })
        .setLngLat([props.lon, props.lat])
        .setDOMContent(el)
        .addTo(map);
    },
    [t]
  );

  const openLinkPopup = useCallback(
    (info: LinkClickInfo, lngLat: [number, number]) => {
      const map = mapRef.current;
      if (!map) return;
      const selfKey = config?.public_key?.toLowerCase();
      const nameFor = (pk: string) =>
        contactByKey.get(pk)?.name ??
        (selfKey && pk === selfKey ? config?.name : undefined) ??
        pk.slice(0, 8);
      linkPopupRef.current?.remove();
      linkPopupRef.current = new MlPopup({ closeButton: true, offset: 8 })
        .setLngLat(lngLat)
        .setDOMContent(
          buildLinkPopup(info, {
            t,
            nameFor,
            formatTime,
            onDetails: (a, b) => {
              linkPopupRef.current?.remove();
              onOpenLink?.(a, b);
            },
          })
        )
        .addTo(map);
    },
    [config, contactByKey, t, onOpenLink]
  );
  // handleReady binds layer listeners once, so clicks read the latest callback.
  const openLinkPopupRef = useRef(openLinkPopup);
  useEffect(() => {
    openLinkPopupRef.current = openLinkPopup;
  }, [openLinkPopup]);

  // Latest map "home view" preference, read at fit time via a ref so the
  // once-on-ready fit sees current values even though appSettings load async.
  const homeSettingsRef = useRef<MapHomeSettings>({
    mode: 'auto',
    lat: null,
    lon: null,
    zoom: null,
  });
  useEffect(() => {
    homeSettingsRef.current = {
      mode: mapHomeMode ?? 'auto',
      lat: mapHomeLat ?? null,
      lon: mapHomeLon ?? null,
      zoom: mapHomeZoom ?? null,
    };
  }, [mapHomeMode, mapHomeLat, mapHomeLon, mapHomeZoom]);

  // Focused node the camera has already been centred on. The initial fit below
  // runs once, on map ready, with that render's contacts; when the map is
  // opened straight from a "view on map" link (a new tab) the contacts are
  // usually still loading then, so the focus is completed by the effect below
  // once the node is known. Centring once per focus key keeps later contact
  // updates from yanking the camera back after the user pans away.
  const centeredFocusKeyRef = useRef<string | null>(null);

  // Initial camera fit / geolocate / focus (port of MapBoundsHandler).
  const fitInitialView = useCallback(
    (map: MlMap) => {
      if (focusedLatLon) {
        map.flyTo({ center: [focusedLatLon[1], focusedLatLon[0]], zoom: 15, duration: 0 });
        return;
      }
      const focused = focusedKey ? contactByKey.get(focusedKey) : null;
      const focusedLoc = focused ? getEffectiveLocation(focused) : null;
      if (focusedKey && focusedLoc) {
        centeredFocusKeyRef.current = focusedKey;
        map.flyTo({ center: [focusedLoc.lon, focusedLoc.lat], zoom: 12, duration: 0 });
        return;
      }
      // A focus whose node is not loaded yet is centred later by the focus
      // effect; skip the async geolocate below so it cannot land afterwards
      // and pull the camera off the focused node.
      const focusPending = !!focusedKey;
      // Home-view preference (fixed home or remember-last-position). Explicit
      // node/coordinate focuses above still win; this sits above the geolocate
      // + fit-all fallback below. Returns null in 'auto' mode or when its data
      // is missing/invalid, in which case we fall through to the default fit.
      const home = resolveHomeView(homeSettingsRef.current, readLastView());
      if (home) {
        map.flyTo({ center: home.center, zoom: home.zoom, duration: 0 });
        return;
      }
      const pts = mappableContacts.filter((c) => c.lat != null && c.lon != null);
      const doFit = () => {
        if (pts.length === 0) {
          map.flyTo({ center: [0, 20], zoom: 2, duration: 0 });
        } else if (pts.length === 1) {
          map.flyTo({ center: [pts[0].lon!, pts[0].lat!], zoom: 10, duration: 0 });
        } else {
          let minLng = Infinity,
            minLat = Infinity,
            maxLng = -Infinity,
            maxLat = -Infinity;
          for (const c of pts) {
            minLng = Math.min(minLng, c.lon!);
            maxLng = Math.max(maxLng, c.lon!);
            minLat = Math.min(minLat, c.lat!);
            maxLat = Math.max(maxLat, c.lat!);
          }
          map.fitBounds(
            [
              [minLng, minLat],
              [maxLng, maxLat],
            ],
            { padding: 50, maxZoom: 12, duration: 0 }
          );
        }
      };
      if (!focusPending && 'geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (position) =>
            map.flyTo({
              center: [position.coords.longitude, position.coords.latitude],
              zoom: 8,
              duration: 0,
            }),
          () => doFit(),
          { timeout: 5000, maximumAge: 300000 }
        );
      } else {
        doFit();
      }
    },
    // Intentionally read latest via refs at call time; fit runs once on ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const {
    attach: attachSharedLocations,
    reattach: reattachSharedLocations,
    locations: sharedLocations,
    truncated: sharedLocationsTruncated,
  } = useSharedLocations({
    enabled: showSharedLocations,
    latestPerSender: !sharedLocationsAll,
    since: sinceCutoffSec,
    until: sinceUntilSec,
    contacts,
    config,
    distanceUnit,
    coordinateFormat,
    onNavigateToMessage,
    onOpenContactInfo,
  });

  const {
    attach: attachTeamBeacons,
    reattach: reattachTeamBeacons,
    senderCount: beaconSenderCount,
    waypointCount: beaconWaypointCount,
    truncated: beaconsTruncated,
  } = useTeamBeacons({
    enabled: showBeacons,
    trails: beaconTrails,
    since: sinceCutoffSec,
    until: sinceUntilSec,
    contacts,
    config,
    distanceUnit,
    coordinateFormat,
    onNavigateToMessage,
    onOpenContactInfo,
  });

  const {
    attach: attachTrackers,
    reattach: reattachTrackers,
    trackerCount,
    objectCount: trackerObjectCount,
    truncated: trackersTruncated,
    counts: trackerCounts,
  } = useTrackers({
    enabled: showTrackers,
    trails: trackerTrails,
    since: sinceCutoffSec,
    until: sinceUntilSec,
    coordinateFormat,
  });

  const {
    attach: attachGuessedLocations,
    reattach: reattachGuessedLocations,
    guesses: guessedLocations,
  } = useGuessedLocations({
    enabled: showGuessedLocations,
    contacts,
    pathSummaries: advertPathSummaries,
    self: guessSelf,
    maxHops,
    nowSec,
    labelMode,
  });

  const {
    attach: attachAntennaRegister,
    reattach: reattachAntennaRegister,
    sites: antennaSites,
    loaded: antennaSitesLoaded,
    patternCount: antennaPatternCount,
    patternsTruncated: antennaPatternsTruncated,
    patternsBelowZoom: antennaPatternsBelowZoom,
  } = useAntennaRegister({
    enabled: showAntennas,
    band: antennaBand,
    buildings3D: buildings,
    patterns: {
      enabled: antennaPatterns,
      minZoom: antennaPatternZoom,
      levelDbm: antennaPatternLevel,
    },
    config,
    distanceUnit,
    coordinateFormat,
  });

  const {
    attach: attachRelaySignal,
    reattach: reattachRelaySignal,
    placed: relaySignalPlaced,
    unplaced: relaySignalUnplaced,
  } = useRelaySignal({
    enabled: showRelaySignal,
    since: sinceCutoffSec,
    until: sinceUntilSec,
    contacts: mappableContacts,
    signalColors: mapColors.signal,
  });

  const handleReady = useCallback(
    (map: MlMap) => {
      mapRef.current = map;
      setMapReady(true);
      // Analyzer/external overlay under the local nodes so local contacts win.
      const external = createExternalNodesLayer(map, { onClick: openExternalPopup });
      external.ensure();
      external.setData(visibleExternalRef.current);
      externalRef.current = external;
      // Antenna register masts go under everything, including the external nodes.
      attachAntennaRegister(map);
      const nodes = createNodesLayer(map, {
        onClick: (id) => nodeClickRef.current(id),
        roleColors: roleColorsRef.current,
        recencyColors: mapColorsRef.current.recency,
      });
      nodes.ensure();
      nodes.setNodeScale(nodeScale);
      nodes.setEqualSizes(equalNodeSizes);
      nodes.setLabelMode(labelMode);
      nodes.setData(mappableContacts, nowSec);
      // Neon nodes: a deck.gl halo+core overlay that replaces the flat circles
      // when enabled. The flat circle layer is hidden while neon is on; labels
      // stay on the GL layer either way.
      nodes.setCirclesVisible(!neonNodes);
      nodesRef.current = nodes;
      const neon = createNeonNodesOverlay(map);
      neon.setNodeScale(nodeScale);
      neon.setEqualSizes(equalNodeSizes);
      neon.setRoleColors(roleColorsRef.current);
      neon.setRecencyColors(mapColorsRef.current.recency);
      neon.setData(mappableContacts, nowSec);
      neon.setVisible(neonNodes);
      neonOverlayRef.current = neon;
      buildingHeightsRef.current = createBuildingHeights(map);
      map.on('sourcedata', scheduleHeightRefresh);
      const telemetry = createTelemetryLayer(map);
      telemetry.ensure();
      telemetry.setData(mappableContacts, latestTelemetry, nowSec);
      telemetry.setVisible(telemetryOn);
      telemetryRef.current = telemetry;
      // Relay SNR rings go under the node circles (the layer inserts itself below them).
      attachRelaySignal(map);
      // Chat location shares sit above the nodes so their pins stay clickable.
      attachSharedLocations(map);
      // TEAM beacons and waypoints, above the nodes for the same reason.
      attachTeamBeacons(map);
      // ATAK / MeshCore SAR trackers, above the nodes for the same reason.
      attachTrackers(map);
      // Guessed locations sit above real nodes too, and above shared-location
      // pins, so a guess marker is never obscured by a real one.
      attachGuessedLocations(map);
      // Line of sight path and worst point (its pins are DOM markers, always on top).
      attachLos(map);
      // Report the viewport so the external overlay can fetch just what's shown.
      onViewBounds(map.getBounds());
      map.on('moveend', () => {
        if (showExternalRef.current) onViewBounds(map.getBounds());
        scheduleHeightRefresh();
        // Remember the camera for the "remember last position" startup mode.
        // moveend fires once per gesture (not continuously), so a direct write
        // is cheap and needs no debounce.
        // The screensaver's camera is not the user's; wake restores theirs.
        if (screensaverActiveRef.current) return;
        const c = map.getCenter();
        writeLastView({ center: [c.lng, c.lat], zoom: map.getZoom() });
      });
      packetOverlayRef.current = createPacketDeckOverlay(map);
      packetOverlayRef.current.setArcWidthScale(arcWidthScale);
      const links = createLinksLayer(map);
      links.ensure();
      links.setWidthScale(linkWidthScale);
      linksLayerRef.current = links;
      const onLinkClick = (info: LinkClickInfo, at: [number, number]) =>
        openLinkPopupRef.current(info, at);
      const advertLinks = createAdvertLinksLayer(map, { onClick: onLinkClick });
      advertLinks.ensure();
      advertLinks.setWidthScale(linkWidthScale);
      advertLinksLayerRef.current = advertLinks;
      const trafficLinks = createAdvertLinksLayer(map, {
        idPrefix: 'rt-traffic-links',
        color: '#3fb950',
        onClick: onLinkClick,
      });
      trafficLinks.ensure();
      trafficLinks.setWidthScale(linkWidthScale);
      trafficLinksLayerRef.current = trafficLinks;
      paintLinksRef.current();
      fitInitialView(map);
      if (focusedLatLon) {
        const el = document.createElement('div');
        el.className = 'text-sm';
        const title = document.createElement('div');
        title.className = 'font-medium';
        title.textContent = focusedLabel || t('map_shared_location');
        const coords = document.createElement('div');
        coords.className = 'text-xs text-muted-foreground mt-1 font-mono';
        coords.textContent = formatCoordinates(
          focusedLatLon[0],
          focusedLatLon[1],
          coordinateFormatRef.current,
          6
        );
        el.append(title, coords);
        const popup = new MlPopup({ offset: 12 }).setDOMContent(el);
        focusMarkerRef.current = new MlMarker({ color: '#ef4444' })
          .setLngLat([focusedLatLon[1], focusedLatLon[0]])
          .setPopup(popup)
          .addTo(map);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openContactPopup]
  );

  const handleBasemapReapply = useCallback(() => {
    const nodes = nodesRef.current;
    if (nodes) {
      nodes.reattach();
      nodes.setData(mappableContacts, nowSec);
      nodes.setNodeScale(nodeScale);
      nodes.setLabelMode(labelMode);
    }
    const telemetry = telemetryRef.current;
    if (telemetry) {
      telemetry.reattach();
      telemetry.setData(mappableContacts, latestTelemetry, nowSec);
      telemetry.setVisible(telemetryOn);
    }
    // A basemap setStyle drops custom sources/layers; re-add and re-feed links.
    linksLayerRef.current?.reattach();
    advertLinksLayerRef.current?.reattach();
    trafficLinksLayerRef.current?.reattach();
    paintLinksRef.current();
    externalRef.current?.reattach();
    externalRef.current?.setData(visibleExternalRef.current);
    reattachAntennaRegister();
    reattachSharedLocations();
    reattachTeamBeacons();
    reattachTrackers();
    reattachGuessedLocations();
    reattachRelaySignal();
    reattachLos();
  }, [
    mappableContacts,
    nowSec,
    nodeScale,
    labelMode,
    telemetryOn,
    latestTelemetry,
    reattachSharedLocations,
    reattachTeamBeacons,
    reattachTrackers,
    reattachGuessedLocations,
    reattachRelaySignal,
    reattachAntennaRegister,
    reattachLos,
  ]);

  // Keep node data in sync.
  useEffect(() => {
    nodesRef.current?.setData(mappableContacts, nowSec);
    neonOverlayRef.current?.setData(mappableContacts, nowSec);
    mappableContactsRef.current = mappableContacts;
    scheduleHeightRefresh();
  }, [mappableContacts, nowSec, scheduleHeightRefresh]);

  // Toggle between the flat GL circle nodes and the deck.gl neon overlay.
  useEffect(() => {
    try {
      localStorage.setItem(MAP_NEON_NODES_STORAGE_KEY, neonNodes ? '1' : '0');
    } catch {
      /* ignore */
    }
    nodesRef.current?.setCirclesVisible(!neonNodes);
    neonOverlayRef.current?.setVisible(neonNodes);
  }, [neonNodes]);

  // Keep the telemetry overlay data in sync with contacts + latest readings.
  useEffect(() => {
    telemetryRef.current?.setData(mappableContacts, latestTelemetry, nowSec);
  }, [mappableContacts, latestTelemetry, nowSec]);

  useEffect(() => {
    nodesRef.current?.setNodeScale(nodeScale);
    neonOverlayRef.current?.setNodeScale(nodeScale);
  }, [nodeScale]);

  useEffect(() => {
    nodesRef.current?.setEqualSizes(equalNodeSizes);
    neonOverlayRef.current?.setEqualSizes(equalNodeSizes);
  }, [equalNodeSizes]);

  // Keep the external overlay layer + refs in sync with fetched/visible nodes.
  useEffect(() => {
    showExternalRef.current = showExternalNodes;
  }, [showExternalNodes]);

  useEffect(() => {
    visibleExternalRef.current = visibleExternalNodes;
    externalRef.current?.setData(visibleExternalNodes);
  }, [visibleExternalNodes]);

  // Packet animation loop: drive the virtual clock and paint the deck.gl overlay
  // (arcs + pulses + glow) as a pure function of the displayed time. One overlay
  // serves both flat 2D and tilted 3D. Runs only while packets are shown.
  useEffect(() => {
    if (!showPackets) {
      packetOverlayRef.current?.clear();
      return;
    }
    controllerRef.current?.setBufferMs(bufferMs);
    let raf = 0;
    const frame = () => {
      const controller = controllerRef.current;
      const tl = timelineRef.current;
      if (controller && tl) {
        controller.tick(Date.now());
        const snap = controller.snapshot();
        packetOverlayRef.current?.setModel(
          tl.stateAsOf(snap.currentMs, {
            pulses: pulsesOnRef.current,
            glows: glowOnRef.current,
            fadeMs: arcFadeMsRef.current,
            heightAt: buildingHeightsRef.current?.heightAt,
          })
        );
        // Mirror the snapshot to React for the PlaybackBar, throttled so the
        // 60fps clock does not re-render the tree every frame.
        const now = performance.now();
        if (now - snapPushRef.current > 150) {
          snapPushRef.current = now;
          setPlaySnap((prev) =>
            prev.mode === snap.mode &&
            prev.currentMs === snap.currentMs &&
            prev.rate === snap.rate &&
            prev.playing === snap.playing
              ? prev
              : snap
          );
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [showPackets, bufferMs]);

  useEffect(() => {
    return () => {
      packetOverlayRef.current?.destroy();
      neonOverlayRef.current?.destroy();
      if (heightsTimerRef.current) clearTimeout(heightsTimerRef.current);
      clickAudioRef.current?.destroy();
      popupRef.current?.remove();
      externalPopupRef.current?.remove();
      focusMarkerRef.current?.remove();
    };
  }, []);

  // Centre on the focused node once it (and the map) is available, if the
  // initial fit could not (see centeredFocusKeyRef).
  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map || !focusedKey || focusedLatLon) return;
    if (centeredFocusKeyRef.current === focusedKey) return;
    const contact = contactByKey.get(focusedKey);
    const loc = contact ? getEffectiveLocation(contact) : null;
    if (!loc) return;
    centeredFocusKeyRef.current = focusedKey;
    map.flyTo({ center: [loc.lon, loc.lat], zoom: 12, duration: 0 });
  }, [mapReady, focusedKey, focusedLatLon, contactByKey]);

  // Focus popup open on focus change.
  useEffect(() => {
    if (!focusedKey) return;
    const timer = setTimeout(() => openContactPopup(focusedKey), 150);
    return () => clearTimeout(timer);
  }, [focusedKey, openContactPopup]);

  const handleSearch = useCallback(
    (query: string) => {
      const map = mapRef.current;
      if (!map || !query.trim()) return;
      const q = query.trim().toLowerCase();
      const match = mappableContacts.find((c) => contactMatchesQuery(c, q));
      if (match && match.lat != null && match.lon != null) {
        map.flyTo({ center: [match.lon, match.lat], zoom: 13 });
        openContactPopup(match.public_key);
      }
    },
    [mappableContacts, openContactPopup]
  );

  // Export exactly the nodes the map currently shows under its active filters
  // (role, heard/never-heard, time window, hide-wrong-location, etc). Reads the
  // raw (pre-effective-location) contact objects so the manual-location note
  // reflects whether the advertised position was actually usable, not the
  // effective lat/lon already projected onto mappableContacts. Links are
  // best-effort: a stored-advert lookup failure still downloads the GPX, just
  // without meshcore:// links.
  const handleExportGpx = useCallback(async () => {
    const exportContacts = mappableContacts
      .map((c) => contactByKey.get(c.public_key) ?? c)
      .filter((c): c is Contact => c != null);

    let links: Record<string, string> = {};
    try {
      const result = await api.bulkContactUris(exportContacts.map((c) => c.public_key));
      links = result.links;
    } catch (err) {
      console.error('GPX export: could not look up contact links', err);
    }

    const gpx = buildNodesGpx(exportContacts, {
      typeLabel: (type) => contactTypeLabel(type, t),
      manualLocationLabel: t('map_gpx_manual_location'),
      links,
    });
    const blob = new Blob([gpx], { type: 'application/gpx+xml;charset=utf-8;' });
    downloadBlob(blob, gpxExportFilename(new Date()));
  }, [mappableContacts, contactByKey, t]);

  // Since-filter + packet toggles as extra FAB panels.
  const extraFabs: ExtraFab[] = useMemo(() => {
    const sincePanel = (
      <div className="space-y-2">
        <div role="group" aria-label={t('map_since_label')} className="flex flex-wrap gap-1">
          {MAP_SINCE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={sinceId === p.id}
              className={
                'rounded px-2 py-1 text-xs ' +
                (sinceId === p.id
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-muted text-muted-foreground')
              }
              onClick={() => setSinceId(p.id)}
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
        {/* A <div>, not a <label>: wrapping the composite DateTimeField (text
            field + calendar button + hidden native input) in a <label> mis-routes
            clicks to the first input and breaks picking a date. Each field carries
            its own aria-label. Both bounds are optional: empty From = no lower
            bound, empty To = up to now. */}
        <div className="flex flex-col gap-2 text-xs text-muted-foreground">
          <span>{t('map_custom_button')}</span>
          <div className="flex flex-col gap-1">
            <span>{t('time_range_from')}</span>
            <DateTimeField
              mode="datetime"
              fullWidth
              value={customSince}
              aria-label={t('map_since_custom_input_aria')}
              onChange={(v) => {
                setCustomSince(v);
                setSinceId('custom');
              }}
              className="rounded border border-border bg-background px-2 py-1 pr-7 text-sm"
            />
          </div>
          <div className="flex flex-col gap-1">
            <span>{t('time_range_to')}</span>
            <DateTimeField
              mode="datetime"
              fullWidth
              value={customUntil}
              aria-label={t('map_since_custom_until_input_aria')}
              onChange={(v) => {
                setCustomUntil(v);
                setSinceId('custom');
              }}
              className="rounded border border-border bg-background px-2 py-1 pr-7 text-sm"
            />
          </div>
        </div>
      </div>
    );
    const packetsPanel = (
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            size="sm"
            checked={showPackets}
            onChange={(e) => setShowPackets(e.target.checked)}
          />
          {t('map_visualize_packets_label')}
        </label>
        {showPackets && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={pulsesOn}
                onChange={(e) => setPulsesOn(e.target.checked)}
              />
              {t('map_packets_pulses_label')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox size="sm" checked={glowOn} onChange={(e) => setGlowOn(e.target.checked)} />
              {t('map_packets_glow_label')}
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              <span>
                {t('map_packets_buffer_label')}:{' '}
                {t('map_packets_buffer_value', { seconds: Math.round(bufferMs / 1000) })}
              </span>
              <input
                type="range"
                min={0}
                max={BUFFER_MAX_MS}
                step={500}
                value={bufferMs}
                aria-label={t('map_packets_buffer_label')}
                onChange={(e) => setBufferMs(Number(e.target.value))}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={soundOn}
                onChange={(e) => setSoundOn(e.target.checked)}
              />
              {t('map_packets_sound_label')}
            </label>
            {soundOn && (
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                <span>{t('map_packets_volume_label')}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  aria-label={t('map_packets_volume_label')}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
              </label>
            )}
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={discoveryMode}
                onChange={(e) => setDiscoveryMode(e.target.checked)}
              />
              {t('map_discover_nodes_label')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_discover_nodes_help')}</p>
          </>
        )}
      </div>
    );
    const heardOptions: { id: HeardFilterMode; labelKey: string }[] = [
      { id: 'all', labelKey: 'map_heard_all' },
      { id: 'hide', labelKey: 'map_heard_hide' },
      { id: 'only', labelKey: 'map_heard_only' },
    ];
    const heardPanel = (
      <div className="space-y-2">
        <div role="group" aria-label={t('map_heard_label')} className="flex flex-wrap gap-1">
          {heardOptions.map((o) => (
            <button
              key={o.id}
              type="button"
              aria-pressed={heardFilter === o.id}
              className={
                'rounded px-2 py-1 text-xs ' +
                (heardFilter === o.id
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-muted text-muted-foreground')
              }
              onClick={() => setHeardFilter(o.id)}
            >
              {t(o.labelKey)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('map_heard_help')}</p>
      </div>
    );
    const roleOptions: { type: number; labelKey: string }[] = [
      { type: CONTACT_TYPE_REPEATER, labelKey: 'map_type_repeater' },
      { type: CONTACT_TYPE_ROOM, labelKey: 'map_type_room' },
      { type: CONTACT_TYPE_CLIENT, labelKey: 'map_type_client' },
      { type: CONTACT_TYPE_SENSOR, labelKey: 'map_type_sensor' },
    ];
    const toggleRole = (type: number) =>
      setHiddenRoles((prev) => {
        const next = new Set(prev);
        if (next.has(type)) next.delete(type);
        else next.add(type);
        return next;
      });
    const hiddenRoleCount = ROLE_FILTER_TYPES.filter((type) => hiddenRoles.has(type)).length;
    const rolesPanel = (
      <div className="space-y-2">
        <div role="group" aria-label={t('map_roles_label')} className="flex flex-col gap-1">
          {roleOptions.map((o) => (
            <label key={o.type} className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={!hiddenRoles.has(o.type)}
                onChange={() => toggleRole(o.type)}
              />
              {t(o.labelKey)}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('map_roles_help')}</p>
      </div>
    );
    const togglePower = (source: PowerSource) =>
      setHiddenPower((prev) => {
        const next = new Set(prev);
        if (next.has(source)) next.delete(source);
        else next.add(source);
        return next;
      });
    const hiddenPowerCount = POWER_SOURCES.filter((s) => hiddenPower.has(s)).length;
    const powerPanel = (
      <div className="space-y-2">
        <div role="group" aria-label={t('map_power_label')} className="flex flex-col gap-1">
          {POWER_SOURCES.map((s) => (
            <label key={s} className="flex items-center gap-2 text-sm">
              <Checkbox size="sm" checked={!hiddenPower.has(s)} onChange={() => togglePower(s)} />
              {t(POWER_SOURCE_LABEL_KEY[s])}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('map_power_help')}</p>
      </div>
    );
    const hopsOptionLabel = (h: MaxHops) =>
      h === null
        ? t('map_hops_any')
        : h === 0
          ? t('map_hops_direct')
          : t('map_hops_max', { count: h });
    const hopsPanel = (
      <div className="space-y-2">
        <div role="group" aria-label={t('map_hops_label')} className="flex flex-wrap gap-1">
          {MAX_HOPS_OPTIONS.map((h) => (
            <button
              key={h ?? 'any'}
              type="button"
              aria-pressed={maxHops === h}
              className={
                'rounded px-2 py-1 text-xs ' +
                (maxHops === h
                  ? 'bg-accent text-accent-foreground'
                  : 'bg-muted text-muted-foreground')
              }
              onClick={() => setMaxHops(h)}
            >
              {hopsOptionLabel(h)}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('map_hops_help')}</p>
      </div>
    );
    // Show the active timeframe on the Since FAB itself (compact preset code
    // like "7d"/"All", or a clock icon for a custom range).
    const sinceValueText =
      sinceId === 'custom'
        ? t('map_custom_button')
        : t(MAP_SINCE_PRESETS.find((p) => p.id === sinceId)?.labelKey ?? 'time_range_all');
    const sinceIcon =
      sinceId === 'custom' ? (
        <Clock size={18} aria-hidden />
      ) : (
        <span className="text-xs font-semibold leading-none" aria-hidden>
          {sinceValueText}
        </span>
      );
    return [
      {
        id: 'since',
        label: `${t('map_since_label')}: ${sinceValueText}`,
        icon: sinceIcon,
        panel: sincePanel,
      },
      {
        id: 'packets',
        label: t('map_visualize_packets_label'),
        icon: <Zap size={20} aria-hidden />,
        panel: packetsPanel,
      },
      {
        id: 'heard',
        label: `${t('map_heard_label')}: ${t(
          heardOptions.find((o) => o.id === heardFilter)?.labelKey ?? 'map_heard_all'
        )}`,
        icon: <Radio size={20} aria-hidden />,
        panel: heardPanel,
      },
      {
        id: 'roles',
        label:
          hiddenRoleCount > 0
            ? `${t('map_roles_label')} (${ROLE_FILTER_TYPES.length - hiddenRoleCount}/${ROLE_FILTER_TYPES.length})`
            : t('map_roles_label'),
        icon: <Boxes size={20} aria-hidden />,
        panel: rolesPanel,
      },
      {
        id: 'power',
        label:
          hiddenPowerCount > 0
            ? `${t('map_power_label')} (${POWER_SOURCES.length - hiddenPowerCount}/${POWER_SOURCES.length})`
            : t('map_power_label'),
        icon: <BatteryCharging size={20} aria-hidden />,
        panel: powerPanel,
      },
      {
        id: 'hops',
        label: `${t('map_hops_label')}: ${hopsOptionLabel(maxHops)}`,
        icon: <Waypoints size={20} aria-hidden />,
        panel: hopsPanel,
      },
      {
        id: 'external',
        label: t('map_external_nodes_label'),
        icon: <Globe size={20} aria-hidden />,
        panel: (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              size="sm"
              checked={showExternalNodes}
              onChange={(e) => setShowExternalNodes(e.target.checked)}
            />
            {t('map_external_nodes_label')}
          </label>
        ),
      },
      {
        id: 'wrong-location',
        label: t('map_hide_wrong_location_label'),
        icon: <MapPinOff size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={hideWrongLocation}
                onChange={(e) => setHideWrongLocation(e.target.checked)}
              />
              {t('map_hide_wrong_location_label')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_hide_wrong_location_help')}</p>
          </div>
        ),
      },
      {
        id: 'shared-locations',
        label: t('map_shared_locations_label'),
        icon: <MapPin size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showSharedLocations}
                onChange={(e) => setShowSharedLocations(e.target.checked)}
              />
              {t('map_shared_locations_enable')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={sharedLocationsAll}
                disabled={!showSharedLocations}
                onChange={(e) => setSharedLocationsAll(e.target.checked)}
              />
              {t('map_shared_locations_all')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_shared_locations_help')}</p>
            {showSharedLocations && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('map_shared_locations_count', { count: sharedLocations.length })}
                {sharedLocationsTruncated && ` ${t('map_shared_locations_truncated')}`}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'beacons',
        label: t('map_beacons_label'),
        icon: <Navigation size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showBeacons}
                onChange={(e) => setShowBeacons(e.target.checked)}
              />
              {t('map_beacons_enable')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={beaconTrails}
                disabled={!showBeacons}
                onChange={(e) => setBeaconTrails(e.target.checked)}
              />
              {t('map_beacons_trails')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_beacons_help')}</p>
            {showBeacons && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('map_beacons_count', {
                  senders: beaconSenderCount,
                  waypoints: beaconWaypointCount,
                })}
                {beaconsTruncated && ` ${t('map_beacons_truncated')}`}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'trackers',
        label: t('map_trackers_label'),
        icon: <Crosshair size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showTrackers}
                onChange={(e) => setShowTrackers(e.target.checked)}
              />
              {t('map_trackers_enable')}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={trackerTrails}
                disabled={!showTrackers}
                onChange={(e) => setTrackerTrails(e.target.checked)}
              />
              {t('map_trackers_trails')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_trackers_help')}</p>
            {showTrackers && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('map_trackers_count', { trackers: trackerCount, objects: trackerObjectCount })}
                {trackersTruncated && ` ${t('map_trackers_truncated')}`}
              </p>
            )}
            {showTrackers && (trackerCounts.encrypted ?? 0) > 0 && (
              <p className="text-xs text-muted-foreground">
                {t('map_trackers_encrypted', { count: trackerCounts.encrypted })}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'relay-signal',
        label: t('map_relay_signal_label'),
        icon: <Signal size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showRelaySignal}
                onChange={(e) => setShowRelaySignal(e.target.checked)}
              />
              {t('map_relay_signal_enable')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_relay_signal_help')}</p>
            {showRelaySignal && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('map_relay_signal_count', { count: relaySignalPlaced })}
                {relaySignalUnplaced > 0 &&
                  ` ${t('map_relay_signal_unplaced', { count: relaySignalUnplaced })}`}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'guessed-locations',
        label: t('map_guessed_locations_label'),
        icon: <HelpCircle size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showGuessedLocations}
                onChange={(e) => setShowGuessedLocations(e.target.checked)}
              />
              {t('map_guessed_locations_enable')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_guessed_locations_help')}</p>
            {showGuessedLocations && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {t('map_guessed_locations_count', { count: guessedLocations.length })}
              </p>
            )}
          </div>
        ),
      },
      {
        id: 'antenna-register',
        label: t('map_antennas_label'),
        icon: <RadioTower size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={showAntennas}
                onChange={(e) => setShowAntennas(e.target.checked)}
              />
              {t('map_antennas_enable')}
            </label>
            <div
              role="group"
              aria-label={t('map_antennas_band')}
              className="flex flex-wrap items-center gap-1"
            >
              <span className="text-xs text-muted-foreground mr-1">{t('map_antennas_band')}</span>
              {ANTENNA_BANDS.map((b) => (
                <button
                  key={b}
                  type="button"
                  aria-pressed={antennaBand === b}
                  className={
                    'rounded px-2 py-1 text-xs ' +
                    (antennaBand === b
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-muted text-muted-foreground')
                  }
                  onClick={() => setAntennaBand(b)}
                >
                  {t('map_antennas_band_mhz', { mhz: b })}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {t(antennaBand === '433' ? 'map_antennas_help_433' : 'map_antennas_help')}
            </p>
            {showAntennas && antennaSitesLoaded && (
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {antennaSites.length > 0
                  ? t('map_antennas_count', { count: antennaSites.length })
                  : t('map_antennas_empty')}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{t('map_antennas_3d_help')}</p>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={antennaPatterns}
                disabled={!showAntennas}
                onChange={(e) => setAntennaPatterns(e.target.checked)}
              />
              {t('map_antennas_patterns_enable')}
            </label>
            {antennaPatterns && (
              <div className="space-y-2 pl-6">
                <label className="flex items-center gap-2 text-xs">
                  {t('map_antennas_patterns_zoom')}
                  <input
                    type="number"
                    min={PATTERN_MIN_ZOOM_RANGE[0]}
                    max={PATTERN_MIN_ZOOM_RANGE[1]}
                    step={1}
                    value={antennaPatternZoom}
                    onChange={(e) => {
                      const v = Math.round(Number(e.target.value));
                      if (v >= PATTERN_MIN_ZOOM_RANGE[0] && v <= PATTERN_MIN_ZOOM_RANGE[1]) {
                        setAntennaPatternZoom(v);
                      }
                    }}
                    className="w-14 rounded border border-input bg-background px-1 py-0.5"
                  />
                </label>
                <label className="flex items-center gap-2 text-xs">
                  {t('map_antennas_patterns_level')}
                  <Select
                    fieldSize="xs"
                    value={antennaPatternLevel}
                    onChange={(e) => setAntennaPatternLevel(Number(e.target.value) as PatternLevel)}
                    className="h-6 px-1 text-[length:inherit] w-auto"
                  >
                    {PATTERN_LEVELS_DBM.map((level) => (
                      <option key={level} value={level}>
                        {t('map_antennas_level_dbm', { level })}
                      </option>
                    ))}
                  </Select>
                </label>
                <p className="text-xs text-muted-foreground">{t('map_antennas_patterns_help')}</p>
                {showAntennas && (
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    {antennaPatternsBelowZoom
                      ? t('map_antennas_patterns_zoom_in', { zoom: antennaPatternZoom })
                      : t('map_antennas_patterns_count', { count: antennaPatternCount })}
                    {antennaPatternsTruncated && ` ${t('map_antennas_patterns_truncated')}`}
                  </p>
                )}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'screensaver',
        label: t('map_screensaver_label'),
        icon: <Orbit size={20} aria-hidden />,
        panel: (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                size="sm"
                checked={screensaverOn}
                onChange={(e) => setScreensaverOn(e.target.checked)}
              />
              {t('map_screensaver_enable')}
            </label>
            <div
              role="group"
              aria-label={t('map_screensaver_mode')}
              className="flex flex-wrap gap-1"
            >
              {SCREENSAVER_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={screensaverMode === m}
                  className={
                    'rounded px-2 py-1 text-xs ' +
                    (screensaverMode === m
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-muted text-muted-foreground')
                  }
                  onClick={() => setScreensaverMode(m)}
                >
                  {t(m === 'orbit' ? 'map_screensaver_mode_orbit' : 'map_screensaver_mode_flyover')}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="number"
                min={SCREENSAVER_MIN_MINUTES}
                max={SCREENSAVER_MAX_MINUTES}
                step={1}
                value={screensaverMinutes}
                onChange={(e) => {
                  const v = Math.round(Number(e.target.value));
                  if (Number.isFinite(v)) {
                    setScreensaverMinutes(
                      Math.min(SCREENSAVER_MAX_MINUTES, Math.max(SCREENSAVER_MIN_MINUTES, v))
                    );
                  }
                }}
                className="w-16 rounded border border-border bg-background px-2 py-1 text-sm"
              />
              {t('map_screensaver_idle_minutes')}
            </label>
            <p className="text-xs text-muted-foreground">{t('map_screensaver_help')}</p>
            {prefersReducedMotion() && (
              <p className="text-xs text-muted-foreground">{t('map_screensaver_reduced_motion')}</p>
            )}
          </div>
        ),
      },
    ];
  }, [
    t,
    sinceId,
    heardFilter,
    hiddenRoles,
    hiddenPower,
    maxHops,
    setMaxHops,
    customSince,
    customUntil,
    showPackets,
    discoveryMode,
    showExternalNodes,
    pulsesOn,
    glowOn,
    bufferMs,
    soundOn,
    volume,
    hideWrongLocation,
    setBufferMs,
    setDiscoveryMode,
    setGlowOn,
    setPulsesOn,
    setShowExternalNodes,
    setShowPackets,
    setSoundOn,
    setVolume,
    showSharedLocations,
    sharedLocationsAll,
    sharedLocations.length,
    sharedLocationsTruncated,
    showBeacons,
    beaconTrails,
    beaconSenderCount,
    beaconWaypointCount,
    beaconsTruncated,
    setShowSharedLocations,
    setSharedLocationsAll,
    setShowBeacons,
    setBeaconTrails,
    showTrackers,
    trackerTrails,
    trackerCount,
    trackerObjectCount,
    trackersTruncated,
    trackerCounts,
    setShowTrackers,
    setTrackerTrails,
    showGuessedLocations,
    guessedLocations.length,
    setShowGuessedLocations,
    showAntennas,
    antennaSites.length,
    antennaSitesLoaded,
    setShowAntennas,
    antennaBand,
    setAntennaBand,
    antennaPatterns,
    setAntennaPatterns,
    antennaPatternZoom,
    setAntennaPatternZoom,
    antennaPatternLevel,
    setAntennaPatternLevel,
    antennaPatternCount,
    antennaPatternsTruncated,
    antennaPatternsBelowZoom,
    showRelaySignal,
    relaySignalPlaced,
    relaySignalUnplaced,
    setShowRelaySignal,
    screensaverOn,
    screensaverMode,
    screensaverMinutes,
    setScreensaverOn,
    setScreensaverMode,
    setScreensaverMinutes,
  ]);

  const theme: 'light' | 'dark' = dark ? 'dark' : 'light';

  return (
    <div className="h-full w-full">
      <MapSurface
        fabs={{
          layers: true,
          legend: true,
          search: true,
          tilt: true,
          buildings: true,
          nodeSize: true,
          links: true,
          labelMode: true,
          telemetry: true,
          fullscreen: true,
          gpxExport: true,
          lineOfSight: true,
        }}
        onReady={handleReady}
        onBasemapReapply={handleBasemapReapply}
        onBasemapTone={setBasemapTone}
        tilt3D={tilt3D}
        onToggleTilt={(on) => {
          setTilt3D(on);
          const map = mapRef.current;
          if (map) setMapLock2D(map, !on);
        }}
        buildings={buildings}
        onToggleBuildings={(on) => {
          setBuildings(on);
          const map = mapRef.current;
          if (map) void setBuildings3D(map, on, theme).then(scheduleHeightRefresh);
        }}
        nodeScale={nodeScale}
        onNodeScale={setNodeScale}
        equalNodeSizes={equalNodeSizes}
        onToggleEqualNodeSizes={setEqualNodeSizes}
        arcWidthScale={arcWidthScale}
        onArcWidthScale={setArcWidthScale}
        arcFadeMs={arcFadeMs}
        onArcFadeMs={setArcFadeMs}
        linkWidthScale={linkWidthScale}
        onLinkWidthScale={setLinkWidthScale}
        neonNodes={neonNodes}
        onToggleNeon={setNeonNodes}
        roleColors={roleColors}
        onRoleColorChange={handleRoleColorChange}
        onResetRoleColors={handleResetRoleColors}
        labelMode={labelMode}
        onLabelMode={setLabelMode}
        linksOn={linksOn}
        onToggleLinks={(on) => setLinksOn(on)}
        linkMode={linkMode}
        onLinkMode={setLinkMode}
        linkConfidence={linkConfidence}
        onLinkConfidence={setLinkConfidence}
        linkMaxKm={linkMaxKm}
        onLinkMaxKm={setLinkMaxKm}
        linkAgePanel={
          <LinkAgeControl
            follow={linkAgeFollow}
            onFollow={setLinkAgeFollow}
            presets={MAP_SINCE_PRESETS}
            presetId={linkAgePreset}
            onPreset={setLinkAgePreset}
            customFrom={linkAgeFrom}
            onCustomFrom={setLinkAgeFrom}
            customUntil={linkAgeUntil}
            onCustomUntil={setLinkAgeUntil}
          />
        }
        telemetryOn={telemetryOn}
        onToggleTelemetry={setTelemetryOn}
        sidebarOpen={sidebarOpen}
        onSearch={handleSearch}
        onExportGpx={handleExportGpx}
        lineOfSightOn={losOn}
        onToggleLineOfSight={setLineOfSight}
        toolToggles={[reachTool.toggle]}
        extraFabs={extraFabs}
        legendContent={
          <MapLegend
            roleColors={drawnRoleColors}
            recencyColors={mapColors.recency}
            extra={showPackets ? <PacketLegend signalColors={mapColors.signal} /> : undefined}
          />
        }
      >
        {showPackets && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-map-overlay flex justify-center px-2">
            <PlaybackBar
              snapshot={playSnap}
              range={playRange}
              lookbackMs={lookbackMs}
              onLookback={setLookbackMs}
              onPlay={() => {
                const c = controllerRef.current;
                if (c) {
                  c.play();
                  setPlaySnap(c.snapshot());
                }
              }}
              onPause={() => {
                const c = controllerRef.current;
                if (c) {
                  c.pause();
                  setPlaySnap(c.snapshot());
                }
              }}
              onSeek={(ms) => {
                const c = controllerRef.current;
                if (c) {
                  c.seek(ms);
                  setPlaySnap(c.snapshot());
                }
              }}
              onRate={(r) => {
                const c = controllerRef.current;
                if (c) {
                  c.setRate(r);
                  setPlaySnap(c.snapshot());
                }
              }}
              onLive={() => {
                const c = controllerRef.current;
                if (c) {
                  c.goLive();
                  setPlaySnap(c.snapshot());
                }
              }}
            />
          </div>
        )}
        {losOn && (
          <LineOfSightMapPanel
            a={losPoints.a}
            b={losPoints.b}
            radioFreqMhz={config?.radio?.freq ?? null}
            onWorstPoint={setLosWorst}
            onClear={() => {
              setLosPoints({ a: null, b: null });
              setLosWorst(null);
            }}
            onClose={() => setLineOfSight(false)}
          />
        )}
        {reachTool.panel}
        {screensaver.active && (
          // Catches the waking click/wheel so it does not also act on the map.
          <div
            data-testid="map-screensaver-overlay"
            aria-hidden
            className="fixed inset-0 z-screensaver cursor-none"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              screensaver.wake();
            }}
          />
        )}
      </MapSurface>
    </div>
  );
}
