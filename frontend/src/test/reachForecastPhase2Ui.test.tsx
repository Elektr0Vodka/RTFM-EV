import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';

vi.mock('../api', () => ({
  api: {
    getSettings: vi.fn().mockResolvedValue({}),
    getRadioPresets: vi.fn().mockRejectedValue(new Error('offline')),
  },
}));
vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

import ReachForecastTool from '../reach/ReachForecastTool';
import { ReachRooftop } from '../reach/ReachRooftop';
import { ReachCompareSection } from '../reach/ReachCompareSection';
import { ReachExportSection } from '../reach/ReachExportSection';
import { useReachCompare } from '../reach/useReachCompare';
import { useReachForecastTool } from '../reach/useReachForecastTool';
import { RooftopUnavailableError } from '../reach/rooftop';
import { planAhnGrid } from '../reach/ahnGrid';
import { encodeReachParam, reachParamsJson } from '../reach/shareParams';
import { defaultInputs } from '../reach/studies';
import type { CompareEntry } from '../reach/compare';
import type { TFn } from '../i18n';
import en from '../i18n/locales/en.json';

const NL = { lat: 52.09, lon: 5.12 };
const COLORS = { good: '#22c55e', fair: '#3b82f6', weak: '#f59e0b' };
const t: TFn = (key, params) => {
  const raw = (en as Record<string, unknown>)[key];
  if (typeof raw !== 'string') return key;
  let s: string = raw;
  for (const [k, v] of Object.entries(params ?? {})) s = s.replace(`{${k}}`, String(v));
  return s;
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('rooftop pick', () => {
  it('sets the antenna to roof plus mast and shows where the heights come from', async () => {
    const onHeight = vi.fn();
    const pick = vi
      .fn()
      .mockResolvedValue({ roofM: 20, groundM: 1.3, topM: 21.3, source: 'bag3d' });
    render(<ReachRooftop site={NL} txHeightM={22} onHeight={onHeight} pick={pick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick rooftop' }));
    await waitFor(() => expect(onHeight).toHaveBeenCalledWith(22));
    expect(screen.getByTestId('reach-roof-result')).toHaveTextContent('3D BAG');
    expect(screen.getByTestId('reach-roof-result')).toHaveTextContent('1.3 m above NAP');
    fireEvent.change(screen.getByLabelText('Mast above the roof (m)'), { target: { value: '5' } });
    expect(onHeight).toHaveBeenLastCalledWith(25);
    expect(screen.getByTestId('reach-rooftop')).toHaveTextContent('© 3DBAG by tudelft3d and 3DGI');
  });

  it('is not offered outside the Netherlands and explains a site without AHN', async () => {
    const { container } = render(
      <ReachRooftop site={{ lat: 48.85, lon: 2.35 }} txHeightM={2} onHeight={vi.fn()} />
    );
    expect(container).toBeEmptyDOMElement();
    const pick = vi.fn().mockRejectedValue(new RooftopUnavailableError());
    render(<ReachRooftop site={NL} txHeightM={2} onHeight={vi.fn()} pick={pick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick rooftop' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('only be picked in the Netherlands');
  });
});

function entry(id: string, lonShift: number, loss: number): CompareEntry {
  const plan = planAhnGrid({ lat: NL.lat, lon: NL.lon + lonShift }, 1000);
  const pathLoss = new Float32Array(plan.width * plan.height).fill(loss);
  return { id, label: `Site ${id}`, plan, pathLoss, budgetDb: 0, sourceKind: 'ahn' };
}

describe('compare', () => {
  it('keeps forecasts, switches views and lists the areas of the difference', () => {
    const { result } = renderHook(() => useReachCompare(COLORS, t));
    act(() => result.current.add(entry('a', 0, -12)));
    act(() => result.current.add(entry('b', 0.02, -3)));
    const { rerender } = render(<ReachCompareSection compare={result.current} onAdd={vi.fn()} />);
    expect(screen.getByText('Site a')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Difference' }));
    rerender(<ReachCompareSection compare={result.current} onAdd={vi.fn()} />);
    expect(result.current.view).toBe('difference');
    expect(screen.getByTestId('reach-compare-areas')).toHaveTextContent('Only B reaches');
    expect(screen.getByTestId('reach-compare-areas')).toHaveTextContent('Both reach');
    act(() => result.current.setView('best'));
    rerender(<ReachCompareSection compare={result.current} onAdd={vi.fn()} />);
    expect(screen.getByTestId('reach-compare-areas')).toHaveTextContent('Good (10 dB and up)');
    act(() => result.current.remove('b'));
    rerender(<ReachCompareSection compare={result.current} onAdd={vi.fn()} />);
    // Best of needs two: back to the current forecast.
    expect(result.current.view).toBe('current');
    expect(result.current.shown).toBeNull();
  });
});

describe('export and share', () => {
  it('applies pasted parameters and refuses other text', () => {
    const onPaste = vi.fn();
    const inputs = { ...defaultInputs(null), site: NL };
    render(
      <ReachExportSection
        inputs={inputs}
        exportData={() => null}
        canExport={false}
        onPaste={onPaste}
      />
    );
    expect(screen.getByRole('button', { name: 'GeoJSON' })).toBeDisabled();
    expect(screen.getByTestId('reach-export')).toHaveTextContent("contain the site's position");
    fireEvent.click(screen.getByRole('button', { name: 'Paste parameters' }));
    const box = screen.getByLabelText('Paste parameters');
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onPaste).not.toHaveBeenCalled();
    fireEvent.change(box, {
      target: { value: reachParamsJson({ ...inputs, txHeightM: 31, terrain: 'ahn', radiusKm: 2 }) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onPaste).toHaveBeenCalledWith(
      expect.objectContaining({ txHeightM: 31, terrain: 'ahn', site: { lat: NL.lat, lon: NL.lon } })
    );
  });

  it('opens the tool from a share link once the map is ready, and from a node', () => {
    const value = encodeReachParam({ ...defaultInputs(null), site: NL, txHeightM: 15 })!;
    window.history.replaceState(null, '', `/?reach=${value}#map`);
    const setLineOfSight = vi.fn();
    const { result, rerender } = renderHook(
      ({ ready }) =>
        useReachForecastTool({
          mapRef: createRef(),
          config: null,
          contacts: [],
          signalColors: { bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' },
          lineOfSightOn: false,
          setLineOfSight,
          mapReady: ready,
        }),
      { initialProps: { ready: false } }
    );
    expect(result.current.on).toBe(false);
    rerender({ ready: true });
    expect(result.current.on).toBe(true);
    expect(setLineOfSight).toHaveBeenCalledWith(false);

    window.history.replaceState(null, '', '/#map');
    const second = renderHook(() =>
      useReachForecastTool({
        mapRef: createRef(),
        config: null,
        contacts: [],
        signalColors: { bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' },
        lineOfSightOn: false,
        setLineOfSight,
        mapReady: true,
      })
    );
    expect(second.result.current.on).toBe(false);
    act(() => second.result.current.openAt({ lat: 52, lon: 5, label: 'Node' }));
    expect(second.result.current.on).toBe(true);
  });
});

describe('panel', () => {
  it('offers buildings and trees only in the Netherlands, with radii up to 5 km', () => {
    render(
      <ReachForecastTool
        mapRef={createRef()}
        config={null}
        nodes={[]}
        signalColors={{ bad: '#f59e0b', mid: '#3b82f6', good: '#22c55e' }}
        pickRef={createRef()}
        onClose={vi.fn()}
        initialInputs={{ ...defaultInputs(null), site: { lat: 48.85, lon: 2.35 } }}
      />
    );
    const ahn = screen.getByRole('button', { name: 'Netherlands: buildings and trees' });
    expect(ahn).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Site coordinates'), {
      target: { value: '52.09, 5.12' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Set' }));
    expect(ahn).not.toBeDisabled();
    fireEvent.click(ahn);
    const radius = screen.getByRole('group', { name: 'Radius' });
    expect(radius.textContent).toMatch(/^1\.0\s?km2\.0\s?km5\.0\s?km$/);
    expect(screen.getByTestId('reach-rooftop')).toBeInTheDocument();
    expect(screen.getByTestId('reach-export')).toBeInTheDocument();
  });
});
