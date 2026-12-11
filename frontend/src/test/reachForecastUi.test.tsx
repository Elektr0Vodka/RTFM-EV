import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';

vi.mock('../api', () => ({
  api: {
    getSettings: vi.fn().mockResolvedValue({}),
    getRadioPresets: vi.fn().mockRejectedValue(new Error('offline')),
  },
}));
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

import { confirmMock } from './confirmMock';
import ReachForecastTool, { parseLatLon } from '../reach/ReachForecastTool';
import { useReachForecastTool } from '../reach/useReachForecastTool';
import { defaultInputs, deleteStudy, loadStudies, saveStudy, STUDIES_KEY } from '../reach/studies';
import { sweepInputsValid, sweepKey } from '../reach/useReachForecast';
import { buildReachCardModel, type ReachCardInput } from '../share/cards/reachForecast';
import type { RadioConfig } from '../types';

function memoryStore() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
  };
}

const CONFIG = {
  name: 'Base',
  lat: 51.5,
  lon: 4.2,
  tx_power: 20,
  radio: { freq: 869.618, bw: 62.5, sf: 7, cr: 5 },
} as unknown as RadioConfig;

describe('inputs and studies', () => {
  it('prefills from the connected radio, gains at 0 dBi, radius 10 km', () => {
    const inp = defaultInputs(CONFIG);
    expect(inp).toMatchObject({ freqMhz: 869.618, bwKhz: 62.5, sf: 7, cr: 5, txPowerDbm: 20 });
    expect(inp.txGainDbi).toBe(0);
    expect(inp.rxGainDbi).toBe(0);
    expect(inp.radiusKm).toBe(10);
    expect(defaultInputs(null).sf).toBe(8);
  });

  it('saves, replaces by name, loads and deletes studies; skips broken entries', () => {
    const store = memoryStore();
    const inputs = { ...defaultInputs(CONFIG), site: { lat: 52, lon: 5 } };
    expect(saveStudy('  ', inputs, store)).toBeNull();
    saveStudy('Mast', inputs, store, 1);
    saveStudy('Roof', { ...inputs, txHeightM: 9 }, store, 2);
    saveStudy('Mast', { ...inputs, txHeightM: 30 }, store, 3);
    const list = loadStudies(store);
    expect(list.map((s) => s.name)).toEqual(['Mast', 'Roof']);
    expect(list[0].inputs.txHeightM).toBe(30);
    const left = deleteStudy(list[0].id, store);
    expect(left.map((s) => s.name)).toEqual(['Roof']);
    store.setItem(
      STUDIES_KEY,
      JSON.stringify([{ id: 'x', name: 'bad', inputs: { sf: 'eight' } }, left[0]])
    );
    expect(loadStudies(store).map((s) => s.name)).toEqual(['Roof']);
    store.setItem(STUDIES_KEY, 'not json');
    expect(loadStudies(store)).toEqual([]);
  });

  it('only site, heights, frequency and radius start a new sweep', () => {
    const a = { ...defaultInputs(CONFIG), site: { lat: 52, lon: 5 } };
    expect(sweepKey({ ...a, txPowerDbm: 30, sf: 12, bwKhz: 250, txGainDbi: 5 })).toBe(sweepKey(a));
    expect(sweepKey({ ...a, txHeightM: 9 })).not.toBe(sweepKey(a));
    expect(sweepKey({ ...a, freqMhz: 433 })).not.toBe(sweepKey(a));
    expect(sweepKey({ ...a, radiusKm: 25 })).not.toBe(sweepKey(a));
    expect(sweepInputsValid(a)).toBe(true);
    expect(sweepInputsValid({ ...a, radiusKm: 51 })).toBe(false);
    expect(sweepInputsValid({ ...a, site: null })).toBe(false);
  });

  it('parses typed coordinates', () => {
    expect(parseLatLon('52.1, 5.2')).toEqual({ lat: 52.1, lon: 5.2 });
    expect(parseLatLon('52.1 5.2')).toEqual({ lat: 52.1, lon: 5.2 });
    expect(parseLatLon('91, 5')).toBeNull();
    expect(parseLatLon('abc')).toBeNull();
  });
});

