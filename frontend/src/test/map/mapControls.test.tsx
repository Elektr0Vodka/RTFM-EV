import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, within } from '@testing-library/react';

vi.mock('../../map/controls/breakpoints', async (orig) => ({
  ...(await orig<typeof import('../../map/controls/breakpoints')>()),
  useIsCompactMap: vi.fn(() => false),
  useIsSidebarDrawer: vi.fn(() => false),
}));

import { I18nProvider } from '../../i18n/I18nProvider';
import { MapControls, type MapControlsProps } from '../../map/controls/MapControls';
import type { MapFilterSection, MapLayerRow } from '../../map/controls/mapPanelTypes';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { useIsCompactMap, useIsSidebarDrawer } from '../../map/controls/breakpoints';
import { savedMapPref } from '../mapPrefsTestUtils';

const mockCompact = useIsCompactMap as unknown as ReturnType<typeof vi.fn>;
const mockDrawer = useIsSidebarDrawer as unknown as ReturnType<typeof vi.fn>;

const ui = (props: Partial<MapControlsProps> = {}) => (
  <I18nProvider>
    <MapControls
      fabs={{ layers: true, legend: true }}
      basemaps={[
        { id: 'nova', label: 'map_layer_nova' },
        { id: 'ofm-positron', label: 'map_layer_ofm_positron' },
      ]}
      selectedBasemapId="nova"
      onSelectBasemap={vi.fn()}
      {...props}
    />
  </I18nProvider>
);
const renderControls = (props: Partial<MapControlsProps> = {}) => render(ui(props));

const filter = (over: Partial<MapFilterSection>): MapFilterSection => ({
  id: 'since',
  title: 'Since',
  chipLabel: 'Since: 7d',
  active: false,
  onReset: vi.fn(),
  body: <span>since body</span>,
  ...over,
});

const mapStub = () => {
  const handlers: Record<string, () => void> = {};
  return {
    handlers,
    on: vi.fn((ev: string, cb: () => void) => (handlers[ev] = cb)),
    off: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    resetNorthPitch: vi.fn(),
    getBearing: vi.fn(() => 0),
    getPitch: vi.fn(() => 0),
  };
};

const openPanel = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  localStorage.clear();
  mockCompact.mockReturnValue(false);
  mockDrawer.mockReturnValue(false);
});

