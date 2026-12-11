import { afterEach, beforeEach, describe, expect, it, vi, beforeAll } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { ElevationProfile } from '../los/elevation';
import { formatLosDistance, shortDigits } from '../los/format';
import { greatCircleDistanceM, minCheckDistanceM, samplePath, wavelengthM } from '../los/geometry';

const fetchElevationProfile = vi.fn();
vi.mock('../los/elevation', async (orig) => ({
  ...(await orig<typeof import('../los/elevation')>()),
  fetchElevationProfile: (...args: unknown[]) => fetchElevationProfile(...args),
}));
vi.mock('../api', () => ({ api: { getSettings: vi.fn().mockRejectedValue(new Error('x')) } }));
const renderLosCard = vi.fn();
vi.mock('../share/cards/lineOfSightRender', async (orig) => ({
  ...(await orig<typeof import('../share/cards/lineOfSightRender')>()),
  renderLosCard: (...args: unknown[]) => renderLosCard(...args),
}));
vi.mock('../share/shareBrand', () => ({
  loadShareBrand: vi.fn().mockResolvedValue({ name: 'RTFM-EV', icon: null }),
}));
vi.mock('../share/cards/chartCapture', async (orig) => ({
  ...(await orig<typeof import('../share/cards/chartCapture')>()),
  captureChart: () => ({
    width: 600,
    height: 240,
    fullSvg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    baseSvg: null,
    plot: { x: 0, y: 0, w: 600, h: 240 },
    reveal: 'x',
    legend: [],
    background: 'rgb(20, 20, 20)',
    tone: 'dark',
  }),
  loadSvgImage: vi.fn().mockResolvedValue({}),
}));

import { LineOfSightDialog } from '../los/LineOfSightDialog';
import { LineOfSightMapPanel } from '../los/LineOfSightMapPanel';
import type { LosCardText } from '../share/cards/lineOfSightRender';

// The component loads LineOfSightPanel lazily (it brings maplibre/recharts).
// Load it once here, under the hook's own timeout: the first test to render it
// would otherwise spend its own time on the module, which under the full
// parallel suite ran past the test timeout.
beforeAll(async () => {
  await import('../los/LineOfSightPanel');
}, 60_000);

class StubURL extends URL {
  static createObjectURL = () => 'blob:x';
  static revokeObjectURL = () => {};
}

// Richard's two nodes, about 2.2 m apart.
const RICHARD_A = { lat: 52.33528, lon: 5.23696, label: 'NL-AER Richard' };
const RICHARD_B = { lat: 52.33526, lon: 5.23696, label: 'NL-AER Richard 2' };
// Worldwide terrain at z12 near 52.3 N.
const GLOBAL_MPP = 23.4;

function profileFor(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  metresPerPixel: number
): ElevationProfile {
  const points = samplePath(a, b, 128);
  return {
    points,
    elevationsM: points.map(() => -2.5),
    distanceM: greatCircleDistanceM(a, b),
    zoom: 12,
    metresPerPixel,
    source: {
      kind: 'global',
      name: 'DEM: Mapzen / AWS Open Data',
      surface: 'bare',
      fallbackPoints: 0,
      buildings: 0,
      buildingsCapped: false,
    },
  };
}

describe('minCheckDistanceM', () => {
  it('is four pixels of the source, or ten wavelengths when that is longer', () => {
    expect(minCheckDistanceM(GLOBAL_MPP, 869.618)).toBeCloseTo(4 * GLOBAL_MPP, 6);
    // AHN 0.5 m: 2 m of pixels, but ten wavelengths at 869 MHz are about 3.45 m.
    expect(minCheckDistanceM(0.5, 869.618)).toBeCloseTo(10 * wavelengthM(869.618), 6);
    expect(minCheckDistanceM(0.5, 869.618)).toBeCloseTo(3.447, 2);
  });
});

describe('formatLosDistance', () => {
  it('keeps decimals on short distances so axis labels do not repeat', () => {
    const ticks = [0, 0.55, 1.1, 1.65, 2.2].map((m) => formatLosDistance(m, 'metric', 'en'));
    expect(ticks).toEqual(['0m', '0.55m', '1.1m', '1.7m', '2.2m']);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  it('uses the app format from 100 m (or 100 ft) on', () => {
    expect(formatLosDistance(150, 'metric', 'en')).toBe('150m');
    expect(formatLosDistance(4000, 'metric', 'en')).toBe('4.0km');
    expect(formatLosDistance(1, 'imperial', 'en')).toBe('3.3ft');
  });

  it('picks the digits by size', () => {
    expect([0.017, 2.2, 23.4].map(shortDigits)).toEqual([2, 1, 0]);
  });
});

describe('Line of sight on a very short path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    renderLosCard.mockResolvedValue({ png: new Blob(['p'], { type: 'image/png' }) });
    vi.stubGlobal('URL', StubURL);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("shows Too short to check for Richard's 2 m path, also on the share card", async () => {
    fetchElevationProfile.mockResolvedValue(profileFor(RICHARD_A, RICHARD_B, GLOBAL_MPP));
    render(<LineOfSightDialog open onClose={vi.fn()} a={RICHARD_A} b={RICHARD_B} />);
    const verdict = await screen.findByTestId('los-verdict');
    expect(verdict).toHaveTextContent('Too short to check');
    expect(verdict).toHaveTextContent('The ends are 2.2m apart');
    expect(verdict).toHaveTextContent('at least 94m');
    expect(verdict).not.toHaveTextContent('%');
    expect(screen.queryByText(/Clear|Blocked|Fresnel zone obstructed/)).toBeNull();
    // Sample spacing with decimals instead of "0 m".
    expect(screen.getByText(/one sample every 0\.02 m/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(renderLosCard).toHaveBeenCalled());
    const text = renderLosCard.mock.calls[0][2] as LosCardText;
    expect(text.verdict.label).toBe('Too short to check');
    expect(text.verdict.detail).not.toContain('%');
    expect(text.figures[0].value).toBe('2.2m');
  });

  it('gives the normal verdict on a normal path', async () => {
    const b = { lat: 52.37, lon: 5.22, label: 'Tower' };
    fetchElevationProfile.mockResolvedValue(profileFor(RICHARD_A, b, GLOBAL_MPP));
    render(<LineOfSightDialog open onClose={vi.fn()} a={RICHARD_A} b={b} />);
    const verdict = await screen.findByTestId('los-verdict');
    expect(verdict).toHaveTextContent('Fresnel zone obstructed');
    expect(verdict).toHaveTextContent('% of the first Fresnel zone');
    expect(verdict).not.toHaveTextContent('Too short');
  });
  it('offers Share in the map tool panel too', async () => {
    const b = { lat: 52.37, lon: 5.22 };
    fetchElevationProfile.mockResolvedValue(profileFor(RICHARD_A, b, GLOBAL_MPP));
    render(
      <LineOfSightMapPanel
        a={RICHARD_A}
        b={b}
        onWorstPoint={vi.fn()}
        onClear={vi.fn()}
        onClose={vi.fn()}
      />
    );
    await screen.findByTestId('los-verdict');
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    await waitFor(() => expect(renderLosCard).toHaveBeenCalled());
    const text = renderLosCard.mock.calls[0][2] as LosCardText;
    // A point clicked on the map has no name: the card says B.
    expect(text.verdict.label).toBe('Fresnel zone obstructed');
  });
});
