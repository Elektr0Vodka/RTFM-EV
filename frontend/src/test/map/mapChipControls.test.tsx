// The map controls of the Atlas layout (MCEU themes): chips, card, gear, buttons.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../hooks/useThemeLayout', () => ({ useThemeLayout: vi.fn(() => 'atlas') }));

import { I18nProvider } from '../../i18n/I18nProvider';
import { useThemeLayout } from '../../hooks/useThemeLayout';
import { MapControls, type MapControlsProps } from '../../map/controls/MapControls';
import { chipsForLayers } from '../../map/controls/mapChips';
import type { MapFilterSection, MapLayerRow } from '../../map/controls/mapPanelTypes';
import { ROLE_FILTER_TYPES } from '../../map/roleFilter';
import { savedMapPref } from '../mapPrefsTestUtils';

const mockLayout = useThemeLayout as unknown as ReturnType<typeof vi.fn>;

const layer = (id: string, over: Partial<MapLayerRow> = {}): MapLayerRow => ({
  id,
  label: id,
  on: false,
  onToggle: vi.fn(),
  ...over,
});
const filter = (id: string, over: Partial<MapFilterSection> = {}): MapFilterSection => ({
  id,
  title: id,
  chipLabel: `${id}: x`,
  active: false,
  onReset: vi.fn(),
  body: <span>{id} body</span>,
  ...over,
});
const ui = (props: Partial<MapControlsProps> = {}) => (
  <I18nProvider>
    <MapControls
      variant="full"
      fabs={{ layers: true, labelMode: true, legend: true, links: true, nav: true, tilt: true }}
      basemaps={[{ id: 'nova', label: 'map_layer_nova' }]}
      nodeRoles={{ hidden: new Set(), onChange: vi.fn() }}
      {...props}
    />
  </I18nProvider>
);
const renderChips = (props: Partial<MapControlsProps> = {}) => render(ui(props));

const chip = (id: string) => within(screen.getByTestId(`map-chip-${id}`));
const tap = (id: string) => fireEvent.click(chip(id).getAllByRole('button')[0]);
const openCard = (id: string) =>
  fireEvent.click(chip(id).getByRole('button', { name: /^Options for/ }));

beforeEach(() => {
  localStorage.clear();
  mockLayout.mockReturnValue('atlas');
});

describe('arrangement', () => {
  it('follows the layout of the theme, and small maps never get chips', () => {
    const { rerender } = renderChips();
    expect(screen.getByTestId('map-chip-area')).toBeInTheDocument();
    expect(screen.queryByTestId('map-fab-stack')).not.toBeInTheDocument();
    mockLayout.mockReturnValue('classic');
    rerender(ui({ sidebarOpen: true }));
    expect(screen.queryByTestId('map-chip-area')).not.toBeInTheDocument();
    expect(screen.getByTestId('map-fab-stack')).toBeInTheDocument();
    mockLayout.mockReturnValue('atlas');
    rerender(ui({ variant: 'embed' }));
    expect(screen.queryByTestId('map-chip-area')).not.toBeInTheDocument();
  });

  it('puts the main layers first and gives an unknown layer a chip of its own', () => {
    const ids = ['new-layer', 'antenna-register', 'beacons', 'relay-signal', 'packets', 'links'];
    const { main, rest } = chipsForLayers([...ids, 'telemetry', 'trackers'].map((i) => layer(i)));
    expect(main.map((c) => c.id)).toEqual(['nodes', 'links', 'packets', 'relay-signal']);
    expect(rest.map((c) => c.id)).toEqual(['positions', 'antenna-register', 'new-layer']);
    expect(main[0].layers.map((l) => l.id)).toEqual(['telemetry']);
    expect(rest[0].layers.map((l) => l.id)).toEqual(['beacons', 'trackers']);
  });
});