describe('MapControls rail', () => {
  it('shows Layers, Filters, Map settings and Tools only when they have content', () => {
    renderControls({ fabs: { layers: true } });
    expect(screen.getByRole('button', { name: 'Layers' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Map settings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tools' })).not.toBeInTheDocument();
  });

  it('marks panel buttons with aria-expanded and points them at the panel', () => {
    renderControls();
    const layers = screen.getByRole('button', { name: 'Layers' });
    expect(layers).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(layers);
    expect(layers).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByRole('dialog', { name: 'Layers' });
    expect(layers).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveFocus();
  });

  it('lets the rail flow into a second column on a short map', () => {
    renderControls();
    expect(screen.getByTestId('map-fab-stack').className).toContain('bottom-3');
    expect(screen.getByTestId('map-fab-rail')).toHaveClass('grid', 'grid-flow-col', 'max-h-full');
  });

  it('moves aside for the sidebar drawer only', () => {
    mockDrawer.mockReturnValue(true);
    const { unmount } = renderControls({ sidebarOpen: true });
    expect(screen.getByTestId('map-fab-stack').className).toContain('left-[288px]');
    unmount();
    renderControls({ sidebarOpen: false });
    expect(screen.getByTestId('map-fab-stack').className).toContain('left-3');
  });
});

describe('Layers panel', () => {
  it('reports a basemap and a label mode', () => {
    const onSelectBasemap = vi.fn();
    const onLabelMode = vi.fn();
    renderControls({ fabs: { layers: true, labelMode: true }, onSelectBasemap, onLabelMode });
    openPanel('Layers');
    fireEvent.change(screen.getByLabelText('Basemap'), { target: { value: 'ofm-positron' } });
    expect(onSelectBasemap).toHaveBeenCalledWith('ofm-positron');
    const labels = screen.getByRole('group', { name: 'Labels' });
    expect(within(labels).getByRole('button', { name: 'Off' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(within(labels).getByRole('button', { name: 'Name' }));
    expect(onLabelMode).toHaveBeenCalledWith('name');
  });

  it('offers to keep every label in place while there are labels', () => {
    const onToggleSteadyLabels = vi.fn();
    const props = { fabs: { layers: true, labelMode: true }, onToggleSteadyLabels };
    const { rerender } = renderControls({ ...props, labelMode: 'off' });
    openPanel('Layers');
    const name = 'Keep every label in place';
    expect(screen.queryByRole('switch', { name })).not.toBeInTheDocument();
    rerender(ui({ ...props, labelMode: 'tag' }));
    const toggle = screen.getByRole('switch', { name });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(onToggleSteadyLabels).toHaveBeenCalledWith(true);
  });

  it('draws one switch row per layer and shows its settings only while on', () => {
    const onToggleLinks = vi.fn();
    const { rerender } = renderControls({ fabs: { links: true }, linksOn: false, onToggleLinks });
    openPanel('Layers');
    const links = screen.getByRole('switch', { name: 'Links' });
    expect(links).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('group', { name: 'Link source' })).not.toBeInTheDocument();
    fireEvent.click(links);
    expect(onToggleLinks).toHaveBeenCalledWith(true);
    rerender(ui({ fabs: { links: true }, linksOn: true, onToggleLinks }));
    expect(screen.getByRole('group', { name: 'Link source' })).toBeInTheDocument();
  });

  it('shows confidence and the link age only for the server-backed link sources', () => {
    const onLinkMode = vi.fn();
    const onLinkConfidence = vi.fn();
    const { rerender } = renderControls({
      fabs: { links: true },
      linksOn: true,
      linkMode: 'liveness',
      onLinkMode,
      linkAgePanel: <div data-testid="link-age-panel" />,
    });
    openPanel('Layers');
    expect(screen.queryByRole('group', { name: 'Confidence' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('link-age-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All traffic' }));
    expect(onLinkMode).toHaveBeenCalledWith('traffic');
    rerender(
      ui({
        fabs: { links: true },
        linksOn: true,
        linkMode: 'traffic',
        onLinkMode,
        linkConfidence: 2,
        onLinkConfidence,
        linkAgePanel: <div data-testid="link-age-panel" />,
      })
    );
    expect(screen.getByTestId('link-age-panel')).toBeInTheDocument();
    const confidence = screen.getByRole('group', { name: 'Confidence' });
    fireEvent.click(within(confidence).getAllByRole('button')[2]);
    expect(onLinkConfidence).toHaveBeenCalledWith(3);
  });

  it('reports a max link distance and clears it back to no limit', () => {
    const onLinkMaxKm = vi.fn();
    const props = { fabs: { links: true }, linksOn: true, onLinkMaxKm };
    const { rerender } = renderControls({ ...props, linkMaxKm: 0 });
    openPanel('Layers');
    const input = screen.getByLabelText('Max link distance (km)');
    expect(input).toHaveValue(null);
    fireEvent.change(input, { target: { value: '25' } });
    expect(onLinkMaxKm).toHaveBeenCalledWith(25);
    rerender(ui({ ...props, linkMaxKm: 25 }));
    fireEvent.change(screen.getByLabelText('Max link distance (km)'), { target: { value: '' } });
    expect(onLinkMaxKm).toHaveBeenCalledWith(0);
  });

  it('adds MapView layer rows in the fixed order and shows help behind (i)', () => {
    const extraLayers: MapLayerRow[] = [
      {
        id: 'beacons',
        label: 'Beacons',
        on: true,
        onToggle: vi.fn(),
        hint: 'Beacon help',
        status: '3 senders',
      },
      { id: 'packets', label: 'Visualize packets', on: false, onToggle: vi.fn() },
    ];
    renderControls({ fabs: { telemetry: true }, extraLayers });
    openPanel('Layers');
    const names = screen.getAllByRole('switch').map((s) => s.getAttribute('aria-labelledby'));
    const labels = names.map((id) => document.getElementById(id!)?.textContent);
    expect(labels).toEqual(['Visualize packets', 'Telemetry (battery/temp)', 'Beacons']);
    expect(screen.getByText('3 senders')).toBeInTheDocument();
    expect(screen.queryByText('Beacon help')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'About Beacons' }));
    expect(screen.getByText('Beacon help')).toBeInTheDocument();
  });

  it('remembers a folded layer row, and ignores an invalid stored value', () => {
    localStorage.setItem('remoteterm-map-collapsed-sections', '"oops"');
    const extraLayers: MapLayerRow[] = [
      {
        id: 'beacons',
        label: 'Beacons',
        on: true,
        onToggle: vi.fn(),
        settings: <span>Trails</span>,
      },
    ];
    const { unmount } = renderControls({ extraLayers });
    openPanel('Layers');
    expect(screen.getByText('Trails')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Settings for Beacons' }));
    expect(screen.queryByText('Trails')).not.toBeInTheDocument();
    unmount();
    renderControls({ extraLayers });
    openPanel('Layers');
    expect(screen.queryByText('Trails')).not.toBeInTheDocument();
    expect(savedMapPref('collapsed-sections')).toEqual(['beacons']);
  });

  it('docks the legend at the bottom of the rail and remembers it open', () => {
    const { unmount } = renderControls({ legendContent: <p>legend body</p> });
    const button = screen.getByRole('button', { name: 'Legend' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('legend body')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(screen.getByRole('region', { name: 'Legend' })).toHaveTextContent('legend body');
    unmount();
    renderControls({ legendContent: <p>legend body</p> });
    expect(screen.getByRole('button', { name: 'Legend' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('puts the legend at the end of the Layers sheet on a phone', () => {
    mockCompact.mockReturnValue(true);
    renderControls({ variant: 'full', legendContent: <p>legend body</p> });
    expect(screen.queryByRole('button', { name: 'Legend' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }));
    expect(screen.getByRole('region', { name: 'Legend' })).toHaveTextContent('legend body');
  });
});

describe('Map settings panel', () => {
  it('holds node size, colours, packet and link styles and the buildings preference', () => {
    const onRoleColorChange = vi.fn();
    const onResetRoleColors = vi.fn();
    const onArcFadeMs = vi.fn();
    const onToggleBuildings = vi.fn();
    renderControls({
      fabs: { nodeSize: true, buildings: true },
      onNodeScale: vi.fn(),
      onRoleColorChange,
      onResetRoleColors,
      onArcFadeMs,
      arcFadeMs: 15 * 60_000,
      onLinkWidthScale: vi.fn(),
      buildings: false,
      onToggleBuildings,
    });
    openPanel('Map settings');
    expect(screen.getByRole('slider', { name: 'Node size' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Color for Repeater'), { target: { value: '#123456' } });
    expect(onRoleColorChange).toHaveBeenCalledWith(2, '#123456');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onResetRoleColors).toHaveBeenCalled();
    fireEvent.change(screen.getByRole('slider', { name: 'Trail fade-out' }), {
      target: { value: '0' },
    });
    expect(onArcFadeMs).toHaveBeenCalled();
    expect(screen.getByRole('slider', { name: 'Link line width' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: '3D buildings in 3D view' }));
    expect(onToggleBuildings).toHaveBeenCalledWith(true);
  });

  it('omits the colour pickers when no colour handler is provided', () => {
    renderControls({ fabs: { nodeSize: true } });
    openPanel('Map settings');
    expect(screen.queryByLabelText('Color for Repeater')).not.toBeInTheDocument();
  });
});

describe('Filters', () => {
  const sections = () => [
    filter({ id: 'since', chipLabel: 'Since: 30d', active: true }),
    filter({ id: 'roles', title: 'Node roles', chipLabel: 'Node roles (3/4)', active: true }),
    filter({ id: 'heard', title: 'Heard by server', chipLabel: 'Heard by server: All' }),
  ];

  it('counts active filters on the Filters button and names them', () => {
    renderControls({ fabs: {}, filterSections: sections() });
    const button = screen.getByRole('button', {
      name: 'Filters, 2 active: Since: 30d, Node roles (3/4)',
    });
    expect(button).toHaveTextContent('2');
  });

  it('shows no badge while every filter is at its default', () => {
    renderControls({ fabs: {}, filterSections: [filter({})] });
    expect(screen.getByRole('button', { name: 'Filters' })).not.toHaveTextContent(/\d/);
  });

  it('shows active filters as chips on the full map, each with its own reset', () => {
    const list = sections();
    renderControls({ variant: 'full', fabs: {}, filterSections: list });
    const chips = screen.getByRole('group', { name: 'Active filters' });
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove Since: 30d' }));
    expect(list[0].onReset).toHaveBeenCalled();
    fireEvent.click(within(chips).getByRole('button', { name: 'Reset all' }));
    expect(list[1].onReset).toHaveBeenCalled();
    expect(list[2].onReset).not.toHaveBeenCalled();
    fireEvent.click(within(chips).getByRole('button', { name: 'Node roles (3/4)' }));
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  });

  it('lists the sections in the panel with Reset all in its header', () => {
    const list = sections();
    renderControls({ fabs: {}, filterSections: list });
    openPanel(/^Filters/);
    const panel = screen.getByRole('dialog', { name: 'Filters' });
    expect(within(panel).getAllByText('since body')).toHaveLength(3);
    fireEvent.click(within(panel).getByRole('button', { name: 'Reset all' }));
    expect(list[0].onReset).toHaveBeenCalled();
    expect(list[1].onReset).toHaveBeenCalled();
  });
});

describe('Tools menu', () => {
  it('lists Line of sight, extra tools, Export GPX and Fullscreen with their state', () => {
    const onToggleLineOfSight = vi.fn();
    const onExportGpx = vi.fn();
    const reach = vi.fn();
    renderControls({
      fabs: { lineOfSight: true, gpxExport: true, fullscreen: true },
      lineOfSightOn: true,
      onToggleLineOfSight,
      onExportGpx,
      onToggleFullscreen: vi.fn(),
      toolToggles: [
        { id: 'reach', label: 'Reach forecast', icon: null, active: false, onClick: reach },
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    const menu = screen.getByRole('menu');
    const items = Array.from(menu.querySelectorAll('[role^="menuitem"]'));
    expect(items.map((i) => i.textContent)).toEqual([
      'Line of sight',
      'Reach forecast',
      'Export GPX',
      'Fullscreen',
    ]);
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Line of sight' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Line of sight' }));
    expect(onToggleLineOfSight).toHaveBeenCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: 'Reach forecast' }));
    expect(reach).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export GPX' }));
    expect(onExportGpx).toHaveBeenCalled();
  });

  it('omits Fullscreen when the browser cannot go fullscreen', () => {
    renderControls({ fabs: { fullscreen: true, gpxExport: true }, onExportGpx: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    expect(screen.queryByRole('menuitemcheckbox', { name: 'Fullscreen' })).not.toBeInTheDocument();
  });
});

describe('Navigation group', () => {
  it('zooms, resets north, switches 3D view and goes home', () => {
    const map = mapStub();
    const onToggleTilt = vi.fn();
    const onHome = vi.fn();
    renderControls({
      variant: 'full',
      fabs: { nav: true, tilt: true },
      map: map as never,
      tilt3D: false,
      onToggleTilt,
      onHome,
    });
    const nav = screen.getByRole('group', { name: 'Map navigation' });
    fireEvent.click(within(nav).getByRole('button', { name: 'Zoom in' }));
    expect(map.zoomIn).toHaveBeenCalled();
    fireEvent.click(within(nav).getByRole('button', { name: 'Zoom out' }));
    expect(map.zoomOut).toHaveBeenCalled();
    fireEvent.click(within(nav).getByRole('button', { name: 'Reset north and tilt' }));
    expect(map.resetNorthPitch).toHaveBeenCalled();
    const tilt = within(nav).getByRole('button', { name: '3D view' });
    expect(tilt).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(tilt);
    expect(onToggleTilt).toHaveBeenCalledWith(true);
    fireEvent.click(within(nav).getByRole('button', { name: 'Home view' }));
    expect(onHome).toHaveBeenCalled();
  });

  it('says to zoom in while 3D view is on below the buildings zoom', () => {
    renderControls({
      variant: 'full',
      fabs: { tilt: true },
      tilt3D: true,
      onToggleTilt: vi.fn(),
      buildings: true,
      buildingsBelowZoom: true,
    });
    expect(
      screen.getByRole('button', { name: '3D view (zoom in to see buildings)' })
    ).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('Search box', () => {
  it('lists up to 8 matches, counts the rest and reports a pick', () => {
    const matches = Array.from({ length: 10 }, (_, i) => ({
      key: `k${i}`,
      name: `Rpt ${i}`,
      hidden: i === 0,
    }));
    const onSearchPick = vi.fn();
    renderControls({
      variant: 'full',
      fabs: { search: true },
      onSearch: () => ({ matches, flown: false }),
      onSearchPick,
    });
    const input = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'rpt' } });
    fireEvent.submit(input.closest('form')!);
    expect(screen.getByRole('status')).toHaveTextContent('10 matching nodes');
    const list = screen.getByRole('list', { name: 'Search results' });
    expect(within(list).getAllByRole('button')).toHaveLength(8);
    expect(screen.getByText('2 more, type more of the name')).toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: /Rpt 0\s*Hidden by a filter/ }));
    expect(onSearchPick).toHaveBeenCalledWith('k0', true);
    expect(screen.queryByRole('list', { name: 'Search results' })).not.toBeInTheDocument();
  });

  it('says so when nothing matches', () => {
    renderControls({
      variant: 'full',
      fabs: { search: true },
      onSearch: () => ({ matches: [], flown: false }),
    });
    const input = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'zzzz' } });
    fireEvent.submit(input.closest('form')!);
    expect(screen.getByRole('status')).toHaveTextContent('No node with a location matches "zzzz".');
  });
});

describe('Phone and touch layout', () => {
  beforeEach(() => mockCompact.mockReturnValue(true));

  it('puts the panels in a bottom bar and opens them as a half-height sheet', () => {
    renderControls({
      variant: 'full',
      fabs: { layers: true, search: true, nav: true },
      onSearch: () => undefined,
      filterSections: [filter({ active: true, chipLabel: 'Since: 24h' })],
    });
    const bar = screen.getByRole('navigation', { name: 'Map controls' });
    expect(within(bar).getByRole('button', { name: 'Layers' })).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Filters, 1 active: Since: 24h' }));
    const sheet = screen.getByRole('dialog', { name: 'Filters' });
    expect(sheet).toHaveAttribute('data-snap', 'half');
    // No zoom buttons on touch: pinch zooms.
    expect(screen.queryByRole('button', { name: 'Zoom in' })).not.toBeInTheDocument();
    // Search is a button that opens the field.
    fireEvent.click(screen.getByRole('button', { name: 'Search nodes' }));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument();
  });

  it('searches on Enter from the phone search field (the close button is not the submit)', () => {
    const onSearch = vi.fn(() => ({
      matches: [{ key: 'a', name: 'Alex', hidden: false }],
      flown: true,
    }));
    renderControls({ variant: 'full', fabs: { search: true }, onSearch });
    fireEvent.click(screen.getByRole('button', { name: 'Search nodes' }));
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('type', 'button');
    const input = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(input, { target: { value: 'Alex' } });
    fireEvent.submit(input.closest('form')!);
    expect(onSearch).toHaveBeenCalledWith('Alex');
    // One clear hit: the field folds back to its button.
    expect(screen.getByRole('button', { name: 'Search nodes' })).toBeInTheDocument();
  });

  it('uses a sheet for a small embedded map too', () => {
    renderControls({ fabs: { layers: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }));
    expect(screen.getByRole('dialog', { name: 'Layers' })).toHaveAttribute('data-snap', 'half');
    expect(screen.queryByRole('navigation', { name: 'Map controls' })).not.toBeInTheDocument();
  });
});

describe('closing the desktop panel', () => {
  const openLayers = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Layers' }));
    expect(screen.getByTestId('map-panel')).toBeInTheDocument();
  };

  it('closes on Escape and puts focus back on its rail button', () => {
    renderControls();
    openLayers();
    fireEvent.keyDown(screen.getByLabelText('Basemap'), { key: 'Escape' });
    expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layers' })).toHaveFocus();
  });

  it('closes from the close button in its header', () => {
    renderControls();
    openLayers();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
  });

  it('stays open when a dialog above the map already handled the Escape', () => {
    renderControls();
    openLayers();
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    document.body.dispatchEvent(event);
    expect(screen.getByTestId('map-panel')).toBeInTheDocument();
  });

  it('leaves the panel open when Escape closes a dialog opened over the map', () => {
    render(
      <Dialog open onOpenChange={() => {}}>
        <DialogContent>
          <DialogTitle>Details</DialogTitle>
          <DialogDescription>node</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    renderControls();
    openLayers();
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Details' }), { key: 'Escape' });
    expect(screen.getByTestId('map-panel')).toBeInTheDocument();
  });

  it('stays open on a press outside the map canvas (popup, playback bar)', () => {
    renderControls();
    openLayers();
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(screen.getByTestId('map-panel')).toBeInTheDocument();
  });

  it('closes on a click on the map and stops listening once closed', () => {
    const map = mapStub();
    renderControls({ map: map as never });
    openLayers();
    expect(map.on).toHaveBeenCalledWith('click', expect.any(Function));
    act(() => map.handlers.click());
    expect(screen.queryByTestId('map-panel')).not.toBeInTheDocument();
    expect(map.off).toHaveBeenCalledWith('click', map.handlers.click);
  });
});
