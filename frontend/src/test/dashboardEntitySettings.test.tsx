import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCardDefinition } from '../components/dashboards/cardRegistry';

const REP = 'ab'.repeat(32);
const COMP = 'cd'.repeat(32);

let contactList: { public_key: string; name: string | null; type: number; last_seen: number }[];
let fetchMock: ReturnType<typeof vi.fn>;

function route(url: string): unknown {
  if (url.includes('/contacts?')) return contactList;
  if (url.includes('/repeater/telemetry-history')) return [];
  if (url.includes('/telemetry-history')) {
    return [
      {
        timestamp: 1,
        data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: 21 }] },
      },
    ];
  }
  if (url.includes('/snmp/history')) return [];
  throw new Error(`unrouted ${url}`);
}

beforeEach(() => {
  contactList = [
    { public_key: REP, name: 'Repeater North', type: 2, last_seen: 1 },
    { public_key: COMP, name: 'Companion', type: 1, last_seen: 1 },
  ];
  fetchMock = vi.fn(
    async (input: RequestInfo | URL) =>
      new Response(JSON.stringify(route(String(input))), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderSettings(type: string, config: Record<string, unknown>) {
  const Settings = getCardDefinition(type)!.Settings!;
  const onChange = vi.fn();
  render(<Settings config={config} onChange={onChange} />);
  return onChange;
}

const base = { node: null, metric: null, label: '' };

describe('entity card settings', () => {
  it('every entity card has settings', () => {
    for (const type of ['entity.value', 'entity.gauge', 'entity.graph', 'entity.status']) {
      expect(getCardDefinition(type)?.Settings).toBeTruthy();
    }
  });

  it('finds a node by name and picks it with its name as hint', async () => {
    const onChange = renderSettings('entity.value', base);
    await screen.findAllByTestId('node-picker-option');
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'rep' } });
    const rows = screen.getAllByTestId('node-picker-option');
    expect(rows).toHaveLength(1);
    fireEvent.click(within(rows[0]).getByText('Repeater North'));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ node: { public_key: REP, name_hint: 'Repeater North' } })
    );
  });

  it('finds a node by key prefix', async () => {
    renderSettings('entity.value', base);
    await screen.findAllByTestId('node-picker-option');
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'cdcd' } });
    const rows = screen.getAllByTestId('node-picker-option');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getByText('cdcdcdcd')).toBeInTheDocument();
  });

  it('shows at most 50 nodes and says there are more', async () => {
    contactList = Array.from({ length: 60 }, (_, i) => ({
      public_key: i.toString(16).padStart(2, '0').repeat(32),
      name: `Node ${i}`,
      type: 1,
      last_seen: 1,
    }));
    renderSettings('entity.value', base);
    await screen.findAllByTestId('node-picker-option');
    expect(screen.getAllByTestId('node-picker-option')).toHaveLength(50);
    expect(screen.getByText(/Showing 50 of 60/)).toBeInTheDocument();
  });

  it('starts the search with the name hint of an unknown node', async () => {
    renderSettings('entity.value', {
      ...base,
      node: { public_key: 'ef'.repeat(32), name_hint: 'Far away' },
    });
    expect(await screen.findByText('Node not known on this install: Far away')).toBeInTheDocument();
    expect(screen.getByLabelText('Search nodes')).toHaveValue('Far away');
  });

  it('refreshes a stale name hint without any edit, so Apply stores it', async () => {
    const onChange = renderSettings('entity.value', {
      ...base,
      node: { public_key: REP, name_hint: 'Old name' },
    });
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ node: { public_key: REP, name_hint: 'Repeater North' } })
      )
    );
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('leaves the hint of an unknown node or a current hint alone', async () => {
    const onChange = renderSettings('entity.value', {
      ...base,
      node: { public_key: 'ef'.repeat(32), name_hint: 'Far away' },
    });
    await screen.findByText('Node not known on this install: Far away');
    cleanup();
    const onChange2 = renderSettings('entity.value', {
      ...base,
      node: { public_key: REP, name_hint: 'Repeater North' },
    });
    await screen.findAllByTestId('node-picker-option');
    expect(onChange).not.toHaveBeenCalled();
    expect(onChange2).not.toHaveBeenCalled();
  });

  it('offers stored LPP channels and the repeater metrics for a repeater', async () => {
    renderSettings('entity.value', {
      ...base,
      node: { public_key: REP, name_hint: 'Repeater North' },
    });
    expect(await screen.findByRole('option', { name: 'Temperature (ch 1)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Battery' })).toBeInTheDocument();
  });

  it('only reads stored data while picking', async () => {
    renderSettings('entity.value', {
      ...base,
      node: { public_key: REP, name_hint: 'Repeater North' },
    });
    await screen.findByRole('option', { name: 'Temperature (ch 1)' });
    for (const call of fetchMock.mock.calls) {
      expect((call[1] as RequestInit | undefined)?.method ?? 'GET').toBe('GET');
    }
  });

  it('picks the own radio', async () => {
    const onChange = renderSettings('entity.value', base);
    fireEvent.click(screen.getByRole('button', { name: 'Own radio' }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ node: null }));
  });

  it('chooses a metric', async () => {
    const onChange = renderSettings('entity.value', {
      ...base,
      node: { public_key: REP, name_hint: 'Repeater North' },
    });
    await screen.findByRole('option', { name: 'Temperature (ch 1)' });
    fireEvent.change(screen.getByLabelText('Metric'), {
      target: { value: 'contact_telemetry:temperature:1' },
    });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        metric: { source: 'contact_telemetry', key: 'temperature', channel: 1 },
      })
    );
  });

  it('gauge: clearing min stores null', () => {
    const onChange = renderSettings('entity.gauge', { ...base, min: 3, max: 5 });
    fireEvent.change(screen.getByLabelText('Minimum'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ min: null, max: 5 }));
  });

  it('status: sets warn below and stale minutes', () => {
    const onChange = renderSettings('entity.status', base);
    fireEvent.change(screen.getByLabelText('Warn below'), { target: { value: '3.5' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ warn_below: 3.5 }));
    fireEvent.change(screen.getByLabelText('Stale after (minutes)'), { target: { value: '30' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ stale_after_minutes: 30 }));
  });

  it('graph: following the dashboard stores null', () => {
    const onChange = renderSettings('entity.graph', { ...base, time_range: '7d' });
    fireEvent.change(screen.getByLabelText('Time range'), { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ time_range: null }));
  });
});
