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
import { claimMapScreensaver, getScreensaverChoice } from '../../cockpit/cockpitSettings';
import { prefersReducedMotion } from '../../utils/a11y';
import { BUFFER_MAX_MS } from '../packets/packetAnimMath';
import { type HeardFilterMode } from '../heardFilter';
import { ROLE_FILTER_TYPES } from '../roleFilter';
import { POWER_SOURCES, POWER_SOURCE_LABEL_KEY, type PowerSource } from '../../utils/powerSource';
import { MAX_HOPS_OPTIONS, type MaxHops } from '../hopFilter';
import { ANTENNA_BANDS } from '../layers/antennaRegisterLayer';
import { PATTERN_LEVELS_DBM, PATTERN_MIN_ZOOM_RANGE, type PatternLevel } from '../antennaPatterns';
import { Select } from '../../components/ui/select';
import { Input } from '../../components/ui/input';
import { Checkbox } from '../../components/ui/checkbox';
import { SegmentedControl } from '../../components/ui/segmented';
import { SettingRow } from '../../components/ui/setting-row';
import { Slider } from '../../components/ui/slider';
import { ToggleChip } from '../../components/ui/toggle-chip';
import { DEFAULT_HEARD_MODE, DEFAULT_MAP_SINCE_ID, MAP_SINCE_PRESETS } from '../mapViewSettings';
import type { Dispatch, SetStateAction } from 'react';
import type { TFn } from '../../i18n';
import type { MapFilterSection, MapLayerRow, MapSettingsSection } from './mapPanelTypes';

/** What MapView adds to the map's three panels (MapControls adds its own). */
export interface MapPanelContent {
  layers: MapLayerRow[];
  filters: MapFilterSection[];
  settings: MapSettingsSection[];
}

