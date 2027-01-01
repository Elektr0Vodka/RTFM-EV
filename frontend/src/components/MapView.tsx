import { downloadBlob } from '../utils/download';
import { lazy, Suspense, useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Popup as MlPopup, Marker as MlMarker, type Map as MlMap } from 'maplibre-gl';
import type {
  AdvertLinkEdge,
  Contact,
  ExternalMapNode,
  LatestTelemetry,
  RadioConfig,
  TrafficLinkEdge,
} from '../types';
import { api, isAbortError } from '../api';
import { formatTime } from '../utils/messageParser';
import { contactMatchesQuery } from '../utils/pubkey';
import { isValidLocation, getEffectiveLocation, resolveNodeCoord } from '../utils/pathUtils';
import { parsePacket } from '../utils/visualizerUtils';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import { useRawPackets } from '../stores/rawPacketStore';
import { useIsDarkTheme } from '../hooks/useIsDarkTheme';
import { useT } from '../i18n';
import { MapSurface } from '../map/MapSurface';
import { getMapPref, setMapPref } from '../map/mapPrefs';
import { Link2 } from 'lucide-react';
import { copyText } from '../utils/clipboard';
import { toast } from './ui/sonner';
import { getSavedBasemapId, isBasemapChoice } from '../map/engine/basemaps';
import {
  clearMapUrlState,
  mapLinkFor,
  parseMapUrlState,
  writeMapUrlState,
  type MapUrlLayer,
  type MapUrlState,
} from '../map/mapUrlState';
import { setMapLock2D } from '../map/engine/mapLock2D';
import { setBuildings3D } from '../map/engine/buildings3D';
import { createBuildingHeights, type BuildingHeights } from '../map/engine/buildingHeights';
import { createNodesLayer } from '../map/layers/nodesLayer';
import { createNeonNodesOverlay, type NeonNodesOverlay } from '../map/layers/neonNodesLayer';
import { createTelemetryLayer } from '../map/layers/telemetryLayer';
import { NodeMapPopup, nodeDisplayName, type NodeMapPopupProps } from '../map/NodeMapPopup';
import { NodeSheet } from '../map/NodeSheet';
import {
  effectiveRoleColors,
  getSavedNodeRoleColors,
  saveNodeRoleColors,
  DEFAULT_NODE_ROLE_COLORS,
  roleColorFor,
  type NodeRoleColors,
} from '../map/layers/nodeRoleColors';
import { createPacketDeckOverlay, type PacketDeckOverlay } from '../map/layers/packetDeckOverlay';
import { createPacketTimeline, type PacketTimeline } from '../map/packets/packetTimeline';
import {
  createPlaybackController,
  type PlaybackController,
} from '../map/packets/playbackController';
import { LOOKBACK_OPTIONS, StorePlaybackBar } from '../map/controls/PlaybackBar';
import { createPlaybackStore } from '../map/packets/playbackStore';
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
import {
  LINK_MAX_KM_STORAGE_KEY,
  LINK_MAX_KM_UPPER,
  heardContactsOnly,
  isWithinLinkRange,
} from '../map/linkDistance';
import { BUFFER_MAX_MS } from '../map/packets/packetAnimMath';
import { MapLayerLegend, MapLegend } from '../map/controls/legend/MapLegend';
import { PacketLegend } from '../map/controls/legend/PacketLegend';
import { useMapPacketColors } from '../utils/packetMarkColors';
import { createClickAudio, type ClickAudio } from '../map/packets/clickAudio';
import { createLinksLayer, type ResolveCoord } from '../map/layers/linksLayer';
import { createAdvertLinksLayer, type LinkClickInfo } from '../map/layers/advertLinksLayer';
import { createExternalNodesLayer, type ExternalNodeProps } from '../map/layers/externalNodesLayer';
import { isContactVisibleForFilters, type HeardFilterMode } from '../map/heardFilter';
import { isRoleVisibleForFilter } from '../map/roleFilter';
import { resolvePowerSource, type PowerSource } from '../utils/powerSource';
import { computeWrongLocationKeys } from '../map/wrongLocation';
import { useSharedLocations } from '../map/useSharedLocations';
import { useTeamBeacons } from '../map/useTeamBeacons';
import { useTrackers } from '../map/useTrackers';
import { useGuessedLocations, type GuessSelf } from '../map/useGuessedLocations';
import { useAdvertPathSummaries } from '../map/useAdvertPathSummaries';
import { isMaxHops, latestAdvertHops, passesHopFilter, type MaxHops } from '../map/hopFilter';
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
import type { MapLinkMode, MapSearchResult } from '../map/controls/MapControls';
import { buildNodesGpx, gpxExportFilename } from '../utils/gpxExport';
import { contactTypeLabel } from './ContactInfoBody';
import { useCvdColors, useCvdMode } from '../hooks/useCvdColors';
import { useThemeRoleColors } from '../hooks/useThemeRoleColors';
import type { LosEndpoint, LosWorstPoint } from '../los/LineOfSightPanel';
import { LineOfSightMapPanel, nextLosPoints } from '../los/LineOfSightMapPanel';
import { useLineOfSightMap } from '../los/useLineOfSightMap';
import { useReachForecastTool } from '../reach/useReachForecastTool';
import type { ReachSite } from '../reach/studies';
import type { Tone } from '../utils/accessibility';
import {
  DEFAULT_LOOKBACK_MS,
  DEFAULT_MAP_SINCE_ID,
  HEIGHT_REFRESH_MS,
  MAP_ARC_FADE_STORAGE_KEY,
  MAP_ARC_WIDTH_STORAGE_KEY,
  MAP_HEARD_STORAGE_KEY,
  MAP_HIDDEN_POWER_STORAGE_KEY,
  MAP_HIDDEN_ROLES_STORAGE_KEY,
  MAP_HIDE_WRONG_LOCATION_STORAGE_KEY,
  MAP_LABEL_MODE_STORAGE_KEY,
  MAP_LINK_WIDTH_STORAGE_KEY,
  MAP_NEON_NODES_STORAGE_KEY,
  MAP_NODE_SCALE_STORAGE_KEY,
  MAP_SINCE_CUSTOM_KEY,
  MAP_SINCE_CUSTOM_UNTIL_KEY,
  MAP_SINCE_PRESETS,
  MAP_SINCE_STORAGE_KEY,
  MAP_SINCE_TICK_MS,
  MAP_TELEMETRY_STORAGE_KEY,
  type MapSinceId,
  type NodeLabelMode,
  TELEMETRY_REFRESH_MS,
  THREE_DAYS_SEC,
  dropRetiredMapKeys,
  getSavedArcFadeMs,
  getSavedHeardMode,
  getSavedHiddenPower,
  getSavedHiddenRoles,
  getSavedHideWrongLocation,
  getSavedLabelMode,
  getSavedNeonOn,
  getSavedNodeScale,
  getSavedSinceId,
  getSavedTelemetryOn,
  getSavedWidthScale,
} from '../map/mapViewSettings';
import { resolvePacketContacts } from '../map/resolvePacketContacts';
import { buildMapPanelContent } from '../map/controls/mapPanelContent';
import type { MapFilterSection } from '../map/controls/mapPanelTypes';
import { useIsCompactMap } from '../map/controls/breakpoints';
import { useMapArrangement } from '../map/controls/useMapArrangement';
import { cn } from '../lib/utils';
import { nameListed } from '../utils/meshNames';
export { resolvePacketContacts } from '../map/resolvePacketContacts';

