import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contact, DashboardCard } from '../types';

const mocks = vi.hoisted(() => ({
  api: { getRadioConfig: vi.fn(), getContacts: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

// The real map needs WebGL; the stub prints what it was asked to show.
vi.mock('../components/dashboards/cards/app/MapCardMap', () => ({
  default: ({ lat, lon, zoom }: { lat: number; lon: number; zoom: number }) => (
    <div data-testid="map-stub">{`${lat},${lon},${zoom}`}</div>
  ),
}));

import { getCardDefinition } from '../components/dashboards/cardRegistry';
import { parseMapConfig } from '../components/dashboards/cards/app/MapCard';

const KEY = 'ab'.repeat(32);
const timeRange = { window: '1h', start: null, end: null };

function renderCard(config: Record<string, unknown>) {
  const Render = getCardDefinition('app.map')!.Render;
  const card: DashboardCard = { id: 'c1', type: 'app.map', x: 0, y: 0, w: 4, h: 5, config };
  return render(<Render card={card} timeRange={timeRange} editing={false} />);
}

beforeEach(() => {
  mocks.api.getRadioConfig.mockReset().mockResolvedValue({ name: 'Me', lat: 52.1, lon: 5.1 });
  mocks.api.getContacts
    .mockReset()
    .mockResolvedValue([{ public_key: KEY, name: 'Repeater X', lat: 51.5, lon: 4.2 } as Contact]);
});

describe('app.map', () => {
  it('centres on the own radio by default', async () => {
    renderCard({});
    expect(await screen.findByTestId('map-stub')).toHaveTextContent('52.1,5.1,11');
  });

  it('centres on a chosen node', async () => {
    renderCard({ target: 'node', node: { public_key: KEY, name_hint: 'Repeater X' }, zoom: 9 });
    expect(await screen.findByTestId('map-stub')).toHaveTextContent('51.5,4.2,9');
  });

  it('says so when the radio has no location', async () => {
    mocks.api.getRadioConfig.mockResolvedValue({ name: 'Me', lat: 0, lon: 0 });
    renderCard({});
    expect(await screen.findByText(/No location known/)).toBeInTheDocument();
    expect(screen.queryByTestId('map-stub')).toBeNull();
  });

  it('shows the unknown-node notice for a key not on this install', async () => {
    renderCard({ target: 'node', node: { public_key: 'cd'.repeat(32), name_hint: 'Far' } });
    expect(await screen.findByText('Node not known on this install')).toBeInTheDocument();
  });

  it('falls back to defaults and clamps the zoom', () => {
    expect(parseMapConfig({ target: 'x', zoom: 40 })).toEqual({
      target: 'own',
      node: null,
      zoom: 16,
    });
    expect(parseMapConfig({ zoom: 'a' }).zoom).toBe(11);
  });
});