describe('share card model', () => {
  const input: ReachCardInput = {
    rgba: new Uint8ClampedArray(16),
    width: 2,
    height: 2,
    corners: [
      [4.9, 52.1],
      [5.1, 52.1],
      [5.1, 51.9],
      [4.9, 51.9],
    ],
    siteFrac: { x: 0.5, y: 0.5 },
    site: { lat: 52, lon: 5 },
    siteLabel: 'Mast',
    siteCoords: '52.0000, 5.0000',
    bands: [],
    settingsLine: 'SF8 / 62.5 kHz',
    figures: [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: 'x' })),
    note: 'n',
    terrainCredit: 'DEM',
  };

  it('shows the site and its box when the position is not hidden', () => {
    const m = buildReachCardModel(input, false, 'Hidden');
    expect(m.title).toBe('Mast (52.0000, 5.0000)');
    expect(m.box).toEqual({ nw: { lat: 52.1, lon: 4.9 }, se: { lat: 51.9, lon: 5.1 } });
    expect(m.figures).toHaveLength(4);
  });

  it('drops name, coordinates and box when the position is hidden', () => {
    const m = buildReachCardModel(input, true, 'Hidden');
    expect(m.title).toBe('Hidden');
    expect(m.box).toBeNull();
    expect(m.site).toBeNull();
    expect(JSON.stringify(m)).not.toContain('52.0000');
  });
});

describe('map tool', () => {
  it('turns Line of sight off when switched on, and goes off when Line of sight comes on', () => {
    const setLineOfSight = vi.fn();
    const { result, rerender } = renderHook(
      ({ los }) =>
        useReachForecastTool({
          mapRef: createRef(),
          config: CONFIG,
          contacts: [],
          signalColors: { bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' },
          lineOfSightOn: los,
          setLineOfSight,
        }),
      { initialProps: { los: true } }
    );
    act(() => result.current.toggle.onClick());
    expect(setLineOfSight).toHaveBeenCalledWith(false);
    rerender({ los: false });
    expect(result.current.on).toBe(true);
    expect(result.current.pickContact(undefined)).toBe(true);
    rerender({ los: true });
    expect(result.current.on).toBe(false);
    expect(result.current.pickContact(undefined)).toBe(false);
  });

  beforeEach(() => {
    localStorage.removeItem(STUDIES_KEY);
    confirmMock.mockReset().mockResolvedValue(true);
  });

  function renderTool() {
    const pickRef = createRef<((s: { lat: number; lon: number; label?: string }) => void) | null>();
    render(
      <ReachForecastTool
        mapRef={createRef()}
        config={CONFIG}
        nodes={[{ id: 'k1', name: 'Hilltop', lat: 51.6, lon: 4.3 }]}
        signalColors={{ bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' }}
        pickRef={pickRef}
        onClose={vi.fn()}
      />
    );
    return pickRef;
  }

  it('shows the legend with the sensitivity and the terrain-only statement', () => {
    renderTool();
    const legend = screen.getByTestId('reach-legend');
    expect(legend).toHaveTextContent('Good');
    expect(legend).toHaveTextContent('Fair');
    expect(legend).toHaveTextContent('Weak');
    expect(legend).toHaveTextContent('-127.5 dBm at SF7 / 62.5 kHz');
    expect(legend).toHaveTextContent('no buildings or trees');
  });

  it('sets the site from typed coordinates, a node search, my radio and a node click', async () => {
    const pickRef = renderTool();
    fireEvent.change(screen.getByLabelText('Site coordinates'), { target: { value: '52.5, 6.1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(screen.getByTestId('reach-site-text')).toHaveTextContent('52.5');
    fireEvent.change(screen.getByLabelText('Find a node'), { target: { value: 'hill' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hilltop' }));
    expect(screen.getByTestId('reach-site-text')).toHaveTextContent('Hilltop');
    fireEvent.click(screen.getByRole('button', { name: 'My radio' }));
    expect(screen.getByTestId('reach-site-text')).toHaveTextContent('Base');
    act(() => pickRef.current?.({ lat: 50, lon: 4, label: 'Clicked' }));
    expect(screen.getByTestId('reach-site-text')).toHaveTextContent('Clicked');
  });

  it('a preset sets the radio fields; power changes do not need a site', () => {
    renderTool();
    fireEvent.change(screen.getByLabelText('Preset'), {
      target: { value: 'Netherlands (Limburg)' },
    });
    expect(screen.getByTestId('reach-legend')).toHaveTextContent('-130 dBm at SF8 / 62.5 kHz');
  });

  it('saves, loads and deletes a study in this browser', async () => {
    renderTool();
    fireEvent.change(screen.getByLabelText('Site antenna above ground (m)'), {
      target: { value: '12' },
    });
    fireEvent.change(screen.getByLabelText('Study name'), { target: { value: 'Tower' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByText('Tower')).toBeInTheDocument();
    expect(loadStudies()[0].inputs.txHeightM).toBe(12);
    fireEvent.change(screen.getByLabelText('Site antenna above ground (m)'), {
      target: { value: '3' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Load' }));
    expect(screen.getByLabelText('Site antenna above ground (m)')).toHaveValue(12);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText('Tower')).not.toBeInTheDocument());
    expect(loadStudies()).toEqual([]);
  });
});
