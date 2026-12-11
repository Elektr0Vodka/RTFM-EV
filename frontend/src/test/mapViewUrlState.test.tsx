// The Node Map's state in the address (map controls phase 3): a link's time
// window, roles, layers and view win for that load without being saved, the
// map keeps the address current, and Copy map link adds the layers.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));
const copied: string[] = [];
vi.mock('../utils/clipboard', () => ({
  copyText: vi.fn((text: string) => {
    copied.push(text);
    return Promise.resolve();
  }),
}));

import * as maplibre from 'maplibre-gl';
import { I18nProvider } from '../i18n/I18nProvider';
import { MapView } from '../components/MapView';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER, type Contact } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const stub = (maplibre as any).__stub as {
  fire: (ev: string) => void;
  getSource: (id: string) => { setData: ReturnType<typeof vi.fn> } | undefined;
  jumpTo: ReturnType<typeof vi.fn>;
};

const now = Math.floor(Date.now() / 1000);
const contact = (over: Partial<Contact>): Contact => ({
  public_key: 'aa',
  name: 'n',
  type: CONTACT_TYPE_CLIENT,
  flags: 0,
  direct_path: null,
  direct_path_len: 0,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: 52,
  lon: 5,
  last_seen: now,
  on_radio: true,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});

function nodeIds() {
  const calls = (stub.getSource('rt-nodes')!.setData as any).mock.calls;
  const fc = calls[calls.length - 1][0] as { features: { properties: { id: string } }[] };
  return fc.features.map((f) => f.properties.id).sort();
}

function renderMap() {
  return render(
    <I18nProvider>
      <MapView
        contacts={[
          contact({ public_key: 'rep', name: 'Rep', type: CONTACT_TYPE_REPEATER }),
          contact({ public_key: 'cli', name: 'Cli' }),
        ]}
      />
    </I18nProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  copied.length = 0;
  localStorage.clear();
  localStorage.setItem('remoteterm-map-since', 'all');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('MapView map link', () => {
  it('uses the address for this load only and keeps it current', async () => {
    window.history.replaceState(null, '', '/?at=51.5,4.5,10&since=24h&hide=repeater&layers=ln#map');
    renderMap();
    stub.fire('load');
    await waitFor(() => expect(nodeIds()).toEqual(['cli']));
    expect(stub.jumpTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [4.5, 51.5], zoom: 10 })
    );
    const chips = screen.getByRole('group', { name: 'Active filters' });
    expect(within(chips).getByText('Time window: 24h')).toBeInTheDocument();
    // Not saved as the user's own choices.
    expect(localStorage.getItem('remoteterm-map-since')).toBe('all');
    expect(localStorage.getItem('remoteterm-map-hidden-roles')).toBeNull();
    expect(localStorage.getItem('remoteterm-map-links')).toBeNull();
    // The address keeps the view, base map, window and roles, not the layers.
    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('base')).toBe('auto')
    );
    const q = new URLSearchParams(window.location.search);
    expect(q.get('since')).toBe('24h');
    expect(q.get('hide')).toBe('repeater');
    expect(q.get('at')).toBe('52,5,8');
    expect(q.has('layers')).toBe(false);
    expect(window.location.hash).toBe('#map');
    // A change is saved and written.
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove Time window: 24h' }));
    expect(localStorage.getItem('remoteterm-map-since')).toBe('7d');
    expect(new URLSearchParams(window.location.search).get('since')).toBe('7d');
  });

  it('copies a link with the layers that are on, and clears the address on close', async () => {
    window.history.replaceState(null, '', '/#map');
    const { unmount } = renderMap();
    stub.fire('load');
    await waitFor(() => expect(nodeIds()).toEqual(['cli', 'rep']));
    fireEvent.click(screen.getByRole('button', { name: /^Layers/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'Telemetry (battery/temp)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Copy map link' }));
    });
    await waitFor(() => expect(copied).toHaveLength(1));
    await waitFor(() => expect(window.location.search).toContain('since=all'));
    const link = new URL(copied[0]);
    expect(link.hash).toBe('#map');
    expect(link.searchParams.get('layers')).toBe('tm');
    expect(link.searchParams.get('since')).toBe('all');
    unmount();
    expect(window.location.search).toBe('');
  });
});
