import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, History, Maximize, SlidersHorizontal, Table2 } from 'lucide-react';

import { api } from '../api';
import type { Contact, ContactAdvertPathSummary, RadioConfig, RawPacket } from '../types';
import { useReducedMotion } from '../utils/a11y';
import {
  getVisualizerSettings,
  saveVisualizerSettings,
  VISUALIZER_PERIODS,
  type StoredPeriod,
  type VisualizerPeriod,
} from '../utils/visualizerSettings';
import { cn } from '@/lib/utils';
import { useIsSidebarDrawer } from '../map/controls/breakpoints';
import { meshNodes } from './visualizer/meshNodes';
import { NodeFinder } from './visualizer/NodeFinder';
import { NodeLinks, type NodeRoutes } from './visualizer/NodeLinks';
import { NodeList } from './visualizer/NodeList';
import {
  PLAYBACK_WIDTHS,
  playbackAges,
  PLAYBACKS,
  type PlaybackHours,
} from './visualizer/playback';
import { NotHeard, PlaybackBar } from './visualizer/PlaybackBar';
import { formatSince, type GraphNode } from './visualizer/shared';
import { StoredMeshBar } from './visualizer/StoredMeshBar';
import {
  addTail,
  buildStoredGraph,
  STORED_PERIODS,
  widthSteps,
  type StoredGraph,
} from './visualizer/storedMesh';
import { usePlaybackClock, usePlaybackSource } from './visualizer/usePlayback';
import { useStoredMesh } from './visualizer/useStoredMesh';
import { VisualizerControls } from './visualizer/VisualizerControls';
import { VisualizerTooltip } from './visualizer/VisualizerTooltip';
import { roleOfNode } from './visualizer/nodeRoles';
import { useSceneColors } from './visualizer/sceneColors';
import { useVisualizerData3D } from './visualizer/useVisualizerData3D';
import { useVisualizer3DScene } from './visualizer/useVisualizer3DScene';
import { useT } from '../i18n';
import { Button } from './ui/button';
import { SegmentedControl } from './ui/segmented';

interface PacketVisualizer3DProps {
  packets: RawPacket[];
  contacts: Contact[];
  config: RadioConfig | null;
  /** The other pages a node can be opened on. */
  routes?: NodeRoutes;
}

const PERIOD_LABELS: Record<VisualizerPeriod, string> = {
  live: 'visualizer_period_live',
  '1h': 'visualizer_period_1h',
  '24h': 'visualizer_period_24h',
  '7d': 'visualizer_period_7d',
  '30d': 'visualizer_period_30d',
};
/** "in the last 24 hours" */
const PERIOD_PHRASES: Record<StoredPeriod, string> = {
  '1h': 'visualizer_period_phrase_1h',
  '24h': 'visualizer_period_phrase_24h',
  '7d': 'visualizer_period_phrase_7d',
  '30d': 'visualizer_period_phrase_30d',
};