const LinkWalkDialog = lazy(() =>
  import('./linkWalk/LinkWalkDialog').then((m) => ({ default: m.LinkWalkDialog }))
);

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
  /** Node in the centre of Link walk, open over the map; unset is closed. */
  walkKey?: string;
  /** Open Link walk on a node, walk to another one, or close it (null). */
  onWalk?: (publicKey: string | null) => void;
  sidebarOpen?: boolean;
  /** Map startup camera mode (server-side app setting). Defaults to 'auto'. */
  mapHomeMode?: MapHomeMode;
  mapHomeLat?: number | null;
  mapHomeLon?: number | null;
  mapHomeZoom?: number | null;
  /** Settings > Map: tracker reports without a key are shown. */
  keylessTrackers?: boolean;
  /** Open a chat message (shared-locations popup "Open in chat"). */
  onNavigateToMessage?: (target: SearchNavigateTarget) => void;
}

/** Fit the camera to the given nodes (a world view when there are none). */
function fitContacts(map: MlMap, contacts: Contact[], duration?: number) {
  const pts = contacts.filter((c) => c.lat != null && c.lon != null);
  const anim = duration === undefined ? {} : { duration };
  if (pts.length === 0) {
    map.flyTo({ center: [0, 20], zoom: 2, ...anim });
  } else if (pts.length === 1) {
    map.flyTo({ center: [pts[0].lon!, pts[0].lat!], zoom: 10, ...anim });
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
      { padding: 50, maxZoom: 12, ...anim }
    );
  }
}

