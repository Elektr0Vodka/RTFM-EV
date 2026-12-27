import { afterEach, describe, expect, it } from 'vitest';

import { getVisualizerSettings, saveVisualizerSettings } from '../utils/visualizerSettings';

const KEY = 'remoteterm-visualizer-settings';

afterEach(() => localStorage.clear());

describe('how the visualizer opens', () => {
  it('opens flat and at rest, with the graph alone on the page', () => {
    expect(getVisualizerSettings()).toMatchObject({
      threeD: false,
      letEmDrift: false,
      autoOrbit: false,
      showControls: false,
      hidePacketFeed: true,
    });
  });

  it('keeps what an existing user has saved, and opens flat as nobody chose that before', () => {
    // As written before the 2D/3D switch existed.
    const saved = {
      letEmDrift: true,
      autoOrbit: true,
      showControls: true,
      hidePacketFeed: false,
      pruneStaleMinutes: 30,
    };
    localStorage.setItem(KEY, JSON.stringify(saved));
    expect(getVisualizerSettings()).toMatchObject({ ...saved, threeD: false });
  });

  it('keeps the choice for 3D', () => {
    saveVisualizerSettings({ ...getVisualizerSettings(), threeD: true });
    expect(getVisualizerSettings().threeD).toBe(true);
  });
});