export function PacketVisualizer3D({ packets, contacts, config, routes }: PacketVisualizer3DProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);

  const [savedSettings] = useState(getVisualizerSettings);
  const [period, setPeriod] = useState(savedSettings.period);
  const [minSeen, setMinSeen] = useState(savedSettings.minSeen);
  const [showAmbiguousPaths, setShowAmbiguousPaths] = useState(savedSettings.showAmbiguousPaths);
  const [showAmbiguousNodes, setShowAmbiguousNodes] = useState(savedSettings.showAmbiguousNodes);
  const [useAdvertPathHints, setUseAdvertPathHints] = useState(savedSettings.useAdvertPathHints);
  const [collapseLikelyKnownSiblingRepeaters, setCollapseLikelyKnownSiblingRepeaters] = useState(
    savedSettings.collapseLikelyKnownSiblingRepeaters
  );
  const [splitAmbiguousByTraffic, setSplitAmbiguousByTraffic] = useState(
    savedSettings.splitAmbiguousByTraffic
  );
  const [chargeStrength, setChargeStrength] = useState(savedSettings.chargeStrength);
  const [observationWindowSec, setObservationWindowSec] = useState(
    savedSettings.observationWindowSec
  );
  const [threeD, setThreeD] = useState(savedSettings.threeD);
  const [flatRings, setFlatRings] = useState(savedSettings.rings);
  const rings = flatRings && !threeD;
  const [foldHandhelds, setFoldHandhelds] = useState(savedSettings.foldHandhelds);
  // The relays whose handhelds were opened, until the page is left.
  const [openRelays, setOpenRelays] = useState<ReadonlySet<string>>(new Set());
  const reducedMotion = useReducedMotion();
  const [letEmDrift, setLetEmDrift] = useState(savedSettings.letEmDrift);
  const [particleSpeedMultiplier, setParticleSpeedMultiplier] = useState(
    savedSettings.particleSpeedMultiplier
  );
  const [showControls, setShowControls] = useState(savedSettings.showControls);
  // Beside the graph the list is a saved choice. On a phone it takes the graph's place,
  // so there it always starts closed.
  const phone = useIsSidebarDrawer();
  const [showList, setShowList] = useState(savedSettings.showList);
  const [phoneList, setPhoneList] = useState(false);
  const listOpen = phone ? phoneList : showList;
  const [autoOrbit, setAutoOrbit] = useState(savedSettings.autoOrbit);
  const [steadyNames, setSteadyNames] = useState(savedSettings.steadyNames);
  const [pruneStaleNodes, setPruneStaleNodes] = useState(savedSettings.pruneStaleNodes);
  const [pruneStaleMinutes, setPruneStaleMinutes] = useState(savedSettings.pruneStaleMinutes);
  const [repeaterAdvertPaths, setRepeaterAdvertPaths] = useState<ContactAdvertPathSummary[]>([]);

  useEffect(() => {
    saveVisualizerSettings({
      ...getVisualizerSettings(),
      period,
      minSeen,
      showAmbiguousPaths,
      showAmbiguousNodes,
      useAdvertPathHints,
      collapseLikelyKnownSiblingRepeaters,
      splitAmbiguousByTraffic,
      chargeStrength,
      observationWindowSec,
      threeD,
      rings: flatRings,
      foldHandhelds,
      letEmDrift,
      particleSpeedMultiplier,
      pruneStaleNodes,
      pruneStaleMinutes,
      autoOrbit,
      steadyNames,
      showControls,
      showList,
    });
  }, [
    period,
    minSeen,
    showAmbiguousPaths,
    showAmbiguousNodes,
    useAdvertPathHints,
    collapseLikelyKnownSiblingRepeaters,
    splitAmbiguousByTraffic,
    chargeStrength,
    observationWindowSec,
    threeD,
    flatRings,
    foldHandhelds,
    letEmDrift,
    particleSpeedMultiplier,
    pruneStaleNodes,
    pruneStaleMinutes,
    autoOrbit,
    steadyNames,
    showControls,
    showList,
  ]);

  useEffect(() => {
    let cancelled = false;

    async function loadRepeaterAdvertPaths() {
      try {
        const data = await api.getRepeaterAdvertPaths(10);
        if (!cancelled) {
          setRepeaterAdvertPaths(data);
        }
      } catch (error) {
        if (!cancelled) {
          console.debug('Failed to load repeater advert path hints', error);
          setRepeaterAdvertPaths([]);
        }
      }
    }

    loadRepeaterAdvertPaths();
    return () => {
      cancelled = true;
    };
  }, [contacts.length]);

  const { base, tail, failed } = useStoredMesh(period, packets);
  const ownKey = config?.public_key;
  const ownName = config?.name || 'Me';
  const pairs = useMemo(() => (base ? addTail(base, tail) : null), [base, tail]);
  // From the period as a whole, before the filter: moving that does not redraw the widths.
  const steps = useMemo(() => widthSteps(base?.map((pair) => pair.count) ?? []), [base]);
  const ofPeriod = useMemo(
    () =>
      period === 'live'
        ? null
        : buildStoredGraph((ownKey && pairs) || [], {
            ownKey: ownKey ?? '',
            ownName,
            contacts,
            minSeen,
            ages: STORED_PERIODS[period].ages,
            steps,
            nowSec: Date.now() / 1000,
          }),
    [period, pairs, ownKey, ownName, contacts, minSeen, steps]
  );

  // Playing back is not a setting: it starts with a press and ends with the page.
  const [playbackHours, setPlaybackHours] = useState<PlaybackHours>(3);
  const [playing, setPlaying] = useState(false);
  const playbackButton = useRef<HTMLButtonElement>(null);
  const { source, retry } = usePlaybackSource(playing ? playbackHours : null);
  const { trail } = PLAYBACKS[playbackHours];
  const played = useMemo(
    () =>
      ownKey && source?.span?.oldest && source.pairs
        ? buildStoredGraph(source.pairs, {
            ownKey,
            ownName,
            contacts,
            minSeen,
            ages: playbackAges(trail),
            steps: PLAYBACK_WIDTHS,
            nowSec: source.span.end,
            playback: true,
          })
        : null,
    [source, ownKey, ownName, contacts, minSeen, trail]
  );
  // Until there is something to play the period stays in the picture.
  const stored = played ?? ofPeriod;

  const data = useVisualizerData3D({
    packets,
    stored,
    contacts,
    config,
    repeaterAdvertPaths,
    showAmbiguousPaths,
    showAmbiguousNodes,
    useAdvertPathHints,
    collapseLikelyKnownSiblingRepeaters,
    splitAmbiguousByTraffic,
    chargeStrength,
    letEmDrift,
    particleSpeedMultiplier,
    observationWindowSec,
    pruneStaleNodes,
    pruneStaleMinutes,
    threeD,
    rings,
    foldHandhelds,
    openRelays,
    reducedMotion,
  });

  const { showMoment, playFloods } = data;
  const clock = usePlaybackClock({
    source: played ? source : null,
    ownKey,
    reducedMotion,
    showMoment,
    playFloods,
  });
  const closePlayback = () => {
    setPlaying(false);
    playbackButton.current?.focus({ preventScroll: true });
  };

  const ringLabel = useCallback(
    (hop: number, loose: boolean) =>
      loose ? t('visualizer_ring_loose') : t('visualizer_ring', { count: hop }),
    [t]
  );
  const colors = useSceneColors();
  const roleOf = useMemo(() => {
    // A node that is a contact has the first 12 characters of its key as id.
    const types = new Map(contacts.map((c) => [c.public_key.slice(0, 12).toLowerCase(), c.type]));
    return (node: GraphNode) => roleOfNode(node, types.get(node.id));
  }, [contacts]);
  const { hoveredNodeId, pinnedNodeId, clearActiveNode, focusNode, fit } = useVisualizer3DScene({
    containerRef,
    data,
    colors,
    roleOf,
    autoOrbit,
    threeD,
    reducedMotion,
    // On the rings nothing moves by itself.
    steadyNames: steadyNames && !rings,
    ringLabel,
  });

  const { clearAndReset, heardSinceMs } = data;
  const handleClear = useCallback(() => {
    clearAndReset();
    clearActiveNode();
    fit();
  }, [clearAndReset, clearActiveNode, fit]);

  // Whose view this is, and over which period. The window only counts once
  // the page has packets that old: the list it starts with can be shorter.
  const radio = config?.name || t('visualizer_scope_your_radio');
  const windowFull =
    pruneStaleNodes &&
    (heardSinceMs === null || heardSinceMs <= Date.now() - pruneStaleMinutes * 60_000);
  const leftOutNote = ({ shown, leftOut }: StoredGraph) =>
    t('visualizer_stored_left_out', {
      shown: shown.size - 1,
      total: shown.size - 1 + leftOut,
      count: leftOut,
    });
  let scope: string;
  if (played && source?.span) {
    scope = t('visualizer_playback_scope', {
      radio,
      from: formatSince(source.span.start * 1000),
      to: formatSince((source.span.end - 1) * 1000),
    });
    if (played.leftOut > 0) scope += ` ${leftOutNote(played)}`;
  } else if (stored && period !== 'live') {
    const when = t(PERIOD_PHRASES[period]);
    if (!pairs) {
      scope = t(failed ? 'visualizer_stored_failed' : 'visualizer_stored_loading', { when });
    } else if (!ownKey) scope = t('visualizer_stored_no_radio');
    else if (pairs.length === 0) scope = t('visualizer_stored_empty', { radio, when });
    else if (stored.links.size === 0) {
      scope = t('visualizer_stored_too_strict', { count: minSeen, when });
    } else {
      scope = t('visualizer_stored_scope', { radio, when });
      // A log that starts well inside the period: a new install, or a short retention.
      const first = pairs.reduce((min, pair) => Math.min(min, pair.first_seen), Infinity);
      const { seconds } = STORED_PERIODS[period];
      if (first > Date.now() / 1000 - 0.9 * seconds) {
        scope += ` ${t('visualizer_stored_first', { time: formatSince(first * 1000) })}`;
      }
      if (stored.leftOut > 0) {
        scope += ` ${leftOutNote(stored)}`;
      }
    }
    if (pairs && failed) scope += ` ${t('visualizer_stored_stale')}`;
  } else if (windowFull)
    scope = t('visualizer_scope_window', { radio, minutes: pruneStaleMinutes });
  else if (heardSinceMs === null) scope = t('visualizer_scope_nothing', { radio });
  else scope = t('visualizer_scope_since', { radio, time: formatSince(heardSinceMs) });

  const foldedCount = [...data.folded.values()].reduce((sum, ids) => sum + ids.length, 0);
  if (foldedCount > 0) scope += ` ${t('visualizer_folded_scope', { count: foldedCount })}`;

  const tooltipNodeId = pinnedNodeId ?? hoveredNodeId;

  const { folded, shown } = data;
  const showNode = useCallback(
    (id: string) => {
      const relay = [...folded].find(([, ids]) => ids.includes(id))?.[0];
      if (relay) setOpenRelays((open) => new Set(open).add(relay));
      setPhoneList(false);
      focusNode(id);
    },
    [folded, focusNode]
  );

  // Escape steps out, unless something on top of the page takes it.
  useEffect(() => {
    if (!pinnedNodeId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      clearActiveNode();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pinnedNodeId, clearActiveNode]);

  const activeContact = useMemo(
    () =>
      tooltipNodeId
        ? contacts.find((c) => c.public_key.toLowerCase().startsWith(tooltipNodeId))
        : undefined,
    [contacts, tooltipNodeId]
  );

  const layout = threeD ? '3d' : flatRings ? 'rings' : 'free';
  const setLayout = (next: typeof layout) => {
    setThreeD(next === '3d');
    if (next !== '3d') setFlatRings(next === 'rings');
    fit();
  };

  return (
    <div className="flex h-full w-full flex-col bg-background">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-3 py-1.5">
        <p
          className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground"
          title={t('visualizer_scope_title')}
          data-testid="visualizer-scope"
          aria-live="polite"
        >
          {scope}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex w-full items-center gap-1.5 md:w-auto">
            <NodeFinder getRows={() => meshNodes(shown, folded, contacts)} onPick={showNode} />
            <Button
              variant={listOpen ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={listOpen}
              onClick={() => (phone ? setPhoneList(!listOpen) : setShowList(!listOpen))}
              title={t('visualizer_list_button_title')}
            >
              <Table2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t('visualizer_list_button')}
            </Button>
          </div>
          <SegmentedControl
            aria-label={t('visualizer_period_label')}
            // None is on while another time is played; the choice itself is kept.
            value={(played ? '' : period) as typeof period}
            onValueChange={(next) => {
              setPeriod(next);
              setPlaying(false);
            }}
            options={VISUALIZER_PERIODS.map((value) => ({
              value,
              label: t(PERIOD_LABELS[value]),
              title: t(
                value === 'live' ? 'visualizer_period_live_title' : 'visualizer_period_stored_title'
              ),
            }))}
          />
          <Button
            ref={playbackButton}
            variant={playing ? 'default' : 'outline'}
            size="xs"
            aria-pressed={playing}
            onClick={() => setPlaying((on) => !on)}
            disabled={!ownKey}
            title={t(ownKey ? 'visualizer_playback_button_title' : 'visualizer_stored_no_radio')}
          >
            <History className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('visualizer_playback_button')}
          </Button>
          <SegmentedControl
            aria-label={t('visualizer_layout_label')}
            value={layout}
            onValueChange={setLayout}
            options={[
              {
                value: 'rings',
                label: t('visualizer_layout_rings'),
                title: t('visualizer_layout_rings_title'),
              },
              {
                value: 'free',
                label: t('visualizer_layout_free'),
                title: t('visualizer_layout_free_title'),
              },
              {
                value: '3d',
                label: t('visualizer_3d_switch'),
                title: t('visualizer_layout_3d_title'),
              },
            ]}
          />
          <Button
            variant={foldHandhelds ? 'secondary' : 'outline'}
            size="xs"
            aria-pressed={foldHandhelds}
            onClick={() => {
              setFoldHandhelds((on) => !on);
              setOpenRelays(new Set());
            }}
            title={t('visualizer_fold_title')}
          >
            {t('visualizer_fold_button')}
          </Button>
          <Button variant="outline" size="xs" onClick={fit} title={t('visualizer_fit_title')}>
            <Maximize className="mr-1.5 hidden h-3.5 w-3.5 sm:block" aria-hidden />
            {t('visualizer_fit_button')}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={handleClear}
            disabled={stored !== null}
            title={t(
              stored
                ? 'visualizer_controls_clear_reset_stored_title'
                : 'visualizer_controls_clear_reset_title'
            )}
          >
            <Eraser className="mr-1.5 hidden h-3.5 w-3.5 sm:block" aria-hidden />
            {t('visualizer_controls_clear_reset_button')}
          </Button>
          <Button
            variant={showControls ? 'secondary' : 'outline'}
            size="xs"
            aria-expanded={showControls}
            onClick={() => setShowControls((on) => !on)}
            title={t('visualizer_controls_toggle_title')}
          >
            <SlidersHorizontal className="mr-1.5 hidden h-3.5 w-3.5 sm:block" aria-hidden />
            {t('visualizer_controls_toggle_button')}
          </Button>
        </div>
      </div>
      {played ? (
        <StoredMeshBar
          oneRow
          ages={playbackAges(trail)}
          steps={PLAYBACK_WIDTHS}
          minSeen={minSeen}
          onMinSeen={setMinSeen}
        />
      ) : (
        period !== 'live' && (
          <StoredMeshBar
            ages={STORED_PERIODS[period].ages}
            steps={steps}
            minSeen={minSeen}
            onMinSeen={setMinSeen}
          />
        )
      )}
      {/* Beside the graph, or above it on a phone: never over it. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {showControls && (
          <div className="max-h-[45%] shrink-0 overflow-y-auto border-b border-border md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <VisualizerControls
              colors={colors}
              stored={stored !== null}
              showAmbiguousPaths={showAmbiguousPaths}
              setShowAmbiguousPaths={setShowAmbiguousPaths}
              showAmbiguousNodes={showAmbiguousNodes}
              setShowAmbiguousNodes={setShowAmbiguousNodes}
              useAdvertPathHints={useAdvertPathHints}
              setUseAdvertPathHints={setUseAdvertPathHints}
              collapseLikelyKnownSiblingRepeaters={collapseLikelyKnownSiblingRepeaters}
              setCollapseLikelyKnownSiblingRepeaters={setCollapseLikelyKnownSiblingRepeaters}
              splitAmbiguousByTraffic={splitAmbiguousByTraffic}
              setSplitAmbiguousByTraffic={setSplitAmbiguousByTraffic}
              observationWindowSec={observationWindowSec}
              setObservationWindowSec={setObservationWindowSec}
              pruneStaleNodes={pruneStaleNodes}
              setPruneStaleNodes={setPruneStaleNodes}
              pruneStaleMinutes={pruneStaleMinutes}
              setPruneStaleMinutes={setPruneStaleMinutes}
              threeD={threeD}
              rings={rings}
              onArrangeAgain={data.arrangeAgain}
              reducedMotion={reducedMotion}
              letEmDrift={letEmDrift}
              setLetEmDrift={setLetEmDrift}
              autoOrbit={autoOrbit}
              setAutoOrbit={setAutoOrbit}
              steadyNames={steadyNames}
              setSteadyNames={setSteadyNames}
              chargeStrength={chargeStrength}
              setChargeStrength={setChargeStrength}
              particleSpeedMultiplier={particleSpeedMultiplier}
              setParticleSpeedMultiplier={setParticleSpeedMultiplier}
              nodeCount={data.stats.nodes}
              linkCount={data.stats.links}
              onExpandContract={data.expandContract}
            />
          </div>
        )}
        <div
          className={cn(
            '@container relative min-h-0 min-w-0 flex-1 overflow-hidden',
            phone && listOpen && 'hidden'
          )}
        >
          <div
            ref={containerRef}
            className="absolute inset-0"
            role="img"
            aria-label={t('visualizer_3d_aria_label')}
          />
          {played && source && <NotHeard source={source} store={clock.store} />}
          <VisualizerTooltip
            activeNodeId={tooltipNodeId}
            contact={activeContact}
            canonicalNodes={data.canonicalNodes}
            canonicalNeighborIds={data.canonicalNeighborIds}
            storedNeighbors={stored?.neighbors ?? null}
            renderedNodeIds={data.renderedNodeIds}
            folded={(tooltipNodeId && data.folded.get(tooltipNodeId)) || []}
            isOpen={!!tooltipNodeId && openRelays.has(tooltipNodeId)}
            onToggleOpen={() => {
              if (!tooltipNodeId) return;
              const next = new Set(openRelays);
              if (!next.delete(tooltipNodeId)) next.add(tooltipNodeId);
              setOpenRelays(next);
            }}
            onPick={showNode}
            onClose={clearActiveNode}
          >
            {activeContact && routes && <NodeLinks contact={activeContact} routes={routes} />}
          </VisualizerTooltip>
        </div>
        {listOpen && (
          <div
            className={cn(
              'min-h-0',
              phone ? 'flex-1' : 'w-[min(32rem,50%)] shrink-0 border-l border-border'
            )}
          >
            <NodeList
              shown={shown}
              live={stored === null}
              folded={folded}
              contacts={contacts}
              activeId={pinnedNodeId}
              onPick={showNode}
            />
          </div>
        )}
      </div>
      {playing && (
        <PlaybackBar
          source={source}
          clock={clock}
          hours={playbackHours}
          onHours={setPlaybackHours}
          onRetry={retry}
          onClose={closePlayback}
        />
      )}
    </div>
  );
}
