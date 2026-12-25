// A picked node: a popup at the node, or the sheet under the Atlas layout.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));

import * as maplibre from 'maplibre-gl';
import { api } from '../api';
import { I18nProvider } from '../i18n/I18nProvider';
import { MapView } from '../components/MapView';
import { applyTheme } from '../utils/theme';
import { strokeColorExpr } from '../map/layers/nodesLayer';
import { CONTACT_TYPE_REPEATER, type Contact } from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */
const stub = (maplibre as any).__stub as {
  fire: (ev: string) => void;
  on: ReturnType<typeof vi.fn>;
};
const popups = () => (maplibre.Popup as any).mock.calls.length as number;

const contact = (key: string, over: Partial<Contact> = {}): Contact => ({
  public_key: key,
  name: `Node ${key}`,
  type: CONTACT_TYPE_REPEATER,
  flags: 0,
  direct_path: null,
  direct_path_len: 0,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: 52,
  lon: 5,
  last_seen: Math.floor(Date.now() / 1000),
  on_radio: true,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});
const contacts = [contact('aa'), contact('bb')];

const view = (props: Partial<React.ComponentProps<typeof MapView>> = {}) => (
  <I18nProvider>
    <MapView contacts={contacts} onOpenContactInfo={vi.fn()} {...props} />
  </I18nProvider>
);
/** One press on the map, as MapLibre reports it: the node layer and the map
 *  itself both get the click, here in the order that suits the sheet least. */
async function clickMap(node?: string) {
  const calls = stub.on.mock.calls.filter((c: unknown[]) => c[0] === 'click');
  await act(async () => {
    for (const c of calls) if (c.length === 2) c[1]({});
    // The stub is shared and keeps old handlers: the last one is this map's.
    const onNode = calls.filter((c: unknown[]) => c[1] === 'rt-nodes').pop()!;
    if (node) onNode[2]({ features: [{ properties: { id: node } }] });
    await new Promise((r) => setTimeout(r, 5));
  });
}
const name = () => document.querySelector('[data-slot="node-sheet-name"]')?.textContent;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('remoteterm-map-layer', 'light');
  localStorage.setItem('remoteterm-map-since', 'all');
  vi.spyOn(api, 'getContactAnalytics').mockResolvedValue({ advert_frequency: null } as any);
});
afterEach(() => {
  act(() => applyTheme('original'));
  vi.restoreAllMocks();
});