/** Advert copies heard per hour, for a node's popup or sheet. */
const fetchAdvertRate = (publicKey: string, signal: AbortSignal) =>
  api.getContactAnalytics({ publicKey }, signal).then((a) => a.advert_frequency);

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
  walkKey,
  onWalk,
  sidebarOpen,
  mapHomeMode,
  mapHomeLat,
  mapHomeLon,
  mapHomeZoom,
  keylessTrackers = false,
  onNavigateToMessage,
}: MapViewProps) {
  const t = useT();
  const dark = useIsDarkTheme();
  const rawPackets = useRawPackets();
  // A map link's view, base map, time window, roles and layers: they win over
  // the stored values for this load and are not saved until changed.
  const [urlInit] = useState(() => {
    dropRetiredMapKeys();
    return parseMapUrlState();
  });
  const urlLayer = (id: MapUrlLayer) => (urlInit.layers ? urlInit.layers.has(id) : undefined);
  const [sinceId, setSinceId] = useState<MapSinceId>(() => urlInit.since ?? getSavedSinceId());
  const [heardFilter, setHeardFilter] = useState<HeardFilterMode>(getSavedHeardMode);
  const [hiddenRoles, setHiddenRoles] = useState<Set<number>>(
    () => urlInit.hiddenRoles ?? getSavedHiddenRoles()
  );
  const [hiddenPower, setHiddenPower] = useState<Set<PowerSource>>(getSavedHiddenPower);
  const [hideWrongLocation, setHideWrongLocation] = useState<boolean>(getSavedHideWrongLocation);
  const [customSince, setCustomSince] = useState(() => {
    if (urlInit.since) return urlInit.customFrom ?? '';
    try {
      return getMapPref(MAP_SINCE_CUSTOM_KEY, '', isStr);
    } catch {
      return '';
    }
  });
  const [customUntil, setCustomUntil] = useState(() => {
    if (urlInit.since) return urlInit.customUntil ?? '';
    try {
      return getMapPref(MAP_SINCE_CUSTOM_UNTIL_KEY, '', isStr);
    } catch {
      return '';
    }
  });
  const [nowSec, setNowSec] = useState(() => Date.now() / 1000);
  const [showPackets, setShowPackets] = usePersistedMapSetting(
    'show-packets',
    false,
    isBool,
    urlLayer('packets')
  );
  const [discoveryMode, setDiscoveryMode] = usePersistedMapSetting('discovery', false, isBool);
  const [discoveredKeys, setDiscoveredKeys] = useState<Set<string>>(new Set());
  const [pulsesOn, setPulsesOn] = usePersistedMapSetting('pulses', true, isBool);
  const [glowOn, setGlowOn] = usePersistedMapSetting('glow', true, isBool);
  const [bufferMs, setBufferMs] = usePersistedMapSetting(
    'packet-buffer',
    0,
    isNumberIn(0, BUFFER_MAX_MS)
  );
  const [lookbackMs, setLookbackMs] = usePersistedMapSetting(
    'lookback',
    DEFAULT_LOOKBACK_MS,
    isOneOf(LOOKBACK_OPTIONS.map((o) => o.ms))
  );
  const [soundOn, setSoundOn] = usePersistedMapSetting('sound', false, isBool);
  const [volume, setVolume] = usePersistedMapSetting('volume', 0.3, isNumberIn(0, 1));
  // Replay clock and range for the playback bar: a store outside React, so the
  // clock ticking does not re-render this view (audit F10).
  const [playbackStore] = useState(createPlaybackStore);
  const [tilt3D, setTilt3D] = usePersistedMapSetting('tilt-3d', false, isBool);
  const [screensaverOn, setScreensaverOn] = usePersistedMapSetting('screensaver', false, isBool);
  const [screensaverMode, setScreensaverMode] = usePersistedMapSetting<ScreensaverMode>(
    'screensaver-mode',
    'orbit',
    isOneOf(SCREENSAVER_MODES)
  );
  const [screensaverMinutes, setScreensaverMinutes] = usePersistedMapSetting(
    'screensaver-minutes',
    SCREENSAVER_DEFAULT_MINUTES,
    isNumberIn(SCREENSAVER_MIN_MINUTES, SCREENSAVER_MAX_MINUTES)
  );
  // "3D buildings in 3D view" (Map settings): buildings are drawn only while
  // the 3D view is on, from zoom 12.
  const [buildings, setBuildings] = usePersistedMapSetting('buildings', false, isBool);
  const buildingsDrawn = tilt3D && buildings;
  const [nodeScale, setNodeScale] = useState(getSavedNodeScale);
  const [equalNodeSizes, setEqualNodeSizes] = usePersistedMapSetting(
    'equal-node-sizes',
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
  const packetColors = useMapPacketColors(basemapTone);
  const packetColorsRef = useRef(packetColors);
  packetColorsRef.current = packetColors;
  // The theme's stock colours (MCEU has its own), under the palette and the picks.
  const themeColors = useThemeRoleColors();
  const drawnRoleColors = useMemo(
    () => effectiveRoleColors(roleColors, cvdMode, basemapTone, themeColors),
    [roleColors, cvdMode, basemapTone, themeColors]
  );
  const [labelMode, setLabelMode] = useState<NodeLabelMode>(getSavedLabelMode);
  const [steadyLabels, setSteadyLabels] = usePersistedMapSetting('steady-labels', false, isBool);
  const [telemetryOn, setTelemetryOn] = useState<boolean>(
    () => urlLayer('telemetry') ?? getSavedTelemetryOn()
  );
  const [latestTelemetry, setLatestTelemetry] = useState<Record<string, LatestTelemetry>>({});
  const [linksOn, setLinksOn] = usePersistedMapSetting('links', false, isBool, urlLayer('links'));
  const [linkMode, setLinkMode] = usePersistedMapSetting<MapLinkMode>(
    'link-mode',
    'liveness',
    isOneOf(['liveness', 'advert', 'traffic'] as const)
  );
  const [linkConfidence, setLinkConfidence] = usePersistedMapSetting<1 | 2 | 3>(
    'link-confidence',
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
    'external-nodes',
    false,
    isBool,
    urlLayer('external')
  );
  const [externalNodes, setExternalNodes] = useState<ExternalMapNode[]>([]);
  const [showSharedLocations, setShowSharedLocations] = usePersistedMapSetting(
    'shared-locations',
    false,
    isBool,
    urlLayer('shared-locations')
  );
  // Off = newest share per sender; on = every share in the window.
  const [sharedLocationsAll, setSharedLocationsAll] = usePersistedMapSetting(
    'shared-locations-all',
    false,
    isBool
  );
  const [showBeacons, setShowBeacons] = usePersistedMapSetting(
    'beacons',
    false,
    isBool,
    urlLayer('beacons')
  );
  // Off = newest beacon per sender; on = every beacon in the window, as a track.
  const [beaconTrails, setBeaconTrails] = usePersistedMapSetting('beacons-trails', false, isBool);
  const [showTrackers, setShowTrackers] = usePersistedMapSetting(
    'trackers',
    false,
    isBool,
    urlLayer('trackers')
  );
  // Off = newest fix per tracker; on = every fix in the window, as a track.
  const [trackerTrails, setTrackerTrails] = usePersistedMapSetting(
    'trackers-trails',
    false,
    isBool
  );
  const [showGuessedLocations, setShowGuessedLocations] = usePersistedMapSetting(
    'guessed-locations',
    false,
    isBool,
    urlLayer('guessed-locations')
  );
  // Hops filter: only nodes whose latest heard advert came within this many
  // hops (null = any). Shares the advert-path fetch with guessed locations.
  const [maxHops, setMaxHops] = usePersistedMapSetting<MaxHops>('max-hops', null, isMaxHops);
  const advertPathSummaries = useAdvertPathSummaries(showGuessedLocations || maxHops !== null);
  const advertHopsByKey = useMemo(
    () => (advertPathSummaries ? latestAdvertHops(advertPathSummaries) : null),
    [advertPathSummaries]
  );
  const [showAntennas, setShowAntennas] = usePersistedMapSetting(
    'antenna-register',
    false,
    isBool,
    urlLayer('antenna-register')
  );
  // Which mesh band's neighbours the antenna layer shows.
  const [antennaBand, setAntennaBand] = usePersistedMapSetting<AntennaBand>(
    'antenna-register-band',
    '868',
    isOneOf(ANTENNA_BANDS)
  );
  // Estimated radiation patterns: on/off, from which zoom, and the edge level.
  const [antennaPatterns, setAntennaPatterns] = usePersistedMapSetting(
    'antenna-patterns',
    false,
    isBool
  );
  const [antennaPatternZoom, setAntennaPatternZoom] = usePersistedMapSetting(
    'antenna-patterns-zoom',
    DEFAULT_PATTERN_MIN_ZOOM,
    isNumberIn(PATTERN_MIN_ZOOM_RANGE[0], PATTERN_MIN_ZOOM_RANGE[1])
  );
  const [antennaPatternLevel, setAntennaPatternLevel] = usePersistedMapSetting<PatternLevel>(
    'antenna-patterns-level',
    DEFAULT_PATTERN_LEVEL,
    isOneOf(PATTERN_LEVELS_DBM)
  );
  const [showRelaySignal, setShowRelaySignal] = usePersistedMapSetting(
    'relay-signal',
    false,
    isBool,
    urlLayer('relay-signal')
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
  // A picked node shows in a popup at the node or, in the chip arrangement (MCEU
  // themes), in a sheet at the bottom of the map. Only one of the two is in use.
  const chipControls = useMapArrangement() === 'chips';
  const [sheetKey, setSheetKey] = useState<string | null>(null);
  const [playbackBar, setPlaybackBar] = useState<HTMLElement | null>(null);
  // Set by a node click, so the map click it is part of leaves the sheet open.
  const nodeHitRef = useRef(false);
  const closeNode = useCallback(() => {
    popupRef.current?.remove();
    setSheetKey(null);
  }, []);
  const onWalkRef = useRef(onWalk);
  onWalkRef.current = onWalk;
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
  const setLineOfSight = useCallback(
    (on: boolean) => {
      setLosOn(on);
      setLosPoints({ a: null, b: null });
      setLosWorst(null);
      if (on) closeNode();
    },
    [closeNode]
  );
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
      setMapPref(MAP_ARC_FADE_STORAGE_KEY, arcFadeMs);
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
        getTypeColors: () => packetColorsRef.current,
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

  // Values from a map link are not saved until the user changes them.
  const urlHoldRef = useRef({
    since: urlInit.since !== undefined,
    roles: urlInit.hiddenRoles !== undefined,
    telemetry: urlInit.layers !== undefined,
  });
  useEffect(() => {
    const hold = urlHoldRef.current;
    if (hold.since) {
      if (
        sinceId === urlInit.since &&
        customSince === (urlInit.customFrom ?? customSince) &&
        customUntil === (urlInit.customUntil ?? customUntil)
      )
        return;
      hold.since = false;
    }
    try {
      setMapPref(MAP_SINCE_STORAGE_KEY, sinceId);
      setMapPref(MAP_SINCE_CUSTOM_KEY, customSince);
      setMapPref(MAP_SINCE_CUSTOM_UNTIL_KEY, customUntil);
    } catch {
      /* ignore */
    }
  }, [sinceId, customSince, customUntil, urlInit]);

  useEffect(() => {
    try {
      setMapPref(MAP_HEARD_STORAGE_KEY, heardFilter);
    } catch {
      /* ignore */
    }
  }, [heardFilter]);

  useEffect(() => {
    const hold = urlHoldRef.current;
    if (hold.roles) {
      if (hiddenRoles === urlInit.hiddenRoles) return;
      hold.roles = false;
    }
    try {
      setMapPref(MAP_HIDDEN_ROLES_STORAGE_KEY, [...hiddenRoles]);
    } catch {
      /* ignore */
    }
  }, [hiddenRoles, urlInit]);

  useEffect(() => {
    try {
      setMapPref(MAP_HIDDEN_POWER_STORAGE_KEY, [...hiddenPower]);
    } catch {
      /* ignore */
    }
  }, [hiddenPower]);

  useEffect(() => {
    try {
      setMapPref(MAP_HIDE_WRONG_LOCATION_STORAGE_KEY, hideWrongLocation);
    } catch {
      /* ignore */
    }
  }, [hideWrongLocation]);

  useEffect(() => {
    try {
      setMapPref(MAP_NODE_SCALE_STORAGE_KEY, nodeScale);
    } catch {
      /* ignore */
    }
  }, [nodeScale]);

  // Persist + apply the packet-arc width multiplier.
  useEffect(() => {
    try {
      setMapPref(MAP_ARC_WIDTH_STORAGE_KEY, arcWidthScale);
    } catch {
      /* ignore */
    }
    packetOverlayRef.current?.setArcWidthScale(arcWidthScale);
  }, [arcWidthScale]);

  // Persist + apply the link-line width multiplier (liveness + advert layers).
  useEffect(() => {
    try {
      setMapPref(MAP_LINK_WIDTH_STORAGE_KEY, linkWidthScale);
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
      setMapPref(MAP_LABEL_MODE_STORAGE_KEY, labelMode);
    } catch {
      /* ignore */
    }
    nodesRef.current?.setLabelMode(labelMode);
  }, [labelMode]);

  useEffect(() => {
    nodesRef.current?.setSteadyLabels(steadyLabels);
  }, [steadyLabels]);

  // Telemetry: persist the overlay toggle and show/hide the layer. Latest
  // readings are fetched once on mount (so the node-click popup can show known
  // battery/temperature even when the overlay is off) and refreshed on an
  // interval only while the overlay is on, to avoid constant polling.
  useEffect(() => {
    const hold = urlHoldRef.current;
    if (hold.telemetry && telemetryOn !== urlInit.layers?.has('telemetry')) hold.telemetry = false;
    try {
      if (!hold.telemetry) setMapPref(MAP_TELEMETRY_STORAGE_KEY, telemetryOn);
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
  }, [telemetryOn, urlInit]);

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

  // A node picked from search although a filter hides it ("show anyway"): it is
  // exempt from every filter, like the focused node, until another pick.
  const [searchRevealKey, setSearchRevealKey] = useState<string | null>(null);

  const mappableContacts = useMemo(() => {
    const isExempt = (c: Contact) =>
      c.public_key === focusedKey || c.public_key === searchRevealKey;
    const isBlocked = (c: Contact) =>
      (blockedKeys?.length && blockedKeys.includes(c.public_key.toLowerCase())) ||
      nameListed(blockedNames, c.name);
    // Hide nodes whose advertised location is implausible (nearest heard
    // neighbour > 300km). The focused node is always exempt, like the heard
    // filter, so a searched/selected node is never silently removed.
    const isHiddenForWrongLocation = (c: Contact) =>
      hideWrongLocation && !isExempt(c) && wrongLocationKeys.has(c.public_key.toLowerCase());
    // Role toggles hide whole node roles (repeater/room/companion/sensor). The
    // focused node is exempt, like the heard filter, so a searched/selected node
    // is never silently removed by a role being switched off.
    const isRoleVisible = (c: Contact) =>
      isExempt(c) || isRoleVisibleForFilter(c.type, hiddenRoles);
    // Power toggles hide nodes by their power source (manual override, else
    // DTIS prefix or power icon in the name). The focused node is exempt, like
    // the role filter.
    const isPowerVisible = (c: Contact) =>
      hiddenPower.size === 0 || isExempt(c) || !hiddenPower.has(resolvePowerSource(c));
    // Hops filter by the latest advert's hop count; a node with no stored
    // advert path is hidden while it is active. Nothing is filtered until the
    // advert paths have loaded, and the focused node is exempt.
    const isHopVisible = (c: Contact) =>
      maxHops === null ||
      advertHopsByKey === null ||
      isExempt(c) ||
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
            (discoveredKeys.has(c.public_key) || c.public_key === searchRevealKey) &&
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
            isFocused: isExempt(c),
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
    searchRevealKey,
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
      playbackStore.setRange({ minMs, maxMs });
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
    playbackStore,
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
      const inSheet = sheetKey ? contactByKey.get(sheetKey) : undefined;
      const loc = inSheet ? getEffectiveLocation(inSheet) : null;
      if (loc) return [loc.lon, loc.lat];
      const popup = popupRef.current;
      if (!popup || !popup.isOpen()) return null;
      const at = popup.getLngLat();
      return [at.lng, at.lat];
    },
    getFlyoverPoints: () => flyoverPoints(mappableContactsRef.current),
  });
  const screensaverActiveRef = screensaver.activeRef;
  const screensaverWakingKeyRef = screensaver.wakingKeyRef;
  const startScreensaverAt = screensaver.startAt;

  // Set once the Reach forecast hook below exists; the popup calls it on click.
  const reachOpenRef = useRef<((site: ReachSite) => void) | null>(null);
  // What a node's popup or sheet can do.
  const nodeActions = useCallback(
    (contact: Contact) => {
      const owner = contact.owner_key ? contactByKey.get(contact.owner_key) : undefined;
      // Orbit/Flyover: close the popup so it does not sit over the view,
      // then start the screensaver from this node.
      const startFromNode = (mode: ScreensaverMode) => {
        const loc = getEffectiveLocation(contact);
        if (!loc) return;
        closeNode();
        startScreensaverAt(mode, [loc.lon, loc.lat]);
      };
      // "Line of sight from here": the tool starts with this node as A.
      const startLosFromNode = () => {
        const loc = getEffectiveLocation(contact);
        if (!loc) return;
        closeNode();
        setLineOfSight(true);
        setLosPoints({
          a: {
            ...loc,
            label: nodeDisplayName(contact),
          },
          b: null,
        });
      };
      // "Reach forecast from here": the tool opens with this node as the site.
      const startReachFromNode = () => {
        const loc = getEffectiveLocation(contact);
        if (!loc) return;
        closeNode();
        reachOpenRef.current?.({
          ...loc,
          label: nodeDisplayName(contact),
        });
      };
      return {
        triangulateUrl: buildTriangulatorUrl(contact.public_key),
        onOpenChat: onSelectContact ? () => onSelectContact(contact) : undefined,
        onOpenDetails: onOpenContactInfo ? () => onOpenContactInfo(contact.public_key) : undefined,
        onOpenOwner: owner && onSelectContact ? () => onSelectContact(owner) : undefined,
        onOrbit: () => startFromNode('orbit'),
        onFlyover: () => startFromNode('flyover'),
        onLineOfSight: startLosFromNode,
        onReachForecast: startReachFromNode,
        onLinkWalk:
          onWalkRef.current && contact.public_key.length === 64
            ? () => onWalkRef.current?.(contact.public_key.toLowerCase())
            : undefined,
      } satisfies Partial<NodeMapPopupProps>;
    },
    [
      onSelectContact,
      onOpenContactInfo,
      contactByKey,
      startScreensaverAt,
      setLineOfSight,
      closeNode,
    ]
  );

  // Build the per-type popup (map/NodeMapPopup) for a contact. It renders
  // synchronously so MapLibre measures real content when it places the popup;
  // the root is unmounted when the popup closes (popupChartRootsRef).
  const buildContactPopup = useCallback(
    (contact: Contact): HTMLElement => {
      const host = document.createElement('div');
      const root = createRoot(host);
      popupChartRootsRef.current.push(root);
      const env = popupEnvRef.current;
      flushSync(() =>
        root.render(
          <NodeMapPopup
            t={t}
            contact={contact}
            nowSec={Date.now() / 1000}
            roleColor={roleColorFor(env.roleColors, contact.type)}
            recencyColors={env.recencyColors}
            selfLatLon={env.myLatLon}
            distanceUnit={env.distanceUnit}
            coordinateFormat={coordinateFormatRef.current}
            telemetry={latestTelemetryRef.current[contact.public_key]}
            linkCount={linkCountsRef.current?.get(contact.public_key.toLowerCase()) ?? null}
            {...nodeActions(contact)}
            loadAdvertRate={(signal) => fetchAdvertRate(contact.public_key, signal)}
          />
        )
      );
      return host;
    },
    [nodeActions, t]
  );

  const openContactPopup = useCallback(
    (id: string): boolean => {
      const map = mapRef.current;
      const contact = contactByKey.get(id);
      const loc = contact ? getEffectiveLocation(contact) : null;
      if (!map || !contact || !loc) return false;
      if (chipControls) {
        setSheetKey(id);
        return true;
      }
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
      return true;
    },
    [contactByKey, buildContactPopup, chipControls]
  );

  // The sheet follows its contact, so a node that is heard again says so.
  const sheetContact = sheetKey ? contactByKey.get(sheetKey) : undefined;
  // A contact that is removed takes its sheet along: heard again, it must not come
  // back by itself and take the focus.
  const sheetContactGone = sheetKey !== null && !sheetContact;
  useEffect(() => {
    if (sheetContactGone) setSheetKey(null);
  }, [sheetContactGone]);
  const loadSheetAdvertRate = useCallback(
    (signal: AbortSignal) => fetchAdvertRate(sheetKey ?? '', signal),
    [sheetKey]
  );
  // A click on the map closes the sheet, as MapLibre does with a popup. A node
  // click is a map click too; the timeout lets both arrive in either order.
  useEffect(() => {
    const map = mapRef.current;
    if (!chipControls || !mapReady || !map) return;
    const onMapClick = () =>
      setTimeout(() => {
        if (!nodeHitRef.current) setSheetKey(null);
        nodeHitRef.current = false;
      }, 0);
    map.on('click', onMapClick);
    return () => {
      map.off('click', onMapClick);
    };
  }, [chipControls, mapReady]);
  // Another theme can have the other arrangement: start clean.
  const shownArrangementRef = useRef(chipControls);
  useEffect(() => {
    if (shownArrangementRef.current === chipControls) return;
    shownArrangementRef.current = chipControls;
    closeNode();
  }, [chipControls, closeNode]);

  // Reach forecast tool (reach/): lazily loaded panel, local only, never transmits.
  const reachTool = useReachForecastTool({
    mapRef,
    config,
    contacts: mappableContacts,
    signalColors: mapColors.signal,
    lineOfSightOn: losOn,
    setLineOfSight,
    mapReady,
  });
  reachOpenRef.current = reachTool.openAt;

  // A node click: a Line of sight point while that tool is on, else the popup.
  const nodeClickRef = useRef<(id: string) => void>(() => {});
  nodeClickRef.current = (id: string) => {
    if (reachTool.pickContact(contactByKey.get(id))) return;
    if (!losOnRef.current) {
      nodeHitRef.current = chipControls;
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
      // A map link's view wins over the focused node's position, the home view
      // and the geolocate fit (the link was copied after panning there).
      const linkView = urlInit.view;
      if (linkView) {
        if (focusedKey) centeredFocusKeyRef.current = focusedKey;
        map.jumpTo({
          center: linkView.center,
          zoom: linkView.zoom,
          bearing: linkView.bearing,
          pitch: linkView.pitch,
        });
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
      const doFit = () => fitContacts(map, mappableContacts, 0);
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
    keyless: keylessTrackers,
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
    steadyLabels,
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
    buildings3D: buildingsDrawn,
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
      nodes.setSteadyLabels(steadyLabels);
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
        writeUrlRef.current();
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
      setMapPref(MAP_NEON_NODES_STORAGE_KEY, neonNodes);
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
        // Hand the clock to the playback bar's store, throttled so the 60fps
        // clock does not re-render the bar every frame.
        const now = performance.now();
        if (now - snapPushRef.current > 150) {
          snapPushRef.current = now;
          playbackStore.setSnapshot(snap);
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [showPackets, bufferMs, playbackStore]);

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

  // Focus popup open on focus change. The sheet opens once per focused node: it
  // follows its contact, so an update of the contacts must not bring it back.
  const sheetFocusRef = useRef<string | null>(null);
  const sheetReady = chipControls && mapReady;
  useEffect(() => {
    if (!focusedKey) {
      sheetFocusRef.current = null;
      return;
    }
    if (chipControls && sheetFocusRef.current === focusedKey) return;
    const timer = setTimeout(() => {
      if (openContactPopup(focusedKey)) sheetFocusRef.current = focusedKey;
    }, 150);
    return () => clearTimeout(timer);
  }, [focusedKey, openContactPopup, chipControls, sheetReady]);

  // Search every node with a location (blocked ones aside), not only the ones
  // the filters leave on the map, so a hidden match can be named and shown.
  const flyToContact = useCallback(
    (key: string) => {
      const map = mapRef.current;
      const contact = contactByKey.get(key);
      const loc = contact ? getEffectiveLocation(contact) : null;
      if (!map || !loc) return;
      map.flyTo({ center: [loc.lon, loc.lat], zoom: 13 });
      openContactPopup(key);
    },
    [contactByKey, openContactPopup]
  );

  const handleSearch = useCallback(
    (query: string): MapSearchResult | undefined => {
      const q = query.trim().toLowerCase();
      if (!q) return undefined;
      const shown = new Set(mappableContacts.map((c) => c.public_key));
      const blocked = (c: Contact) =>
        (blockedKeys?.length && blockedKeys.includes(c.public_key.toLowerCase())) ||
        nameListed(blockedNames, c.name);
      const matches = contacts
        .filter((c) => contactMatchesQuery(c, q) && !blocked(c) && getEffectiveLocation(c))
        .map((c) => ({
          key: c.public_key,
          name: c.nickname?.trim() || c.name || c.public_key.slice(0, 12),
          hidden: !shown.has(c.public_key),
        }))
        // Nodes on the map first, then by name.
        .sort((a, b) => Number(a.hidden) - Number(b.hidden) || a.name.localeCompare(b.name));
      // One clear hit (the only match, or the only exact name) goes straight there.
      const exact = matches.filter((m) => m.name.toLowerCase() === q);
      const single = matches.length === 1 ? matches[0] : exact.length === 1 ? exact[0] : null;
      if (single && !single.hidden) flyToContact(single.key);
      return { matches, flown: single != null && !single.hidden };
    },
    [contacts, mappableContacts, blockedKeys, blockedNames, flyToContact]
  );

  // Home: the fixed home point from Settings, else every node on the map.
  // --- Map state in the address (view, base map, time window, roles) ----------
  const [basemapChoice, setBasemapChoice] = useState<string>(() =>
    isBasemapChoice(urlInit.base) ? urlInit.base : getSavedBasemapId()
  );
  const urlStateNow = useCallback((): MapUrlState => {
    const map = mapRef.current;
    const c = map?.getCenter?.();
    return {
      view:
        map && c
          ? {
              center: [c.lng, c.lat],
              zoom: map.getZoom(),
              bearing: map.getBearing?.() ?? 0,
              pitch: map.getPitch?.() ?? 0,
            }
          : urlInit.view,
      base: basemapChoice,
      since: sinceId,
      customFrom: customSince,
      customUntil,
      hiddenRoles,
    };
  }, [basemapChoice, sinceId, customSince, customUntil, hiddenRoles, urlInit]);
  const writeUrlRef = useRef<() => void>(() => {});
  useEffect(() => {
    writeUrlRef.current = () => writeMapUrlState(urlStateNow());
    if (mapReady) writeUrlRef.current();
  }, [urlStateNow, mapReady]);
  // The keys leave the address with the map.
  useEffect(() => () => clearMapUrlState(), []);
  const copyMapLink = useCallback(() => {
    const layers = new Set<MapUrlLayer>();
    const on: [MapUrlLayer, boolean][] = [
      ['packets', showPackets],
      ['links', linksOn],
      ['telemetry', telemetryOn],
      ['shared-locations', showSharedLocations],
      ['beacons', showBeacons],
      ['trackers', showTrackers],
      ['relay-signal', showRelaySignal],
      ['guessed-locations', showGuessedLocations],
      ['external', showExternalNodes],
      ['antenna-register', showAntennas],
    ];
    for (const [id, isOn] of on) if (isOn) layers.add(id);
    copyText(mapLinkFor({ ...urlStateNow(), layers }))
      .then(() => toast.success(t('map_copy_link_done')))
      .catch(() => toast.error(t('map_copy_link_failed')));
  }, [
    urlStateNow,
    showPackets,
    linksOn,
    telemetryOn,
    showSharedLocations,
    showBeacons,
    showTrackers,
    showRelaySignal,
    showGuessedLocations,
    showExternalNodes,
    showAntennas,
    t,
  ]);

  const handleHome = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const settings = homeSettingsRef.current;
    const home = settings.mode === 'home' ? resolveHomeView(settings, null) : null;
    if (home) map.flyTo({ center: home.center, zoom: home.zoom });
    else fitContacts(map, mappableContacts);
  }, [mappableContacts]);

  const handleSearchPick = useCallback(
    (key: string, hidden: boolean) => {
      if (hidden) setSearchRevealKey(key);
      // Let the revealed node reach the node layer before its popup opens.
      setTimeout(() => flyToContact(key), hidden ? 100 : 0);
    },
    [flyToContact]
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
  const panelContent = useMemo(
    () =>
      buildMapPanelContent({
        antennaBand,
        antennaPatternCount,
        antennaPatternLevel,
        antennaPatternZoom,
        antennaPatterns,
        antennaPatternsBelowZoom,
        antennaPatternsTruncated,
        antennaSiteCount: antennaSites.length,
        antennaSitesLoaded,
        beaconSenderCount,
        beaconTrails,
        beaconWaypointCount,
        beaconsTruncated,
        bufferMs,
        customSince,
        customUntil,
        discoveryMode,
        glowOn,
        guessedLocationCount: guessedLocations.length,
        heardFilter,
        hiddenPower,
        hiddenRoles,
        hideWrongLocation,
        maxHops,
        pulsesOn,
        relaySignalPlaced,
        relaySignalUnplaced,
        screensaverMinutes,
        screensaverMode,
        screensaverOn,
        setAntennaBand,
        setAntennaPatternLevel,
        setAntennaPatternZoom,
        setAntennaPatterns,
        setBeaconTrails,
        setBufferMs,
        setCustomSince,
        setCustomUntil,
        setDiscoveryMode,
        setGlowOn,
        setHeardFilter,
        setHiddenPower,
        setHiddenRoles,
        setHideWrongLocation,
        setMaxHops,
        setPulsesOn,
        setScreensaverMinutes,
        setScreensaverMode,
        setScreensaverOn,
        setSharedLocationsAll,
        setShowAntennas,
        setShowBeacons,
        setShowExternalNodes,
        setShowGuessedLocations,
        setShowPackets,
        setShowRelaySignal,
        setShowSharedLocations,
        setShowTrackers,
        setSinceId,
        setSoundOn,
        setTrackerTrails,
        setVolume,
        sharedLocationCount: sharedLocations.length,
        sharedLocationsAll,
        sharedLocationsTruncated,
        showAntennas,
        showBeacons,
        showExternalNodes,
        showGuessedLocations,
        showPackets,
        showRelaySignal,
        showSharedLocations,
        showTrackers,
        sinceId,
        soundOn,
        t,
        trackerCount,
        trackerCounts,
        trackerObjectCount,
        trackerTrails,
        trackersTruncated,
        volume,
      }),
    [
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
    ]
  );

  // Links' own time window (set in Links settings) shows as a chip beside the
  // map's time window, so a second window is never hidden.
  const filterSections = useMemo<MapFilterSection[]>(() => {
    const ownWindow = linksOn && linkMode !== 'liveness' && !linkAgeFollow;
    const preset = MAP_SINCE_PRESETS.find((p) => p.id === linkAgePreset);
    const linkWindow: MapFilterSection = {
      id: 'link-age',
      title: t('map_link_age_label'),
      chipLabel: t('map_link_window_chip', {
        value: preset ? t(preset.labelKey) : t('map_custom_button'),
      }),
      active: ownWindow,
      onReset: () => setLinkAgeFollow(true),
      body: null,
      layer: 'links',
    };
    const out = [...panelContent.filters];
    const at = out.findIndex((f) => f.id === 'since');
    out.splice(at + 1, 0, linkWindow);
    return out;
  }, [panelContent.filters, linksOn, linkMode, linkAgeFollow, linkAgePreset, setLinkAgeFollow, t]);

  const theme: 'light' | 'dark' = dark ? 'dark' : 'light';
  const compactControls = useIsCompactMap();

  return (
    <div className="h-full w-full">
      <MapSurface
        // The screensaver covers the whole window, so it must leave the map's stacking context.
        className={screensaver.active ? 'isolation-auto' : undefined}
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
          nav: true,
        }}
        controlsVariant="full"
        onReady={handleReady}
        onBasemapReapply={handleBasemapReapply}
        onBasemapTone={setBasemapTone}
        tilt3D={tilt3D}
        onToggleTilt={(on) => {
          setTilt3D(on);
          const map = mapRef.current;
          if (!map) return;
          setMapLock2D(map, !on);
          // Buildings follow the 3D view when the preference is on.
          if (buildings) void setBuildings3D(map, on, theme).then(scheduleHeightRefresh);
        }}
        buildings={buildingsDrawn}
        buildingsPref={buildings}
        onToggleBuildings={(on) => {
          setBuildings(on);
          const map = mapRef.current;
          if (map && tilt3D) void setBuildings3D(map, on, theme).then(scheduleHeightRefresh);
        }}
        onHome={handleHome}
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
        roleColors={themeColors === DEFAULT_NODE_ROLE_COLORS ? roleColors : drawnRoleColors}
        onRoleColorChange={handleRoleColorChange}
        onResetRoleColors={handleResetRoleColors}
        labelMode={labelMode}
        onLabelMode={setLabelMode}
        steadyLabels={steadyLabels}
        onToggleSteadyLabels={setSteadyLabels}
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
        onSearchPick={handleSearchPick}
        onExportGpx={handleExportGpx}
        lineOfSightOn={losOn}
        onToggleLineOfSight={setLineOfSight}
        initialBasemapId={isBasemapChoice(urlInit.base) ? urlInit.base : undefined}
        onBasemapChange={setBasemapChoice}
        toolToggles={[
          reachTool.toggle,
          {
            id: 'copy-link',
            label: t('map_copy_link'),
            icon: <Link2 size={16} aria-hidden />,
            onClick: copyMapLink,
          },
        ]}
        extraLayers={panelContent.layers}
        filterSections={filterSections}
        extraSettings={panelContent.settings}
        nodeRoles={{ hidden: hiddenRoles, onChange: setHiddenRoles }}
        layerLegend={(layers) => (
          <MapLayerLegend
            layers={layers}
            roleColors={drawnRoleColors}
            recencyColors={mapColors.recency}
            packetColors={packetColors}
            signalColors={mapColors.signal}
            antennaBand={antennaBand}
          />
        )}
        legendContent={
          <MapLegend
            roleColors={drawnRoleColors}
            recencyColors={mapColors.recency}
            extra={
              showPackets ? (
                <PacketLegend typeColors={packetColors} signalColors={mapColors.signal} />
              ) : undefined
            }
            layers={{
              links: linksOn,
              telemetry: telemetryOn,
              relaySignal: showRelaySignal,
              guessedLocations: showGuessedLocations,
              sharedLocations: showSharedLocations,
              beacons: showBeacons,
              trackers: showTrackers,
              external: showExternalNodes,
              antennas: showAntennas ? antennaBand : false,
              signalGood: mapColors.signal.good,
            }}
          />
        }
      >
        {showPackets && (
          // pr-12 keeps the bar clear of the map's (i) attribution button, bottom
          // right; on a phone it sits above the controls' bottom bar.
          <div
            ref={setPlaybackBar}
            className={cn(
              'pointer-events-none absolute inset-x-0 z-map-overlay flex justify-center',
              chipControls
                ? // Clear of the square buttons bottom right (48 px on touch and on a phone).
                  'bottom-4 pl-2.5 pr-[4.25rem] md:pl-[4.25rem]'
                : // Desktop: clear of the Legend button bottom left.
                  compactControls
                  ? 'bottom-14 pl-2 pr-12'
                  : 'bottom-4 pl-14 pr-12'
            )}
          >
            <StorePlaybackBar
              store={playbackStore}
              lookbackMs={lookbackMs}
              onLookback={setLookbackMs}
              onPlay={() => {
                const c = controllerRef.current;
                if (c) {
                  c.play();
                  playbackStore.setSnapshot(c.snapshot());
                }
              }}
              onPause={() => {
                const c = controllerRef.current;
                if (c) {
                  c.pause();
                  playbackStore.setSnapshot(c.snapshot());
                }
              }}
              onSeek={(ms) => {
                const c = controllerRef.current;
                if (c) {
                  c.seek(ms);
                  playbackStore.setSnapshot(c.snapshot());
                }
              }}
              onRate={(r) => {
                const c = controllerRef.current;
                if (c) {
                  c.setRate(r);
                  playbackStore.setSnapshot(c.snapshot());
                }
              }}
              onLive={() => {
                const c = controllerRef.current;
                if (c) {
                  c.goLive();
                  playbackStore.setSnapshot(c.snapshot());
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
        {chipControls && sheetContact && (
          <NodeSheet
            t={t}
            contact={sheetContact}
            nowSec={Date.now() / 1000}
            roleColor={roleColorFor(drawnRoleColors, sheetContact.type)}
            recencyColors={mapColors.recency}
            selfLatLon={myLatLon}
            distanceUnit={distanceUnit}
            coordinateFormat={coordinateFormat}
            telemetry={latestTelemetry[sheetContact.public_key]}
            linkCount={linkCounts?.get(sheetContact.public_key.toLowerCase()) ?? null}
            {...nodeActions(sheetContact)}
            loadAdvertRate={loadSheetAdvertRate}
            playbackBar={playbackBar}
            ignoreEscape={() => screensaverWakingKeyRef.current}
            onClose={closeNode}
          />
        )}
        {walkKey && onWalk && (
          <Suspense fallback={null}>
            <LinkWalkDialog
              node={walkKey}
              onNode={onWalk}
              onClose={() => onWalk(null)}
              config={config ?? null}
              contacts={contacts}
            />
          </Suspense>
        )}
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
