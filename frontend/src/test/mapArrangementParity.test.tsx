// The Node Map has two arrangements of its controls: the rail with panels and,
// under the Atlas layout, the chips. Both are drawn from the same rows, so a
// layer, filter, setting or tool must show in both. Runs on the real MapView.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', async () => {
  const { mockMaplibreModule } = await import('./mocks/maplibre');
  return mockMaplibreModule();
});
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => true }));

import { I18nProvider } from '../i18n/I18nProvider';
import { MapView } from '../components/MapView';
import { applyTheme } from '../utils/theme';

/** The ids behind `<prefix><id>` test ids in the page. */
const ids = (prefix: string) =>
  [...document.querySelectorAll(`[data-testid^="${prefix}"]`)].map((e) =>
    e.getAttribute('data-testid')!.slice(prefix.length)
  );
const settingIds = () =>
  [...document.querySelectorAll('[id^="map-settings-"]')].map((e) => e.id).sort();
const click = (el: Element) => fireEvent.click(el);

interface Inventory {
  layers: string[];
  filters: string[];
  settings: string[];
  /** Tools and actions by name, without Fullscreen (needs a real browser). */
  tools: string[];
  fields: string[];
}

function rail(): Inventory {
  const open = (name: string | RegExp) => click(screen.getByRole('button', { name }));
  open('Layers');
  const layers = ids('map-layer-');
  const fields = ['Basemap', 'Labels'].filter((n) => screen.queryByLabelText(n));
  open(/^Filters/);
  const filters = ids('map-filter-').filter((id) => id !== 'chips');
  open('Map settings');
  const settings = settingIds();
  open('Tools');
  const menu = within(screen.getByRole('menu'));
  const tools = [...menu.queryAllByRole('menuitemcheckbox'), ...menu.queryAllByRole('menuitem')];
  return { layers, filters, settings, fields, tools: tools.map((i) => i.textContent!) };
}

function chips(): Inventory {
  const layers: string[] = [];
  const filters: string[] = [];
  const tools: string[] = [];
  const wrappers = [...document.querySelectorAll('[data-slot="map-chip"]')];
  for (const chip of wrappers) {
    const more = chip.querySelector('[data-chip-options]');
    if (!more) {
      tools.push(chip.textContent!);
      continue;
    }
    click(more);
    const inCard = ids('map-layer-');
    const id = more.getAttribute('data-chip-options')!;
    layers.push(...(inCard.length > 0 ? inCard : [id]));
    filters.push(...ids('map-filter-'));
  }
  click(screen.getByRole('button', { name: 'Map settings' }));
  const settings = settingIds();
  const fields = ['Basemap', 'Labels'].filter((n) => screen.queryByLabelText(n));
  click(screen.getByRole('button', { name: 'Share map' }));
  tools.push(...screen.getAllByRole('menuitem').map((i) => i.textContent!));
  return { layers, filters, settings, fields, tools };
}

const sorted = (inv: Inventory) =>
  Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, [...v].sort()]));

function inventory(theme: string, read: () => Inventory) {
  act(() => applyTheme(theme));
  const { unmount } = render(
    <I18nProvider>
      <MapView contacts={[]} />
    </I18nProvider>
  );
  const found = sorted(read());
  unmount();
  return found;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  act(() => applyTheme('original'));
  window.history.replaceState(null, '', '/');
});

describe('map control arrangements', () => {
  it('offer the same layers, filters, settings and tools', () => {
    const inRail = inventory('original', rail);
    const inChips = inventory('mceu-dark', chips);
    expect(inRail.layers).toHaveLength(10);
    expect(inRail.filters.length).toBeGreaterThan(5);
    expect(inRail.tools).toContain('Copy map link');
    expect(inChips).toEqual(inRail);
  });
});