describe('MapView node click', () => {
  it('opens a popup and no sheet under a theme without the Atlas layout', async () => {
    act(() => applyTheme('original'));
    render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    expect(popups()).toBe(1);
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it.each(['mceu-light', 'mceu-dark'])('%s: sheet, swap, empty map closes', async (theme) => {
    act(() => applyTheme(theme));
    render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    expect(name()).toBe('Node aa');
    const sheet = screen.getByTestId('node-sheet');
    await clickMap('bb');
    expect(name()).toBe('Node bb');
    expect(screen.getByTestId('node-sheet')).toBe(sheet);
    await clickMap();
    expect(screen.queryByTestId('node-sheet')).toBeNull();
    expect(popups()).toBe(0);
  });

  it('follows the contact, and closes when the theme gets the other arrangement', async () => {
    act(() => applyTheme('mceu-dark'));
    const { rerender } = render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    rerender(view({ contacts: [contact('aa', { nickname: 'Hill' }), contact('bb')] }));
    expect(name()).toBe('Hill');
    act(() => applyTheme('original'));
    expect(screen.queryByTestId('node-sheet')).toBeNull();
    act(() => applyTheme('mceu-dark'));
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it('goes with a removed contact and does not come back when it is heard again', async () => {
    act(() => applyTheme('mceu-dark'));
    const { rerender } = render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    expect(name()).toBe('Node aa');
    rerender(view({ contacts: [contact('bb')] }));
    expect(screen.queryByTestId('node-sheet')).toBeNull();
    rerender(view());
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });

  it.each(['in the sheet', 'outside it'])(
    'keeps the sheet on the Escape that wakes the screensaver, focus %s',
    async (where) => {
      localStorage.setItem(
        'remoteterm-map-prefs',
        JSON.stringify({ v: 1, prefs: { since: 'all', screensaver: true } })
      );
      act(() => applyTheme('mceu-dark'));
      render(view());
      act(() => stub.fire('load'));
      await clickMap('aa');
      if (where === 'outside it') act(() => (document.activeElement as HTMLElement).blur());
      const target = document.activeElement!;
      const now = Date.now();
      vi.spyOn(Date, 'now').mockImplementation(() => now + 3_600_000);
      await screen.findByTestId('map-screensaver-overlay', undefined, { timeout: 3000 });

      fireEvent.keyDown(target, { key: 'Escape' });
      expect(screen.queryByTestId('map-screensaver-overlay')).toBeNull();
      expect(name()).toBe('Node aa');
      await act(() => new Promise<void>((r) => setTimeout(r, 5)));
      fireEvent.keyDown(target, { key: 'Escape' });
      expect(screen.queryByTestId('node-sheet')).toBeNull();
    }
  );

  it('opens for a focused node also when the map is ready after the contacts', async () => {
    act(() => applyTheme('mceu-light'));
    render(view({ focusedKey: 'aa' }));
    const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 200)));
    await wait();
    expect(screen.queryByTestId('node-sheet')).toBeNull();
    act(() => stub.fire('load'));
    await wait();
    expect(name()).toBe('Node aa');
  });

  it('opens once for a focused node, not again when the contacts update', async () => {
    act(() => applyTheme('mceu-light'));
    const { rerender } = render(view({ focusedKey: 'aa' }));
    act(() => stub.fire('load'));
    const wait = () => act(() => new Promise<void>((r) => setTimeout(r, 200)));
    await wait();
    expect(name()).toBe('Node aa');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    rerender(view({ focusedKey: 'aa', contacts: [...contacts] }));
    await wait();
    expect(screen.queryByTestId('node-sheet')).toBeNull();
  });
});

describe('role colours per theme', () => {
  // The stub is shared and remembers sources: make each map add its node layer
  // again, and report that layer so a colour change repaints it.
  const own = {
    getSource: (maplibre as any).__stub.getSource.getMockImplementation(),
    getLayer: (maplibre as any).__stub.getLayer.getMockImplementation(),
  };
  beforeEach(() => {
    (maplibre as any).__stub.getSource.mockImplementation((id: string) =>
      id === 'rt-nodes' ? undefined : own.getSource(id)
    );
    (maplibre as any).__stub.getLayer.mockImplementation((id: string) =>
      id === 'rt-nodes' ? {} : undefined
    );
  });
  afterEach(() => {
    (maplibre as any).__stub.getSource.mockImplementation(own.getSource);
    (maplibre as any).__stub.getLayer.mockImplementation(own.getLayer);
  });

  const stroke = () => {
    const layers = (maplibre as any).__stub.addLayer.mock.calls.map((c: any[]) => c[0]);
    return layers.filter((l: any) => l.id === 'rt-nodes').pop()!.paint['circle-stroke-color'];
  };
  const paint = () =>
    (maplibre as any).__stub.setPaintProperty.mock.calls
      .filter((c: unknown[]) => c[0] === 'rt-nodes' && c[1] === 'circle-stroke-color')
      .pop()?.[2];
  const dot = () =>
    document.querySelector<HTMLElement>('[data-slot="node-sheet-role"]')!.style.backgroundColor;

  it('keeps today’s ring colours on the map under another theme', () => {
    act(() => applyTheme('light'));
    render(view());
    act(() => stub.fire('load'));
    expect(JSON.stringify(stroke())).toBe(JSON.stringify(strokeColorExpr()));
  });

  it('draws the map ring and the sheet dot from the MCEU set, per theme', async () => {
    act(() => applyTheme('mceu-light'));
    render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    expect(JSON.stringify(stroke())).toContain('#4d71de');
    expect(dot()).toBe('rgb(77, 113, 222)');
    act(() => applyTheme('mceu-dark'));
    expect(JSON.stringify(paint())).toContain('#6087f6');
    expect(dot()).toBe('rgb(96, 135, 246)');
  });

  it('lets a picked colour win', async () => {
    localStorage.setItem('remoteterm-node-role-colors', JSON.stringify({ 2: '#ff0000' }));
    act(() => applyTheme('mceu-dark'));
    render(view());
    act(() => stub.fire('load'));
    await clickMap('aa');
    expect(dot()).toBe('rgb(255, 0, 0)');
    expect(JSON.stringify(stroke())).toContain('#ff0000');
  });
});
