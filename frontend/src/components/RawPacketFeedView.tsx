import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Logs, Volume2, VolumeX, X } from 'lucide-react';

import { MeshCoreDecoder, Utils } from '@michaelhart/meshcore-decoder';

import { RawPacketList } from './RawPacketList';
import { PacketSourceSelect } from './lanPackets/PacketSourceSelect';
import { useLanPacketList } from './lanPackets/useLanPacketList';
import type { LanPacketGroup, PacketSource } from '../utils/lanPackets';
import { RawPacketInspectorDialog } from './RawPacketDetailModal';
import { usePacketFilters } from '../hooks/usePacketFilters';
import { PacketFilterModal } from './PacketFilterModal';
import { getRawPacketObservationKey } from '../utils/rawPacketIdentity';
import { Button } from './ui/button';
import { PageBody, PageHeader, PageShell } from './ui/page';
import type { AnalyzerSite, AppSettingsUpdate, Channel, Contact, RawPacket } from '../types';
import {
  KNOWN_PAYLOAD_TYPES,
  classifyDecodedHopByteWidth,
  feedPayloadTypeName,
  type HopByteWidthBucket,
} from '../utils/rawPacketStats';
import { createDecoderOptions } from '../utils/rawPacketInspector';
import { useDamagedFrames } from '../stores/damagedFrameStore';
import { useRawPackets } from '../stores/rawPacketStore';
import { packetSfBucket } from '../utils/radioSf';
import { isDamaged, withDamagedFrames } from '../utils/damagedFrames';
import { useSignalAudio } from '../hooks/useSignalAudio';
import type { SignalAudioTheme } from '../lib/signalAudioEngine';
import {
  getSavedSignalAudioOn,
  getSavedSignalAudioTheme,
  getSavedSignalAudioVolume,
  setSavedSignalAudioOn,
  setSavedSignalAudioTheme,
  setSavedSignalAudioVolume,
} from '../utils/signalAudioPreference';
import { useT } from '../i18n';
import { Select } from './ui/select';
import { Checkbox } from './ui/checkbox';

const NO_PACKETS: RawPacket[] = [];
const NO_CONTACTS: Contact[] = [];
const KNOWN_PAYLOAD_TYPE_SET = new Set<string>(KNOWN_PAYLOAD_TYPES);

/**
 * Classify a packet for the feed filters in a single decode pass: its payload
 * type and its hop-byte-width bucket. Sharing one decode avoids a second pass
 * per packet on a buffer that can update several times a second.
 */
function summarizePacketForFeed(
  packet: RawPacket,
  decoderOptions?: ReturnType<typeof createDecoderOptions>
): { payloadType: string; hopWidth: HopByteWidthBucket; route: string; isDirect: boolean } {
  if (isDamaged(packet)) {
    // Never decoded; the "Show damaged frames" switch alone decides.
    return { payloadType: 'Damaged', hopWidth: 'No path', route: 'Unknown', isDirect: false };
  }
  try {
    const decoded = MeshCoreDecoder.decode(packet.data, decoderOptions);
    const name = feedPayloadTypeName(decoded);
    const hopWidth = classifyDecodedHopByteWidth(decoded);
    return {
      payloadType: KNOWN_PAYLOAD_TYPE_SET.has(name) ? name : 'Unknown',
      hopWidth,
      route: decoded.isValid ? Utils.getRouteTypeName(decoded.routeType) : 'Unknown',
      // Direct = decoded successfully and carries no path (0 hops), i.e. heard
      // directly from a neighbour. `No path` alone also covers undecodable
      // packets, so gate on isValid to avoid over-claiming.
      isDirect: decoded.isValid && hopWidth === 'No path',
    };
  } catch {
    return { payloadType: 'Unknown', hopWidth: 'No path', route: 'Unknown', isDirect: false };
  }
}

