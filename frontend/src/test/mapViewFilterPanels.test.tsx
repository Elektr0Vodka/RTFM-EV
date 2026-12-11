// Characterisation tests for the map's filter and layer panels (the extra FAB
// panels MapView builds), written before the panel factory moved out of
// MapView.tsx. They pin the panel labels, the stored choices and the effect on
// the node layer.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));

import * as maplibre from 'maplibre-gl';
import { I18nProvider } from '../i18n/I18nProvider';
import { MapView } from '../components/MapView';
import { savedMapPref } from './mapPrefsTestUtils';
import { CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER, type Contact } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const stub = (maplibre as any).__stub as {
  fire: (ev: string) => void;
  getSource: (id: string) => { setData: ReturnType<typeof vi.fn> } | undefined;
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

async function renderMap() {
  render(
    <I18nProvider>
      <MapView
        contacts={[
          contact({ public_key: 'rep', name: 'Rep', type: CONTACT_TYPE_REPEATER }),
          contact({ public_key: 'cli', name: 'Cli' }),
        ]}
      />
    </I18nProvider>
  );
  stub.fire('load');
  await waitFor(() => expect(nodeIds()).toEqual(['cli', 'rep']));
}

function openGroup(name: 'Filters' | 'Layers' | 'Map settings') {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
  localStorage.setItem('remoteterm-map-layer', 'light');
  localStorage.setItem('remoteterm-map-since', 'all');
});

describe('MapView filter panels (characterisation)', () => {
  it('lists the filter sections, and Analyzer nodes as a layer', async () => {
    await renderMap();
    openGroup('Filters');
    const panel = screen.getByRole('dialog', { name: 'Filters' });
    for (const title of [
      'Time window',
      'Heard by server',
      'Node roles',
      'Power source',
      'Hops',
      'Discover nodes',
    ]) {
      expect(within(panel).getAllByText(title).length).toBeGreaterThan(0);
    }
    expect(
      within(panel).getAllByText('Hide nodes reporting wrong location').length
    ).toBeGreaterThan(0);
    expect(within(panel).queryByText('Analyzer nodes')).not.toBeInTheDocument();
    openGroup('Layers');
    expect(screen.getByRole('switch', { name: 'Analyzer nodes' })).toBeInTheDocument();
  });

  it('since panel stores the picked preset and relabels the section', async () => {
    await renderMap();
    openGroup('Filters');
    const group = screen.getByRole('group', { name: 'Time window' });
    fireEvent.click(within(group).getByRole('button', { name: '24h' }));
    expect(
      within(screen.getByRole('group', { name: 'Time window' })).getByRole('button', {
        name: '24h',
      })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(savedMapPref('since')).toBe('24h');
    // Shown as a chip on the map, and named on the Filters button.
    const chips = screen.getByRole('group', { name: 'Active filters' });
    expect(within(chips).getByText('Time window: 24h')).toBeInTheDocument();
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove Time window: 24h' }));
    expect(savedMapPref('since')).toBe('7d');
  });

  it('roles panel hides a role from the node layer and counts it in the title', async () => {
    await renderMap();
    openGroup('Filters');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Repeater' }));
    await waitFor(() => expect(nodeIds()).toEqual(['cli']));
    expect(screen.getByText('Node roles (3/4)')).toBeInTheDocument();
    // The rail button keeps saying so after the panel closes.
    expect(
      screen.getByRole('button', { name: 'Filters, 1 active: Node roles (3/4)' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Repeater' }));
    await waitFor(() => expect(nodeIds()).toEqual(['cli', 'rep']));
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
  });

  it('packets section reveals the packet options when switched on', async () => {
    await renderMap();
    openGroup('Layers');
    expect(screen.queryByRole('switch', { name: 'Pulses' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Visualize packets' }));
    expect(screen.getByRole('switch', { name: 'Pulses' })).toBeInTheDocument();
  });

  it('wrong-location section toggles its switch', async () => {
    await renderMap();
    openGroup('Filters');
    const box = screen.getByRole('switch', { name: 'Hide nodes reporting wrong location' });
    expect(box).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(box);
    expect(box).toHaveAttribute('aria-checked', 'true');
  });

  describe('search', () => {
    const search = (query: string) => {
      const input = screen.getByRole('searchbox', { name: 'Search' });
      fireEvent.change(input, { target: { value: query } });
      fireEvent.submit(input.closest('form')!);
    };
    // The search box is always on screen on a desktop.
    const openSearch = () => {};

    it('says so when nothing matches', async () => {
      await renderMap();
      openSearch();
      search('zzzz');
      expect(screen.getByRole('status')).toHaveTextContent(
        'No node with a location matches "zzzz".'
      );
      expect((stub as any).flyTo).not.toHaveBeenCalled();
    });

    it('flies to the one match without a result list', async () => {
      await renderMap();
      openSearch();
      search('rep');
      expect((stub as any).flyTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 13 }));
      expect(screen.queryByRole('list', { name: 'Search results' })).not.toBeInTheDocument();
    });

    it('names a match a filter hides and shows it on request', async () => {
      await renderMap();
      openGroup('Filters');
      fireEvent.click(screen.getByRole('checkbox', { name: 'Repeater' }));
      await waitFor(() => expect(nodeIds()).toEqual(['cli']));
      openSearch();
      search('rep');
      expect((stub as any).flyTo).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('1 matching node');
      fireEvent.click(
        screen.getByRole('button', { name: /Rep\s*Hidden by a filter, show anyway/ })
      );
      await waitFor(() => expect(nodeIds()).toEqual(['cli', 'rep']));
      await waitFor(() => expect((stub as any).flyTo).toHaveBeenCalled());
    });
  });
});
