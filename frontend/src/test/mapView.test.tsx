import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));

import * as maplibre from 'maplibre-gl';
import { api } from '../api';
import { I18nProvider } from '../i18n/I18nProvider';
import { MapView } from '../components/MapView';
import { writeLastView } from '../map/homeView';
import { getBasemap, getSavedBasemapId } from '../map/engine/basemaps';
import { getDataColors } from '../utils/cvd/palettes';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  type AdvertLinkEdge,
  type Contact,
} from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const stub = (maplibre as any).__stub as {
  flyTo: ReturnType<typeof vi.fn>;
  fire: (ev: string) => void;
  getSource: (id: string) => { setData: ReturnType<typeof vi.fn> } | undefined;
  on: ReturnType<typeof vi.fn>;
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

function lastNodeFeatureCollection() {
  const src = stub.getSource('rt-nodes');
  const calls = (src!.setData as any).mock.calls;
  return calls[calls.length - 1][0] as { features: { properties: { id: string } }[] };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  localStorage.clear();
  localStorage.setItem('remoteterm-map-layer', 'light');
  localStorage.setItem('remoteterm-map-since', 'all');
});

describe('MapView (MapLibre)', () => {
  it('feeds mappable contacts to the node layer after the map loads', async () => {
    render(
      <I18nProvider>
        <MapView
          contacts={[
            contact({ public_key: 'a', type: CONTACT_TYPE_REPEATER }),
            contact({ public_key: 'b' }),
            contact({ public_key: 'c', lat: null }),
          ]}
        />
      </I18nProvider>
    );
    stub.fire('load');
    await waitFor(() => {
      const fc = lastNodeFeatureCollection();
      const ids = fc.features.map((f) => f.properties.id).sort();
      expect(ids).toEqual(['a', 'b']); // 'c' has no GPS
    });
  });

  it('maps a contact that has only manual coordinates', async () => {
    render(
      <I18nProvider>
        <MapView
          contacts={[
            contact({ public_key: 'adv', lat: 52, lon: 5 }),
            contact({ public_key: 'man', lat: null, lon: null, manual_lat: 51, manual_lon: 4 }),
          ]}
        />
      </I18nProvider>
    );
    stub.fire('load');
    await waitFor(() => {
      const ids = lastNodeFeatureCollection()
        .features.map((f) => f.properties.id)
        .sort();
      expect(ids).toEqual(['adv', 'man']);
    });
  });

  it('excludes blocked contacts', async () => {
    render(
      <I18nProvider>
        <MapView
          contacts={[contact({ public_key: 'a' }), contact({ public_key: 'bad', name: 'Bad' })]}
          blockedNames={['Bad']}
        />
      </I18nProvider>
    );
    stub.fire('load');
    await waitFor(() => {
      const ids = lastNodeFeatureCollection().features.map((f) => f.properties.id);
      expect(ids).toContain('a');
      expect(ids).not.toContain('bad');
    });
  });

  it('registers a click handler on the node layer for popups', async () => {
    render(
      <I18nProvider>
        <MapView contacts={[contact({ public_key: 'a' })]} onSelectContact={vi.fn()} />
      </I18nProvider>
    );
    stub.fire('load');
    await waitFor(() => {
      const clickBound = stub.on.mock.calls.some(
        (c: unknown[]) => c[0] === 'click' && c[1] === 'rt-nodes'
      );
      expect(clickBound).toBe(true);
    });
  });

  it('paints advert links fetched before the map finished loading', async () => {
    // Links remembered on, in advert mode: the edge fetch starts on mount and
    // can resolve before MapLibre fires `load` (when the layer is created).
    localStorage.setItem('remoteterm-map-links', 'true');
    localStorage.setItem('remoteterm-map-link-mode', '"advert"');
    localStorage.setItem('remoteterm-map-link-confidence', '1');
    const edge: AdvertLinkEdge = {
      a: { pubkey: 'aa', lat: 52, lon: 5, kind: 'contact' },
      b: { pubkey: 'bb', lat: 52.1, lon: 5.2, kind: 'contact' },
      hop_width: 2,
      count: 1,
      last_seen: now,
      ambiguous: false,
    };
    const fetchEdges = vi.spyOn(api, 'getAdvertLinks').mockResolvedValue([edge]);
    render(
      <I18nProvider>
        <MapView contacts={[contact({ public_key: 'aa' })]} />
      </I18nProvider>
    );
    await waitFor(() => expect(fetchEdges).toHaveBeenCalled(), { timeout: 2000 });
    // Let the resolved edges land in state before the map loads.
    await act(async () => {
      await Promise.resolve();
    });
    stub.fire('load');
    await waitFor(() => {
      const src = stub.getSource('rt-advert-links');
      expect(src).toBeDefined();
      const calls = (src!.setData as any).mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const fc = calls[calls.length - 1][0] as { features: unknown[] };
      expect(fc.features).toHaveLength(1);
    });
  });

  it('fetches traffic links with the link-age override and binds link clicks', async () => {
    localStorage.setItem('remoteterm-map-links', 'true');
    localStorage.setItem('remoteterm-map-link-mode', '"traffic"');
    localStorage.setItem('remoteterm-map-link-confidence', '1');
    localStorage.setItem('remoteterm-map-link-age-follow', 'false');
    localStorage.setItem('remoteterm-map-link-age-preset', '"24h"');
    const edge = {
      a: { pubkey: 'aa', lat: 52, lon: 5, kind: 'contact' as const },
      b: { pubkey: 'bb', lat: 52.1, lon: 5.2, kind: 'contact' as const },
      hop_width: 1,
      count: 3,
      first_seen: now - 100,
      last_seen: now,
      ambiguous: false,
    };
    const fetchTraffic = vi.spyOn(api, 'getTrafficLinks').mockResolvedValue([edge]);
    const fetchAdvert = vi.spyOn(api, 'getAdvertLinks').mockResolvedValue([]);
    render(
      <I18nProvider>
        <MapView contacts={[contact({ public_key: 'aa' })]} onOpenLink={vi.fn()} />
      </I18nProvider>
    );
    stub.fire('load');
    await waitFor(() => expect(fetchTraffic).toHaveBeenCalled(), { timeout: 2000 });
    expect(fetchAdvert).not.toHaveBeenCalled();
    const opts = fetchTraffic.mock.calls[0][1]!;
    expect(opts.heardOnly).toBe(true);
    expect(opts.until).toBeNull();
    expect(Math.abs((opts.since as number) - (now - 86400))).toBeLessThan(120);
    await waitFor(() => {
      const src = stub.getSource('rt-traffic-links');
      expect(src).toBeDefined();
      const calls = (src!.setData as any).mock.calls;
      const fc = calls[calls.length - 1][0] as { features: unknown[] };
      expect(fc.features).toHaveLength(1);
    });
    const clickBound = stub.on.mock.calls.some(
      (c: unknown[]) => c[0] === 'click' && c[1] === 'rt-traffic-links-solid'
    );
    expect(clickBound).toBe(true);
  });

  describe('view-on-map focus', () => {
    const flyCenters = () =>
      stub.flyTo.mock.calls.map((c: any[]) => c[0].center as [number, number]);

    it('centres on the focused node once contacts load after the map is ready', async () => {
      // "Remember last position" with a saved camera elsewhere: before the fix the
      // map stayed on this last view because the focused node was not known yet
      // when the one-time initial fit ran (opened from a link in a new tab).
      writeLastView({ center: [10, 50], zoom: 9 });
      const ui = (contacts: Contact[]) => (
        <I18nProvider>
          <MapView contacts={contacts} focusedKey="rep" mapHomeMode="last" />
        </I18nProvider>
      );
      const { rerender } = render(ui([]));
      stub.fire('load');
      await waitFor(() => expect(flyCenters()).toContainEqual([10, 50]));

      const rep = contact({ public_key: 'rep', type: CONTACT_TYPE_REPEATER, lat: 51.5, lon: 4.5 });
      rerender(ui([rep]));
      await waitFor(() => {
        const centers = flyCenters();
        expect(centers[centers.length - 1]).toEqual([4.5, 51.5]);
      });

      // A later contacts refresh does not pull the camera back again.
      const calls = stub.flyTo.mock.calls.length;
      rerender(ui([{ ...rep, last_seen: now + 5 }, contact({ public_key: 'x' })]));
      await act(async () => {});
      expect(stub.flyTo.mock.calls.length).toBe(calls);
    });

    it('centres on a focused node placed only by manual coordinates', async () => {
      render(
        <I18nProvider>
          <MapView
            contacts={[
              contact({ public_key: 'man', lat: null, lon: null, manual_lat: 51, manual_lon: 4 }),
              // A second node, so the fit-all fallback is a fitBounds, not a flyTo.
              contact({ public_key: 'other', lat: 53, lon: 6 }),
            ]}
            focusedKey="man"
          />
        </I18nProvider>
      );
      stub.fire('load');
      await waitFor(() => expect(flyCenters()).toContainEqual([4, 51]));
      // The focus also opens the node's popup on a short timer; wait for it so
      // it always runs inside the test (on a slow runner it used to fire late).
      await waitFor(() => expect((maplibre as any).Popup).toHaveBeenCalled());
    });
  });
});

describe('MapView colourblind legend', () => {
  it('shows the palette recency colours in the legend while packets are off', async () => {
    localStorage.setItem('remoteterm-cvd-mode', 'deutan');
    const { getByRole } = render(
      <I18nProvider>
        <MapView contacts={[contact({ public_key: 'a' })]} />
      </I18nProvider>
    );
    stub.fire('load');
    fireEvent.click(getByRole('button', { name: 'Layers' }));
    fireEvent.click(getByRole('switch', { name: 'Keep legend on screen' }));
    const group = await waitFor(() => getByRole('group', { name: 'Marker recency legend' }));
    const swatch = group.querySelector('span[aria-hidden]') as HTMLElement;
    const tone = getBasemap(getSavedBasemapId()).tone ?? 'dark';
    const expected = getDataColors('deutan', tone).recency.recent;
    const hex = (c: string) =>
      '#' +
      (c.match(/\d+/g) ?? [])
        .slice(0, 3)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('');
    expect(hex(swatch.style.backgroundColor)).toBe(expected);
  });
});