interface RawPacketFeedViewProps {
  channels: Channel[];
  contacts?: Contact[];
  /** External analyzers a packet's sender can be looked up on. */
  analyzerSites?: AnalyzerSite[];
  /** Persisted feed time-sort direction; defaults to oldest-first. */
  packetFeedSort?: 'oldest' | 'newest';
  /** Persisted 'Group repeats by content' toggle; defaults to off. */
  packetGroupByContent?: boolean;
  /** Persist a settings change (used for the sort direction and group toggle). */
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void> | void;
  /** The Packets page's tab strip; with it the header is the Packets page's. */
  tabs?: ReactNode;
  /** Whose packets show; without it only those of our own radio, and no choice. */
  source?: PacketSource;
  onSource?: (source: PacketSource) => void;
  /** Of the LAN observers only these; without it all of them. */
  observers?: string[];
  /** Another viewpoint than our own radio: no selection, export, copy or lookup. */
  viewOnly?: boolean;
}

export function RawPacketFeedView({
  channels,
  contacts,
  analyzerSites,
  packetFeedSort = 'oldest',
  packetGroupByContent = false,
  onSaveAppSettings,
  tabs,
  source = 'radio',
  onSource,
  observers,
  viewOnly = false,
}: RawPacketFeedViewProps) {
  const t = useT();
  const livePackets = useRawPackets();
  const damagedFrames = useDamagedFrames();
  const [selectedPacket, setSelectedPacket] = useState<RawPacket | null>(null);
  // Payload-type / hop-width / hex filters are session-only; the group-by-content
  // toggle is remembered server-side (last selection).
  const filters = usePacketFilters({
    initialGroupByHash: packetGroupByContent,
    onGroupByHashChange: (value) => onSaveAppSettings?.({ packet_group_by_content: value }),
  });
  // Full capture damaged frames join the feed only behind their switch.
  const packets = useMemo(
    () =>
      source === 'lan'
        ? NO_PACKETS
        : withDamagedFrames(livePackets, damagedFrames, filters.showDamaged),
    [source, livePackets, damagedFrames, filters.showDamaged]
  );
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  // Autoscroll defaults on; intentionally not persisted across refreshes.
  const [autoScroll, setAutoScroll] = useState(true);
  // Pause snapshot: while set, the view is frozen to this list and incoming
  // packets are only counted (not shown) until the user resumes. Session-only.
  const [pausedSnapshot, setPausedSnapshot] = useState<{
    own: RawPacket[];
    lan: LanPacketGroup[];
  } | null>(null);
  // Per-packet signal audio (Geiger / sonar). Persisted per-browser; off by default.
  const [soundOn, setSoundOn] = useState(getSavedSignalAudioOn);
  const [soundVolume, setSoundVolume] = useState(getSavedSignalAudioVolume);
  const [soundTheme, setSoundTheme] = useState<SignalAudioTheme>(getSavedSignalAudioTheme);
  // It plays what our own radio hears, so not while only observers show.
  const hasSound = !(viewOnly && source === 'lan');
  const { needsGesture, resume: resumeSignalAudio } = useSignalAudio({
    enabled: soundOn && hasSound,
    volume: soundVolume,
    theme: soundTheme,
  });

  const handleToggleSound = () => {
    // Sound is on but the context has not resumed yet (needs a gesture, e.g. sound was
    // persisted on across a reload in Firefox): treat this click as "enable now" and
    // resume, rather than turning sound off. This makes the existing toggle the reliable
    // enable action without needing a separate prompt.
    if (soundOn && needsGesture) {
      resumeSignalAudio();
      return;
    }
    const next = !soundOn;
    // Resume the AudioContext synchronously in this click handler when turning sound on.
    // Firefox only starts a context from within the gesture; deferring to an effect leaves
    // it suspended and silent.
    if (next) resumeSignalAudio();
    setSoundOn(next);
    setSavedSignalAudioOn(next);
  };
  const handleSoundVolumeChange = (value: number) => {
    setSoundVolume(value);
    setSavedSignalAudioVolume(value);
  };
  const handleSoundThemeChange = (theme: SignalAudioTheme) => {
    setSoundTheme(theme);
    setSavedSignalAudioTheme(theme);
  };

  const decoderOptions = useMemo(() => createDecoderOptions(channels), [channels]);

  const packetsWithTypes = useMemo(
    () =>
      packets.map((packet) => ({
        packet,
        ...summarizePacketForFeed(packet, decoderOptions),
      })),
    [packets, decoderOptions]
  );

  const directPacketKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const { packet, isDirect } of packetsWithTypes) {
      if (isDirect) keys.add(getRawPacketObservationKey(packet));
    }
    return keys;
  }, [packetsWithTypes]);

  const filteredPackets = useMemo(() => {
    // A non-hex query matches nothing; the input surfaces a hint instead.
    if (filters.hexInvalid) return [];
    // Fast path: no filters active.
    if (
      filters.allTypesEnabled &&
      filters.allHopWidthsEnabled &&
      filters.allRoutesEnabled &&
      filters.allSfsEnabled &&
      filters.hexQuery === '' &&
      !filters.hideMalformed &&
      !filters.policyOnly
    ) {
      return packets;
    }
    return packetsWithTypes
      .filter(
        ({ packet, payloadType, hopWidth, route }) =>
          (isDamaged(packet) ||
            ((filters.allTypesEnabled || filters.enabledTypes.has(payloadType)) &&
              (filters.allHopWidthsEnabled || filters.enabledHopWidths.has(hopWidth)) &&
              (filters.allRoutesEnabled || filters.enabledRoutes.has(route)) &&
              (filters.allSfsEnabled ||
                filters.enabledSfs.has(packetSfBucket(packet.radio_stamp))))) &&
          (filters.hexQuery === '' || packet.data.toLowerCase().includes(filters.hexQuery)) &&
          !(filters.hideMalformed && packet.malformed) &&
          !(filters.policyOnly && !packet.policy)
      )
      .map(({ packet }) => packet);
  }, [
    packetsWithTypes,
    packets,
    filters.allTypesEnabled,
    filters.allHopWidthsEnabled,
    filters.enabledTypes,
    filters.enabledHopWidths,
    filters.allRoutesEnabled,
    filters.enabledRoutes,
    filters.allSfsEnabled,
    filters.enabledSfs,
    filters.hexQuery,
    filters.hexInvalid,
    filters.hideMalformed,
    filters.policyOnly,
  ]);

  const lan = useLanPacketList({
    source,
    observers,
    ownPackets: viewOnly ? filteredPackets : undefined,
    filters,
    contacts: contacts ?? NO_CONTACTS,
  });
  // What was paused belongs to the viewpoint it was seen from.
  useEffect(() => setPausedSnapshot(null), [observers, viewOnly]);

  const paused = pausedSnapshot !== null;
  const displayedPackets = paused ? pausedSnapshot.own : filteredPackets;
  const { rowsOf } = lan;
  const lanGroups = paused ? pausedSnapshot.lan : lan.groups;
  const lanRows = useMemo(() => rowsOf(lanGroups), [rowsOf, lanGroups]);
  // How many matching packets have arrived since the feed was paused.
  const pausedNewCount = useMemo(() => {
    if (!pausedSnapshot) return 0;
    const seen = new Set(pausedSnapshot.own.map(getRawPacketObservationKey));
    let count = 0;
    for (const packet of filteredPackets) {
      if (!seen.has(getRawPacketObservationKey(packet))) count += 1;
    }
    const newestLan = Math.max(0, ...pausedSnapshot.lan.map((group) => group.packet.id));
    return count + lan.groups.filter((group) => group.packet.id > newestLan).length;
  }, [pausedSnapshot, filteredPackets, lan.groups]);
  const togglePause = () =>
    setPausedSnapshot((prev) => (prev ? null : { own: filteredPackets, lan: lan.groups }));
  const matchCount = filteredPackets.length + lan.groups.length;
  const totalCount = packets.length + lan.rows.length;

  return (
    <PageShell>
      <PageHeader
        icon={Logs}
        title={t(tabs ? 'nav_packets' : 'nav_packet_feed')}
        tabs={tabs}
        actions={
          hasSound && (
            <div className="touch-controls contents">
              <Button
                type="button"
                variant={soundOn ? 'default' : 'outline'}
                size="sm"
                onClick={handleToggleSound}
                aria-pressed={soundOn}
                title={t('packet_sound_tip')}
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                <span className="hidden sm:inline">{t('packet_sound')}</span>
              </Button>
              {soundOn && (
                <>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={soundVolume}
                    onChange={(event) => handleSoundVolumeChange(Number(event.target.value))}
                    aria-label={t('packet_sound_volume')}
                    className="w-20 accent-primary"
                  />
                  <Select
                    fieldSize="xs"
                    value={soundTheme}
                    onChange={(event) =>
                      handleSoundThemeChange(event.target.value as SignalAudioTheme)
                    }
                    aria-label={t('packet_sound_theme')}
                    className="text-foreground w-auto"
                  >
                    <option value="geiger">{t('packet_sound_theme_geiger')}</option>
                    <option value="sonar">{t('packet_sound_theme_sonar')}</option>
                    <option value="waterdrip">{t('packet_sound_theme_waterdrip')}</option>
                  </Select>
                </>
              )}
              {needsGesture && (
                <Button
                  variant="link"
                  size="inline"
                  type="button"
                  onClick={resumeSignalAudio}
                  className="text-tiny text-warning underline underline-offset-2 hover:text-warning/80"
                  title={t('packet_sound_needs_gesture_tip')}
                >
                  {t('packet_sound_needs_gesture')}
                </Button>
              )}
            </div>
          )
        }
      >
        <div
          data-slot="filter-bar"
          className="touch-controls flex flex-wrap items-center gap-x-3 gap-y-1"
        >
          {onSource && (
            <PacketSourceSelect
              value={source}
              onChange={(next) => {
                setPausedSnapshot(null);
                onSource(next);
              }}
            />
          )}
          <div className="relative">
            <input
              type="text"
              value={filters.hexFilter}
              onChange={(event) => filters.setHexFilter(event.target.value)}
              placeholder={t('packet_filter_hex_placeholder')}
              aria-label={t('packet_filter_hex_aria')}
              className="w-44 rounded border border-input bg-background px-2 py-0.5 pr-6 text-xs"
            />
            {filters.hexFilter !== '' && (
              <button
                type="button"
                onClick={() => filters.setHexFilter('')}
                aria-label={t('packet_clear_hex_filter_aria')}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {filters.hexFilter.trim() !== '' &&
            (filters.hexInvalid ? (
              <span className="text-tiny text-warning">{t('packet_hex_filter_invalid')}</span>
            ) : (
              <span className="text-tiny text-muted-foreground tabular-nums">
                {matchCount.toLocaleString()} / {totalCount.toLocaleString()}
              </span>
            ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setFilterModalOpen(true)}
            aria-expanded={filterModalOpen}
          >
            {t('packet_filters_button')}
            {filters.activeFilterCount > 0 && (
              <span className="ml-1 rounded-full bg-primary px-1.5 text-micro font-semibold text-primary-foreground tabular-nums">
                {filters.activeFilterCount}
              </span>
            )}
          </Button>
          <Select
            fieldSize="xs"
            value={packetFeedSort}
            onChange={(event) =>
              onSaveAppSettings?.({
                packet_feed_sort: event.target.value as 'oldest' | 'newest',
              })
            }
            aria-label={t('packet_sort_label')}
            className="text-foreground w-auto"
          >
            <option value="oldest">{t('packet_sort_oldest')}</option>
            <option value="newest">{t('packet_sort_newest')}</option>
          </Select>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant={paused ? 'default' : 'outline'}
              size="sm"
              onClick={togglePause}
              aria-pressed={paused}
            >
              {paused ? t('packet_resume') : t('packet_pause')}
            </Button>
            {paused && pausedNewCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-micro font-semibold text-primary-foreground tabular-nums">
                {t('packet_paused_new', { count: pausedNewCount })}
              </span>
            )}
            <label className="flex items-center gap-1 text-xs text-foreground cursor-pointer">
              <Checkbox
                size="sm"
                checked={autoScroll}
                onChange={(event) => setAutoScroll(event.target.checked)}
              />
              {t('packet_autoscroll_label')}
            </label>
          </div>
        </div>
      </PageHeader>

      <PageBody padded={false} scroll={false} className="flex flex-col">
        {lan.error && (
          <p className="px-4 pt-2 text-sm text-destructive" role="alert">
            {t('lan_pkt_load_failed', { error: lan.error })}
          </p>
        )}
        <div data-slot="packet-area" className="min-h-0 min-w-0 flex-1">
          <RawPacketList
            packets={displayedPackets}
            extraRows={lanRows}
            emptyText={source === 'lan' && !lan.error ? t('lan_pkt_empty') : undefined}
            channels={channels}
            contacts={contacts}
            onPacketClick={setSelectedPacket}
            autoScroll={autoScroll && !paused}
            newestFirst={packetFeedSort === 'newest'}
            groupByContent={filters.groupByHash || viewOnly}
            directPacketKeys={directPacketKeys}
          />
        </div>
      </PageBody>

      <RawPacketInspectorDialog
        open={selectedPacket !== null}
        onOpenChange={(isOpen) => !isOpen && setSelectedPacket(null)}
        channels={channels}
        contacts={contacts}
        analyzerSites={analyzerSites}
        viewOnly={viewOnly}
        source={
          selectedPacket
            ? { kind: 'packet', packet: selectedPacket }
            : { kind: 'loading', message: t('packet_loading_message') }
        }
        title={t('packet_details_title')}
        description={t('packet_details_description')}
      />

      {lan.dialog}

      <PacketFilterModal
        open={filterModalOpen}
        onOpenChange={setFilterModalOpen}
        enabledTypes={filters.enabledTypes}
        enabledHopWidths={filters.enabledHopWidths}
        allTypesEnabled={filters.allTypesEnabled}
        allHopWidthsEnabled={filters.allHopWidthsEnabled}
        groupByHash={filters.groupByHash}
        onToggleAll={filters.toggleAll}
        onToggleType={filters.toggleType}
        onOnlyType={filters.onlyType}
        onToggleAllHopWidths={filters.toggleAllHopWidths}
        onToggleHopWidth={filters.toggleHopWidth}
        onOnlyHopWidth={filters.onlyHopWidth}
        enabledSfs={filters.enabledSfs}
        allSfsEnabled={filters.allSfsEnabled}
        onToggleAllSfs={filters.toggleAllSfs}
        onToggleSf={filters.toggleSf}
        onOnlySf={filters.onlySf}
        enabledRoutes={filters.enabledRoutes}
        allRoutesEnabled={filters.allRoutesEnabled}
        onToggleAllRoutes={filters.toggleAllRoutes}
        onToggleRoute={filters.toggleRoute}
        onOnlyRoute={filters.onlyRoute}
        onGroupByHashChange={filters.setGroupByHash}
        hideMalformed={filters.hideMalformed}
        onHideMalformedChange={filters.setHideMalformed}
        showDamaged={filters.showDamaged}
        onShowDamagedChange={filters.setShowDamaged}
        policyOnly={filters.policyOnly}
        onPolicyOnlyChange={filters.setPolicyOnly}
        onReset={filters.reset}
        matchCount={matchCount}
        totalCount={totalCount}
      />
    </PageShell>
  );
}