describe('chips', () => {
  it('are toggle buttons that switch their layer', () => {
    const onToggle = vi.fn();
    const layers = (on: boolean) => ({
      extraLayers: [layer('packets', { chipLabel: 'Live packets', on, onToggle })],
    });
    const { rerender } = renderChips(layers(false));
    const button = screen.getByRole('button', { name: 'Live packets' });
    expect(button).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(button);
    expect(onToggle).toHaveBeenLastCalledWith(true);
    rerender(ui(layers(true)));
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(onToggle).toHaveBeenLastCalledWith(false);
  });

  it('switch the nodes off through the role filter and bring the hidden roles back', () => {
    const onChange = vi.fn();
    const hiding = (roles: number[]) => ({ nodeRoles: { hidden: new Set(roles), onChange } });
    const { rerender } = renderChips(hiding([4]));
    expect(screen.getByRole('button', { name: 'Nodes' })).toHaveAttribute('aria-pressed', 'true');
    tap('nodes');
    expect(onChange).toHaveBeenLastCalledWith(new Set(ROLE_FILTER_TYPES));
    rerender(ui(hiding([...ROLE_FILTER_TYPES])));
    expect(screen.getByRole('button', { name: 'Nodes' })).toHaveAttribute('aria-pressed', 'false');
    tap('nodes');
    expect(onChange).toHaveBeenLastCalledWith(new Set([4]));
  });

  it('show every role again when all were unticked by hand', () => {
    const onChange = vi.fn();
    renderChips({ nodeRoles: { hidden: new Set(ROLE_FILTER_TYPES), onChange } });
    tap('nodes');
    expect(onChange).toHaveBeenCalledWith(new Set());
  });

  it('switch Positions as a group and remember which were on', () => {
    const toggles = { a: vi.fn(), b: vi.fn(), c: vi.fn() };
    const rows = (a: boolean, b: boolean, c: boolean) => ({
      extraLayers: [
        layer('shared-locations', { on: a, onToggle: toggles.a }),
        layer('beacons', { on: b, onToggle: toggles.b }),
        layer('trackers', { on: c, onToggle: toggles.c }),
      ],
    });
    const { rerender } = renderChips(rows(false, false, false));
    tap('positions');
    for (const fn of Object.values(toggles)) expect(fn).toHaveBeenLastCalledWith(true);
    rerender(ui(rows(false, true, false)));
    Object.values(toggles).forEach((fn) => fn.mockClear());
    tap('positions');
    expect(toggles.b).toHaveBeenCalledWith(false);
    expect(toggles.a).not.toHaveBeenCalled();
    rerender(ui(rows(false, false, false)));
    toggles.b.mockClear();
    tap('positions');
    expect(toggles.b).toHaveBeenCalledWith(true);
    expect(toggles.a).not.toHaveBeenCalled();
    expect(toggles.c).not.toHaveBeenCalled();
  });

  it('list the tools at the end, without a card', () => {
    const onToggleLineOfSight = vi.fn();
    const reach = vi.fn();
    renderChips({
      fabs: { lineOfSight: true },
      lineOfSightOn: true,
      onToggleLineOfSight,
      toolToggles: [
        {
          id: 'reach-forecast',
          label: 'Reach forecast',
          icon: null,
          active: false,
          onClick: reach,
        },
      ],
    });
    expect(chip('line-of-sight').getAllByRole('button')).toHaveLength(1);
    expect(chip('line-of-sight').getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    tap('line-of-sight');
    expect(onToggleLineOfSight).toHaveBeenCalledWith(false);
    tap('reach-forecast');
    expect(reach).toHaveBeenCalled();
  });
});

describe('card', () => {
  it('is a labelled region with the options, the status and the legend of its layer', () => {
    const layerLegend = vi.fn((ids: string[]) => <p>legend of {ids.join('+')}</p>);
    renderChips({
      extraLayers: [
        layer('relay-signal', {
          label: 'Relay signal',
          on: true,
          hint: 'Rings',
          status: '3 relays',
        }),
      ],
      layerLegend,
    });
    openCard('relay-signal');
    const card = screen.getByRole('region', { name: 'Relay signal' });
    expect(card).toHaveFocus();
    expect(card).toHaveTextContent('Rings');
    expect(card).toHaveTextContent('3 relays');
    expect(card).toHaveTextContent('legend of relay-signal');
    const more = chip('relay-signal').getByRole('button', { name: 'Options for Relay signal' });
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(more).toHaveAttribute('aria-controls', card.id);
  });

  it('keeps the options in reach while the layer is off', () => {
    renderChips({ linksOn: false });
    openCard('links');
    expect(screen.getByRole('group', { name: 'Link source' })).toBeInTheDocument();
  });

  it('holds the filters and the node layers under Nodes, with the count on the chip', () => {
    const since = filter('since', { active: true, chipLabel: 'Time window: 24h' });
    const heard = filter('heard', { active: true });
    const own = filter('link-age', { active: true, layer: 'links', body: null });
    const onChange = vi.fn();
    const wrong = filter('wrong', { title: 'Hide wrong', toggle: { checked: false, onChange } });
    renderChips({
      filterSections: [since, own, heard, wrong],
      extraLayers: [layer('external', { label: 'Analyzer nodes' })],
    });
    expect(screen.getByRole('button', { name: 'Nodes, 2 filters on' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Links, 1 filter on' })).toBeInTheDocument();
    openCard('nodes');
    const card = within(screen.getByRole('region', { name: 'Nodes' }));
    expect(card.getByText('Time window: 24h')).toBeInTheDocument();
    expect(card.getByText('heard body')).toBeInTheDocument();
    expect(card.getByRole('switch', { name: 'Analyzer nodes' })).toBeInTheDocument();
    // A filter that is one switch is one row, not a heading with a switch in it.
    expect(card.queryByText('wrong body')).not.toBeInTheDocument();
    fireEvent.click(card.getByRole('switch', { name: 'Hide wrong' }));
    expect(onChange).toHaveBeenCalledWith(true);
    expect(card.getByRole('status')).toHaveTextContent('2 filters on');
    fireEvent.click(card.getByRole('button', { name: 'Clear' }));
    expect(since.onReset).toHaveBeenCalled();
    expect(heard.onReset).toHaveBeenCalled();
    expect(own.onReset).not.toHaveBeenCalled();
  });

  it('closes on a second tap, and on Escape with the focus back on its chip', () => {
    renderChips();
    openCard('links');
    openCard('links');
    expect(screen.queryByTestId('map-card')).not.toBeInTheDocument();
    openCard('links');
    fireEvent.keyDown(screen.getByTestId('map-card'), { key: 'Escape' });
    expect(screen.queryByTestId('map-card')).not.toBeInTheDocument();
    expect(chip('links').getByRole('button', { name: 'Options for Links' })).toHaveFocus();
  });

  it('closes on a tap on the map, not on a press elsewhere, and one card is open at a time', () => {
    const handlers: Record<string, () => void> = {};
    const map = {
      on: vi.fn((ev: string, cb: () => void) => (handlers[ev] = cb)),
      off: vi.fn(),
    };
    renderChips({ map: map as never });
    openCard('nodes');
    openCard('links');
    expect(screen.getAllByTestId('map-card')).toHaveLength(1);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.getByRole('region', { name: 'Links' })).toBeInTheDocument();
    act(() => handlers.click());
    expect(screen.queryByTestId('map-card')).not.toBeInTheDocument();
  });

  it('remembers a folded row under its own key', () => {
    renderChips({ filterSections: [filter('since', { title: 'Time window' })] });
    openCard('nodes');
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Time window' }));
    expect(screen.queryByText('since body')).not.toBeInTheDocument();
    expect(savedMapPref('chip-folded')).toEqual(['since']);
    expect(savedMapPref('collapsed-sections')).toEqual([]);
  });
});

describe('gear', () => {
  it('holds the base map, labels, map settings and one Legend entry', () => {
    renderChips({
      fabs: { layers: true, labelMode: true, legend: true, nodeSize: true },
      legendContent: <p>whole legend</p>,
    });
    const gear = screen.getByRole('button', { name: 'Map settings' });
    fireEvent.click(gear);
    const card = within(screen.getByRole('region', { name: 'Map settings' }));
    expect(card.getByLabelText('Basemap')).toBeInTheDocument();
    expect(card.getByRole('group', { name: 'Labels' })).toBeInTheDocument();
    expect(card.getByRole('slider', { name: 'Node size' })).toBeInTheDocument();
    expect(card.queryByText('whole legend')).not.toBeInTheDocument();
    fireEvent.click(card.getByRole('button', { name: 'Settings for Legend' }));
    expect(card.getByText('whole legend')).toBeInTheDocument();
    expect(savedMapPref('chip-legend')).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(gear).toHaveFocus();
  });
});

describe('buttons', () => {
  it('share, tilt, home, fullscreen and zoom; the compass only while the map is turned', () => {
    let bearing = 0;
    const handlers: Record<string, () => void> = {};
    const map = {
      on: vi.fn((ev: string, cb: () => void) => (handlers[ev] = cb)),
      off: vi.fn(),
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      resetNorthPitch: vi.fn(),
      getBearing: () => bearing,
      getPitch: () => 0,
    };
    const copy = vi.fn();
    const onExportGpx = vi.fn();
    const onToggleFullscreen = vi.fn();
    const onHome = vi.fn();
    renderChips({
      map: map as never,
      fabs: { nav: true, tilt: true, fullscreen: true, gpxExport: true },
      onToggleTilt: vi.fn(),
      onHome,
      onExportGpx,
      onToggleFullscreen,
      toolToggles: [{ id: 'copy-link', label: 'Copy map link', icon: null, onClick: copy }],
    });
    const nav = within(screen.getByRole('group', { name: 'Map navigation' }));
    const names = () => nav.getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    const level = ['Share map', '3D view', 'Home view', 'Fullscreen', 'Zoom in', 'Zoom out'];
    expect(names()).toEqual(level);
    bearing = 30;
    act(() => handlers.rotate());
    expect(names()).toEqual(['Share map', 'Reset north and tilt', ...level.slice(1)]);
    fireEvent.click(nav.getByRole('button', { name: 'Reset north and tilt' }));
    expect(map.resetNorthPitch).toHaveBeenCalled();
    // It goes away once the map is level, so the focus moved on already.
    expect(nav.getByRole('button', { name: '3D view' })).toHaveFocus();
    fireEvent.click(nav.getByRole('button', { name: 'Home view' }));
    fireEvent.click(nav.getByRole('button', { name: 'Fullscreen' }));
    fireEvent.click(nav.getByRole('button', { name: 'Zoom in' }));
    expect(onHome).toHaveBeenCalled();
    expect(onToggleFullscreen).toHaveBeenCalled();
    expect(map.zoomIn).toHaveBeenCalled();
    fireEvent.click(nav.getByRole('button', { name: 'Share map' }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['Copy map link', 'Export GPX']);
    fireEvent.click(items[0]);
    expect(copy).toHaveBeenCalled();
  });
});
