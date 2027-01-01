const VISUALIZER_SETTINGS_KEY = 'remoteterm-visualizer-settings';
/** 2: the page opens with the graph alone, at rest. Before it nothing was written. */
const VISUALIZER_SETTINGS_VERSION = 2;

export type StoredPeriod = '1h' | '24h' | '7d' | '30d';
/** `live`: the packets this page has. The others: the link log of the server. */
export type VisualizerPeriod = 'live' | StoredPeriod;
export const VISUALIZER_PERIODS: readonly VisualizerPeriod[] = ['live', '1h', '24h', '7d', '30d'];

export interface VisualizerSettings {
  period: VisualizerPeriod;
  /** Draw a stored link only when at least this many packets used it. */
  minSeen: number;
  showAmbiguousPaths: boolean;
  showAmbiguousNodes: boolean;
  useAdvertPathHints: boolean;
  collapseLikelyKnownSiblingRepeaters: boolean;
  splitAmbiguousByTraffic: boolean;
  chargeStrength: number;
  observationWindowSec: number;
  /** false: flat, seen from above. */
  threeD: boolean;
  /** Flat only: every node on the ring of its number of hops, or the layout that moves. */
  rings: boolean;
  /** Handhelds that hang on one relay are a number at that relay. */
  foldHandhelds: boolean;
  letEmDrift: boolean;
  particleSpeedMultiplier: number;
  pruneStaleNodes: boolean;
  pruneStaleMinutes: number;
  autoOrbit: boolean;
  /** Free and 3D: every name stays under its node, also where it covers another. */
  steadyNames: boolean;
  showControls: boolean;
  /** The list of nodes beside the graph. */
  showList: boolean;
  hidePacketFeed: boolean;
}

const VISUALIZER_DEFAULTS: VisualizerSettings = {
  period: 'live',
  minSeen: 1,
  showAmbiguousPaths: true,
  showAmbiguousNodes: false,
  useAdvertPathHints: true,
  collapseLikelyKnownSiblingRepeaters: true,
  splitAmbiguousByTraffic: true,
  chargeStrength: -200,
  observationWindowSec: 15,
  threeD: false,
  rings: true,
  foldHandhelds: true,
  letEmDrift: false,
  particleSpeedMultiplier: 2,
  pruneStaleNodes: true,
  pruneStaleMinutes: 5,
  autoOrbit: false,
  steadyNames: false,
  showControls: false,
  showList: false,
  hidePacketFeed: true,
};

export function getVisualizerSettings(): VisualizerSettings {
  try {
    const raw = localStorage.getItem(VISUALIZER_SETTINGS_KEY);
    if (!raw) return { ...VISUALIZER_DEFAULTS };
    const parsed = JSON.parse(raw) as Partial<VisualizerSettings> & { version?: number };
    if (parsed.version === undefined) {
      // The page always wrote every field, so these three say nothing about a
      // choice when they equal the old default. The next save sets the version.
      if (parsed.letEmDrift === true) delete parsed.letEmDrift;
      if (parsed.showControls === true) delete parsed.showControls;
      if (parsed.hidePacketFeed === false) delete parsed.hidePacketFeed;
    }
    return {
      period: VISUALIZER_PERIODS.includes(parsed.period as VisualizerPeriod)
        ? (parsed.period as VisualizerPeriod)
        : VISUALIZER_DEFAULTS.period,
      minSeen:
        typeof parsed.minSeen === 'number' && parsed.minSeen >= 1
          ? parsed.minSeen
          : VISUALIZER_DEFAULTS.minSeen,
      showAmbiguousPaths:
        typeof parsed.showAmbiguousPaths === 'boolean'
          ? parsed.showAmbiguousPaths
          : VISUALIZER_DEFAULTS.showAmbiguousPaths,
      showAmbiguousNodes:
        typeof parsed.showAmbiguousNodes === 'boolean'
          ? parsed.showAmbiguousNodes
          : VISUALIZER_DEFAULTS.showAmbiguousNodes,
      useAdvertPathHints:
        typeof parsed.useAdvertPathHints === 'boolean'
          ? parsed.useAdvertPathHints
          : VISUALIZER_DEFAULTS.useAdvertPathHints,
      collapseLikelyKnownSiblingRepeaters:
        typeof parsed.collapseLikelyKnownSiblingRepeaters === 'boolean'
          ? parsed.collapseLikelyKnownSiblingRepeaters
          : VISUALIZER_DEFAULTS.collapseLikelyKnownSiblingRepeaters,
      splitAmbiguousByTraffic:
        typeof parsed.splitAmbiguousByTraffic === 'boolean'
          ? parsed.splitAmbiguousByTraffic
          : VISUALIZER_DEFAULTS.splitAmbiguousByTraffic,
      chargeStrength:
        typeof parsed.chargeStrength === 'number'
          ? parsed.chargeStrength
          : VISUALIZER_DEFAULTS.chargeStrength,
      observationWindowSec:
        typeof parsed.observationWindowSec === 'number'
          ? parsed.observationWindowSec
          : VISUALIZER_DEFAULTS.observationWindowSec,
      threeD: typeof parsed.threeD === 'boolean' ? parsed.threeD : VISUALIZER_DEFAULTS.threeD,
      rings: typeof parsed.rings === 'boolean' ? parsed.rings : VISUALIZER_DEFAULTS.rings,
      foldHandhelds:
        typeof parsed.foldHandhelds === 'boolean'
          ? parsed.foldHandhelds
          : VISUALIZER_DEFAULTS.foldHandhelds,
      letEmDrift:
        typeof parsed.letEmDrift === 'boolean' ? parsed.letEmDrift : VISUALIZER_DEFAULTS.letEmDrift,
      particleSpeedMultiplier:
        typeof parsed.particleSpeedMultiplier === 'number'
          ? parsed.particleSpeedMultiplier
          : VISUALIZER_DEFAULTS.particleSpeedMultiplier,
      pruneStaleNodes:
        typeof parsed.pruneStaleNodes === 'boolean'
          ? parsed.pruneStaleNodes
          : VISUALIZER_DEFAULTS.pruneStaleNodes,
      pruneStaleMinutes:
        typeof parsed.pruneStaleMinutes === 'number' && parsed.pruneStaleMinutes >= 1
          ? parsed.pruneStaleMinutes
          : VISUALIZER_DEFAULTS.pruneStaleMinutes,
      autoOrbit:
        typeof parsed.autoOrbit === 'boolean' ? parsed.autoOrbit : VISUALIZER_DEFAULTS.autoOrbit,
      steadyNames:
        typeof parsed.steadyNames === 'boolean'
          ? parsed.steadyNames
          : VISUALIZER_DEFAULTS.steadyNames,
      showControls:
        typeof parsed.showControls === 'boolean'
          ? parsed.showControls
          : VISUALIZER_DEFAULTS.showControls,
      showList:
        typeof parsed.showList === 'boolean' ? parsed.showList : VISUALIZER_DEFAULTS.showList,
      hidePacketFeed:
        typeof parsed.hidePacketFeed === 'boolean'
          ? parsed.hidePacketFeed
          : VISUALIZER_DEFAULTS.hidePacketFeed,
    };
  } catch {
    return { ...VISUALIZER_DEFAULTS };
  }
}

export function saveVisualizerSettings(settings: VisualizerSettings): void {
  try {
    localStorage.setItem(
      VISUALIZER_SETTINGS_KEY,
      JSON.stringify({ ...settings, version: VISUALIZER_SETTINGS_VERSION })
    );
  } catch {
    // localStorage may be unavailable
  }
}
