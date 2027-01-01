import { afterEach, describe, expect, it } from 'vitest';

import { getVisualizerSettings, saveVisualizerSettings } from '../utils/visualizerSettings';

const KEY = 'remoteterm-visualizer-settings';

afterEach(() => localStorage.clear());

describe('how the visualizer opens', () => {
  it('opens flat and at rest, with the graph alone on the page', () => {
    expect(getVisualizerSettings()).toMatchObject({
      rings: true,
      foldHandhelds: true,
      threeD: false,
      letEmDrift: false,
      autoOrbit: false,
      steadyNames: false,
      showControls: false,
      hidePacketFeed: true,
    });
  });

  // As the page wrote it at every visit before the settings had a version: all
  // fields, so an old default looks like a choice.
  const saved = {
    showAmbiguousPaths: false,
    letEmDrift: true,
    autoOrbit: true,
    showControls: true,
    hidePacketFeed: false,
    pruneStaleMinutes: 30,
    chargeStrength: -400,
  };

  it('gives an existing user the new opening once, and keeps the rest', () => {
    localStorage.setItem(KEY, JSON.stringify(saved));
    expect(getVisualizerSettings()).toMatchObject({
      ...saved,
      threeD: false,
      letEmDrift: false,
      showControls: false,
      hidePacketFeed: true,
    });
  });

  it('keeps those three as chosen from then on', () => {
    localStorage.setItem(KEY, JSON.stringify(saved));
    saveVisualizerSettings(getVisualizerSettings()); // the save at the first visit
    const chosen = { letEmDrift: true, showControls: true, hidePacketFeed: false };
    saveVisualizerSettings({ ...getVisualizerSettings(), ...chosen });
    expect(getVisualizerSettings()).toMatchObject(chosen);
  });

  it('keeps the choice to keep names in place', () => {
    saveVisualizerSettings({ ...getVisualizerSettings(), steadyNames: true });
    expect(getVisualizerSettings().steadyNames).toBe(true);
  });

  it('keeps the choice for 3D', () => {
    saveVisualizerSettings({ ...getVisualizerSettings(), threeD: true });
    expect(getVisualizerSettings().threeD).toBe(true);
  });
});
