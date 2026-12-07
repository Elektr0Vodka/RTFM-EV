import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const renderLosCard = vi.fn();
vi.mock('../../share/cards/lineOfSightRender', async (orig) => ({
  ...(await orig<typeof import('../../share/cards/lineOfSightRender')>()),
  renderLosCard: (...args: unknown[]) => renderLosCard(...args),
}));
vi.mock('../../share/shareBrand', () => ({
  loadShareBrand: vi.fn().mockResolvedValue({ name: 'RTFM-EV', icon: null }),
}));
// jsdom lays nothing out: hand the panel a chart snapshot and an image.
const captureChart = vi.fn();
vi.mock('../../share/cards/chartCapture', async (orig) => ({
  ...(await orig<typeof import('../../share/cards/chartCapture')>()),
  captureChart: (...args: unknown[]) => captureChart(...args),
  loadSvgImage: vi.fn().mockResolvedValue({}),
}));
// A flat 1 km path: clear with 2 m masts at 869 MHz.
vi.mock('../../los/elevation', async (orig) => ({
  ...(await orig<typeof import('../../los/elevation')>()),
  fetchElevationProfile: vi.fn().mockResolvedValue({
    points: Array.from({ length: 11 }, (_, i) => ({ lat: 52 + i * 0.0009, lon: 5 })),
    elevationsM: Array.from({ length: 11 }, () => 0),
    distanceM: 1000,
    zoom: 12,
    metresPerPixel: 30,
  }),
}));

import { LineOfSightDialog } from '../../los/LineOfSightDialog';
import { LineOfSightPanel } from '../../los/LineOfSightPanel';
import type { LosCardText } from '../../share/cards/lineOfSightRender';

class StubURL extends URL {
  static createObjectURL = () => 'blob:x';
  static revokeObjectURL = () => {};
}

const snap = {
  width: 600,
  height: 240,
  fullSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="240"></svg>',
  baseSvg: null,
  plot: { x: 56, y: 6, w: 536, h: 210 },
  reveal: 'x' as const,
  legend: [],
  background: 'rgb(20, 20, 20)',
  tone: 'dark' as const,
};

const a = { lat: 52, lon: 5, label: 'Alpha' };
const b = { lat: 52.009, lon: 5, label: 'Bravo' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  captureChart.mockReturnValue(snap);
  renderLosCard.mockResolvedValue({ png: new Blob(['p'], { type: 'image/png' }) });
  vi.stubGlobal('URL', StubURL);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function openShare() {
  render(<LineOfSightDialog open onClose={vi.fn()} a={a} b={b} radioFreqMhz={869.618} />);
  const share = await screen.findByRole('button', { name: 'Share' });
  expect(share).toHaveAttribute('title', 'Save this line of sight as an image');
  fireEvent.click(share);
  expect(await screen.findByText('Share as image')).toBeInTheDocument();
  await waitFor(() => expect(renderLosCard).toHaveBeenCalled());
  return renderLosCard.mock.calls[renderLosCard.mock.calls.length - 1][2] as LosCardText;
}

describe('Line of sight share', () => {
  it('puts what the dialog shows on the card', async () => {
    const text = await openShare();
    expect(captureChart).toHaveBeenCalledWith(screen.getByTestId('los-chart'));
    expect(text.kicker).toBe('Line of sight');
    expect(text.title).toBe('From Alpha to Bravo');
    expect(text.ends.map((e) => e.tag)).toEqual(['A', 'B']);
    expect(text.ends[0].text).toMatch(/^Alpha \(52/);
    expect(text.ends[1].text).toMatch(/^Bravo \(52/);
    expect(text.verdict.label).toBe(screen.getByTestId('los-verdict').firstChild?.textContent);
    expect(text.verdict.detail).toMatch(/^Worst point at /);
    expect(text.figures.map((f) => f.label)).toEqual([
      'Distance',
      'Free-space path loss',
      'Antenna A (m)',
      'Antenna B (m)',
      'Frequency (MHz)',
    ]);
    // The same text the dialog shows.
    expect(screen.getByText(text.figures[0].value)).toBeInTheDocument();
    expect(text.figures[0].value).toBe('1.0km');
    expect(text.figures[1].value).toMatch(/ dB$/);
    expect(text.figures[4].value).toBe('869.618');
    expect(text.legend.map((l) => l.label)).toEqual([
      'Ground + earth bulge',
      'Line of sight',
      'First Fresnel zone',
      '60 % of the zone',
      'Earth bulge',
    ]);
    expect(text.legend[2].dash).toEqual([1, 3]);
    expect(text.notes[0]).toMatch(/^k = 4\/3/);
    expect(text.notes[1]).toContain('DEM: Mapzen / AWS Open Data');
  });

  it('leaves the coordinates out when the position is hidden', async () => {
    await openShare();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hide my position' }));
    await waitFor(() => expect(renderLosCard).toHaveBeenCalledTimes(2));
    const text = renderLosCard.mock.calls[1][2] as LosCardText;
    expect(text.ends.map((e) => e.text)).toEqual(['Alpha', 'Bravo']);
  });

  it('shows an error instead of the dialog when there is no chart to capture', async () => {
    captureChart.mockReturnValue(null);
    render(<LineOfSightDialog open onClose={vi.fn()} a={a} b={b} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Share' }));
    expect(screen.queryByText('Share as image')).toBeNull();
    expect(renderLosCard).not.toHaveBeenCalled();
  });

  it('offers no Share in the map panel', async () => {
    render(<LineOfSightPanel a={a} b={b} />);
    expect(await screen.findByTestId('los-verdict')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });
});