export interface MapPanelContentInput {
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

export function buildMapPanelContent({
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
}: MapPanelContentInput): MapPanelContent {
  // --- Filters -------------------------------------------------------------
  const sinceValueText =
    sinceId === 'custom'
      ? t('map_custom_button')
      : t(MAP_SINCE_PRESETS.find((p) => p.id === sinceId)?.labelKey ?? 'time_range_all');
  const sinceBody = (
    <div className="space-y-2">
      <div role="group" aria-label={t('map_time_window_label')} className="flex flex-wrap gap-1">
        {MAP_SINCE_PRESETS.map((p) => (
          <ToggleChip
            key={p.id}
            type="button"
            pressed={sinceId === p.id}
            onClick={() => setSinceId(p.id)}
          >
            {t(p.labelKey)}
          </ToggleChip>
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

  const heardOptions: { value: HeardFilterMode; label: string }[] = [
    { value: 'all', label: t('map_heard_all') },
    { value: 'hide', label: t('map_heard_hide') },
    { value: 'only', label: t('map_heard_only') },
  ];
  const heardBody = (
    <SegmentedControl
      aria-label={t('map_heard_label')}
      value={heardFilter}
      onValueChange={setHeardFilter}
      options={heardOptions}
    />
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
  const rolesBody = (
    <div role="group" aria-label={t('map_roles_label')} className="flex flex-col gap-1">
      {roleOptions.map((o) => (
        <label
          key={o.type}
          className="flex min-h-7 items-center gap-2 text-sm pointer-coarse:min-h-10"
        >
          <Checkbox
            size="sm"
            checked={!hiddenRoles.has(o.type)}
            onChange={() => toggleRole(o.type)}
          />
          {t(o.labelKey)}
        </label>
      ))}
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
  const powerBody = (
    <div role="group" aria-label={t('map_power_label')} className="flex flex-col gap-1">
      {POWER_SOURCES.map((s) => (
        <label key={s} className="flex min-h-7 items-center gap-2 text-sm pointer-coarse:min-h-10">
          <Checkbox size="sm" checked={!hiddenPower.has(s)} onChange={() => togglePower(s)} />
          {t(POWER_SOURCE_LABEL_KEY[s])}
        </label>
      ))}
    </div>
  );

  const hopsOptionLabel = (h: MaxHops) =>
    h === null
      ? t('map_hops_any')
      : h === 0
        ? t('map_hops_direct')
        : t('map_hops_max', { count: h });
  const hopsBody = (
    <div role="group" aria-label={t('map_hops_label')} className="flex flex-wrap gap-1">
      {MAX_HOPS_OPTIONS.map((h) => (
        <ToggleChip
          key={h ?? 'any'}
          type="button"
          pressed={maxHops === h}
          onClick={() => setMaxHops(h)}
        >
          {hopsOptionLabel(h)}
        </ToggleChip>
      ))}
    </div>
  );

  const filters: MapFilterSection[] = [
    {
      id: 'since',
      title: t('map_time_window_label'),
      chipLabel: `${t('map_time_window_label')}: ${sinceValueText}`,
      hint: t('map_time_window_help'),
      // "All" hides nothing, so only a window other than the default counts.
      active: sinceId !== DEFAULT_MAP_SINCE_ID && sinceId !== 'all',
      onReset: () => setSinceId(DEFAULT_MAP_SINCE_ID),
      body: sinceBody,
    },
    {
      id: 'heard',
      title: t('map_heard_label'),
      chipLabel: `${t('map_heard_label')}: ${
        heardOptions.find((o) => o.value === heardFilter)?.label ?? t('map_heard_all')
      }`,
      active: heardFilter !== DEFAULT_HEARD_MODE,
      onReset: () => setHeardFilter(DEFAULT_HEARD_MODE),
      body: heardBody,
      hint: t('map_heard_help'),
    },
    {
      id: 'roles',
      title: t('map_roles_label'),
      chipLabel:
        hiddenRoleCount > 0
          ? `${t('map_roles_label')} (${ROLE_FILTER_TYPES.length - hiddenRoleCount}/${ROLE_FILTER_TYPES.length})`
          : t('map_roles_label'),
      active: hiddenRoleCount > 0,
      onReset: () => setHiddenRoles(new Set()),
      body: rolesBody,
      hint: t('map_roles_help'),
    },
    {
      id: 'power',
      title: t('map_power_label'),
      chipLabel:
        hiddenPowerCount > 0
          ? `${t('map_power_label')} (${POWER_SOURCES.length - hiddenPowerCount}/${POWER_SOURCES.length})`
          : t('map_power_label'),
      active: hiddenPowerCount > 0,
      onReset: () => setHiddenPower(new Set()),
      body: powerBody,
      hint: t('map_power_help'),
    },
    {
      id: 'hops',
      title: t('map_hops_label'),
      chipLabel: `${t('map_hops_label')}: ${hopsOptionLabel(maxHops)}`,
      active: maxHops !== null,
      onReset: () => setMaxHops(null),
      body: hopsBody,
      hint: t('map_hops_help'),
    },
    {
      id: 'discover',
      title: t('map_discover_nodes_label'),
      chipLabel: t('map_discover_nodes_label'),
      // Discovery only filters while packets are drawn (it watches them).
      active: showPackets && discoveryMode,
      onReset: () => setDiscoveryMode(false),
      body: (
        <div className="flex flex-col gap-1">
          <SettingRow
            label={t('map_discover_nodes_label')}
            checked={discoveryMode}
            onCheckedChange={setDiscoveryMode}
          />
          {!showPackets && (
            <p className="text-xs text-muted-foreground">{t('map_discover_needs_packets')}</p>
          )}
        </div>
      ),
      hint: t('map_discover_nodes_help'),
      toggle: {
        checked: discoveryMode,
        onChange: setDiscoveryMode,
        note: showPackets ? undefined : t('map_discover_needs_live_packets'),
      },
    },
    {
      id: 'wrong-location',
      title: t('map_hide_wrong_location_label'),
      chipLabel: t('map_hide_wrong_location_label'),
      active: hideWrongLocation,
      onReset: () => setHideWrongLocation(false),
      body: (
        <SettingRow
          label={t('map_hide_wrong_location_label')}
          checked={hideWrongLocation}
          onCheckedChange={setHideWrongLocation}
        />
      ),
      hint: t('map_hide_wrong_location_help'),
      toggle: { checked: hideWrongLocation, onChange: setHideWrongLocation },
    },
  ];

  // --- Layers --------------------------------------------------------------
  const switchRow = (label: string, checked: boolean, onChange: (on: boolean) => void) => (
    <SettingRow label={label} checked={checked} onCheckedChange={onChange} />
  );

  const layers: MapLayerRow[] = [
    {
      id: 'packets',
      label: t('map_visualize_packets_label'),
      chipLabel: t('map_chip_packets'),
      on: showPackets,
      onToggle: setShowPackets,
      settings: (
        <>
          {switchRow(t('map_packets_pulses_label'), pulsesOn, setPulsesOn)}
          {switchRow(t('map_packets_glow_label'), glowOn, setGlowOn)}
          <Slider
            label={t('map_packets_buffer_label')}
            min={0}
            max={BUFFER_MAX_MS}
            step={500}
            value={bufferMs}
            valueText={t('map_packets_buffer_value', { seconds: Math.round(bufferMs / 1000) })}
            onValueChange={setBufferMs}
          />
          {switchRow(t('map_packets_sound_label'), soundOn, setSoundOn)}
          {soundOn && (
            <Slider
              label={t('map_packets_volume_label')}
              min={0}
              max={1}
              step={0.05}
              value={volume}
              valueText={`${Math.round(volume * 100)}%`}
              onValueChange={setVolume}
            />
          )}
        </>
      ),
    },
    {
      id: 'shared-locations',
      label: t('map_shared_locations_label'),
      on: showSharedLocations,
      onToggle: setShowSharedLocations,
      hint: t('map_shared_locations_help'),
      status: (
        <>
          {t('map_shared_locations_count', { count: sharedLocationCount })}
          {sharedLocationsTruncated && ` ${t('map_shared_locations_truncated')}`}
        </>
      ),
      settings: switchRow(t('map_shared_locations_all'), sharedLocationsAll, setSharedLocationsAll),
    },
    {
      id: 'beacons',
      label: t('map_beacons_label'),
      on: showBeacons,
      onToggle: setShowBeacons,
      hint: t('map_beacons_help'),
      status: (
        <>
          {t('map_beacons_count', { senders: beaconSenderCount, waypoints: beaconWaypointCount })}
          {beaconsTruncated && ` ${t('map_beacons_truncated')}`}
        </>
      ),
      settings: switchRow(t('map_beacons_trails'), beaconTrails, setBeaconTrails),
    },
    {
      id: 'trackers',
      label: t('map_trackers_label'),
      on: showTrackers,
      onToggle: setShowTrackers,
      hint: t('map_trackers_help'),
      status: (
        <>
          {t('map_trackers_count', { trackers: trackerCount, objects: trackerObjectCount })}
          {trackersTruncated && ` ${t('map_trackers_truncated')}`}
          {(trackerCounts.encrypted ?? 0) > 0 &&
            ` ${t('map_trackers_encrypted', { count: trackerCounts.encrypted })}`}
        </>
      ),
      settings: switchRow(t('map_trackers_trails'), trackerTrails, setTrackerTrails),
    },
    {
      id: 'relay-signal',
      label: t('map_relay_signal_label'),
      on: showRelaySignal,
      onToggle: setShowRelaySignal,
      hint: t('map_relay_signal_help'),
      status: (
        <>
          {t('map_relay_signal_count', { count: relaySignalPlaced })}
          {relaySignalUnplaced > 0 &&
            ` ${t('map_relay_signal_unplaced', { count: relaySignalUnplaced })}`}
        </>
      ),
    },
    {
      id: 'guessed-locations',
      label: t('map_guessed_locations_label'),
      on: showGuessedLocations,
      onToggle: setShowGuessedLocations,
      hint: t('map_guessed_locations_help'),
      status: (
        <>
          {t('map_guessed_locations_count', { count: guessedLocationCount })}{' '}
          {t('map_guessed_locations_window')}
        </>
      ),
    },
    {
      id: 'external',
      label: t('map_external_nodes_label'),
      on: showExternalNodes,
      onToggle: setShowExternalNodes,
      hint: t('map_external_nodes_hint'),
    },
    {
      id: 'antenna-register',
      label: t('map_antennas_label'),
      on: showAntennas,
      onToggle: setShowAntennas,
      hint: (
        <>
          {t(antennaBand === '433' ? 'map_antennas_help_433' : 'map_antennas_help')}{' '}
          {t('map_antennas_3d_help')}
        </>
      ),
      status: antennaSitesLoaded
        ? antennaSiteCount > 0
          ? t('map_antennas_count', { count: antennaSiteCount })
          : t('map_antennas_empty')
        : undefined,
      settings: (
        <>
          <div
            role="group"
            aria-label={t('map_antennas_band')}
            className="flex flex-wrap items-center gap-1"
          >
            <span className="mr-1 text-xs text-muted-foreground">{t('map_antennas_band')}</span>
            {ANTENNA_BANDS.map((b) => (
              <ToggleChip
                key={b}
                type="button"
                pressed={antennaBand === b}
                onClick={() => setAntennaBand(b)}
              >
                {t('map_antennas_band_mhz', { mhz: b })}
              </ToggleChip>
            ))}
          </div>
          <SettingRow
            label={t('map_antennas_patterns_enable')}
            checked={antennaPatterns}
            onCheckedChange={setAntennaPatterns}
            hint={t('map_antennas_patterns_help')}
            status={
              antennaPatterns ? (
                <>
                  {antennaPatternsBelowZoom
                    ? t('map_antennas_patterns_zoom_in', { zoom: antennaPatternZoom })
                    : t('map_antennas_patterns_count', { count: antennaPatternCount })}
                  {antennaPatternsTruncated && ` ${t('map_antennas_patterns_truncated')}`}
                </>
              ) : undefined
            }
          />
          {antennaPatterns && (
            <>
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {t('map_antennas_patterns_zoom')}
                <Input
                  type="number"
                  fieldSize="xs"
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
                  className="w-16"
                />
              </label>
              <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {t('map_antennas_patterns_level')}
                <Select
                  fieldSize="xs"
                  value={antennaPatternLevel}
                  onChange={(e) => setAntennaPatternLevel(Number(e.target.value) as PatternLevel)}
                  className="w-auto"
                >
                  {PATTERN_LEVELS_DBM.map((level) => (
                    <option key={level} value={level}>
                      {t('map_antennas_level_dbm', { level })}
                    </option>
                  ))}
                </Select>
              </label>
            </>
          )}
        </>
      ),
    },
  ];

  // --- Map settings ----------------------------------------------------------
  // Read at each render: the choice is made here or on the Cockpit's settings.
  const screensaverChoice = getScreensaverChoice();
  const settings: MapSettingsSection[] = [
    {
      id: 'screensaver',
      title: t('map_screensaver_label'),
      body: (
        <div className="flex flex-col gap-2">
          <SettingRow
            label={t('map_screensaver_enable')}
            checked={screensaverOn && screensaverChoice !== 'cockpit'}
            onCheckedChange={(on) => {
              setScreensaverOn(on);
              // The app has one screensaver: switching this on makes it the map camera.
              if (on) claimMapScreensaver();
            }}
            hint={t('map_screensaver_help')}
            status={screensaverChoice === 'cockpit' ? t('map_screensaver_cockpit_note') : undefined}
          />
          <SegmentedControl
            aria-label={t('map_screensaver_mode')}
            value={screensaverMode}
            onValueChange={setScreensaverMode}
            options={SCREENSAVER_MODES.map((m) => ({
              value: m,
              label: t(
                m === 'orbit' ? 'map_screensaver_mode_orbit' : 'map_screensaver_mode_flyover'
              ),
            }))}
          />
          <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            {t('map_screensaver_idle_minutes')}
            <Input
              type="number"
              fieldSize="xs"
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
              className="w-16"
            />
          </label>
          {prefersReducedMotion() && (
            <p className="text-xs text-muted-foreground">{t('map_screensaver_reduced_motion')}</p>
          )}
        </div>
      ),
    },
  ];

  return { layers, filters, settings };
}
