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
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../types';
import { DateTimeField } from '../../components/DateTimeField';
import {
  SCREENSAVER_MAX_MINUTES,
  SCREENSAVER_MIN_MINUTES,
  SCREENSAVER_MODES,
  type ScreensaverMode,
} from '../screensaver';
import { prefersReducedMotion } from '../../utils/a11y';
import { BUFFER_MAX_MS } from '../packets/packetAnimMath';
import { type HeardFilterMode } from '../heardFilter';
import { ROLE_FILTER_TYPES } from '../roleFilter';
import { POWER_SOURCES, POWER_SOURCE_LABEL_KEY, type PowerSource } from '../../utils/powerSource';
import { MAX_HOPS_OPTIONS, type MaxHops } from '../hopFilter';
import { ANTENNA_BANDS } from '../layers/antennaRegisterLayer';
import { PATTERN_LEVELS_DBM, PATTERN_MIN_ZOOM_RANGE, type PatternLevel } from '../antennaPatterns';
import { Select } from '../../components/ui/select';
import { Checkbox } from '../../components/ui/checkbox';
import { DEFAULT_HEARD_MODE, DEFAULT_MAP_SINCE_ID, MAP_SINCE_PRESETS } from '../mapViewSettings';
import type { Dispatch, SetStateAction } from 'react';
import type { TFn } from '../../i18n';

export interface MapExtraFabsInput {
  antennaBand: '868' | '433';
  antennaPatternCount: number;
  antennaPatternLevel: -30 | -40 | -50 | -60;
  antennaPatternZoom: number;
  antennaPatterns: boolean;
  antennaPatternsBelowZoom: boolean;
  antennaPatternsTruncated: boolean;
  antennaSiteCount: number;
  antennaSitesLoaded: boolean;
  beaconSenderCount: number;
  beaconTrails: boolean;
  beaconWaypointCount: number;
  beaconsTruncated: boolean;
  bufferMs: number;
  customSince: string;
  customUntil: string;
  discoveryMode: boolean;
  glowOn: boolean;
  guessedLocationCount: number;
  heardFilter: HeardFilterMode;
  hiddenPower: Set<PowerSource>;
  hiddenRoles: Set<number>;
  hideWrongLocation: boolean;
  maxHops: MaxHops;
  pulsesOn: boolean;
  relaySignalPlaced: number;
  relaySignalUnplaced: number;
  screensaverMinutes: number;
  screensaverMode: ScreensaverMode;
  screensaverOn: boolean;
  setAntennaBand: Dispatch<SetStateAction<'868' | '433'>>;
  setAntennaPatternLevel: Dispatch<SetStateAction<-30 | -40 | -50 | -60>>;
  setAntennaPatternZoom: Dispatch<SetStateAction<number>>;
  setAntennaPatterns: Dispatch<SetStateAction<boolean>>;
  setBeaconTrails: Dispatch<SetStateAction<boolean>>;
  setBufferMs: Dispatch<SetStateAction<number>>;
  setCustomSince: Dispatch<SetStateAction<string>>;
  setCustomUntil: Dispatch<SetStateAction<string>>;
  setDiscoveryMode: Dispatch<SetStateAction<boolean>>;
  setGlowOn: Dispatch<SetStateAction<boolean>>;
  setHeardFilter: Dispatch<SetStateAction<HeardFilterMode>>;
  setHiddenPower: Dispatch<SetStateAction<Set<PowerSource>>>;
  setHiddenRoles: Dispatch<SetStateAction<Set<number>>>;
  setHideWrongLocation: Dispatch<SetStateAction<boolean>>;
  setMaxHops: Dispatch<SetStateAction<MaxHops>>;
  setPulsesOn: Dispatch<SetStateAction<boolean>>;
  setScreensaverMinutes: Dispatch<SetStateAction<number>>;
  setScreensaverMode: Dispatch<SetStateAction<ScreensaverMode>>;
  setScreensaverOn: Dispatch<SetStateAction<boolean>>;
  setSharedLocationsAll: Dispatch<SetStateAction<boolean>>;
  setShowAntennas: Dispatch<SetStateAction<boolean>>;
  setShowBeacons: Dispatch<SetStateAction<boolean>>;
  setShowExternalNodes: Dispatch<SetStateAction<boolean>>;
  setShowGuessedLocations: Dispatch<SetStateAction<boolean>>;
  setShowPackets: Dispatch<SetStateAction<boolean>>;
  setShowRelaySignal: Dispatch<SetStateAction<boolean>>;
  setShowSharedLocations: Dispatch<SetStateAction<boolean>>;
  setShowTrackers: Dispatch<SetStateAction<boolean>>;
  setSinceId: Dispatch<SetStateAction<string>>;
  setSoundOn: Dispatch<SetStateAction<boolean>>;
  setTrackerTrails: Dispatch<SetStateAction<boolean>>;
  setVolume: Dispatch<SetStateAction<number>>;
  sharedLocationCount: number;
  sharedLocationsAll: boolean;
  sharedLocationsTruncated: boolean;
  showAntennas: boolean;
  showBeacons: boolean;
  showExternalNodes: boolean;
  showGuessedLocations: boolean;
  showPackets: boolean;
  showRelaySignal: boolean;
  showSharedLocations: boolean;
  showTrackers: boolean;
  sinceId: string;
  soundOn: boolean;
  t: TFn;
  trackerCount: number;
  trackerCounts: Record<string, number>;
  trackerObjectCount: number;
  trackerTrails: boolean;
  trackersTruncated: boolean;
  volume: number;
}

export function buildMapExtraFabs({
  antennaBand,
  antennaPatternCount,
  antennaPatternLevel,
  antennaPatternZoom,
  antennaPatterns,
  antennaPatternsBelowZoom,
  antennaPatternsTruncated,
  antennaSiteCount,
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
  guessedLocationCount,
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
  sharedLocationCount,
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
}: MapExtraFabsInput) {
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
            <Checkbox size="sm" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} />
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
      // "All" hides nothing, so only a window other than the default counts.
      active: sinceId !== DEFAULT_MAP_SINCE_ID && sinceId !== 'all',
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
      active: heardFilter !== DEFAULT_HEARD_MODE,
      panel: heardPanel,
    },
    {
      id: 'roles',
      label:
        hiddenRoleCount > 0
          ? `${t('map_roles_label')} (${ROLE_FILTER_TYPES.length - hiddenRoleCount}/${ROLE_FILTER_TYPES.length})`
          : t('map_roles_label'),
      icon: <Boxes size={20} aria-hidden />,
      active: hiddenRoleCount > 0,
      panel: rolesPanel,
    },
    {
      id: 'power',
      label:
        hiddenPowerCount > 0
          ? `${t('map_power_label')} (${POWER_SOURCES.length - hiddenPowerCount}/${POWER_SOURCES.length})`
          : t('map_power_label'),
      icon: <BatteryCharging size={20} aria-hidden />,
      active: hiddenPowerCount > 0,
      panel: powerPanel,
    },
    {
      id: 'hops',
      label: `${t('map_hops_label')}: ${hopsOptionLabel(maxHops)}`,
      icon: <Waypoints size={20} aria-hidden />,
      active: maxHops !== null,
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
      active: hideWrongLocation,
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
              {t('map_shared_locations_count', { count: sharedLocationCount })}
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
              {t('map_guessed_locations_count', { count: guessedLocationCount })}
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
              {antennaSiteCount > 0
                ? t('map_antennas_count', { count: antennaSiteCount })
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
          <div role="group" aria-label={t('map_screensaver_mode')} className="flex flex-wrap gap-1">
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
}
