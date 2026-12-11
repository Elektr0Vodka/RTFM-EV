import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contact, PaneState, RepeaterNeighborsResponse } from '../types';

const { repeaterNeighborHistory } = vi.hoisted(() => ({ repeaterNeighborHistory: vi.fn() }));
vi.mock('../api', () => ({ api: { repeaterNeighborHistory } }));
vi.mock('../components/NeighborsMiniMap', () => ({
  NeighborsMiniMap: ({ neighbors }: { neighbors: unknown[] }) => (
    <div data-testid="mini-map">{neighbors.length} on map</div>
  ),
}));
vi.mock('../components/repeater/NeighborSignalDetailChart', () => ({
  NeighborSignalDetailChart: ({ name }: { name: string }) => (
    <div data-testid="detail-chart">{name}</div>
  ),
}));

import { NeighborsPane } from '../components/repeater/RepeaterNeighborsPane';

const idle: PaneState = { loading: false, attempt: 0, error: null };

function contact(key: string, name: string, lat: number | null, lon: number | null): Contact {
  return { public_key: key, name, type: 2, lat, lon } as Contact;
}

const repeater = contact('ff'.repeat(32), 'Hill', 52.0, 5.0);
const near = contact('aa11bb'.padEnd(64, '0'), 'Near', 52.01, 5.0);
const far = contact('cc22dd'.padEnd(64, '0'), 'Far', 52.5, 5.5);

const data: RepeaterNeighborsResponse = {
  neighbors: [
    { pubkey_prefix: 'aa11bb', name: null, snr: 9.5, last_heard_seconds: 30 },
    { pubkey_prefix: 'cc22dd', name: null, snr: -3, last_heard_seconds: 7200 },
    { pubkey_prefix: 'ee33ff', name: 'Unknown', snr: 2, last_heard_seconds: 600 },
  ],
};

function renderPane(over: Partial<React.ComponentProps<typeof NeighborsPane>> = {}) {
  const props: React.ComponentProps<typeof NeighborsPane> = {
    data,
    state: idle,
    onRefresh: vi.fn(),
    repeaterContact: repeater,
    contacts: [near, far],
    nodeInfo: null,
    nodeInfoState: idle,
    repeaterName: 'Hill',
    ...over,
  };
  return { props, ...render(<NeighborsPane {...props} />) };
}

function rowNames() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((r) => within(r).getAllByRole('cell')[0].textContent ?? '');
}

beforeEach(() => {
  repeaterNeighborHistory.mockReset().mockResolvedValue({ neighbors: [] });
});

describe('NeighborsPane', () => {
  it('shows a placeholder before anything was fetched', () => {
    renderPane({ data: null });
    expect(screen.getByText('Neighbors')).toBeInTheDocument();
    expect(screen.getByText('<not fetched>')).toBeInTheDocument();
  });

  it('lists neighbours with contact names, SNR and age, strongest signal first', async () => {
    renderPane();
    await waitFor(() => expect(repeaterNeighborHistory).toHaveBeenCalledWith(repeater.public_key));
    expect(screen.getByText('Neighbors (3)')).toBeInTheDocument();
    expect(rowNames()).toEqual(['Nearaa11bb', 'Unknownee33ff', 'Farcc22dd']);
    expect(screen.getByText('+9.5 dB')).toBeInTheDocument();
    expect(screen.getByText('-3.0 dB')).toBeInTheDocument();
    expect(screen.getByText('2h ago')).toBeInTheDocument();
  });

  it('sorts by column on click and flips direction on a second click', () => {
    renderPane();
    const nameHeader = screen.getByRole('columnheader', { name: /Name/ });
    fireEvent.click(nameHeader);
    expect(nameHeader).toHaveAttribute('aria-sort', 'ascending');
    expect(rowNames()[0]).toMatch(/^Far/);
    fireEvent.click(nameHeader);
    expect(nameHeader).toHaveAttribute('aria-sort', 'descending');
    expect(rowNames()[0]).toMatch(/^Unknown/);
  });

  it('sorts by distance with unknown distances always last', () => {
    renderPane();
    fireEvent.click(screen.getByRole('columnheader', { name: /Dist/ }));
    const names = rowNames();
    expect(names[0]).toMatch(/^Near/);
    expect(names[1]).toMatch(/^Far/);
    expect(names[2]).toMatch(/^Unknown/);
  });

  it('opens and closes the signal chart for a row, with the keyboard too', () => {
    renderPane();
    const row = screen.getAllByRole('row')[1];
    expect(screen.queryByTestId('detail-chart')).not.toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByTestId('detail-chart')).toHaveTextContent('Near');
    fireEvent.click(row);
    expect(screen.queryByTestId('detail-chart')).not.toBeInTheDocument();
    expect(row).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(screen.getByTestId('detail-chart')).toBeInTheDocument();
  });

  it('shows the map for neighbours with a position and says where the position came from', () => {
    renderPane();
    expect(screen.getByTestId('mini-map')).toHaveTextContent('2 on map');
    expect(screen.getByText('Using advert position')).toBeInTheDocument();
  });

  it('prefers the position the repeater reports about itself', () => {
    renderPane({
      nodeInfo: { name: 'Hill', lat: '52.2', lon: '5.2', clock_utc: null },
    });
    expect(screen.getByText('Using repeater-reported position')).toBeInTheDocument();
  });

  it('explains the missing map when the repeater has no position', () => {
    renderPane({ repeaterContact: contact('ff'.repeat(32), 'Hill', null, null) });
    expect(screen.getByText('No repeater position available')).toBeInTheDocument();
    expect(screen.getByText(/Map and distance data are unavailable/)).toBeInTheDocument();
    expect(screen.queryByTestId('mini-map')).not.toBeInTheDocument();
  });

  it('says so when the repeater reports no neighbours', () => {
    renderPane({ data: { neighbors: [] } });
    expect(screen.getByText('No neighbors reported')).toBeInTheDocument();
  });

  it('falls back to stored history when the live query is empty', async () => {
    const now = Math.floor(Date.now() / 1000);
    repeaterNeighborHistory.mockResolvedValue({
      neighbors: [
        {
          neighbor_pubkey: 'aa11bb',
          repeater_samples: [{ observed_at: now - 60, snr: 4, secs_ago: 60 }],
          self_samples: [],
        },
      ],
    });
    renderPane({ data: { neighbors: [] } });
    expect(await screen.findByText(/showing last-known neighbors/)).toBeInTheDocument();
    expect(screen.getByText('Neighbors (1)')).toBeInTheDocument();
  });

  it('shows a partial count when the repeater reported more than arrived', () => {
    renderPane({ data: { ...data, reported_count: 8 } });
    expect(screen.getByText('Neighbors (3 of 8)')).toBeInTheDocument();
  });

  it('shows loading and error state and calls onRefresh from an accessible button', () => {
    const { props } = renderPane({
      state: { loading: false, attempt: 1, error: 'Repeater timed out' },
    });
    expect(screen.getByText('Repeater timed out')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Neighbors/ }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
  });

  it('disables refresh while loading', () => {
    renderPane({ state: { loading: true, attempt: 1, error: null } });
    expect(screen.getByRole('button', { name: /Neighbors/ })).toBeDisabled();
  });
});
