import { afterEach, describe, expect, it, vi } from 'vitest';

import { getVisualizerSettings, saveVisualizerSettings } from '../utils/visualizerSettings';

function screenIs(phone: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone, media: query }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('visualizer controls default', () => {
  it('starts closed on a phone, where the panels cover the graph', () => {
    screenIs(true);
    expect(getVisualizerSettings().showControls).toBe(false);
  });

  it('starts open on a wider screen', () => {
    screenIs(false);
    expect(getVisualizerSettings().showControls).toBe(true);
  });

  it('keeps what the user chose', () => {
    screenIs(true);
    saveVisualizerSettings({ ...getVisualizerSettings(), showControls: true });
    expect(getVisualizerSettings().showControls).toBe(true);
  });
});
