import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setMadeTheme } from '../lib/themes/madeThemes';
import { toHex } from '../lib/themes/pageColors';
import { THEME_SCHEMA } from '../lib/themes/parseTheme';
import { setSavedCvdMode, type Tone } from '../utils/accessibility';
import { contrastRatio, deltaE2000, simulateCvd } from '../utils/cvd/colorMath';
import { MIN_SIMULATED_DE2000 } from '../utils/cvd/palettes';
import { PACKET_TYPE_COLORS } from '../utils/dataPalette';
import { BASEMAP_GROUND, useMapPacketColors } from '../utils/packetMarkColors';
import { applyTheme } from '../utils/theme';

const ID = 'made:map-packets';

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  applyTheme('original');
});
afterEach(() => {
  setSavedCvdMode('off');
  setMadeTheme(ID, null);
  localStorage.clear();
  applyTheme('original');
  vi.unstubAllGlobals();
});

describe('the colours of packets on a map', () => {
  it('are those of the charts on a dark basemap', () => {
    const { result } = renderHook(() => useMapPacketColors('dark'));
    expect(result.current.AD).toBe(toHex(PACKET_TYPE_COLORS.advert));
    expect(result.current['?']).toBe(toHex(PACKET_TYPE_COLORS.unknown));
  });

  it.each(['dark', 'light'] as const)('can be seen and told apart on a %s basemap', (tone) => {
    for (const mode of ['off', 'protan', 'deutan', 'tritan'] as const) {
      setSavedCvdMode(mode);
      const { result, unmount } = renderHook(() => useMapPacketColors(tone));
      const colors = Object.values(result.current);
      for (const color of colors) {
        expect(color).toMatch(/^#[0-9a-f]{6}$/);
        expect(contrastRatio(color, BASEMAP_GROUND[tone])).toBeGreaterThanOrEqual(3);
      }
      if (mode !== 'off') {
        const seen = colors.map((color) => simulateCvd(color, mode));
        seen.forEach((a, i) => {
          for (const b of seen.slice(i + 1)) {
            expect(deltaE2000(a, b)).toBeGreaterThanOrEqual(MIN_SIMULATED_DE2000);
          }
        });
      }
      unmount();
    }
  });

  it('follow a made theme, the colourblind mode and the basemap, and are else the same object', () => {
    const { result, rerender } = renderHook(({ tone }) => useMapPacketColors(tone), {
      initialProps: { tone: 'dark' as Tone },
    });
    const first = result.current;
    rerender({ tone: 'dark' });
    expect(result.current).toBe(first);
    setMadeTheme(ID, {
      format: THEME_SCHEMA.format,
      version: 1,
      name: 'Test',
      variants: { dark: { base: 'original', colors: { 'packet-advert': '#ff88aa' } } },
    });
    act(() => applyTheme(ID));
    expect(result.current.AD).toBe('#ff88aa');
    rerender({ tone: 'light' });
    expect(result.current.AD).not.toBe('#ff88aa');
    rerender({ tone: 'dark' });
    act(() => setSavedCvdMode('deutan'));
    expect(result.current.AD).not.toBe('#ff88aa');
  });
});
