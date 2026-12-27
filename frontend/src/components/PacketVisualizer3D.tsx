import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Maximize, SlidersHorizontal } from 'lucide-react';

import { api } from '../api';
import type { Contact, ContactAdvertPathSummary, RadioConfig, RawPacket } from '../types';
import { formatDateTime } from '../utils/dateTimeFormat';
import { useReducedMotion } from '../utils/a11y';
import { getVisualizerSettings, saveVisualizerSettings } from '../utils/visualizerSettings';
import { VisualizerControls } from './visualizer/VisualizerControls';
import { VisualizerTooltip } from './visualizer/VisualizerTooltip';
import { useVisualizerData3D } from './visualizer/useVisualizerData3D';
import { useVisualizer3DScene } from './visualizer/useVisualizer3DScene';
import { useT } from '../i18n';
import { Button } from './ui/button';

interface PacketVisualizer3DProps {
  packets: RawPacket[];
  contacts: Contact[];
  config: RadioConfig | null;
}

/** "14:32", with the day in front when that was not today. */
function formatSince(ms: number): string {
  const today = new Date(ms).toDateString() === new Date().toDateString();
  return formatDateTime(ms, {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PacketVisualizer3D({ packets, contacts, config }: PacketVisualizer3DProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement>(null);

  const [savedSettings] = useState(getVisualizerSettings);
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
  const reducedMotion = useReducedMotion();
  const [letEmDrift, setLetEmDrift] = useState(savedSettings.letEmDrift);
  const [particleSpeedMultiplier, setParticleSpeedMultiplier] = useState(
    savedSettings.particleSpeedMultiplier
  );
  const [showControls, setShowControls] = useState(savedSettings.showControls);
  const [autoOrbit, setAutoOrbit] = useState(savedSettings.autoOrbit);
  const [pruneStaleNodes, setPruneStaleNodes] = useState(savedSettings.pruneStaleNodes);
  const [pruneStaleMinutes, setPruneStaleMinutes] = useState(savedSettings.pruneStaleMinutes);
  const [repeaterAdvertPaths, setRepeaterAdvertPaths] = useState<ContactAdvertPathSummary[]>([]);

  useEffect(() => {
    saveVisualizerSettings({
      ...getVisualizerSettings(),
      showAmbiguousPaths,
      showAmbiguousNodes,
      useAdvertPathHints,
      collapseLikelyKnownSiblingRepeaters,
      splitAmbiguousByTraffic,
      chargeStrength,
      observationWindowSec,
      threeD,
      letEmDrift,
      particleSpeedMultiplier,
      pruneStaleNodes,
      pruneStaleMinutes,
      autoOrbit,
      showControls,
    });
  }, [
    showAmbiguousPaths,
    showAmbiguousNodes,
    useAdvertPathHints,
    collapseLikelyKnownSiblingRepeaters,
    splitAmbiguousByTraffic,
    chargeStrength,
    observationWindowSec,
    threeD,
    letEmDrift,
    particleSpeedMultiplier,
    pruneStaleNodes,
    pruneStaleMinutes,
    autoOrbit,
    showControls,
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

  const data = useVisualizerData3D({
    packets,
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
    reducedMotion,
  });

  const { hoveredNodeId, pinnedNodeId, clearActiveNode, fit } = useVisualizer3DScene({
    containerRef,
    data,
    autoOrbit,
    threeD,
    reducedMotion,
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
  let scope: string;
  if (windowFull) scope = t('visualizer_scope_window', { radio, minutes: pruneStaleMinutes });
  else if (heardSinceMs === null) scope = t('visualizer_scope_nothing', { radio });
  else scope = t('visualizer_scope_since', { radio, time: formatSince(heardSinceMs) });

  const tooltipNodeId = pinnedNodeId ?? hoveredNodeId;

  return (
    <div className="flex h-full w-full flex-col bg-background">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border px-3 py-1.5">
        <p
          className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground"
          title={t('visualizer_scope_title')}
          data-testid="visualizer-scope"
        >
          {scope}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant={threeD ? 'secondary' : 'outline'}
            size="xs"
            aria-pressed={threeD}
            onClick={() => setThreeD((on) => !on)}
            title={t('visualizer_3d_switch_title')}
          >
            {t('visualizer_3d_switch')}
          </Button>
          <Button variant="outline" size="xs" onClick={fit} title={t('visualizer_fit_title')}>
            <Maximize className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('visualizer_fit_button')}
          </Button>
          <Button
            variant="outline"
            size="xs"
            onClick={handleClear}
            title={t('visualizer_controls_clear_reset_title')}
          >
            <Eraser className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('visualizer_controls_clear_reset_button')}
          </Button>
          <Button
            variant={showControls ? 'secondary' : 'outline'}
            size="xs"
            aria-expanded={showControls}
            onClick={() => setShowControls((on) => !on)}
            title={t('visualizer_controls_toggle_title')}
          >
            <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            {t('visualizer_controls_toggle_button')}
          </Button>
        </div>
      </div>
      {/* Beside the graph, or above it on a phone: never over it. */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {showControls && (
          <div className="max-h-[45%] shrink-0 overflow-y-auto border-b border-border md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <VisualizerControls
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
              reducedMotion={reducedMotion}
              letEmDrift={letEmDrift}
              setLetEmDrift={setLetEmDrift}
              autoOrbit={autoOrbit}
              setAutoOrbit={setAutoOrbit}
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
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          <div
            ref={containerRef}
            className="absolute inset-0"
            role="img"
            aria-label={t('visualizer_3d_aria_label')}
          />
          <VisualizerTooltip
            activeNodeId={tooltipNodeId}
            canonicalNodes={data.canonicalNodes}
            canonicalNeighborIds={data.canonicalNeighborIds}
            renderedNodeIds={data.renderedNodeIds}
            onClose={clearActiveNode}
          />
        </div>
      </div>
    </div>
  );
}
